// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
// @ts-ignore -- plain Node ESM fixture module (demo seed builds).
import { seedBuilds } from '../../../scripts/lib/seed.mjs';
import { createEmptyBuild } from '../build';
import { myBuildEntry } from '../compare';
import type { StorageLike } from '../playbookStore';
import type { AppData, Build, DataIndexes, ScenarioDef } from '../types';
import { benchmarkLadderScenarioIds, buildBenchmarkLadder, nearestAnchorDepth } from './benchmarkLadder';
import {
  buildScenarioFit, deriveBuildPartyMix, inferBuildReadiness, pickContextScenarios, resolveBuildContext,
  scenarioMatchChangeHint,
} from './buildContext';
import { creatureUnlockRd, encodeCandidatePoolMode, parseCandidatePoolMode, resolveCandidatePool } from './candidatePools';
import { extractCompareBuildSignal, pickKeyOf, suggestCompareScenarios } from './compareScenarios';
import { buildIndexes } from './dataCore';
import {
  defaultBossScenarioForParty, defaultSimOptionsForParty, partyMaxAcquisitionDepth, resolveDefaultSimOptions,
} from './defaults';
import {
  DIFFICULTY_DEFAULT, GATE_DIFFICULTY_TIERS, applyDifficultyOverride, describeDifficultySetting, difficultyOptions,
  normalizeDifficultySetting, resolveDifficultyApplication, resolveDifficultyOverride,
} from './difficulty';
import { evaluateQuick } from './evaluate';
import {
  INSTABILITY_NOT_MODELED_LABEL, describeInstability, instabilityOptions, instabilityStatusSummary,
  normalizeInstabilityLevel, resolveInstabilityMetadata,
} from './instability';
import { defaultOptimizeConfig } from './optimizer';
import {
  getBossCoverage, getScenarioChartData, getScenarioCoverage, getScenarioDepthBands, isSimulatableScenario, queryScenarios,
} from './scenarioCoverage';
import { describeScenario, resolveSimScenario, scenarioObjective, scenarioSummary } from './scenarios';
import {
  LEGACY_SIM_OPTIONS_KEY, LEGACY_SIM_OPTIONS_V2_KEY, SIM_OPTIONS_KEY, loadSimOptions, normalizeSimEncounter,
  normalizeSimOptions, saveSimOptions, withSimOverrides,
} from './settings';
import { DEFAULT_SIM_OPTIONS } from './types';
import type { ScenarioEnemySpec, ScenariosData, SimOptions } from './types';

const shardCache = new Map<string, unknown>();
function readShard<T>(name: string): T {
  if (!shardCache.has(name)) {
    const url = new URL(`../../../public/data/${name}.json`, import.meta.url);
    shardCache.set(name, JSON.parse(fs.readFileSync(url, 'utf8')));
  }
  return shardCache.get(name) as T;
}

const data: AppData = {
  meta: readShard('meta'), creatures: readShard('creatures'), traits: readShard('traits'), materials: readShard('materials'),
  spells: readShard('spells'), specs: readShard('specs'), perks: readShard('perks'), relics: readShard('relics'),
  cards: readShard('cards'), artifactMods: readShard('artifactMods'), gemProps: readShard('gemProps'),
  reference: readShard('reference'), rules: readShard('rules'), sharedBuilds: readShard('sharedBuilds'),
  scenarios: readShard('scenarios'),
};
const index = buildIndexes(data);

// ---------------------------------------------------------------------------
// Synthetic scenario fixtures
// ---------------------------------------------------------------------------

const META: ScenariosData['meta'] = {
  snapshot: 'test-snapshot', ruleset: 'Siralim Ultimate 2.0', gameBuildId: 'test-build', counts: { realm: 2 },
};
function enemy(creatureId: string | null, extra: Partial<ScenarioEnemySpec> = {}): ScenarioEnemySpec {
  return { creatureId, ...extra };
}
function makeDef(overrides: Partial<ScenarioDef> & Pick<ScenarioDef, 'id' | 'name' | 'category'>): ScenarioDef {
  return {
    description: `${overrides.name} description`, confidence: 'verified', statsPolicy: 'data-backed', objective: 'clear',
    waves: [{ enemies: [enemy('creature:a')] }], tags: ['scenario-tag'], unmodeled: [], ...overrides,
  };
}
function makeData(scenarios: ScenarioDef[]): AppData {
  return { scenarios: { meta: META, scenarios, notes: [] } } as unknown as AppData;
}
function makeIndex(scenarios: ScenarioDef[]): DataIndexes {
  return { scenarioById: new Map(scenarios.map((s) => [s.id, s])) } as unknown as DataIndexes;
}
function opts(patch: Partial<SimOptions> = {}): SimOptions {
  return { ...DEFAULT_SIM_OPTIONS, ...patch };
}

const realmDef = makeDef({
  id: 'realm:crypt', name: 'Crypt of the Damned', category: 'realm', group: 'realm-pack', realm: 'Crypt', realmDepth: 45,
  description: 'A pack of undead guards.', allyLevel: 100, enemyLevel: 250, tags: ['undead', 'pack'],
  unmodeled: ['Enemy trait: Unmodeled Aura'],
  waves: [
    {
      label: 'Wave 1',
      enemies: [
        enemy('creature:a', {
          fusionId: 'creature:f', traitIds: ['trait:x'],
          gems: [{ spellId: 'spell:fireball', tier: 10, propertyIds: ['gemprop:p'] }],
          level: 150, statScale: 1.2, label: 'Alpha',
        }),
        enemy('creature:b'),
      ],
    },
    { enemies: [enemy('creature:c')] },
  ],
});
const profileDef = makeDef({
  id: 'story:lore', name: 'Lore Fight', category: 'story', statsPolicy: 'profile-only', confidence: 'profile',
  description: 'Only a profile exists for this fight.', tags: ['lore'], unmodeled: ['Unmodeled thing'],
});
const emptyDef = makeDef({ id: 'story:empty', name: 'Empty Fight', category: 'story', waves: [] });
const proxyDef = makeDef({
  id: 'nether:proxy', name: 'Proxy Nether Boss', category: 'nether', statsPolicy: 'proxy', confidence: 'proxy',
  waves: [{ enemies: [enemy('creature:a', { proxyStats: { health: 1000, attack: 100, intelligence: 100, defense: 100, speed: 100 }, proxyClass: 'Death' })] }],
});
const mixedDef = makeDef({ id: 'falsegod:mixed', name: 'Mixed False God', category: 'falsegod', statsPolicy: 'mixed', confidence: 'template' });

const GATE_LEVELS: [number, number][] = [
  [1, 100], [2, 150], [3, 200], [4, 250], [5, 300], [6, 400], [7, 500], [8, 700], [9, 1000], [10, 1500],
];
const gateDefs = GATE_LEVELS.map(([difficulty]) => makeDef({
  id: `gate:d${difficulty}`, name: `Gate God D${difficulty}`, category: 'gate', difficulty,
  allyLevel: 100, enemyLevel: null, statsPolicy: 'proxy', confidence: 'proxy',
}));
const gateNoAllyDef = makeDef({
  id: 'gate:no-ally', name: 'Gate Default Ally', category: 'gate', difficulty: 5, allyLevel: null, enemyLevel: null,
});
const gateExplicitEnemyDef = makeDef({
  id: 'gate:explicit-enemy', name: 'Gate Explicit Enemy', category: 'gate', difficulty: 10,
  allyLevel: 100, enemyLevel: 777,
});
const allDefs = [realmDef, profileDef, emptyDef, proxyDef, mixedDef, ...gateDefs, gateNoAllyDef, gateExplicitEnemyDef];
const fixtureData = makeData(allDefs);
const fixtureIndex = makeIndex(allDefs);

describe('resolveSimScenario defaults, library, gates, custom and fallbacks', () => {
  it('defaults to a real data-backed realm scenario while training dummy stays optional and clamps', () => {
    const res = resolveSimScenario(opts(), fixtureData, fixtureIndex);
    expect(res).toMatchObject({ kind: 'library', objective: 'clear', category: 'realm', statsPolicy: 'data-backed', allyLevel: 100 });
    expect(res.scenarioDef?.id).toBeTruthy();
    expect(res.waves.length).toBeGreaterThan(0);
    expect(res.realmDepth).toBe(res.scenarioDef?.realmDepth ?? 1);
    const dummy = resolveSimScenario(opts({ scenario: 'dummy' }), fixtureData, fixtureIndex);
    expect(dummy).toMatchObject({
      id: 'dummy', name: 'Training Dummy', kind: 'dummy', objective: 'dummy', allyLevel: 100, enemyLevel: 100,
      realmDepth: 1, waves: [], statsPolicy: null, confidence: null, warnings: [], unmodeled: [], tags: ['dummy'],
    });
    expect(dummy.legacyPreset).toBeUndefined();
    expect(dummy.scenarioDef).toBeUndefined();
    expect(dummy.profileOnly).toBeFalsy();

    expect(resolveSimScenario(opts({ scenario: 'dummy', level: 0, enemyLevel: 500, realmDepth: 0 }), fixtureData, fixtureIndex))
      .toMatchObject({ kind: 'dummy', allyLevel: 1, enemyLevel: 1, realmDepth: 1 });
    expect(resolveSimScenario(opts({ scenario: 'dummy', level: 999999, realmDepth: 999999 }), fixtureData, fixtureIndex))
      .toMatchObject({ allyLevel: 100000, enemyLevel: 100000, realmDepth: 99999 });
    expect(resolveSimScenario(opts({ scenario: 'dummy', level: 250, realmDepth: 42 }), fixtureData, fixtureIndex))
      .toMatchObject({ allyLevel: 250, enemyLevel: 250, realmDepth: 42 });
  });

  it('resolves legacy realm and boss presets with overrides', () => {
    const realm = resolveSimScenario(opts({ scenario: 'realm', level: 120, realmDepth: 77 }), fixtureData, fixtureIndex);
    expect(realm).toMatchObject({
      kind: 'legacy-realm', objective: 'clear', allyLevel: 120, enemyLevel: 120, realmDepth: 77, waves: [],
      legacyPreset: 'realm', statsPolicy: null, confidence: null, warnings: [], unmodeled: [],
    });
    expect(realm.scenarioDef).toBeUndefined();
    expect(resolveSimScenario(opts({ scenario: 'realm', level: 120, enemyLevel: 200, realmDepth: 77 }), fixtureData, fixtureIndex))
      .toMatchObject({ allyLevel: 120, enemyLevel: 200, legacyPreset: 'realm' });
    const boss = resolveSimScenario(opts({ scenario: 'boss', level: 150 }), fixtureData, fixtureIndex);
    expect(boss).toMatchObject({
      name: 'Legacy boss preset', kind: 'legacy-boss', objective: 'clear', allyLevel: 150, enemyLevel: 150,
      waves: [], legacyPreset: 'boss',
    });
    expect(resolveSimScenario(opts({ scenario: 'boss', level: 150, enemyLevel: 400 }), fixtureData, fixtureIndex))
      .toMatchObject({ allyLevel: 150, enemyLevel: 400, legacyPreset: 'boss' });
  });

  it('resolves library definitions with metadata, cloned waves and level fallbacks', () => {
    const res = resolveSimScenario(opts({ scenario: 'library', scenarioId: 'realm:crypt', level: 77, realmDepth: 12 }), fixtureData, fixtureIndex);
    expect(res).toMatchObject({
      id: 'realm:crypt', name: 'Crypt of the Damned', kind: 'library', objective: 'clear', allyLevel: 100,
      enemyLevel: 250, realmDepth: 45, statsPolicy: 'data-backed', confidence: 'verified', category: 'realm',
      group: 'realm-pack', realm: 'Crypt', description: 'A pack of undead guards.', warnings: [],
      unmodeled: ['Enemy trait: Unmodeled Aura'], tags: ['undead', 'pack'],
    });
    expect(res.profileOnly).toBeFalsy();
    expect(res.scenarioDef).toBe(realmDef);
    expect(res.waves).toHaveLength(2);
    expect(res.waves[0]).toHaveLength(2);
    expect(res.waves[0]![0]).toEqual({
      creatureId: 'creature:a', fusionId: 'creature:f', traitIds: ['trait:x'],
      gems: [{ spellId: 'spell:fireball', tier: 10, propertyIds: ['gemprop:p'] }],
      level: 150, statScale: 1.2, label: 'Alpha',
    });
    expect(res.waves[1]![0]!.creatureId).toBe('creature:c');
    res.waves[0]![0]!.traitIds!.push('trait:mutated');
    res.waves[0]![0]!.gems![0]!.propertyIds!.push('gemprop:mutated');
    expect(realmDef.waves[0]!.enemies[0]!.traitIds).toEqual(['trait:x']);
    expect(realmDef.waves[0]!.enemies[0]!.gems![0]!.propertyIds).toEqual(['gemprop:p']);
    expect(resolveSimScenario(opts({ scenario: 'library', scenarioId: 'realm:crypt', enemyLevel: 333 }), fixtureData, fixtureIndex))
      .toMatchObject({ allyLevel: 100, enemyLevel: 333 });
    expect(resolveSimScenario(opts({ scenario: 'library', scenarioId: 'realm:crypt', enemyLevel: 999999 }), fixtureData, fixtureIndex).enemyLevel).toBe(100000);

    const openDef = makeDef({ id: 'realm:open', name: 'Open Realm', category: 'realm', allyLevel: null, enemyLevel: null, realmDepth: null });
    const open = resolveSimScenario(
      opts({ scenario: 'library', scenarioId: 'realm:open', level: 180, realmDepth: 33 }), makeData([openDef]), makeIndex([openDef]),
    );
    expect(open).toMatchObject({ kind: 'library', allyLevel: 180, enemyLevel: 180, realmDepth: 33 });
  });

  it('looks up library scenarios through the index or data array and prefers the index', () => {
    const onlyData = makeDef({ id: 'realm:data-only', name: 'Data Only', category: 'realm' });
    const fromData = resolveSimScenario(
      opts({ scenario: 'library', scenarioId: 'realm:data-only' }),
      makeData([onlyData]), { scenarioById: new Map() } as unknown as DataIndexes,
    );
    expect(fromData).toMatchObject({ kind: 'library', id: 'realm:data-only', name: 'Data Only' });
    const onlyIndex = makeDef({ id: 'realm:index-only', name: 'Index Only', category: 'realm' });
    const fromIndex = resolveSimScenario(
      opts({ scenario: 'library', scenarioId: 'realm:index-only' }), makeData([]), makeIndex([onlyIndex]),
    );
    expect(fromIndex).toMatchObject({ kind: 'library', id: 'realm:index-only', name: 'Index Only' });
    const dataVersion = makeDef({ id: 'realm:dup', name: 'Data Version', category: 'realm', enemyLevel: 100 });
    const indexVersion = makeDef({ id: 'realm:dup', name: 'Index Version', category: 'realm', enemyLevel: 500 });
    const preferred = resolveSimScenario(
      opts({ scenario: 'library', scenarioId: 'realm:dup' }), makeData([dataVersion]), makeIndex([indexVersion]),
    );
    expect(preferred).toMatchObject({ kind: 'library', name: 'Index Version', enemyLevel: 500 });
  });

  it('falls back to the training dummy for missing, unknown or empty library lookups', () => {
    const res = resolveSimScenario(
      opts({ scenario: 'library', scenarioId: 'realm:missing', level: 150, enemyLevel: 500 }), fixtureData, fixtureIndex,
    );
    expect(res).toMatchObject({
      id: 'fallback-dummy', name: 'Training Dummy (fallback)', kind: 'fallback-dummy', objective: 'dummy',
      allyLevel: 150, enemyLevel: 150, waves: [], statsPolicy: null, confidence: null,
    });
    expect(res.warnings).toHaveLength(1);
    expect(res.warnings[0]).toContain('realm:missing');
    expect(res.warnings[0]).toContain('not found');
    expect(res.profileOnly).toBeFalsy();

    const noId = resolveSimScenario(opts({ scenario: 'library', scenarioId: null }), data, index);
    expect(noId.kind).toBe('library');
    expect(noId.statsPolicy).toBe('data-backed');
    expect(noId.scenarioDef?.id).toBeTruthy();
    const noData = resolveSimScenario(opts({ scenario: 'library', scenarioId: null }), {} as AppData, {} as DataIndexes);
    expect(noData.kind).toBe('fallback-dummy');
    expect(noData.warnings[0]).toContain('No simulatable scenario library entry');
    expect(resolveSimScenario(opts({ scenario: 'library', scenarioId: 'realm:crypt' }), {} as AppData, {} as DataIndexes).kind)
      .toBe('fallback-dummy');

    const unknown = resolveSimScenario(opts({ scenario: 'bogus' as SimOptions['scenario'] }), fixtureData, fixtureIndex);
    expect(unknown).toMatchObject({ id: 'fallback-dummy', kind: 'fallback-dummy', objective: 'dummy', waves: [] });
    expect(unknown.warnings[0]).toContain('Unknown scenario');
  });

  it('falls back for profile-only, empty, malformed and mixed-policy scenarios without mislabeling', () => {
    const profile = resolveSimScenario(
      opts({ scenario: 'library', scenarioId: 'story:lore', level: 150, realmDepth: 8, enemyLevel: 300 }), fixtureData, fixtureIndex,
    );
    expect(profile).toMatchObject({
      id: 'story:lore', name: 'Lore Fight', kind: 'fallback-dummy', objective: 'dummy', allyLevel: 150, enemyLevel: 150,
      realmDepth: 8, waves: [], statsPolicy: 'profile-only', confidence: 'profile', category: 'story',
      description: 'Only a profile exists for this fight.', unmodeled: ['Unmodeled thing'],
    });
    expect(profile.profileOnly).toBe(true);
    expect(profile.scenarioDef).toBe(profileDef);
    expect(profile.tags).toEqual(['lore', 'fallback']);
    expect(profile.warnings).toHaveLength(1);
    expect(profile.warnings[0]).toContain('profile-only');

    const empty = resolveSimScenario(opts({ scenario: 'library', scenarioId: 'story:empty', level: 90 }), fixtureData, fixtureIndex);
    expect(empty).toMatchObject({
      id: 'story:empty', name: 'Empty Fight', kind: 'fallback-dummy', objective: 'dummy', allyLevel: 90,
      enemyLevel: 90, waves: [], statsPolicy: 'data-backed', confidence: 'verified',
    });
    expect(empty.profileOnly).toBe(false);
    expect(empty.scenarioDef).toBe(emptyDef);
    expect(empty.warnings[0]).toContain('no modeled enemy waves');

    const malformed = makeDef({ id: 'story:malformed', name: 'Malformed', category: 'story', waves: [{ enemies: [] }] });
    const malRes = resolveSimScenario(
      opts({ scenario: 'library', scenarioId: 'story:malformed' }), makeData([malformed]), makeIndex([malformed]),
    );
    expect(malRes).toMatchObject({ kind: 'fallback-dummy', statsPolicy: 'data-backed', profileOnly: false });
    expect(malRes.warnings[0]).toContain('no modeled enemy waves');

    const mixedEmpty = makeDef({
      id: 'story:mixed-empty', name: 'Mixed Empty Fight', category: 'story', statsPolicy: 'mixed', confidence: 'derived', waves: [],
    });
    const mixedEmptyRes = resolveSimScenario(
      opts({ scenario: 'library', scenarioId: 'story:mixed-empty' }), makeData([mixedEmpty]), makeIndex([mixedEmpty]),
    );
    expect(mixedEmptyRes).toMatchObject({ kind: 'fallback-dummy', statsPolicy: 'mixed', confidence: 'derived', profileOnly: false });
    expect(mixedEmptyRes.warnings[0]).toContain('no modeled enemy waves');
  });

  it('resolves Gate scenarios with the fixed wiki Difficulty 1-10 enemy level table', () => {
    for (const [difficulty, expectedEnemyLevel] of GATE_LEVELS) {
      const res = resolveSimScenario(
        opts({ scenario: 'library', scenarioId: `gate:d${difficulty}`, level: 250, enemyLevel: null }), fixtureData, fixtureIndex,
      );
      expect(res, `difficulty ${difficulty}`).toMatchObject({
        kind: 'library', objective: 'clear', category: 'gate', allyLevel: 100, enemyLevel: expectedEnemyLevel,
        confidence: 'proxy', statsPolicy: 'proxy',
      });
      expect(res.warnings).toHaveLength(1);
      expect(res.warnings[0]).toContain('proxy enemy stats');
    }
    expect(resolveSimScenario(opts({ scenario: 'library', scenarioId: 'gate:no-ally', level: 400 }), fixtureData, fixtureIndex))
      .toMatchObject({ allyLevel: 100, enemyLevel: 300 });
    expect(resolveSimScenario(opts({ scenario: 'library', scenarioId: 'gate:explicit-enemy', level: 400 }), fixtureData, fixtureIndex))
      .toMatchObject({ allyLevel: 100, enemyLevel: 777 });
    expect(resolveSimScenario(opts({ scenario: 'library', scenarioId: 'gate:d10', enemyLevel: 250 }), fixtureData, fixtureIndex))
      .toMatchObject({ allyLevel: 100, enemyLevel: 250 });
    const noDifficulty = makeDef({
      id: 'gate:no-difficulty', name: 'Gate No Difficulty', category: 'gate', difficulty: null, allyLevel: 100, enemyLevel: null,
    });
    expect(resolveSimScenario(
      opts({ scenario: 'library', scenarioId: 'gate:no-difficulty' }), makeData([noDifficulty]), makeIndex([noDifficulty]),
    )).toMatchObject({ allyLevel: 100, enemyLevel: 100 });
  });

  it('adds warnings for proxy and mixed stats policies without falling back', () => {
    const proxy = resolveSimScenario(opts({ scenario: 'library', scenarioId: 'nether:proxy' }), fixtureData, fixtureIndex);
    expect(proxy).toMatchObject({ kind: 'library', objective: 'clear', statsPolicy: 'proxy', confidence: 'proxy' });
    expect(proxy.warnings).toHaveLength(1);
    expect(proxy.warnings[0]).toContain('proxy enemy stats');
    expect(proxy.profileOnly).toBeFalsy();
    const mixed = resolveSimScenario(opts({ scenario: 'library', scenarioId: 'falsegod:mixed' }), fixtureData, fixtureIndex);
    expect(mixed).toMatchObject({ kind: 'library', objective: 'clear', statsPolicy: 'mixed' });
    expect(mixed.warnings).toHaveLength(1);
    expect(mixed.warnings[0]).toContain('mixes data-backed and proxy');
  });

  it('resolves custom encounters with sanitization, proxy stat warnings and clear objective', () => {
    const res = resolveSimScenario(opts({
      scenario: 'custom', level: 100, realmDepth: 55,
      encounter: {
        label: '  My custom  ',
        waves: [
          [{
            creatureId: 'creature:a', fusionId: 'creature:f', traitIds: ['trait:x'],
            gems: [{ spellId: 'spell:s', tier: 10 }], level: 200, statScale: 2, isBoss: true, label: 'Boss',
          }],
          [{ creatureId: 'creature:b' }],
        ],
      },
    }), fixtureData, fixtureIndex);
    expect(res).toMatchObject({
      id: 'custom', name: 'My custom', kind: 'custom', objective: 'clear', allyLevel: 100, enemyLevel: 100,
      realmDepth: 55, statsPolicy: 'data-backed', confidence: null, category: undefined, warnings: [], unmodeled: [], tags: ['custom'],
    });
    expect(res.scenarioDef).toBeUndefined();
    expect(res.profileOnly).toBeFalsy();
    expect(res.waves).toHaveLength(2);
    expect(res.waves[0]![0]).toMatchObject({
      creatureId: 'creature:a', fusionId: 'creature:f', traitIds: ['trait:x'],
      gems: [{ spellId: 'spell:s', tier: 10 }], level: 200, statScale: 2, isBoss: true, label: 'Boss',
    });
    const override = resolveSimScenario(opts({
      scenario: 'custom', level: 100, enemyLevel: 260, encounter: { waves: [[{ creatureId: 'creature:a' }]] },
    }), fixtureData, fixtureIndex);
    expect(override).toMatchObject({ name: 'Custom encounter', allyLevel: 100, enemyLevel: 260 });
    expect(override.waves[0]![0]!.creatureId).toBe('creature:a');
    const withProxy = resolveSimScenario(opts({
      scenario: 'custom', level: 100,
      encounter: { waves: [[{ creatureId: 'creature:a', proxyStats: { health: 1, attack: 2, intelligence: 3, defense: 4, speed: 5 } }]] },
    }), fixtureData, fixtureIndex);
    expect(withProxy).toMatchObject({ kind: 'custom', objective: 'clear', statsPolicy: 'mixed' });
    expect(withProxy.warnings[0]).toContain('proxy stat overrides');
    const sanitized = resolveSimScenario(opts({
      scenario: 'custom', encounter: { waves: [[{ creatureId: null }, { creatureId: '  creature:a  ' }]] },
    }), fixtureData, fixtureIndex);
    expect(sanitized.kind).toBe('custom');
    expect(sanitized.waves).toHaveLength(1);
    expect(sanitized.waves[0]).toHaveLength(1);
    expect(sanitized.waves[0]![0]!.creatureId).toBe('creature:a');
  });

  it('falls back to the training dummy when a custom encounter has no usable enemies', () => {
    for (const encounter of [null, { waves: [] }, { waves: [[{ creatureId: null }]] }]) {
      const res = resolveSimScenario(
        opts({ scenario: 'custom', level: 140, enemyLevel: 300, encounter: encounter as SimOptions['encounter'] }),
        fixtureData, fixtureIndex,
      );
      expect(res).toMatchObject({
        id: 'fallback-dummy', name: 'Training Dummy (fallback)', kind: 'fallback-dummy', objective: 'dummy',
        allyLevel: 140, enemyLevel: 140, waves: [], statsPolicy: null, confidence: null,
      });
      expect(res.warnings).toHaveLength(1);
      expect(res.warnings[0]).toContain('Custom encounter has no usable enemies');
    }
  });

  it('uses documented Gate profile fields in warnings without stale proxy wording', () => {
    const enriched = makeDef({
      id: 'gate:enriched', name: '4080 — Enriched Gate', category: 'gate', difficulty: 3, allyLevel: 100, enemyLevel: null,
      statsPolicy: 'proxy', confidence: 'template', avatarBacked: true, avatarCreatureId: 'creature:4080', avatarName: '4080',
      avatarClass: 'Chaos', avatarBaseStats: { health: 38, attack: 18, intelligence: 18, defense: 18, speed: 18 },
      ultimateSpell: 'Heat Beam', traitId: 'gotg:reflection', traitName: 'Reflection', traitText: 'Reflects harmful actions sometimes.',
      gateModifiers: { indirectDamageReductionPct: 65 }, companionPoolSize: 32, companionSample: ['creature:a'],
      unmodeled: [
        "Gate challenge trait 'Reflection' (gotg:reflection) and other god-specific mechanics are documented but not simulated.",
        "The wiki's global Gate modifier — a 65% indirect damage reduction on all enemies — is recorded in gateModifiers.indirectDamageReductionPct but is not yet consumed by the engine.",
        "Companions are a representative draw from pool from the god realm's Roaming-race pool, not the game's exact random 5-creature roll.",
      ],
    });
    const res = resolveSimScenario(
      opts({ scenario: 'library', scenarioId: 'gate:enriched', level: 250 }), makeData([enriched]), makeIndex([enriched]),
    );
    expect(res).toMatchObject({ kind: 'library', category: 'gate', allyLevel: 100, enemyLevel: 200, confidence: 'template', statsPolicy: 'proxy' });
    expect(res.warnings).toHaveLength(1);
    for (const part of ['Avatar-backed god template', 'representative sample from a 32-creature pool', '65% indirect DR', 'Reflection']) {
      expect(res.warnings[0], part).toContain(part);
    }
    expect(res.warnings[0]).toMatch(/applied|modeled/i);
    expect(res.warnings[0]).not.toMatch(/not simulated|verified|official/i);
    expect(res.unmodeled.join(' ')).not.toMatch(/not simulated|not yet consumed/i);
    expect(res.unmodeled.join(' ')).toMatch(/applied to every Gate enemy/i);
    expect(res.unmodeled.join(' ')).toMatch(/modeled via effect IR/i);
    expect(res.unmodeled.some((note) => /representative draw from pool/i.test(note))).toBe(true);
    const summary = describeScenario(res);
    expect(summary.badges).toContain('Wiki template');
    expect(summary.badges).toContain('Proxy stats');
    expect(summary.badges.join(' ')).not.toMatch(/verified|official/i);
  });
});

describe('scenario helpers', () => {
  it('reports scenario objectives across kinds and fallbacks', () => {
    const cases: [Partial<SimOptions>, string][] = [
      [{}, 'clear'],
      [{ scenario: 'dummy' }, 'dummy'],
      [{ scenario: 'realm' }, 'clear'],
      [{ scenario: 'boss' }, 'clear'],
      [{ scenario: 'library', scenarioId: 'realm:crypt' }, 'clear'],
      [{ scenario: 'library', scenarioId: 'realm:missing' }, 'dummy'],
      [{ scenario: 'library', scenarioId: 'story:lore' }, 'dummy'],
      [{ scenario: 'custom', encounter: { waves: [[{ creatureId: 'creature:a' }]] } }, 'clear'],
      [{ scenario: 'custom', encounter: null }, 'dummy'],
    ];
    for (const [patch, expected] of cases) {
      expect(scenarioObjective(opts(patch), fixtureData, fixtureIndex), JSON.stringify(patch)).toBe(expected);
    }
  });

  it('builds a UI/Playbook summary for dummy, library, custom and fallback scenarios', () => {
    const dummy = scenarioSummary(opts({ scenario: 'dummy' }), fixtureData, fixtureIndex);
    expect(dummy).toMatchObject({ label: 'Training Dummy', objective: 'dummy' });
    expect(dummy.detail).toContain('Training dummy');
    expect(dummy.detail).toContain('no enemy turns');
    expect(dummy.badges).toEqual(expect.arrayContaining(['Dummy', 'No enemy turns']));

    const gate = scenarioSummary(opts({ scenario: 'library', scenarioId: 'gate:d10', level: 250 }), fixtureData, fixtureIndex);
    expect(gate.label).toBe('Gate God D10');
    expect(gate.objective).toBe('clear');
    for (const part of ['Gate of the Gods', '1 wave / 1 enemy', 'Ally Lv 100 vs enemy Lv 1500']) expect(gate.detail, part).toContain(part);
    expect(gate.badges).toEqual(expect.arrayContaining(['Library', 'Gate of the Gods', 'Clear · damage capped at HP', 'Proxy template', 'Proxy stats', '1 warning']));

    const realm = scenarioSummary(opts({ scenario: 'library', scenarioId: 'realm:crypt' }), fixtureData, fixtureIndex);
    for (const part of ['Realm', 'Crypt', '2 waves / 3 enemies', 'Ally Lv 100 vs enemy Lv 250', 'RD 45']) expect(realm.detail, part).toContain(part);
    expect(realm.badges).toEqual(expect.arrayContaining(['Data-backed', 'Data-backed stats']));
    expect(realm.badges.join(' ')).not.toMatch(/verified|official/i);

    const custom = scenarioSummary(opts({
      scenario: 'custom', encounter: { label: 'Builder Test', waves: [[{ creatureId: 'creature:a' }, { creatureId: 'creature:b' }]] },
    }), fixtureData, fixtureIndex);
    expect(custom).toMatchObject({ label: 'Builder Test', objective: 'clear' });
    expect(custom.detail).toContain('Custom');
    expect(custom.detail).toContain('1 wave / 2 enemies');
    expect(custom.badges).toEqual(expect.arrayContaining(['Custom', 'Data-backed stats']));

    const legacyBoss = scenarioSummary(opts({ scenario: 'boss', level: 150 }), fixtureData, fixtureIndex);
    expect(legacyBoss).toMatchObject({ label: 'Legacy boss preset', objective: 'clear' });
    expect(legacyBoss.detail).toContain('Legacy boss preset');
    expect(legacyBoss.detail).toContain('Lv 150');
    expect(legacyBoss.badges).toContain('Legacy boss');

    const profile = scenarioSummary(opts({ scenario: 'library', scenarioId: 'story:lore' }), fixtureData, fixtureIndex);
    expect(profile).toMatchObject({ label: 'Lore Fight', objective: 'dummy' });
    expect(profile.detail).toContain('Training dummy');
    expect(profile.badges).toEqual(expect.arrayContaining(['Fallback dummy', 'Story', 'No enemy turns', 'Profile', 'Profile only', '1 warning']));

    const empty = scenarioSummary(opts({ scenario: 'library', scenarioId: 'story:empty' }), fixtureData, fixtureIndex);
    expect(empty).toMatchObject({ label: 'Empty Fight', objective: 'dummy' });
    expect(empty.detail).toContain('Training dummy');
    expect(empty.badges).toEqual(expect.arrayContaining(['Fallback dummy', 'Data-backed stats', '1 warning']));
    expect(empty.badges).not.toContain('Profile only');

    const missing = scenarioSummary(opts({ scenario: 'library', scenarioId: 'realm:nope' }), fixtureData, fixtureIndex);
    expect(missing).toMatchObject({ label: 'Training Dummy (fallback)', objective: 'dummy' });
    expect(missing.badges).toContain('Fallback dummy');
    expect(describeScenario(resolveSimScenario(opts({ scenario: 'realm' }), fixtureData, fixtureIndex)))
      .toEqual(scenarioSummary(opts({ scenario: 'realm' }), fixtureData, fixtureIndex));
  });
});

function fakeStorage(): StorageLike & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (k) => (map.has(k) ? map.get(k)! : null),
    setItem: (k, v) => { map.set(k, v); },
    removeItem: (k) => { map.delete(k); },
  };
}

describe('simulator settings persistence', () => {
  it('normalizes invalid/partial options, accepts every scenario kind and clamps metadata fields', () => {
    expect(normalizeSimOptions(null)).toEqual(DEFAULT_SIM_OPTIONS);
    expect(normalizeSimOptions({ level: 0, horizon: 100 })).toMatchObject({ level: 1, horizon: 20 });
    expect(normalizeSimOptions({ level: -50, horizon: -1 })).toMatchObject({ level: 1, horizon: 1 });
    expect(normalizeSimOptions({ scenario: 'nope', gearMode: 'wat' })).toMatchObject({ scenario: 'library', gearMode: 'benchmark' });
    expect(DEFAULT_SIM_OPTIONS).toMatchObject({
      horizon: 20, scenario: 'library', gearMode: 'benchmark',
      baseline: { personality: true, guildBonuses: false, mastery: false, knowledge: false },
    });
    expect(normalizeSimOptions({
      level: 500, horizon: 8, scenario: 'boss', gearMode: 'max',
      baseline: { guildBonuses: true, mastery: 1, knowledge: false, personality: true },
      dummy: { hp: 50000, defense: 0 },
    })).toEqual({
      level: 500, horizon: 8, scenario: 'boss', gearMode: 'max',
      baseline: { guildBonuses: true, mastery: true, knowledge: false, personality: true },
      dummy: { hp: 50000, defense: 0 },
      scenarioId: null, realmDepth: 1, enemyLevel: null, encounter: null,
      difficulty: 0, instability: 0, objective: 'clear', survivalTurns: 5,
    });
    for (const scenario of ['dummy', 'realm', 'boss', 'library', 'custom'] as const) {
      expect(normalizeSimOptions({ scenario }).scenario, scenario).toBe(scenario);
    }
    expect(normalizeSimOptions({ scenarioId: '  realm:test  ' }).scenarioId).toBe('realm:test');
    expect(normalizeSimOptions({ scenarioId: '   ' }).scenarioId).toBeNull();
    expect(normalizeSimOptions({ scenarioId: 42 }).scenarioId).toBeNull();
    expect(normalizeSimOptions({ realmDepth: 0 }).realmDepth).toBe(1);
    expect(normalizeSimOptions({ realmDepth: 12.6 }).realmDepth).toBe(13);
    expect(normalizeSimOptions({ realmDepth: 999999 }).realmDepth).toBe(99999);
    expect(normalizeSimOptions({ realmDepth: 'not-a-number' }).realmDepth).toBe(1);
    expect(normalizeSimOptions({ enemyLevel: null }).enemyLevel).toBeNull();
    expect(normalizeSimOptions({ enemyLevel: 0 }).enemyLevel).toBe(1);
    expect(normalizeSimOptions({ enemyLevel: 250.4 }).enemyLevel).toBe(250);
    expect(normalizeSimOptions({ enemyLevel: '150' }).enemyLevel).toBe(150);
    expect(normalizeSimOptions({ enemyLevel: 999999 }).enemyLevel).toBe(100000);
    expect(normalizeSimOptions({ enemyLevel: 'nope' }).enemyLevel).toBeNull();
    expect(normalizeSimOptions({ enemyLevel: '' }).enemyLevel).toBeNull();
  });

  it('sanitizes custom encounters: waves, enemies, traits, gems and overrides', () => {
    const encounter = normalizeSimEncounter({
      label: '  Test encounter  ',
      waves: [
        [
          {
            creatureId: ' creature:alpha ', fusionId: ' creature:beta ',
            traitIds: ['trait:a', 'trait:a', '', 5, 'trait:b', 'trait:c', 'trait:d', 'trait:e', 'trait:f', 'trait:g'],
            gems: [
              { spellId: 'spell:fireball', tier: 99, propertyIds: ['gemprop:a', 'gemprop:a', '', 'gemprop:b', 'gemprop:c', 'gemprop:d'] },
              { spellId: 'spell:inferno', tier: 0 },
              { spellId: '', tier: 5 },
              ...Array.from({ length: 10 }, (_, i) => ({ spellId: `spell:extra${i}`, tier: 5 })),
            ],
            level: 999999, statScale: 1000, isBoss: true, label: '  Alpha  ',
            proxyStats: { health: 10, attack: 20, intelligence: 30, defense: 40, speed: 50 }, proxyClass: ' Chaos ',
          },
          { creatureId: null, label: 'no creature' },
          { creatureId: '   ' },
          { creatureId: 42 },
          'not an object',
        ],
        [{ creatureId: 'creature:gamma', level: -5, statScale: -10 }],
        [],
      ],
    });
    expect(encounter).not.toBeNull();
    expect(encounter!.label).toBe('Test encounter');
    expect(encounter!.waves).toHaveLength(2);
    expect(encounter!.waves[0]).toHaveLength(1);
    const alpha = encounter!.waves[0]![0]!;
    expect(alpha).toMatchObject({
      creatureId: 'creature:alpha', fusionId: 'creature:beta', level: 100000, statScale: 100, isBoss: true,
      label: 'Alpha', proxyStats: { health: 10, attack: 20, intelligence: 30, defense: 40, speed: 50 }, proxyClass: 'Chaos',
    });
    expect(alpha.traitIds).toEqual(['trait:a', 'trait:b', 'trait:c', 'trait:d', 'trait:e', 'trait:f']);
    expect(alpha.gems).toHaveLength(6);
    expect(alpha.gems![0]).toEqual({ spellId: 'spell:fireball', tier: 15, propertyIds: ['gemprop:a', 'gemprop:b', 'gemprop:c'] });
    expect(alpha.gems![1]).toEqual({ spellId: 'spell:inferno', tier: 1 });
    expect(encounter!.waves[1]![0]).toMatchObject({
      creatureId: 'creature:gamma', fusionId: null, traitIds: [], gems: [], level: 1, statScale: 0.01, isBoss: false,
    });

    const viaOptions = normalizeSimOptions({
      ...DEFAULT_SIM_OPTIONS, scenario: 'custom', scenarioId: 'custom', enemyLevel: 200,
      encounter: { label: 'Boss rush', waves: [[{ creatureId: 'creature:a', gems: [{ spellId: 'spell:s', tier: 10 }] }]] },
    });
    expect(viaOptions.scenario).toBe('custom');
    expect(viaOptions.enemyLevel).toBe(200);
    expect(viaOptions.encounter).toEqual({
      label: 'Boss rush',
      waves: [[{
        creatureId: 'creature:a', fusionId: null, traitIds: [], gems: [{ spellId: 'spell:s', tier: 10 }],
        level: null, statScale: 1, isBoss: false,
      }]],
    });
  });

  it('caps waves/enemies, rejects unusable encounters and accepts wave objects', () => {
    const manyWaves = Array.from({ length: 15 }, (_, w) => Array.from({ length: 10 }, (_, e) => ({ creatureId: `creature:${w}-${e}` })));
    const capped = normalizeSimEncounter({ waves: manyWaves });
    expect(capped).not.toBeNull();
    expect(capped!.waves).toHaveLength(10);
    expect(capped!.waves.every((w) => w.length === 6)).toBe(true);
    for (const bad of [null, {}, { waves: [] }, { waves: [[{ creatureId: null }], []] }, { waves: 'nope' }]) {
      expect(normalizeSimEncounter(bad), JSON.stringify(bad)).toBeNull();
    }
    const imported = normalizeSimEncounter({ waves: [{ label: 'Wave 1', enemies: [{ creatureId: 'creature:a' }] }] });
    expect(imported?.waves).toHaveLength(1);
    expect(imported?.waves[0]![0]!.creatureId).toBe('creature:a');
  });

  it('saves/loads v3 options, migrates v1 and tolerates corrupt or missing storage', () => {
    const storage = fakeStorage();
    expect(loadSimOptions(storage)).toEqual(DEFAULT_SIM_OPTIONS);
    const next = normalizeSimOptions({
      ...DEFAULT_SIM_OPTIONS, level: 250, horizon: 7, scenario: 'library', scenarioId: 'realm:test',
      realmDepth: 120, enemyLevel: 300, baseline: { ...DEFAULT_SIM_OPTIONS.baseline, personality: true },
    });
    saveSimOptions(next, storage);
    expect(SIM_OPTIONS_KEY).toBe('atlas.sim.options.v3');
    expect(storage.map.has(SIM_OPTIONS_KEY)).toBe(true);
    expect(loadSimOptions(storage)).toEqual(next);

    const v1Storage = fakeStorage();
    const v1 = {
      level: 420, horizon: 9, scenario: 'realm', gearMode: 'max',
      baseline: { guildBonuses: true, mastery: false, knowledge: true, personality: false },
      dummy: { hp: 12345, defense: 678 },
    };
    v1Storage.map.set(LEGACY_SIM_OPTIONS_KEY, JSON.stringify(v1));
    expect(loadSimOptions(v1Storage)).toEqual({
      ...v1, scenarioId: null, realmDepth: 1, enemyLevel: null, encounter: null,
      difficulty: 0, instability: 0, objective: 'clear', survivalTurns: 5,
    });

    const broken = fakeStorage();
    broken.map.set(SIM_OPTIONS_KEY, '{broken');
    expect(loadSimOptions(broken)).toEqual(DEFAULT_SIM_OPTIONS);
    broken.map.set(LEGACY_SIM_OPTIONS_KEY, '{broken');
    expect(loadSimOptions(broken)).toEqual(DEFAULT_SIM_OPTIONS);
    expect(loadSimOptions(null)).toEqual(DEFAULT_SIM_OPTIONS);
    saveSimOptions(DEFAULT_SIM_OPTIONS, null);
  });

  it('prefers valid v2 over v1, falls back when v2 is corrupt and ignores v4.1 default-shaped v2 payloads', () => {
    const storage = fakeStorage();
    storage.map.set(LEGACY_SIM_OPTIONS_KEY, JSON.stringify({ level: 111, scenario: 'boss' }));
    storage.map.set(SIM_OPTIONS_KEY, JSON.stringify({ level: 222, scenario: 'library', scenarioId: 'gate:test' }));
    expect(loadSimOptions(storage)).toMatchObject({
      level: 222, scenario: 'library', scenarioId: 'gate:test', realmDepth: 1, enemyLevel: null, encounter: null,
    });
    storage.map.set(SIM_OPTIONS_KEY, '{broken');
    expect(loadSimOptions(storage)).toMatchObject({ level: 111, scenario: 'boss', scenarioId: null, realmDepth: 1 });

    const legacyV2 = fakeStorage();
    legacyV2.map.set(LEGACY_SIM_OPTIONS_V2_KEY, JSON.stringify({
      level: 100, horizon: 5, scenario: 'dummy', gearMode: 'benchmark',
      baseline: { guildBonuses: false, mastery: false, knowledge: false, personality: false },
      dummy: { hp: null, defense: null }, scenarioId: null, realmDepth: 1, enemyLevel: null,
      encounter: null, difficulty: 0, instability: 0, objective: 'clear', survivalTurns: 5,
    }));
    expect(loadSimOptions(legacyV2)).toEqual(DEFAULT_SIM_OPTIONS);
    legacyV2.map.set(LEGACY_SIM_OPTIONS_V2_KEY, JSON.stringify({ level: 250, horizon: 8, scenario: 'custom', gearMode: 'max' }));
    expect(loadSimOptions(legacyV2)).toMatchObject({ level: 250, horizon: 8, scenario: 'custom', gearMode: 'max' });
  });
});

const builds = seedBuilds() as Array<Build & { id: string }>;
const endgameBuild = builds.find((b) => b.id === 'demo_hk_end')!;
const midBuild = builds.find((b) => b.id === 'demo_hk_mid')!;

function baseOpts(overrides: Partial<SimOptions> = {}): SimOptions {
  return normalizeSimOptions({ ...DEFAULT_SIM_OPTIONS, level: 100, horizon: 3, ...overrides });
}
function partyWith(names: string[]): Build {
  const b = createEmptyBuild(data.meta.snapshot, 'defaults test');
  b.party = b.party.map((slot, i) => ({
    ...slot, creatureId: i < names.length ? data.creatures.find((c) => c.name === names[i])?.id ?? null : null,
  }));
  return b;
}

describe('v4.2 party-aware real defaults', () => {
  it('derives Realm Depth from the party acquisition floor and picks a real data-backed scenario', () => {
    const deep = data.creatures
      .filter((c) => c.baseStats && typeof c.realmDepth === 'number')
      .sort((a, b) => (b.realmDepth ?? 0) - (a.realmDepth ?? 0) || a.name.localeCompare(b.name))[0]!;
    const build = partyWith([deep.name]);
    const expectedDepth = creatureUnlockRd(deep);
    expect(partyMaxAcquisitionDepth(build, data)).toBe(expectedDepth);
    const resolved = resolveDefaultSimOptions({ ...DEFAULT_SIM_OPTIONS, realmDepth: 1, scenario: 'library', scenarioId: null }, build, data);
    expect(resolved.realmDepth).toBeGreaterThanOrEqual(expectedDepth);
    expect(resolved.scenario).toBe('library');
    expect(resolved.scenarioId).toBeTruthy();
    const scenario = resolveSimScenario(resolved, data, index);
    expect(scenario).toMatchObject({ kind: 'library', objective: 'clear', statsPolicy: 'data-backed', category: 'realm' });
    expect(scenario.scenarioDef?.id).toBe(resolved.scenarioId);
    expect(scenario.waves.length).toBeGreaterThan(0);

    const explicitId = data.scenarios.scenarios.find((s) => s.category === 'realm' && s.statsPolicy === 'data-backed')!.id;
    const explicit = resolveSimScenario(
      resolveDefaultSimOptions({ ...DEFAULT_SIM_OPTIONS, scenario: 'library', scenarioId: explicitId, realmDepth: 1 }, partyWith([]), data),
      data, index,
    );
    expect(explicit.id).toBe(explicitId);
    const fresh = defaultSimOptionsForParty(build, data);
    expect(fresh).toMatchObject({ scenario: 'library', horizon: 20, baseline: expect.objectContaining({ personality: true }) });
    expect(fresh.scenarioId).toBeTruthy();
  });

  it('offers a real boss check and a default optimizer config with all move groups off', () => {
    const build = partyWith(['Aegis Angel']);
    const boss = defaultBossScenarioForParty(build, data);
    expect(boss.scenarioId).toBeTruthy();
    const bossDef = data.scenarios.scenarios.find((s) => s.id === boss.scenarioId)!;
    expect(bossDef.statsPolicy).not.toBe('profile-only');
    expect(['nether', 'gate', 'falsegod']).toContain(bossDef.category);
    const cfg = defaultOptimizeConfig(DEFAULT_SIM_OPTIONS, build, data);
    expect(cfg).toMatchObject({
      specMode: 'lock', gearPolicy: 'free', fusionPolicy: 'prefer', preset: 'balanced',
      goals: expect.objectContaining({ worstSurvival: 0 }),
      sim: expect.objectContaining({ scenario: 'library', horizon: 20 }),
    });
    expect(Object.values(cfg.moves).every((v) => v === false)).toBe(true);
    expect(cfg.sim.scenarioId).toBeTruthy();
  });

  it('supports multi-select pools with class/family/origin filters encoded backwards-compatibly', () => {
    const build = partyWith([]);
    const encoded = encodeCandidatePoolMode({ modes: ['theme:dodge', 'family:Dragon'], classes: ['Life'], families: [], origins: [] });
    expect(encoded.startsWith('multi:')).toBe(true);
    const parsed = parseCandidatePoolMode(encoded);
    expect(parsed.modes).toEqual(['theme:dodge', 'family:Dragon']);
    expect(parsed.classes).toEqual(['Life']);
    const res = resolveCandidatePool({ data, index, build, mode: encoded, hardMaxRd: null });
    expect(res.creatures.length).toBeGreaterThan(0);
    expect(res.creatures.every((c) => c.klass === 'Life')).toBe(true);
    expect(res.poolLabel).toContain('+');
    const all = resolveCandidatePool({ data, index, build, mode: 'all', hardMaxRd: null });
    expect(res.creatures.length).toBeLessThan(all.creatures.length);
    expect(encodeCandidatePoolMode({ modes: ['theme:poison'], classes: [], families: [], origins: [] })).toBe('theme:poison');
  });
});

describe('difficulty 0-10 and Realm Instability 0-5', () => {
  it('normalizes difficulty 0-10 and exposes the real Gate table', () => {
    expect(normalizeDifficultySetting(null)).toBe(DIFFICULTY_DEFAULT);
    expect(normalizeDifficultySetting(-3)).toBe(0);
    expect(normalizeDifficultySetting(99)).toBe(10);
    expect(normalizeDifficultySetting('7')).toBe(7);
    expect(normalizeDifficultySetting('nope')).toBe(0);
    expect(difficultyOptions().map((o) => o.value)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(GATE_DIFFICULTY_TIERS.map((t) => t.enemyLevel)).toEqual([100, 150, 200, 250, 300, 400, 500, 700, 1000, 1500]);
    expect(GATE_DIFFICULTY_TIERS.every((t) => t.allyLevel === 100 && t.indirectDamageReductionPct === 65)).toBe(true);
    expect(describeDifficultySetting(0)).toBe('None');
    expect(describeDifficultySetting(7)).toContain('Enemy Lv 500');
  });

  it('0=None keeps the Gate tier and 1..10 overrides tier, enemy level, ally and 65% DR metadata', () => {
    const base = resolveSimScenario(opts({ scenario: 'library', scenarioId: 'gate:4080:d5', difficulty: 0 }), data, index);
    expect(base).toMatchObject({ allyLevel: 100, enemyLevel: 300, gateDifficulty: 5 });
    expect(base.difficultyApplication).toMatchObject({
      setting: 0, status: 'gate', applicable: true, applies: false, tier: 5, source: 'scenario', enemyLevel: 300, allyLevel: 100,
    });
    const overridden = resolveSimScenario(opts({ scenario: 'library', scenarioId: 'gate:4080:d1', difficulty: 7 }), data, index);
    expect(overridden).toMatchObject({ category: 'gate', allyLevel: 100, enemyLevel: 500, gateDifficulty: 7 });
    expect(overridden.difficultyApplication).toMatchObject({
      setting: 7, status: 'gate', applicable: true, applies: true, tier: 7, isOverride: true, source: 'override',
      allyLevel: 100, enemyLevel: 500, indirectDamageReductionPct: 65,
    });
    expect(overridden.warnings.join(' ')).toContain('Difficulty override D7');
    const d10 = resolveSimScenario(opts({ scenario: 'library', scenarioId: 'gate:alexandria:d10', difficulty: 10 }), data, index);
    expect(d10).toMatchObject({ enemyLevel: 1500, gateDifficulty: 10 });
  });

  it('non-Gate scenarios report not-applicable and override/settings helpers work', () => {
    for (const scenarioId of ['realm:pack:amalgam-gardens:rd64', 'nether:proxy:kiichi:t1', 'falsegod:proxy:saint-althea', 'master:efreet']) {
      const off = resolveSimScenario(opts({ scenario: 'library', scenarioId, difficulty: 0, level: 120 }), data, index);
      const on = resolveSimScenario(opts({ scenario: 'library', scenarioId, difficulty: 9, level: 120 }), data, index);
      expect(on.enemyLevel, scenarioId).toBe(off.enemyLevel);
      expect(on.allyLevel, scenarioId).toBe(off.allyLevel);
      expect(on.waves, scenarioId).toEqual(off.waves);
      expect(on.difficultyApplication, scenarioId).toMatchObject({
        setting: 9, status: 'not-applicable', applicable: false, applies: false, tier: null,
      });
      expect(on.warnings.join(' ')).toContain('Gate of the Gods D1-D10 only');
      expect(describeScenario(on).badges).toContain('Difficulty N/A · Gate only');
    }
    const custom = resolveSimScenario(opts({
      scenario: 'custom', difficulty: 5, encounter: { waves: [[{ creatureId: 'creature:asura-bonebreaker' }]] },
    }), data, index);
    expect(custom.difficultyApplication?.status).toBe('not-applicable');
    expect(custom.warnings.join(' ')).toContain('Gate of the Gods D1-D10 only');

    expect(resolveDifficultyApplication({ setting: 4 }).status).toBe('not-applicable');
    expect(resolveDifficultyApplication({ setting: 4, category: 'realm' }).status).toBe('not-applicable');
    expect(resolveDifficultyApplication({ setting: 0, category: 'realm' }).status).toBe('none');
    const fromSettings = resolveDifficultyOverride({ settingsDefault: 3, runOverride: null, category: 'gate', scenarioId: 'gate:4080:d1', scenarioDifficulty: 1 });
    expect(fromSettings).toMatchObject({ value: 3, source: 'settings' });
    expect(fromSettings.application).toMatchObject({ tier: 3, enemyLevel: 200 });
    const fromRun = resolveDifficultyOverride({ settingsDefault: 3, runOverride: 0, category: 'gate', scenarioId: 'gate:4080:d1', scenarioDifficulty: 1 });
    expect(fromRun).toMatchObject({ value: 0, source: 'run' });
    expect(fromRun.application?.tier).toBe(1);
    const base = opts();
    const next = applyDifficultyOverride(base, 8);
    expect(next.difficulty).toBe(8);
    expect(base.difficulty).toBe(0);
    expect(withSimOverrides(base, { difficulty: 5, instability: 2, objective: 'no-loss', survivalTurns: 9 }))
      .toMatchObject({ difficulty: 5, instability: 2, objective: 'no-loss', survivalTurns: 9 });
    const clamped = normalizeSimOptions({ ...DEFAULT_SIM_OPTIONS, difficulty: 99, instability: -2, objective: 'survival', survivalTurns: 99 });
    expect(clamped).toMatchObject({ difficulty: 10, instability: 0, objective: 'survival', survivalTurns: 20 });
    expect(normalizeSimOptions({ objective: 'weird' }).objective).toBe('clear');
  });

  it('normalizes Instability 0-5 and exposes partially_modeled metadata honestly', () => {
    expect(normalizeInstabilityLevel(-5)).toBe(0);
    expect(normalizeInstabilityLevel(9)).toBe(5);
    expect(normalizeInstabilityLevel('3')).toBe(3);
    const meta = resolveInstabilityMetadata(3);
    expect(meta).toMatchObject({
      status: 'partially_modeled', level: 3, scale: { min: 0, max: 5, off: 0 }, statusLabel: INSTABILITY_NOT_MODELED_LABEL,
      appliesToSimulation: true, fusionChancePct: 45, extraRealmProperties: 6, rewardEffectsModeled: false,
      researchFile: 'pipeline/instability_research.json',
    });
    expect(meta.modifiers.map((m) => m.id)).toEqual(['enemy-fusion-chance', 'realm-properties']);
    expect(meta.documentedEffects.map((e) => e.id)).toEqual(expect.arrayContaining([
      'cross-realm-spawns', 'more-stronger-realm-properties', 'enemy-fusion-chance', 'greater-rewards', 'gate-key-fragments',
    ]));
    const fusion = meta.documentedEffects.find((e) => e.id === 'enemy-fusion-chance')!;
    expect(fusion).toMatchObject({ modeled: true, modeling: 'modeled-approximation' });
    expect(meta.documentedEffects.filter((e) => e.id !== 'enemy-fusion-chance').every((e) => e.modeled === false)).toBe(true);
    expect(meta.documentedEffects.every((e) => e.magnitudeDocumented === false)).toBe(true);
    expect(meta.sources.some((s) => s.text.includes('set from 1 to 5'))).toBe(true);
    expect(meta.neverSubstitute.toLowerCase()).toContain('nemesis');
    expect(meta.neverSubstitute.toLowerCase()).toContain('never');
    expect(instabilityOptions().every((o) => o.status === 'partially_modeled')).toBe(true);
    expect(describeInstability(0)).toBe('Instability 0 (Off)');
    expect(describeInstability(4)).toContain('enemy fusion ~60% (modeled approx)');
    expect(instabilityStatusSummary(2)).toMatchObject({ status: 'partially_modeled', level: 2, appliesToSimulation: true });
    expect(instabilityStatusSummary(2).modifiers).toHaveLength(2);
    expect(resolveInstabilityMetadata(0)).toMatchObject({ appliesToSimulation: false, modifiers: [] });
  });

  it('adds no flat stat/level multiplier and applies deterministic fusion only to eligible non-boss enemies', () => {
    const gateOff = resolveSimScenario(opts({ scenario: 'library', scenarioId: 'gate:4080:d5', instability: 0 }), data, index);
    const gateOn = resolveSimScenario(opts({ scenario: 'library', scenarioId: 'gate:4080:d5', instability: 3 }), data, index);
    expect(gateOn.enemyLevel).toBe(gateOff.enemyLevel);
    expect(gateOn.allyLevel).toBe(gateOff.allyLevel);
    expect(gateOn.waves).toEqual(gateOff.waves);
    expect(gateOff.instability).toMatchObject({ status: 'partially_modeled', level: 0 });
    expect(gateOn.instability).toMatchObject({ level: 3 });
    expect(gateOn.instability?.modifiers).toHaveLength(2);
    expect(gateOn.unmodeled.length).toBeGreaterThan(gateOff.unmodeled.length);
    expect(gateOn.unmodeled.join(' ')).toContain('Realm Properties');
    expect(gateOn.warnings.join(' ')).toContain('Realm Instability 3 is partially modeled');
    expect(gateOn.warnings.join(' ')).toContain('no flat enemy stat/level multiplier');
    expect(gateOff.warnings.join(' ')).not.toContain('Realm Instability');
    expect(describeScenario(gateOn).badges.some((b) => b.startsWith('Instability 3 · fusion ~45%'))).toBe(true);
    const blob = JSON.stringify(gateOn.instability);
    expect(blob).not.toContain('Agile');
    expect(blob).not.toContain('realmprop_');

    const customOpts = (instability: number) => opts({
      scenario: 'custom', instability, level: 100,
      encounter: {
        waves: [[
          { creatureId: 'creature:asura-bonebreaker' }, { creatureId: 'creature:ace-luckmantria' },
          { creatureId: 'creature:club-luckmantria' }, { creatureId: 'creature:diamond-luckmantria' },
        ]],
      },
    });
    const off = resolveSimScenario(customOpts(0), data, index);
    const on = resolveSimScenario(customOpts(5), data, index);
    const onAgain = resolveSimScenario(customOpts(5), data, index);
    expect(on.waves).toEqual(onAgain.waves);
    expect(off.instabilityFusedCount).toBe(0);
    expect(on.instabilityFusionChancePct).toBe(75);
    expect(on.instabilityFusedCount).toBeGreaterThan(0);
    expect(on.waves[0]!.filter((e) => !!e.fusionId).length).toBe(on.instabilityFusedCount);
    const boss = resolveSimScenario(opts({
      scenario: 'custom', instability: 5,
      encounter: { waves: [[
        { creatureId: 'creature:asura-bonebreaker', isBoss: true }, { creatureId: 'creature:ace-luckmantria' },
      ]] },
    }), data, index);
    expect(boss.waves[0]![0]!.fusionId ?? null).toBeNull();
  });
});

describe('build context, benchmark ladder and scenario coverage', () => {
  it('normalizes explicit context fields and derives party mix from real creatures/fusions', () => {
    const mix = deriveBuildPartyMix(midBuild, index, data);
    expect(Object.keys(mix.classes).length).toBeGreaterThan(0);
    expect(Object.keys(mix.families).length).toBeGreaterThan(0);
    const ctx = resolveBuildContext({
      context: { allyLevel: 180, targetRd: 150, goal: 'farming', partyMix: mix },
      build: midBuild, index, data, baseOptions: baseOpts({ level: 100 }),
    });
    expect(ctx).toMatchObject({ allyLevel: 180, targetRd: 150, goal: 'farming', inferred: false });
    expect(ctx.explicit).toMatchObject({ allyLevel: true, targetRd: true, goal: true, partyMix: true });
    expect(ctx.partyMix.classes).toEqual(mix.classes);
  });

  it('infers RD 415 for endgame seed builds and RD 64 for midgame builds instead of defaulting to 64', () => {
    expect(inferBuildReadiness(endgameBuild, data).inferredTargetRd).toBe(415);
    const ctx = resolveBuildContext({ build: endgameBuild, index, data, baseOptions: baseOpts() });
    expect(ctx).toMatchObject({ targetRd: 415, inferred: true });
    expect(ctx.notes.join(' ')).toContain('inferred RD 415');
    const picked = pickContextScenarios({ data, index, build: endgameBuild, baseOptions: baseOpts(), limit: 4 })!;
    expect(picked).not.toBeNull();
    expect(picked.primary.def.realmDepth).toBe(415);
    expect(picked.primary.def.id).not.toContain('rd64');
    expect(picked.primary.def.statsPolicy).toBe('data-backed');
    expect(picked.primary.info.targetRdInfluenced).toBe(true);
    expect(picked.primary.why.join(' ')).toContain('Target RD 415');
    expect(picked.primary.change.length).toBeGreaterThan(0);
    expect(picked.alternatives.length).toBeGreaterThan(0);
    expect(picked.notes.join(' ')).toContain('Target RD 415 influenced');

    expect(inferBuildReadiness(midBuild, data).inferredTargetRd).toBe(64);
    const midPick = pickContextScenarios({ data, index, build: midBuild, baseOptions: baseOpts() })!;
    expect(midPick.primary.def).toMatchObject({ realmDepth: 64, statsPolicy: 'data-backed' });
  });

  it('Target RD 150 chooses a labeled proxy depth pack with fit, Why, Change and re-pick info', () => {
    const picked = pickContextScenarios({
      data, index,
      context: { allyLevel: 100, targetRd: 150, goal: 'farming', partyMix: deriveBuildPartyMix(midBuild, index, data) },
      baseOptions: baseOpts({ level: 100 }), limit: 4,
    })!;
    expect(picked).not.toBeNull();
    const primary = picked.primary;
    expect(primary.def).toMatchObject({
      realmDepth: 150, statsPolicy: 'proxy', proxy: true, proxyKind: 'realm-rd-band-pack',
    });
    expect(primary.def.id).toMatch(/^realm:proxy:/);
    expect(primary.score).toBeGreaterThan(0);
    expect(primary.fit.total).toBe(primary.score);
    expect(primary.fit.depth).toBeGreaterThan(0.9);
    expect(primary.fit.readiness).toBeLessThan(0.5);
    expect(primary.why.join(' ')).toContain('Fit');
    expect(primary.why.join(' ')).toContain('proxy depth pack');
    expect(primary.change.join(' ')).toMatch(/Proxy coverage pick|Strong vs|Enemy classes/);
    expect(primary.alternatives.length).toBeGreaterThanOrEqual(1);
    expect(primary.alternatives[0]!.scenarioId).not.toBe(primary.def.id);
    expect(primary.options).toMatchObject({ scenario: 'library', scenarioId: primary.def.id });
    expect(primary.resolved).toMatchObject({ kind: 'library', enemyLevel: 100, category: 'realm' });
    expect(primary.info).toMatchObject({ targetRdInfluenced: true, change: primary.change, alternatives: primary.alternatives });
    expect(primary.resolved?.warnings.join(' ')).toContain('labeled proxy depth pack');
  });

  it('Target RD influences choice across depths and Goal Gate/Boss picks requested tiers', () => {
    const pickAt = (rd: number) => pickContextScenarios({
      data, index, context: { targetRd: rd, goal: 'farming' }, baseOptions: baseOpts(),
    })!.primary;
    const p64 = pickAt(64);
    const p120 = pickAt(120);
    const p200 = pickAt(200);
    const p415 = pickAt(415);
    expect(p64.def).toMatchObject({ realmDepth: 64, statsPolicy: 'data-backed' });
    expect(p120.def.id).toMatch(/^realm:proxy:/);
    expect(Math.abs((p120.def.realmDepth ?? 0) - 120)).toBeLessThanOrEqual(20);
    expect(p200.def).toMatchObject({ realmDepth: 200, statsPolicy: 'proxy' });
    expect(p415.def).toMatchObject({ realmDepth: 415, statsPolicy: 'data-backed' });
    expect(new Set([p64.def.id, p120.def.id, p200.def.id, p415.def.id]).size).toBe(4);

    const gatePick = pickContextScenarios({
      data, index, context: { targetRd: 415, goal: 'gate', allyLevel: 100 }, baseOptions: baseOpts({ difficulty: 4 }), gateDifficulty: 4,
    })!;
    expect(gatePick.primary.def).toMatchObject({ category: 'gate', difficulty: 4 });
    expect(gatePick.primary.def.id).toMatch(/^gate:.+:d4$/);
    expect(gatePick.primary.resolved).toMatchObject({ allyLevel: 100, enemyLevel: 250, gateDifficulty: 4 });
    expect(gatePick.primary.why.join(' ')).toContain('Gate proxy template');
    expect(gatePick.primary.change.join(' ')).toContain('Set Difficulty 1-10');

    const bossPick = pickContextScenarios({
      data, index, context: { targetRd: 150, goal: 'boss' }, baseOptions: baseOpts(),
    })!;
    expect(bossPick.primary.def).toMatchObject({ proxy: true, statsPolicy: 'proxy' });
    expect(['nether', 'falsegod']).toContain(bossPick.primary.def.category);
    expect(bossPick.primary.def.id).toMatch(/(nether|falsegod):proxy:/);
    expect(bossPick.primary.why.join(' ')).toMatch(/proxy Nether Boss|proxy False God/);
    expect(bossPick.primary.change.join(' ')).toContain('profile-only reference');
  });

  it('feeds party affinity into fit scoring, Change advice and stays pure/deterministic', () => {
    const base = resolveBuildContext({ context: { targetRd: 150, goal: 'farming' }, baseOptions: baseOpts() });
    const ctx = { ...base, partyMix: { classes: { Sorcery: 6 }, families: { Efreet: 6 }, races: { Efreet: 6 } } };
    const sorceryHeavyDef = data.scenarios.scenarios.find((d) => d.id.startsWith('realm:proxy:'))!;
    const fit = buildScenarioFit({ def: sorceryHeavyDef, context: ctx, data, index, baseOptions: baseOpts() });
    expect(fit.fit.affinity).toBeGreaterThanOrEqual(0);
    expect(fit.fit.affinity).toBeLessThanOrEqual(1);
    expect(fit.why.join(' ')).toContain('Party mix');
    const changeHints = scenarioMatchChangeHint(fit, {
      evaluation: {
        mode: 'no-loss', label: 'No-loss', passed: false, status: 'fail', reasons: [], checks: [],
        summary: '', survivalTurns: null, cleared: true, clearTurns: 1, deaths: 2,
        teamHpRemainingPct: 40, enemyHpRemainingPct: 0, waves: 1, wavesCleared: 1,
      },
    });
    expect(changeHints.join(' ')).toContain('No-loss failed with 2 deaths');

    const a = pickContextScenarios({ data, index, context: { targetRd: 150, goal: 'farming' }, baseOptions: baseOpts() });
    const b = pickContextScenarios({ data, index, context: { targetRd: 150, goal: 'farming' }, baseOptions: baseOpts() });
    expect(a).toEqual(b);
    const empty = { ...data, scenarios: { ...data.scenarios, scenarios: [] } };
    expect(pickContextScenarios({ data: empty, index, context: { targetRd: 150 } })).toBeNull();
  });

  it('keeps endgame seed-build suggestions near RD 415 while midgame stays RD 64', () => {
    const suggestions = builds.map((build) => {
      const signal = extractCompareBuildSignal(myBuildEntry(build), data, index);
      const suggestion = suggestCompareScenarios({ signals: [signal], baseOptions: baseOpts(), data, index });
      return { id: build.id, signal, library: suggestion.picks.find((p) => p.spec.kind === 'library') };
    });
    const endgame = suggestions.filter((s) => s.id !== 'demo_hk_mid');
    expect(endgame).toHaveLength(3);
    for (const s of endgame) {
      expect(s.signal.buildContext?.inferred, s.id).toBe(true);
      expect(s.signal.testedRd, s.id).toBe(415);
      expect(pickKeyOf(s.library!.spec), s.id).not.toContain('rd64');
      expect(s.library!.reasons.join(' '), s.id).toMatch(/RD 415/);
    }
    expect(suggestions.length).toBe(4);
  });

  it('builds the 3-check benchmark ladder with anchors at 240/415 and explicit target packs', () => {
    expect(nearestAnchorDepth(64)).toBe(240);
    expect(nearestAnchorDepth(240)).toBe(240);
    expect(nearestAnchorDepth(241)).toBe(415);
    expect(nearestAnchorDepth(415)).toBe(415);
    expect(nearestAnchorDepth(null)).toBe(240);

    const ladder = buildBenchmarkLadder({ data, index, targetRd: 150, targetLevel: 100, baseOptions: baseOpts() });
    expect(ladder).toMatchObject({ targetRd: 150, anchorDepth: 240 });
    expect(ladder.checks.map((c) => c.id)).toEqual(['target', 'boss', 'anchor']);
    expect(ladder.checks.every((c) => c.available && c.scenarioId && c.resolved?.kind === 'library')).toBe(true);
    const [target, boss, anchor] = ladder.checks;
    expect(target!.scenarioId).toMatch(/^realm:proxy:.+:rd150$/);
    expect(target!.def?.statsPolicy).toBe('proxy');
    expect(target!.options?.scenarioId).toBe(target!.scenarioId);
    expect(boss!.scenarioId).toMatch(/^nether:proxy:.+:t[123]$/);
    expect(boss!.def?.proxy).toBe(true);
    expect(Math.abs((boss!.realmDepth ?? 0) - 150)).toBeLessThanOrEqual(5);
    expect(anchor!.scenarioId).toMatch(/^realm:pack:.+:rd240$/);
    expect(anchor!.realmDepth).toBe(240);
    expect(anchor!.def?.statsPolicy).toBe('data-backed');
    expect(benchmarkLadderScenarioIds(ladder)).toHaveLength(3);
    expect(new Set(benchmarkLadderScenarioIds(ladder)).size).toBe(3);

    const endgameLadder = buildBenchmarkLadder({ data, index, targetRd: 415, baseOptions: baseOpts() });
    expect(endgameLadder.anchorDepth).toBe(415);
    expect(endgameLadder.checks[0]!.realmDepth).toBe(415);
    expect(endgameLadder.checks[0]!.def?.statsPolicy).toBe('data-backed');
    expect(endgameLadder.checks[2]).toMatchObject({ realmDepth: 415 });
    expect(endgameLadder.checks[2]!.scenarioId).toMatch(/^realm:pack:.+:rd415$/);
    const explicit = buildBenchmarkLadder({
      data, index, targetRd: 415, targetPackId: 'realm:pack:forgotten-lab:rd240', baseOptions: baseOpts(),
    });
    expect(explicit.checks[0]!.scenarioId).toBe('realm:pack:forgotten-lab:rd240');
  });

  it('reports catalog counts consistently and preserves profile-only entries', () => {
    const cov = getScenarioCoverage(data);
    const defs = data.scenarios.scenarios;
    const expectedProfileOnly = defs.filter((s) => s.statsPolicy === 'profile-only').length;
    expect(defs.length).toBeGreaterThan(0);
    expect(cov.total).toBe(defs.length);
    expect(cov.profileOnly).toBe(expectedProfileOnly);
    expect(cov.simulatable).toBe(defs.length - expectedProfileOnly);
    expect(cov.dataBacked + cov.proxy + cov.profileOnly).toBe(cov.total);
    expect(cov.proxyTemplates).toBeGreaterThan(0);
    expect(cov.proxyTemplates).toBeLessThanOrEqual(cov.proxy);
    expect(cov.profileOnlyEntries).toHaveLength(cov.profileOnly);
    for (const category of ['realm', 'nether', 'falsegod', 'gate', 'story', 'master'] as const) {
      const inCategory = defs.filter((s) => s.category === category);
      expect(cov.byCategory[category].total, category).toBe(inCategory.length);
      expect(cov.byCategory[category].simulatable, category).toBe(inCategory.filter((s) => s.statsPolicy !== 'profile-only').length);
    }
    expect(Object.values(cov.byCategory).reduce((sum, c) => sum + c.total, 0)).toBe(cov.total);
    expect(cov.byCategory.realm.dataBacked).toBeGreaterThan(0);
    expect(cov.byCategory.gate.proxy).toBe(cov.byCategory.gate.total);
    expect(cov.byCategory.master.dataBacked).toBe(cov.byCategory.master.total);
    expect(cov.byCategory.story.profileOnly).toBe(cov.byCategory.story.total);
  });

  it('aligns meta readiness with scenario definitions and keeps proxy/profile gaps honest', () => {
    const defs = data.scenarios.scenarios;
    const metaScenarios = (data.meta.coverage as unknown as {
      scenarios: { total: number; readiness: { dataBacked: number; proxy: number; profileOnly: number } };
    }).scenarios;
    const countPolicy = (policy: string) => defs.filter((d) => d.statsPolicy === policy).length;
    expect(metaScenarios.total).toBe(defs.length);
    expect(metaScenarios.readiness.dataBacked).toBe(countPolicy('data-backed'));
    expect(metaScenarios.readiness.proxy).toBe(countPolicy('proxy'));
    expect(metaScenarios.readiness.profileOnly).toBe(countPolicy('profile-only'));
    const cov = getScenarioCoverage(data);
    expect(cov.proxy).toBe(metaScenarios.readiness.proxy);
    expect(cov.profileOnly).toBe(metaScenarios.readiness.profileOnly);
    expect(cov.proxyTemplates).toBe(cov.proxy);
    for (const def of defs) {
      if (def.statsPolicy === 'profile-only') {
        expect(def.waves, def.id).toEqual([]);
        expect(isSimulatableScenario(def), def.id).toBe(false);
      } else {
        expect(def.waves.length, def.id).toBeGreaterThan(0);
        expect(isSimulatableScenario(def), def.id).toBe(true);
      }
    }
    const gateDefs = defs.filter((d) => d.category === 'gate');
    expect(gateDefs.length).toBeGreaterThan(0);
    expect(gateDefs.every((d) => d.statsPolicy === 'proxy')).toBe(true);
    expect(cov.byCategory.gate.proxyTemplates).toBe(gateDefs.length);
    expect(cov.byCategory.gate.proxy).toBe(gateDefs.length);
    // Gate templates are labeled proxy even without the explicit proxy flag (statsPolicy carries it).
    expect(gateDefs.every((d) => d.proxy === true || d.statsPolicy === 'proxy')).toBe(true);

    const profileOnly = defs.find((d) => d.statsPolicy === 'profile-only')!;
    const profileResolved = resolveSimScenario({ ...DEFAULT_SIM_OPTIONS, scenario: 'library', scenarioId: profileOnly.id }, data, index);
    expect(profileResolved).toMatchObject({ kind: 'fallback-dummy', profileOnly: true, statsPolicy: 'profile-only' });
    expect(profileResolved.warnings.join(' ')).toMatch(/profile-only/i);

    const gateResolved = resolveSimScenario({ ...DEFAULT_SIM_OPTIONS, scenario: 'library', scenarioId: gateDefs[0]!.id }, data, index);
    expect(gateResolved).toMatchObject({ kind: 'library', statsPolicy: 'proxy' });
    expect(gateResolved.profileOnly).toBeFalsy();
    expect(gateResolved.warnings.join(' ')).toMatch(/approximations/i);
    expect(gateResolved.unmodeled.length).toBeGreaterThan(0);

    const netherProxy = defs.find((d) => d.category === 'nether' && d.proxy === true)!;
    const netherResolved = resolveSimScenario({ ...DEFAULT_SIM_OPTIONS, scenario: 'library', scenarioId: netherProxy.id }, data, index);
    expect(netherResolved.proxy).toBe(true);
    expect(netherResolved.warnings.join(' ')).toMatch(/proxy Nether Boss template/i);
  });

  it('fills mid-game proxy bands and exposes depth bands and boss coverage', () => {
    const bands = getScenarioDepthBands(data);
    const band = bands.find((b) => b.id === 'rd-100-239')!;
    const midRealmProxyQuery = queryScenarios(data, { band: 'rd-100-239', category: 'realm', proxy: true });
    expect(midRealmProxyQuery.length).toBeGreaterThan(0);
    expect(band.realmProxyPackCount).toBe(midRealmProxyQuery.length);
    expect(band.realmPackCount).toBe(0);
    expect(band.proxy).toBeGreaterThanOrEqual(band.realmProxyPackCount);
    const lateRealmPackQuery = queryScenarios(data, { band: 'rd-240-414', category: 'realm', proxy: false });
    expect(bands.find((b) => b.id === 'rd-240-414')!.realmPackCount).toBe(lateRealmPackQuery.length);
    expect(lateRealmPackQuery.length).toBeGreaterThan(0);
    expect(bands.find((b) => b.id === 'rd-415-plus')!.byCategory.nether).toBeGreaterThan(0);

    const cov = getScenarioCoverage(data);
    const bosses = getBossCoverage(data);
    const gateScenarios = data.scenarios.scenarios.filter((s) => s.category === 'gate');
    expect(bosses.gateGods.total).toBe(bosses.gateGods.byGod.length);
    expect(bosses.gateGods.enabled).toBe(bosses.gateGods.byGod.length);
    expect(bosses.gateGods.scenarios).toBe(gateScenarios.length);
    expect(bosses.gateGods.simulatable).toBe(gateScenarios.length);
    expect(bosses.netherBosses.simulatableBosses).toBe(bosses.netherBosses.totalBosses);
    expect(bosses.netherBosses.proxyEntries).toBe(bosses.netherBosses.profileEntries);
    expect(bosses.falseGods.simulatable).toBe(bosses.falseGods.total);
    expect(bosses.storyBosses.simulatable).toBe(0);
    expect(bosses.masters.total).toBe(cov.byCategory.master.total);
    expect(bosses.masters.simulatable).toBe(cov.byCategory.master.total);
    expect(queryScenarios(data, { category: 'nether', proxy: true })).toHaveLength(bosses.netherBosses.proxyEntries);
    expect(queryScenarios(data, { category: 'falsegod', profileOnly: true })).toHaveLength(bosses.falseGods.profileEntries);
    expect(queryScenarios(data, { category: 'nether', simulatableOnly: true })).toHaveLength(bosses.netherBosses.proxyEntries);
  });

  it('builds chart-ready aggregates from real data', () => {
    const charts = getScenarioChartData(data);
    const defs = data.scenarios.scenarios;
    const cov = getScenarioCoverage(data);
    expect(charts.catalog.total).toBe(defs.length);
    const realmTotal = defs.filter((s) => s.category === 'realm').length;
    expect(charts.catalog.categoryCounts.find((c) => c.category === 'realm')).toMatchObject({
      count: realmTotal,
      simulatable: realmTotal - defs.filter((s) => s.category === 'realm' && s.statsPolicy === 'profile-only').length,
    });
    expect(charts.catalog.readinessStacked.find((c) => c.category === 'nether')).toMatchObject({
      proxy: cov.byCategory.nether.proxy, 'profile-only': cov.byCategory.nether.profileOnly,
    });
    expect(charts.depthBands.length).toBeGreaterThan(0);
    expect(charts.difficulty).toMatchObject({ scope: 'gate-only' });
    expect(charts.difficulty.nonGateLabel).toContain('Gate of the Gods only');
    expect(charts.difficulty.gateTiers).toHaveLength(10);
    expect(charts.difficulty.gateTiers[4]).toMatchObject({ tier: 5, enemyLevel: 300, allyLevel: 100 });
    expect(charts.difficulty.gateTiers[9]).toMatchObject({ tier: 10, enemyLevel: 1500 });
    const gateScenarios = defs.filter((s) => s.category === 'gate');
    for (const tier of charts.difficulty.gateTiers) {
      expect(tier.scenarioCount, `tier ${tier.tier}`).toBe(gateScenarios.filter((s) => s.difficulty === tier.tier).length);
    }
    expect(Object.values(charts.enemyClassMix.byBand).some((mix) => Object.keys(mix).length > 0)).toBe(true);
    expect(charts.bossCoverage.gateGods.enabled).toBe(charts.bossCoverage.gateGods.total);
  });

  it('flags proxy scenarios honestly while profile entries remain fallback-only', () => {
    const netherProxy = data.scenarios.scenarios.find((d) => d.id === 'nether:proxy:kiichi:t1')!;
    expect(netherProxy).toMatchObject({
      proxy: true, proxyKind: 'nether-boss-template', statsPolicy: 'proxy', confidence: 'proxy', sourceProfileId: 'nether:kiichi:t1',
    });
    expect(netherProxy.schemaFlags).toMatchObject({ proxy: true, syntheticRoster: true, dataBackedEnemies: true });
    const fgProxy = data.scenarios.scenarios.find((d) => d.id === 'falsegod:proxy:saint-althea')!;
    expect(fgProxy).toMatchObject({
      proxy: true, proxyKind: 'false-god-template', statsPolicy: 'proxy', confidence: 'proxy', sourceProfileId: 'falsegod:saint-althea',
    });
    expect(fgProxy.waves[0]!.enemies).toHaveLength(6);
    const realmProxy = data.scenarios.scenarios.find((d) => d.id === 'realm:proxy:forgotten-lab:rd150')!;
    expect(realmProxy).toMatchObject({
      proxy: true, proxyKind: 'realm-rd-band-pack', statsPolicy: 'proxy', confidence: 'proxy', realmDepth: 150,
    });
    expect(realmProxy.schemaFlags).toMatchObject({ proxy: true, syntheticRoster: true, dataBackedEnemies: true });

    const proxyResolved = resolveSimScenario(
      { ...DEFAULT_SIM_OPTIONS, scenario: 'library', scenarioId: 'nether:proxy:kiichi:t1', level: 100 }, data, index,
    );
    expect(proxyResolved).toMatchObject({ kind: 'library', statsPolicy: 'proxy' });
    expect(proxyResolved.waves[0]).toHaveLength(6);
    expect(proxyResolved.warnings.join(' ')).toContain('labeled proxy Nether Boss template');
    expect(describeScenario(proxyResolved).badges).toContain('Labeled proxy');
    const fgResolved = resolveSimScenario(
      { ...DEFAULT_SIM_OPTIONS, scenario: 'library', scenarioId: 'falsegod:proxy:saint-althea', level: 100 }, data, index,
    );
    expect(fgResolved.kind).toBe('library');
    expect(fgResolved.waves[0]).toHaveLength(6);
    expect(fgResolved.warnings.join(' ')).toContain('labeled proxy False God template');

    for (const scenarioId of ['nether:kiichi:t1', 'falsegod:saint-althea']) {
      const profile = resolveSimScenario({ ...DEFAULT_SIM_OPTIONS, scenario: 'library', scenarioId }, data, index);
      expect(profile, scenarioId).toMatchObject({ kind: 'fallback-dummy', profileOnly: true });
      expect(profile.warnings.join(' ')).toContain('profile-only');
    }
  });

  it('simulates proxy scenarios through the real engine', () => {
    for (const scenarioId of ['realm:proxy:forgotten-lab:rd150', 'nether:proxy:kiichi:t1', 'falsegod:proxy:saint-althea']) {
      const options: SimOptions = {
        ...DEFAULT_SIM_OPTIONS, scenario: 'library', scenarioId, level: 100, horizon: 2, gearMode: 'benchmark',
      };
      let quick: ReturnType<typeof evaluateQuick> | null = null;
      expect(() => { quick = evaluateQuick(midBuild, data, index, options, `proxy-smoke:${scenarioId}`); }, scenarioId).not.toThrow();
      expect(quick, scenarioId).not.toBeNull();
      expect(quick!.expected.waves, scenarioId).toBe(1);
      expect(quick!.expected.combatants.filter((c) => c.side === 'enemy').length, scenarioId).toBe(6);
    }
  });
});

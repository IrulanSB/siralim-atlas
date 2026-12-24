import { describe, expect, it } from 'vitest';
import type { AppData, DataIndexes, ScenarioDef } from '../types';
import {
  resolveSimScenario, scenarioObjective, scenarioSummary, describeScenario,
} from './scenarios';
import { DEFAULT_SIM_OPTIONS, type ScenarioEnemySpec, type ScenariosData, type SimOptions } from './types';

const META: ScenariosData['meta'] = {
  snapshot: 'test-snapshot',
  ruleset: 'Siralim Ultimate 2.0',
  gameBuildId: 'test-build',
  counts: { realm: 2 },
};

function enemy(creatureId: string | null, extra: Partial<ScenarioEnemySpec> = {}): ScenarioEnemySpec {
  return { creatureId, ...extra };
}

function makeDef(overrides: Partial<ScenarioDef> & Pick<ScenarioDef, 'id' | 'name' | 'category'>): ScenarioDef {
  return {
    description: `${overrides.name} description`,
    confidence: 'verified',
    statsPolicy: 'data-backed',
    objective: 'clear',
    waves: [{ enemies: [enemy('creature:a')] }],
    tags: ['scenario-tag'],
    unmodeled: [],
    ...overrides,
  };
}

function makeData(scenarios: ScenarioDef[]): AppData {
  const scenariosData: ScenariosData = { meta: META, scenarios, notes: [] };
  return { scenarios: scenariosData } as unknown as AppData;
}

function makeIndex(scenarios: ScenarioDef[]): DataIndexes {
  return { scenarioById: new Map(scenarios.map((s) => [s.id, s])) } as unknown as DataIndexes;
}

function opts(patch: Partial<SimOptions> = {}): SimOptions {
  return { ...DEFAULT_SIM_OPTIONS, ...patch };
}

const realmDef = makeDef({
  id: 'realm:crypt',
  name: 'Crypt of the Damned',
  category: 'realm',
  group: 'realm-pack',
  realm: 'Crypt',
  realmDepth: 45,
  description: 'A pack of undead guards.',
  confidence: 'verified',
  statsPolicy: 'data-backed',
  allyLevel: 100,
  enemyLevel: 250,
  tags: ['undead', 'pack'],
  unmodeled: ['Enemy trait: Unmodeled Aura'],
  waves: [
    {
      label: 'Wave 1',
      enemies: [
        enemy('creature:a', {
          fusionId: 'creature:f',
          traitIds: ['trait:x'],
          gems: [{ spellId: 'spell:fireball', tier: 10, propertyIds: ['gemprop:p'] }],
          level: 150,
          statScale: 1.2,
          label: 'Alpha',
        }),
        enemy('creature:b'),
      ],
    },
    { enemies: [enemy('creature:c')] },
  ],
});

const profileDef = makeDef({
  id: 'story:lore',
  name: 'Lore Fight',
  category: 'story',
  statsPolicy: 'profile-only',
  confidence: 'profile',
  description: 'Only a profile exists for this fight.',
  tags: ['lore'],
  unmodeled: ['Unmodeled thing'],
  waves: [{ enemies: [enemy('creature:a')] }],
});

const emptyDef = makeDef({
  id: 'story:empty',
  name: 'Empty Fight',
  category: 'story',
  statsPolicy: 'data-backed',
  waves: [],
});

const proxyDef = makeDef({
  id: 'nether:proxy',
  name: 'Proxy Nether Boss',
  category: 'nether',
  statsPolicy: 'proxy',
  confidence: 'proxy',
  waves: [{ enemies: [enemy('creature:a', { proxyStats: { health: 1000, attack: 100, intelligence: 100, defense: 100, speed: 100 }, proxyClass: 'Death' })] }],
});

const mixedDef = makeDef({
  id: 'falsegod:mixed',
  name: 'Mixed False God',
  category: 'falsegod',
  statsPolicy: 'mixed',
  confidence: 'template',
});

const GATE_LEVELS: [number, number][] = [
  [1, 100], [2, 150], [3, 200], [4, 250], [5, 300], [6, 400], [7, 500], [8, 700], [9, 1000], [10, 1500],
];

const gateDefs = GATE_LEVELS.map(([difficulty]) => makeDef({
  id: `gate:d${difficulty}`,
  name: `Gate God D${difficulty}`,
  category: 'gate',
  difficulty,
  allyLevel: 100,
  enemyLevel: null,
  statsPolicy: 'proxy',
  confidence: 'proxy',
}));

const gateNoAllyDef = makeDef({
  id: 'gate:no-ally',
  name: 'Gate Default Ally',
  category: 'gate',
  difficulty: 5,
  allyLevel: null,
  enemyLevel: null,
});

const gateExplicitEnemyDef = makeDef({
  id: 'gate:explicit-enemy',
  name: 'Gate Explicit Enemy',
  category: 'gate',
  difficulty: 10,
  allyLevel: 100,
  enemyLevel: 777,
});

const allDefs = [realmDef, profileDef, emptyDef, proxyDef, mixedDef, ...gateDefs, gateNoAllyDef, gateExplicitEnemyDef];
const data = makeData(allDefs);
const index = makeIndex(allDefs);

describe('resolveSimScenario', () => {
  it('defaults to a real data-backed realm scenario (never Training Dummy) while dummy stays optional', () => {
    const res = resolveSimScenario(opts(), data, index);
    expect(res.kind).toBe('library');
    expect(res.objective).toBe('clear');
    expect(res.category).toBe('realm');
    expect(res.statsPolicy).toBe('data-backed');
    expect(res.scenarioDef?.id).toBeTruthy();
    expect(res.waves.length).toBeGreaterThan(0);
    expect(res.allyLevel).toBe(100);
    expect(res.realmDepth).toBe(res.scenarioDef?.realmDepth ?? 1);
    const dummy = resolveSimScenario(opts({ scenario: 'dummy' }), data, index);
    expect(dummy).toMatchObject({
      id: 'dummy',
      name: 'Training Dummy',
      kind: 'dummy',
      objective: 'dummy',
      allyLevel: 100,
      enemyLevel: 100,
      realmDepth: 1,
      waves: [],
      statsPolicy: null,
      confidence: null,
      warnings: [],
      unmodeled: [],
      tags: ['dummy'],
    });
    expect(dummy.legacyPreset).toBeUndefined();
    expect(dummy.scenarioDef).toBeUndefined();
    expect(dummy.profileOnly).toBeFalsy();

    // Enemy override is ignored for the dummy; level and depth clamp.
    const clamped = resolveSimScenario(opts({ scenario: 'dummy', level: 0, enemyLevel: 500, realmDepth: 0 }), data, index);
    expect(clamped).toMatchObject({ kind: 'dummy', allyLevel: 1, enemyLevel: 1, realmDepth: 1 });
    const high = resolveSimScenario(opts({ scenario: 'dummy', level: 999999, realmDepth: 999999 }), data, index);
    expect(high).toMatchObject({ allyLevel: 100000, enemyLevel: 100000, realmDepth: 99999 });
    const customLevel = resolveSimScenario(opts({ scenario: 'dummy', level: 250, realmDepth: 42 }), data, index);
    expect(customLevel).toMatchObject({ allyLevel: 250, enemyLevel: 250, realmDepth: 42 });
  });

  it('resolves legacy realm and boss presets as clear-focused synthetic scenarios', () => {
    const realm = resolveSimScenario(opts({ scenario: 'realm', level: 120, realmDepth: 77 }), data, index);
    expect(realm).toMatchObject({
      kind: 'legacy-realm',
      objective: 'clear',
      allyLevel: 120,
      enemyLevel: 120,
      realmDepth: 77,
      waves: [],
      legacyPreset: 'realm',
      statsPolicy: null,
      confidence: null,
      warnings: [],
      unmodeled: [],
    });
    expect(realm.scenarioDef).toBeUndefined();

    const overridden = resolveSimScenario(opts({ scenario: 'realm', level: 120, enemyLevel: 200, realmDepth: 77 }), data, index);
    expect(overridden).toMatchObject({ allyLevel: 120, enemyLevel: 200, legacyPreset: 'realm' });

    const boss = resolveSimScenario(opts({ scenario: 'boss', level: 150 }), data, index);
    expect(boss).toMatchObject({
      name: 'Legacy boss preset',
      kind: 'legacy-boss',
      objective: 'clear',
      allyLevel: 150,
      enemyLevel: 150,
      waves: [],
      legacyPreset: 'boss',
    });

    const bossOverride = resolveSimScenario(opts({ scenario: 'boss', level: 150, enemyLevel: 400 }), data, index);
    expect(bossOverride).toMatchObject({ allyLevel: 150, enemyLevel: 400, legacyPreset: 'boss' });
  });

  it('resolves a library scenario by id with definition levels and metadata', () => {
    const res = resolveSimScenario(
      opts({ scenario: 'library', scenarioId: 'realm:crypt', level: 77, realmDepth: 12 }),
      data,
      index,
    );
    expect(res).toMatchObject({
      id: 'realm:crypt',
      name: 'Crypt of the Damned',
      kind: 'library',
      objective: 'clear',
      allyLevel: 100,
      enemyLevel: 250,
      realmDepth: 45,
      statsPolicy: 'data-backed',
      confidence: 'verified',
      category: 'realm',
      group: 'realm-pack',
      realm: 'Crypt',
      description: 'A pack of undead guards.',
      warnings: [],
      unmodeled: ['Enemy trait: Unmodeled Aura'],
      tags: ['undead', 'pack'],
    });
    expect(res.profileOnly).toBeFalsy();
    expect(res.scenarioDef).toBe(realmDef);
    expect(res.waves).toHaveLength(2);
    expect(res.waves[0]).toHaveLength(2);
    expect(res.waves[0][0]).toEqual({
      creatureId: 'creature:a',
      fusionId: 'creature:f',
      traitIds: ['trait:x'],
      gems: [{ spellId: 'spell:fireball', tier: 10, propertyIds: ['gemprop:p'] }],
      level: 150,
      statScale: 1.2,
      label: 'Alpha',
    });
    expect(res.waves[1][0].creatureId).toBe('creature:c');

    // Resolved waves are cloned: mutating them does not mutate the scenario definition.
    res.waves[0][0].traitIds!.push('trait:mutated');
    res.waves[0][0].gems![0].propertyIds!.push('gemprop:mutated');
    expect(realmDef.waves[0].enemies[0].traitIds).toEqual(['trait:x']);
    expect(realmDef.waves[0].enemies[0].gems![0].propertyIds).toEqual(['gemprop:p']);

    // Explicit option enemy level overrides the definition.
    const override = resolveSimScenario(
      opts({ scenario: 'library', scenarioId: 'realm:crypt', enemyLevel: 333 }),
      data,
      index,
    );
    expect(override).toMatchObject({ allyLevel: 100, enemyLevel: 333 });
    const clampOverride = resolveSimScenario(
      opts({ scenario: 'library', scenarioId: 'realm:crypt', enemyLevel: 999999 }),
      data,
      index,
    );
    expect(clampOverride.enemyLevel).toBe(100000);
  });

  it('falls back to the option level and realm depth when a library def omits them', () => {
    const openDef = makeDef({
      id: 'realm:open',
      name: 'Open Realm',
      category: 'realm',
      allyLevel: null,
      enemyLevel: null,
      realmDepth: null,
    });
    const localData = makeData([openDef]);
    const localIndex = makeIndex([openDef]);
    const res = resolveSimScenario(
      opts({ scenario: 'library', scenarioId: 'realm:open', level: 180, realmDepth: 33 }),
      localData,
      localIndex,
    );
    expect(res).toMatchObject({ kind: 'library', allyLevel: 180, enemyLevel: 180, realmDepth: 33 });
  });

  it('looks up library scenarios through the index or the data array and prefers the index', () => {
    const onlyData = makeDef({ id: 'realm:data-only', name: 'Data Only', category: 'realm' });
    const dataOnlyData = makeData([onlyData]);
    const emptyIndex = { scenarioById: new Map() } as unknown as DataIndexes;
    const fromData = resolveSimScenario(
      opts({ scenario: 'library', scenarioId: 'realm:data-only' }),
      dataOnlyData,
      emptyIndex,
    );
    expect(fromData).toMatchObject({ kind: 'library', id: 'realm:data-only', name: 'Data Only' });

    const onlyIndex = makeDef({ id: 'realm:index-only', name: 'Index Only', category: 'realm' });
    const fromIndex = resolveSimScenario(
      opts({ scenario: 'library', scenarioId: 'realm:index-only' }),
      makeData([]),
      makeIndex([onlyIndex]),
    );
    expect(fromIndex).toMatchObject({ kind: 'library', id: 'realm:index-only', name: 'Index Only' });

    const dataVersion = makeDef({ id: 'realm:dup', name: 'Data Version', category: 'realm', enemyLevel: 100 });
    const indexVersion = makeDef({ id: 'realm:dup', name: 'Index Version', category: 'realm', enemyLevel: 500 });
    const preferred = resolveSimScenario(
      opts({ scenario: 'library', scenarioId: 'realm:dup' }),
      makeData([dataVersion]),
      makeIndex([indexVersion]),
    );
    expect(preferred).toMatchObject({ kind: 'library', name: 'Index Version', enemyLevel: 500 });
  });

  it('falls back to the training dummy with a warning when the library scenario is missing', () => {
    const res = resolveSimScenario(
      opts({ scenario: 'library', scenarioId: 'realm:missing', level: 150, enemyLevel: 500 }),
      data,
      index,
    );
    expect(res).toMatchObject({
      id: 'fallback-dummy',
      name: 'Training Dummy (fallback)',
      kind: 'fallback-dummy',
      objective: 'dummy',
      allyLevel: 150,
      enemyLevel: 150,
      waves: [],
      statsPolicy: null,
      confidence: null,
    });
    expect(res.warnings).toHaveLength(1);
    expect(res.warnings[0]).toContain('realm:missing');
    expect(res.warnings[0]).toContain('not found');
    expect(res.profileOnly).toBeFalsy();

    // Empty scenarioId means auto-select the nearest real data-backed realm encounter.
    const noId = resolveSimScenario(opts({ scenario: 'library', scenarioId: null }), data, index);
    expect(noId.kind).toBe('library');
    expect(noId.statsPolicy).toBe('data-backed');
    expect(noId.scenarioDef?.id).toBeTruthy();
    // Without any scenario data/index carriers, auto falls back with a clear warning.
    const noData = resolveSimScenario(opts({ scenario: 'library', scenarioId: null }), {} as AppData, {} as DataIndexes);
    expect(noData.kind).toBe('fallback-dummy');
    expect(noData.warnings[0]).toContain('No simulatable scenario library entry');

    // Missing data/index carriers should not throw.
    const missingCarrier = resolveSimScenario(
      opts({ scenario: 'library', scenarioId: 'realm:crypt' }),
      {} as AppData,
      {} as DataIndexes,
    );
    expect(missingCarrier.kind).toBe('fallback-dummy');
  });

  it('falls back for profile-only scenarios and scenarios without modeled waves', () => {
    const profile = resolveSimScenario(
      opts({ scenario: 'library', scenarioId: 'story:lore', level: 150, realmDepth: 8, enemyLevel: 300 }),
      data,
      index,
    );
    expect(profile).toMatchObject({
      id: 'story:lore',
      name: 'Lore Fight',
      kind: 'fallback-dummy',
      objective: 'dummy',
      allyLevel: 150,
      enemyLevel: 150,
      realmDepth: 8,
      waves: [],
      statsPolicy: 'profile-only',
      confidence: 'profile',
      category: 'story',
      description: 'Only a profile exists for this fight.',
      unmodeled: ['Unmodeled thing'],
    });
    expect(profile.profileOnly).toBe(true);
    expect(profile.scenarioDef).toBe(profileDef);
    expect(profile.tags).toEqual(['lore', 'fallback']);
    expect(profile.warnings).toHaveLength(1);
    expect(profile.warnings[0]).toContain('profile-only');

    const empty = resolveSimScenario(
      opts({ scenario: 'library', scenarioId: 'story:empty', level: 90 }),
      data,
      index,
    );
    expect(empty).toMatchObject({
      id: 'story:empty',
      name: 'Empty Fight',
      kind: 'fallback-dummy',
      objective: 'dummy',
      allyLevel: 90,
      enemyLevel: 90,
      waves: [],
      statsPolicy: 'data-backed',
      confidence: 'verified',
    });
    expect(empty.profileOnly).toBe(false);
    expect(empty.scenarioDef).toBe(emptyDef);
    expect(empty.warnings[0]).toContain('no modeled enemy waves');

    // A definition whose waves contain only malformed/empty enemy lists also falls back,
    // but stays data-backed rather than being mislabeled as profile-only.
    const malformed = makeDef({ id: 'story:malformed', name: 'Malformed', category: 'story', waves: [{ enemies: [] }] });
    const malRes = resolveSimScenario(
      opts({ scenario: 'library', scenarioId: 'story:malformed' }),
      makeData([malformed]),
      makeIndex([malformed]),
    );
    expect(malRes.kind).toBe('fallback-dummy');
    expect(malRes.statsPolicy).toBe('data-backed');
    expect(malRes.profileOnly).toBe(false);
    expect(malRes.warnings[0]).toContain('no modeled enemy waves');

    // Only statsPolicy 'profile-only' sets the profileOnly marker; other policies with
    // empty waves fall back with their own metadata and warning.
    const mixedEmpty = makeDef({
      id: 'story:mixed-empty',
      name: 'Mixed Empty Fight',
      category: 'story',
      statsPolicy: 'mixed',
      confidence: 'derived',
      waves: [],
    });
    const mixedEmptyRes = resolveSimScenario(
      opts({ scenario: 'library', scenarioId: 'story:mixed-empty' }),
      makeData([mixedEmpty]),
      makeIndex([mixedEmpty]),
    );
    expect(mixedEmptyRes.kind).toBe('fallback-dummy');
    expect(mixedEmptyRes.statsPolicy).toBe('mixed');
    expect(mixedEmptyRes.confidence).toBe('derived');
    expect(mixedEmptyRes.profileOnly).toBe(false);
    expect(mixedEmptyRes.warnings[0]).toContain('no modeled enemy waves');
  });

  it('resolves Gate scenarios with the fixed wiki Difficulty 1-10 enemy level table', () => {
    for (const [difficulty, expectedEnemyLevel] of GATE_LEVELS) {
      const res = resolveSimScenario(
        opts({ scenario: 'library', scenarioId: `gate:d${difficulty}`, level: 250, enemyLevel: null }),
        data,
        index,
      );
      expect(res, `difficulty ${difficulty}`).toMatchObject({
        kind: 'library',
        objective: 'clear',
        category: 'gate',
        allyLevel: 100,
        enemyLevel: expectedEnemyLevel,
        confidence: 'proxy',
        statsPolicy: 'proxy',
      });
      expect(res.warnings).toHaveLength(1);
      expect(res.warnings[0]).toContain('proxy enemy stats');
    }

    // Missing allyLevel defaults to Gate's fixed level 100; missing enemyLevel uses the table.
    const defaultAlly = resolveSimScenario(
      opts({ scenario: 'library', scenarioId: 'gate:no-ally', level: 400 }),
      data,
      index,
    );
    expect(defaultAlly).toMatchObject({ allyLevel: 100, enemyLevel: 300 });

    // Explicit definition enemy level wins over the table; option override wins over both.
    const explicit = resolveSimScenario(
      opts({ scenario: 'library', scenarioId: 'gate:explicit-enemy', level: 400 }),
      data,
      index,
    );
    expect(explicit).toMatchObject({ allyLevel: 100, enemyLevel: 777 });
    const optionOverride = resolveSimScenario(
      opts({ scenario: 'library', scenarioId: 'gate:d10', enemyLevel: 250 }),
      data,
      index,
    );
    expect(optionOverride).toMatchObject({ allyLevel: 100, enemyLevel: 250 });

    // Null difficulty uses the Difficulty 1 row.
    const noDifficulty = makeDef({
      id: 'gate:no-difficulty',
      name: 'Gate No Difficulty',
      category: 'gate',
      difficulty: null,
      allyLevel: 100,
      enemyLevel: null,
    });
    const noDiffRes = resolveSimScenario(
      opts({ scenario: 'library', scenarioId: 'gate:no-difficulty' }),
      makeData([noDifficulty]),
      makeIndex([noDifficulty]),
    );
    expect(noDiffRes).toMatchObject({ allyLevel: 100, enemyLevel: 100 });
  });

  it('adds warnings for proxy and mixed stats policies without falling back', () => {
    const proxy = resolveSimScenario(opts({ scenario: 'library', scenarioId: 'nether:proxy' }), data, index);
    expect(proxy).toMatchObject({ kind: 'library', objective: 'clear', statsPolicy: 'proxy', confidence: 'proxy' });
    expect(proxy.warnings).toHaveLength(1);
    expect(proxy.warnings[0]).toContain('proxy enemy stats');
    expect(proxy.profileOnly).toBeFalsy();

    const mixed = resolveSimScenario(opts({ scenario: 'library', scenarioId: 'falsegod:mixed' }), data, index);
    expect(mixed).toMatchObject({ kind: 'library', objective: 'clear', statsPolicy: 'mixed' });
    expect(mixed.warnings).toHaveLength(1);
    expect(mixed.warnings[0]).toContain('mixes data-backed and proxy');
  });

  it('resolves custom encounters with sanitization and clear objective', () => {
    const res = resolveSimScenario(
      opts({
        scenario: 'custom',
        level: 100,
        realmDepth: 55,
        encounter: {
          label: '  My custom  ',
          waves: [
            [{
              creatureId: 'creature:a',
              fusionId: 'creature:f',
              traitIds: ['trait:x'],
              gems: [{ spellId: 'spell:s', tier: 10 }],
              level: 200,
              statScale: 2,
              isBoss: true,
              label: 'Boss',
            }],
            [{ creatureId: 'creature:b' }],
          ],
        },
      }),
      data,
      index,
    );
    expect(res).toMatchObject({
      id: 'custom',
      name: 'My custom',
      kind: 'custom',
      objective: 'clear',
      allyLevel: 100,
      enemyLevel: 100,
      realmDepth: 55,
      statsPolicy: 'data-backed',
      confidence: null,
      category: undefined,
      warnings: [],
      unmodeled: [],
      tags: ['custom'],
    });
    expect(res.scenarioDef).toBeUndefined();
    expect(res.profileOnly).toBeFalsy();
    expect(res.waves).toHaveLength(2);
    expect(res.waves[0][0]).toMatchObject({
      creatureId: 'creature:a', fusionId: 'creature:f', traitIds: ['trait:x'],
      gems: [{ spellId: 'spell:s', tier: 10 }], level: 200, statScale: 2, isBoss: true, label: 'Boss',
    });

    const override = resolveSimScenario(
      opts({ scenario: 'custom', level: 100, enemyLevel: 260, encounter: { waves: [[{ creatureId: 'creature:a' }]] } }),
      data,
      index,
    );
    expect(override).toMatchObject({ name: 'Custom encounter', allyLevel: 100, enemyLevel: 260 });
    expect(override.waves[0][0].creatureId).toBe('creature:a');

    const withProxy = resolveSimScenario(
      opts({
        scenario: 'custom',
        level: 100,
        encounter: { waves: [[{ creatureId: 'creature:a', proxyStats: { health: 1, attack: 2, intelligence: 3, defense: 4, speed: 5 } }]] },
      }),
      data,
      index,
    );
    expect(withProxy).toMatchObject({ kind: 'custom', objective: 'clear', statsPolicy: 'mixed' });
    expect(withProxy.warnings[0]).toContain('proxy stat overrides');

    const sanitized = resolveSimScenario(
      opts({
        scenario: 'custom',
        encounter: { waves: [[{ creatureId: null }, { creatureId: '  creature:a  ' }]] },
      }),
      data,
      index,
    );
    expect(sanitized.kind).toBe('custom');
    expect(sanitized.waves).toHaveLength(1);
    expect(sanitized.waves[0]).toHaveLength(1);
    expect(sanitized.waves[0][0].creatureId).toBe('creature:a');
  });

  it('falls back to the training dummy when a custom encounter has no usable enemies', () => {
    for (const encounter of [null, { waves: [] }, { waves: [[{ creatureId: null }]] }]) {
      const res = resolveSimScenario(
        opts({ scenario: 'custom', level: 140, enemyLevel: 300, encounter: encounter as SimOptions['encounter'] }),
        data,
        index,
      );
      expect(res).toMatchObject({
        id: 'fallback-dummy',
        name: 'Training Dummy (fallback)',
        kind: 'fallback-dummy',
        objective: 'dummy',
        allyLevel: 140,
        enemyLevel: 140,
        waves: [],
        statsPolicy: null,
        confidence: null,
      });
      expect(res.warnings).toHaveLength(1);
      expect(res.warnings[0]).toContain('Custom encounter has no usable enemies');
    }
  });

  it('uses documented Gate profile fields in warnings without stale proxy wording', () => {
    const enriched = makeDef({
      id: 'gate:enriched',
      name: '4080 — Enriched Gate',
      category: 'gate',
      difficulty: 3,
      allyLevel: 100,
      enemyLevel: null,
      statsPolicy: 'proxy',
      confidence: 'template',
      avatarBacked: true,
      avatarCreatureId: 'creature:4080',
      avatarName: '4080',
      avatarClass: 'Chaos',
      avatarBaseStats: { health: 38, attack: 18, intelligence: 18, defense: 18, speed: 18 },
      ultimateSpell: 'Heat Beam',
      traitId: 'gotg:reflection',
      traitName: 'Reflection',
      traitText: 'Reflects harmful actions sometimes.',
      gateModifiers: { indirectDamageReductionPct: 65 },
      companionPoolSize: 32,
      companionSample: ['creature:a'],
      unmodeled: [
        "Gate challenge trait 'Reflection' (gotg:reflection) and other god-specific mechanics are documented but not simulated.",
        "The wiki's global Gate modifier — a 65% indirect damage reduction on all enemies — is recorded in gateModifiers.indirectDamageReductionPct but is not yet consumed by the engine.",
        'Companions are a representative draw from pool from the god realm\'s Roaming-race pool, not the game\'s exact random 5-creature roll.',
      ],
    });
    const enrichedData = makeData([enriched]);
    const enrichedIndex = makeIndex([enriched]);
    const res = resolveSimScenario(
      opts({ scenario: 'library', scenarioId: 'gate:enriched', level: 250 }),
      enrichedData,
      enrichedIndex,
    );
    expect(res).toMatchObject({
      kind: 'library', category: 'gate', allyLevel: 100, enemyLevel: 200, confidence: 'template', statsPolicy: 'proxy',
    });
    expect(res.warnings).toHaveLength(1);
    expect(res.warnings[0]).toContain('Avatar-backed god template');
    expect(res.warnings[0]).toContain('representative sample from a 32-creature pool');
    expect(res.warnings[0]).toContain('65% indirect DR');
    expect(res.warnings[0]).toContain('Reflection');
    expect(res.warnings[0]).toMatch(/applied|modeled/i);
    expect(res.warnings[0]).not.toMatch(/not simulated/i);
    expect(res.warnings[0]).not.toMatch(/verified|official/i);
    expect(res.unmodeled.join(' ')).not.toMatch(/not simulated|not yet consumed/i);
    expect(res.unmodeled.join(' ')).toMatch(/applied to every Gate enemy/i);
    expect(res.unmodeled.join(' ')).toMatch(/modeled via effect IR/i);
    expect(res.unmodeled.some((note) => /representative draw from pool/i.test(note))).toBe(true);
    const summary = describeScenario(res);
    expect(summary.badges).toContain('Wiki template');
    expect(summary.badges).toContain('Proxy stats');
    expect(summary.badges.join(' ')).not.toMatch(/verified|official/i);
  });

  it('handles unknown runtime scenario values defensively', () => {
    const res = resolveSimScenario(opts({ scenario: 'bogus' as SimOptions['scenario'] }), data, index);
    expect(res).toMatchObject({ id: 'fallback-dummy', kind: 'fallback-dummy', objective: 'dummy', waves: [] });
    expect(res.warnings[0]).toContain('Unknown scenario');
  });
});

describe('scenario helpers', () => {
  it('reports scenario objectives', () => {
    expect(scenarioObjective(opts(), data, index)).toBe('clear');
    expect(scenarioObjective(opts({ scenario: 'dummy' }), data, index)).toBe('dummy');
    expect(scenarioObjective(opts({ scenario: 'realm' }), data, index)).toBe('clear');
    expect(scenarioObjective(opts({ scenario: 'boss' }), data, index)).toBe('clear');
    expect(scenarioObjective(opts({ scenario: 'library', scenarioId: 'realm:crypt' }), data, index)).toBe('clear');
    expect(scenarioObjective(opts({ scenario: 'library', scenarioId: 'realm:missing' }), data, index)).toBe('dummy');
    expect(scenarioObjective(opts({ scenario: 'library', scenarioId: 'story:lore' }), data, index)).toBe('dummy');
    expect(scenarioObjective(
      opts({ scenario: 'custom', encounter: { waves: [[{ creatureId: 'creature:a' }]] } }),
      data,
      index,
    )).toBe('clear');
    expect(scenarioObjective(opts({ scenario: 'custom', encounter: null }), data, index)).toBe('dummy');
  });

  it('builds a UI/Playbook summary for dummy, library, custom and fallback scenarios', () => {
    const dummy = scenarioSummary(opts({ scenario: 'dummy' }), data, index);
    expect(dummy).toMatchObject({ label: 'Training Dummy', objective: 'dummy' });
    expect(dummy.detail).toContain('Training dummy');
    expect(dummy.detail).toContain('no enemy turns');
    expect(dummy.badges).toContain('Dummy');
    expect(dummy.badges).toContain('No enemy turns');

    const library = scenarioSummary(
      opts({ scenario: 'library', scenarioId: 'gate:d10', level: 250 }),
      data,
      index,
    );
    expect(library.label).toBe('Gate God D10');
    expect(library.objective).toBe('clear');
    expect(library.detail).toContain('Gate of the Gods');
    expect(library.detail).toContain('1 wave / 1 enemy');
    expect(library.detail).toContain('Ally Lv 100 vs enemy Lv 1500');
    expect(library.badges).toContain('Library');
    expect(library.badges).toContain('Gate of the Gods');
    expect(library.badges).toContain('Clear · damage capped at HP');
    expect(library.badges).toContain('Proxy template');
    expect(library.badges).toContain('Proxy stats');
    expect(library.badges).toContain('1 warning');

    const realm = scenarioSummary(opts({ scenario: 'library', scenarioId: 'realm:crypt' }), data, index);
    expect(realm.detail).toContain('Realm');
    expect(realm.detail).toContain('Crypt');
    expect(realm.detail).toContain('2 waves / 3 enemies');
    expect(realm.detail).toContain('Ally Lv 100 vs enemy Lv 250');
    expect(realm.detail).toContain('RD 45');
    expect(realm.badges).toContain('Data-backed');
    expect(realm.badges).toContain('Data-backed stats');
    expect(realm.badges.join(' ')).not.toMatch(/verified|official/i);

    const template = scenarioSummary(opts({ scenario: 'library', scenarioId: 'falsegod:mixed' }), data, index);
    expect(template.badges).toContain('Wiki template');
    expect(template.badges).toContain('Mixed stats');
    expect(template.badges.join(' ')).not.toMatch(/verified|official/i);

    const custom = scenarioSummary(
      opts({
        scenario: 'custom',
        encounter: { label: 'Builder Test', waves: [[{ creatureId: 'creature:a' }, { creatureId: 'creature:b' }]] },
      }),
      data,
      index,
    );
    expect(custom).toMatchObject({ label: 'Builder Test', objective: 'clear' });
    expect(custom.detail).toContain('Custom');
    expect(custom.detail).toContain('1 wave / 2 enemies');
    expect(custom.badges).toContain('Custom');
    expect(custom.badges).toContain('Data-backed stats');

    const legacyBoss = scenarioSummary(opts({ scenario: 'boss', level: 150 }), data, index);
    expect(legacyBoss).toMatchObject({ label: 'Legacy boss preset', objective: 'clear' });
    expect(legacyBoss.detail).toContain('Legacy boss preset');
    expect(legacyBoss.detail).toContain('Lv 150');
    expect(legacyBoss.badges).toContain('Legacy boss');

    const profile = scenarioSummary(opts({ scenario: 'library', scenarioId: 'story:lore' }), data, index);
    expect(profile).toMatchObject({ label: 'Lore Fight', objective: 'dummy' });
    expect(profile.detail).toContain('Training dummy');
    expect(profile.badges).toContain('Fallback dummy');
    expect(profile.badges).toContain('Story');
    expect(profile.badges).toContain('No enemy turns');
    expect(profile.badges).toContain('Profile');
    expect(profile.badges).toContain('Profile only');
    expect(profile.badges).toContain('1 warning');

    // A data-backed entry with empty/malformed waves still falls back safely, but its
    // summary is distinguished from profile-only entries (no "Profile only" badge).
    const empty = scenarioSummary(opts({ scenario: 'library', scenarioId: 'story:empty' }), data, index);
    expect(empty).toMatchObject({ label: 'Empty Fight', objective: 'dummy' });
    expect(empty.detail).toContain('Training dummy');
    expect(empty.badges).toContain('Fallback dummy');
    expect(empty.badges).toContain('Data-backed stats');
    expect(empty.badges).not.toContain('Profile only');
    expect(empty.badges).toContain('1 warning');

    const missing = scenarioSummary(opts({ scenario: 'library', scenarioId: 'realm:nope' }), data, index);
    expect(missing).toMatchObject({ label: 'Training Dummy (fallback)', objective: 'dummy' });
    expect(missing.badges).toContain('Fallback dummy');

    // describeScenario accepts a resolved scenario directly and matches scenarioSummary.
    expect(describeScenario(resolveSimScenario(opts({ scenario: 'realm' }), data, index)))
      .toEqual(scenarioSummary(opts({ scenario: 'realm' }), data, index));
  });
});

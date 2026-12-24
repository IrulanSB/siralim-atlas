import { describe, expect, it } from 'vitest';
import {
  LEGACY_SIM_OPTIONS_KEY,
  LEGACY_SIM_OPTIONS_V2_KEY,
  loadSimOptions,
  normalizeSimEncounter,
  normalizeSimOptions,
  saveSimOptions,
  SIM_OPTIONS_KEY,
} from './settings';
import { DEFAULT_SIM_OPTIONS } from './types';
import type { StorageLike } from '../playbookStore';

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
  it('normalizes invalid and partial options safely', () => {
    expect(normalizeSimOptions(null)).toEqual(DEFAULT_SIM_OPTIONS);
    expect(normalizeSimOptions({ level: 0, horizon: 100 })).toMatchObject({ level: 1, horizon: 20 });
    expect(normalizeSimOptions({ level: -50, horizon: -1 })).toMatchObject({ level: 1, horizon: 1 });
    expect(normalizeSimOptions({ scenario: 'nope', gearMode: 'wat' })).toMatchObject({ scenario: 'library', gearMode: 'benchmark' });
    expect(DEFAULT_SIM_OPTIONS).toMatchObject({ horizon: 20, scenario: 'library', gearMode: 'benchmark', baseline: { personality: true, guildBonuses: false, mastery: false, knowledge: false } });
    const opts = normalizeSimOptions({
      level: 500, horizon: 8, scenario: 'boss', gearMode: 'max',
      baseline: { guildBonuses: true, mastery: 1, knowledge: false, personality: true },
      dummy: { hp: 50000, defense: 0 },
    });
    expect(opts).toEqual({
      level: 500, horizon: 8, scenario: 'boss', gearMode: 'max',
      baseline: { guildBonuses: true, mastery: true, knowledge: false, personality: true },
      dummy: { hp: 50000, defense: 0 },
      scenarioId: null, realmDepth: 1, enemyLevel: null, encounter: null,
      difficulty: 0, instability: 0, objective: 'clear', survivalTurns: 5,
    });
  });

  it('accepts every scenario kind and clamps scenario metadata fields', () => {
    for (const scenario of ['dummy', 'realm', 'boss', 'library', 'custom'] as const) {
      expect(normalizeSimOptions({ scenario }).scenario).toBe(scenario);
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
            creatureId: ' creature:alpha ',
            fusionId: ' creature:beta ',
            traitIds: ['trait:a', 'trait:a', '', 5, 'trait:b', 'trait:c', 'trait:d', 'trait:e', 'trait:f', 'trait:g'],
            gems: [
              { spellId: 'spell:fireball', tier: 99, propertyIds: ['gemprop:a', 'gemprop:a', '', 'gemprop:b', 'gemprop:c', 'gemprop:d'] },
              { spellId: 'spell:inferno', tier: 0 },
              { spellId: '', tier: 5 },
              ...Array.from({ length: 10 }, (_, i) => ({ spellId: `spell:extra${i}`, tier: 5 })),
            ],
            level: 999999,
            statScale: 1000,
            isBoss: true,
            label: '  Alpha  ',
            proxyStats: { health: 10, attack: 20, intelligence: 30, defense: 40, speed: 50 },
            proxyClass: ' Chaos ',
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
    const alpha = encounter!.waves[0][0];
    expect(alpha.creatureId).toBe('creature:alpha');
    expect(alpha.fusionId).toBe('creature:beta');
    expect(alpha.traitIds).toEqual(['trait:a', 'trait:b', 'trait:c', 'trait:d', 'trait:e', 'trait:f']);
    expect(alpha.gems).toHaveLength(6);
    expect(alpha.gems![0]).toEqual({
      spellId: 'spell:fireball',
      tier: 15,
      propertyIds: ['gemprop:a', 'gemprop:b', 'gemprop:c'],
    });
    expect(alpha.gems![1]).toEqual({ spellId: 'spell:inferno', tier: 1 });
    expect(alpha.level).toBe(100000);
    expect(alpha.statScale).toBe(100);
    expect(alpha.isBoss).toBe(true);
    expect(alpha.label).toBe('Alpha');
    expect(alpha.proxyStats).toEqual({ health: 10, attack: 20, intelligence: 30, defense: 40, speed: 50 });
    expect(alpha.proxyClass).toBe('Chaos');
    expect(encounter!.waves[1][0]).toMatchObject({
      creatureId: 'creature:gamma', fusionId: null, traitIds: [], gems: [], level: 1, statScale: 0.01, isBoss: false,
    });

    const gamma = encounter!.waves[1][0];
    expect(gamma.level).toBe(1);
    expect(gamma.statScale).toBe(0.01);
  });

  it('caps waves/enemies and returns null when no usable enemy remains', () => {
    const manyWaves = Array.from({ length: 15 }, (_, w) => [
      ...Array.from({ length: 10 }, (_, e) => ({ creatureId: `creature:${w}-${e}` })),
    ]);
    const capped = normalizeSimEncounter({ waves: manyWaves });
    expect(capped).not.toBeNull();
    expect(capped!.waves).toHaveLength(10);
    expect(capped!.waves.every((w) => w.length === 6)).toBe(true);

    expect(normalizeSimEncounter(null)).toBeNull();
    expect(normalizeSimEncounter({})).toBeNull();
    expect(normalizeSimEncounter({ waves: [] })).toBeNull();
    expect(normalizeSimEncounter({ waves: [[{ creatureId: null }], []] })).toBeNull();
    expect(normalizeSimEncounter({ waves: 'nope' })).toBeNull();

    // Accepts wave objects ({ enemies, label }) as a tolerant import shape.
    const imported = normalizeSimEncounter({
      waves: [{ label: 'Wave 1', enemies: [{ creatureId: 'creature:a' }] }],
    });
    expect(imported?.waves).toHaveLength(1);
    expect(imported?.waves[0][0].creatureId).toBe('creature:a');
  });

  it('normalizes a full custom encounter through options', () => {
    const opts = normalizeSimOptions({
      ...DEFAULT_SIM_OPTIONS,
      scenario: 'custom',
      scenarioId: 'custom',
      enemyLevel: 200,
      encounter: {
        label: 'Boss rush',
        waves: [[{ creatureId: 'creature:a', gems: [{ spellId: 'spell:s', tier: 10 }] }]],
      },
    });
    expect(opts.scenario).toBe('custom');
    expect(opts.enemyLevel).toBe(200);
    expect(opts.encounter).toEqual({
      label: 'Boss rush',
      waves: [[{
        creatureId: 'creature:a',
        fusionId: null,
        traitIds: [],
        gems: [{ spellId: 'spell:s', tier: 10 }],
        level: null,
        statScale: 1,
        isBoss: false,
      }]],
    });
  });

  it('saves and loads v3 options from local storage', () => {
    const storage = fakeStorage();
    expect(loadSimOptions(storage)).toEqual(DEFAULT_SIM_OPTIONS);
    const next = normalizeSimOptions({
      ...DEFAULT_SIM_OPTIONS,
      level: 250,
      horizon: 7,
      scenario: 'library',
      scenarioId: 'realm:test',
      realmDepth: 120,
      enemyLevel: 300,
      baseline: { ...DEFAULT_SIM_OPTIONS.baseline, personality: true },
    });
    saveSimOptions(next, storage);
    expect(storage.map.has(SIM_OPTIONS_KEY)).toBe(true);
    expect(SIM_OPTIONS_KEY).toBe('atlas.sim.options.v3');
    expect(loadSimOptions(storage)).toEqual(next);
  });

  it('migrates v1 options and preserves legacy fields with new defaults', () => {
    const storage = fakeStorage();
    const v1 = {
      level: 420,
      horizon: 9,
      scenario: 'realm',
      gearMode: 'max',
      baseline: { guildBonuses: true, mastery: false, knowledge: true, personality: false },
      dummy: { hp: 12345, defense: 678 },
    };
    storage.map.set(LEGACY_SIM_OPTIONS_KEY, JSON.stringify(v1));
    const loaded = loadSimOptions(storage);
    expect(loaded).toEqual({
      ...v1,
      scenarioId: null,
      realmDepth: 1,
      enemyLevel: null,
      encounter: null,
      difficulty: 0,
      instability: 0,
      objective: 'clear',
      survivalTurns: 5,
    });
  });

  it('prefers valid v2 over v1 and falls back to v1 when v2 is corrupt', () => {
    const storage = fakeStorage();
    storage.map.set(LEGACY_SIM_OPTIONS_KEY, JSON.stringify({ level: 111, scenario: 'boss' }));
    storage.map.set(SIM_OPTIONS_KEY, JSON.stringify({ level: 222, scenario: 'library', scenarioId: 'gate:test' }));
    expect(loadSimOptions(storage)).toMatchObject({
      level: 222, scenario: 'library', scenarioId: 'gate:test', realmDepth: 1, enemyLevel: null, encounter: null,
    });

    storage.map.set(SIM_OPTIONS_KEY, '{broken');
    expect(loadSimOptions(storage)).toMatchObject({
      level: 111, scenario: 'boss', scenarioId: null, realmDepth: 1, enemyLevel: null, encounter: null,
    });
  });

  it('falls back to defaults when stored JSON is corrupt or storage is missing', () => {
    const storage = fakeStorage();
    storage.map.set(SIM_OPTIONS_KEY, '{broken');
    expect(loadSimOptions(storage)).toEqual(DEFAULT_SIM_OPTIONS);
    storage.map.set(LEGACY_SIM_OPTIONS_KEY, '{broken');
    expect(loadSimOptions(storage)).toEqual(DEFAULT_SIM_OPTIONS);
    expect(loadSimOptions(null)).toEqual(DEFAULT_SIM_OPTIONS);
    saveSimOptions(DEFAULT_SIM_OPTIONS, null);
  });

  it('ignores the old v4.1 built-in default-shaped v2 payload so new defaults apply', () => {
    const storage = fakeStorage();
    storage.map.set(LEGACY_SIM_OPTIONS_V2_KEY, JSON.stringify({
      level: 100, horizon: 5, scenario: 'dummy', gearMode: 'benchmark',
      baseline: { guildBonuses: false, mastery: false, knowledge: false, personality: false },
      dummy: { hp: null, defense: null }, scenarioId: null, realmDepth: 1, enemyLevel: null,
      encounter: null, difficulty: 0, instability: 0, objective: 'clear', survivalTurns: 5,
    }));
    expect(loadSimOptions(storage)).toEqual(DEFAULT_SIM_OPTIONS);
    // A genuinely customized v2 payload is still honored.
    storage.map.set(LEGACY_SIM_OPTIONS_V2_KEY, JSON.stringify({ level: 250, horizon: 8, scenario: 'custom', gearMode: 'max' }));
    expect(loadSimOptions(storage)).toMatchObject({ level: 250, horizon: 8, scenario: 'custom', gearMode: 'max' });
  });
});

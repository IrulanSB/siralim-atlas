// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { AppData } from '../types';
import { buildIndexes } from './dataCore';
import { evaluateBuild } from './evaluate';
import { DEFAULT_SIM_OPTIONS, type SimOptions } from './types';
import { getBossCoverage } from './scenarioCoverage';
// @ts-ignore -- plain Node ESM fixture module (tutorial seed builds) shared with the smoke/tutorial scripts.
import { seedBuilds } from '../../../scripts/tutorial/seed.mjs';

function readShard<T>(name: string): T {
  const url = new URL(`../../../public/data/${name}.json`, import.meta.url);
  return JSON.parse(fs.readFileSync(url, 'utf8')) as T;
}

const data: AppData = {
  meta: readShard<AppData['meta']>('meta'),
  creatures: readShard<AppData['creatures']>('creatures'),
  traits: readShard<AppData['traits']>('traits'),
  materials: readShard<AppData['materials']>('materials'),
  spells: readShard<AppData['spells']>('spells'),
  specs: readShard<AppData['specs']>('specs'),
  perks: readShard<AppData['perks']>('perks'),
  relics: readShard<AppData['relics']>('relics'),
  cards: readShard<AppData['cards']>('cards'),
  artifactMods: readShard<AppData['artifactMods']>('artifactMods'),
  gemProps: readShard<AppData['gemProps']>('gemProps'),
  reference: readShard<AppData['reference']>('reference'),
  rules: readShard<AppData['rules']>('rules'),
  sharedBuilds: readShard<AppData['sharedBuilds']>('sharedBuilds'),
  scenarios: readShard<AppData['scenarios']>('scenarios'),
};
const index = buildIndexes(data);

function gateOpts(scenarioId: string, extra: Partial<SimOptions> = {}): SimOptions {
  return {
    ...DEFAULT_SIM_OPTIONS,
    scenario: 'library',
    scenarioId,
    level: 100,
    horizon: 2,
    gearMode: 'max',
    ...extra,
  };
}

describe('gate of the gods regression: demo_anim_end periodicEnemyStatuses crash', () => {
  it('simulates gate:4080:d5 and gate:alexandria:d10 with the animator endgame build without throwing', () => {
    const builds = seedBuilds() as Array<{ id: string; name: string }>;
    const anim = builds.find((b) => b.id === 'demo_anim_end');
    expect(anim, 'demo_anim_end seed build').toBeTruthy();
    for (const scenarioId of ['gate:4080:d5', 'gate:alexandria:d10']) {
      let result: ReturnType<typeof evaluateBuild> | null = null;
      expect(() => {
        result = evaluateBuild(anim as never, data, index, gateOpts(scenarioId), `regression:${scenarioId}`);
      }, scenarioId).not.toThrow();
      expect(result, scenarioId).not.toBeNull();
      expect(result!.expected.waves).toBe(1);
      expect(result!.options.scenarioId).toBe(scenarioId);
    }
  }, 120000);

  it('enables all 30 Gate gods x 10 difficulties as simulatable proxy scenarios', () => {
    const coverage = getBossCoverage(data);
    expect(coverage.gateGods.total).toBe(30);
    expect(coverage.gateGods.enabled).toBe(30);
    expect(coverage.gateGods.scenarios).toBe(300);
    expect(coverage.gateGods.simulatable).toBe(300);
    for (const god of coverage.gateGods.byGod) {
      expect(god.difficulties, god.god).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
      expect(god.simulatable, god.god).toBe(10);
      expect(god.proxy, god.god).toBe(true);
    }
  });

  it('simulates every Gate god at D1 with the animator endgame build after the fix', () => {
    const builds = seedBuilds() as Array<{ id: string }>;
    const anim = builds.find((b) => b.id === 'demo_anim_end')!;
    const gods = getBossCoverage(data).gateGods.byGod;
    expect(gods).toHaveLength(30);
    for (const god of gods) {
      const scenarioId = `gate:${god.slug}:d1`;
      let result: ReturnType<typeof evaluateBuild> | null = null;
      expect(() => {
        result = evaluateBuild(anim as never, data, index, gateOpts(scenarioId, { horizon: 1 }), `gate-god:${god.slug}`, ['expected']);
      }, scenarioId).not.toThrow();
      expect(result!.expected.waves, scenarioId).toBe(1);
    }
  }, 120000);
});

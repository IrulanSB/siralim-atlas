import { afterEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import { buildIndexes, loadCoreAppData, loadDeferredShard, mergeDeferredShard, CORE_SHARDS, DEFERRED_SHARDS } from './sim/dataCore';

function stubFetchFromPublic(requested: string[]) {
  vi.stubGlobal('fetch', vi.fn(async (input: unknown) => {
    const url = String(input);
    requested.push(url);
    const match = /data\/([A-Za-z0-9]+)\.json$/.exec(url);
    if (!match) return { ok: false, status: 404, json: async () => ({}) };
    const name = match[1];
    const text = fs.readFileSync(new URL(`../../public/data/${name}.json`, import.meta.url), 'utf8');
    return { ok: true, status: 200, json: async () => JSON.parse(text) };
  }));
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('lazy data shards', () => {
  it('boots from core shards only and fills deferred shards in place without reindexing', async () => {
    const requested: string[] = [];
    stubFetchFromPublic(requested);

    const data = await loadCoreAppData('http://localhost/');
    expect(requested).toHaveLength(CORE_SHARDS.length);
    expect(requested.some((url) => /data\/(materials|scenarios)\.json$/.test(url))).toBe(false);
    expect(data.materials).toEqual([]);
    expect(data.scenarios.scenarios).toEqual([]);
    expect(Object.keys(data).sort()).toEqual([
      'artifactMods', 'cards', 'creatures', 'gemProps', 'materials', 'meta', 'perks', 'reference', 'relics',
      'rules', 'scenarios', 'sharedBuilds', 'specs', 'spells', 'traits',
    ]);

    const index = buildIndexes(data);
    expect(index.creatureById.size).toBeGreaterThan(0);
    expect(index.materialById.size).toBe(0);
    expect(index.scenarioById.size).toBe(0);

    const sameData = data;
    const sameIndex = index;
    const [materials, scenarios] = await Promise.all([
      loadDeferredShard('materials', 'http://localhost/'),
      loadDeferredShard('scenarios', 'http://localhost/'),
    ]);
    expect(DEFERRED_SHARDS).toEqual(['materials', 'scenarios']);
    mergeDeferredShard(data, index, { materials, scenarios });

    expect(data).toBe(sameData);
    expect(index).toBe(sameIndex);
    expect(data.materials.length).toBe(materials.length);
    expect(data.scenarios.scenarios.length).toBe(scenarios.scenarios.length);
    expect(index.materialById.size).toBe(materials.length);
    expect(index.scenarioById.size).toBe(scenarios.scenarios.length);
    for (const material of materials) expect(index.materialById.get(material.id)).toBe(material);
    for (const scenario of scenarios.scenarios) expect(index.scenarioById.get(scenario.id)).toBe(scenario);
  });
});

// @ts-ignore -- @types/node is not installed; Vitest runs these in Node.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { AppData, Build } from '../types';
import { createEmptyBuild } from '../build';
import { buildIndexes } from './dataCore';
import { creatureUnlockRd, encodeCandidatePoolMode, parseCandidatePoolMode, resolveCandidatePool } from './candidatePools';
import {
  defaultBossScenarioForParty, defaultSimOptionsForParty, partyMaxAcquisitionDepth, resolveDefaultSimOptions,
} from './defaults';
import { defaultOptimizeConfig } from './optimizer';
import { resolveSimScenario } from './scenarios';
import { DEFAULT_SIM_OPTIONS } from './types';

function readShard<T>(name: string): T {
  return JSON.parse(fs.readFileSync(new URL(`../../../public/data/${name}.json`, import.meta.url), 'utf8')) as T;
}

const data: AppData = {
  meta: readShard('meta'), creatures: readShard('creatures'), traits: readShard('traits'), materials: readShard('materials'),
  spells: readShard('spells'), specs: readShard('specs'), perks: readShard('perks'), relics: readShard('relics'),
  cards: readShard('cards'), artifactMods: readShard('artifactMods'), gemProps: readShard('gemProps'),
  reference: readShard('reference'), rules: readShard('rules'), sharedBuilds: readShard('sharedBuilds'),
  scenarios: readShard('scenarios'),
};
const index = buildIndexes(data);

function partyWith(names: string[]): Build {
  const b = createEmptyBuild(data.meta.snapshot, 'defaults test');
  b.party = b.party.map((slot, i) => ({ ...slot, creatureId: i < names.length ? data.creatures.find((c) => c.name === names[i])?.id ?? null : null }));
  return b;
}

describe('v4.2 party-aware real defaults', () => {
  it('derives Realm Depth from the highest party creature acquisition depth and picks a real data-backed scenario', () => {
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
    expect(scenario.kind).toBe('library');
    expect(scenario.objective).toBe('clear');
    expect(scenario.statsPolicy).toBe('data-backed');
    expect(scenario.category).toBe('realm');
    expect(scenario.scenarioDef?.id).toBe(resolved.scenarioId);
    expect(scenario.waves.length).toBeGreaterThan(0);
    // Explicit user scenario choices are preserved while depth still meets the party floor.
    const explicitId = data.scenarios.scenarios.find((s) => s.category === 'realm' && s.statsPolicy === 'data-backed')!.id;
    const explicit = resolveSimScenario(
      resolveDefaultSimOptions({ ...DEFAULT_SIM_OPTIONS, scenario: 'library', scenarioId: explicitId, realmDepth: 1 }, partyWith([]), data),
      data, index,
    );
    expect(explicit.id).toBe(explicitId);
    // Fresh default options for a party are real, never Training Dummy.
    const fresh = defaultSimOptionsForParty(build, data);
    expect(fresh.scenario).toBe('library');
    expect(fresh.scenarioId).toBeTruthy();
    expect(fresh.horizon).toBe(20);
    expect(fresh.baseline.personality).toBe(true);
  });

  it('offers a real boss check and a default optimizer config with all move groups off', () => {
    const build = partyWith(['Aegis Angel']);
    const boss = defaultBossScenarioForParty(build, data);
    expect(boss.scenarioId).toBeTruthy();
    const bossDef = data.scenarios.scenarios.find((s) => s.id === boss.scenarioId)!;
    expect(bossDef.statsPolicy).not.toBe('profile-only');
    expect(['nether', 'gate', 'falsegod']).toContain(bossDef.category);

    const cfg = defaultOptimizeConfig(DEFAULT_SIM_OPTIONS, build, data);
    expect(cfg.specMode).toBe('lock');
    expect(cfg.gearPolicy).toBe('free');
    expect(cfg.fusionPolicy).toBe('prefer');
    expect(Object.values(cfg.moves).every((v) => v === false)).toBe(true);
    expect(cfg.preset).toBe('balanced');
    expect(cfg.goals.worstSurvival).toBe(0);
    expect(cfg.sim.scenario).toBe('library');
    expect(cfg.sim.scenarioId).toBeTruthy();
    expect(cfg.sim.horizon).toBe(20);
  });

  it('supports multi-select pools with class/family/origin filters (encoded backwards-compatibly)', () => {
    const build = partyWith([]);
    const encoded = encodeCandidatePoolMode({
      modes: ['theme:dodge', 'family:Dragon'],
      classes: ['Life'],
      families: [],
      origins: [],
    });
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
    // Single mode still round-trips to the original string.
    expect(encodeCandidatePoolMode({ modes: ['theme:poison'], classes: [], families: [], origins: [] })).toBe('theme:poison');
  });
});

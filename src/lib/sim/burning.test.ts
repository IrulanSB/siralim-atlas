// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { AppData, Build } from '../types';
import { createEmptyBuild } from '../build';
import { SIM_CONSTANTS } from './assumptions';
import { buildIndexes } from './dataCore';
import { deriveParty } from './derive';
import { boostBurningPotencyValue, capBurningPotencyValue } from './engine';
import { evaluateBuild } from './evaluate';
import { DEFAULT_SIM_OPTIONS } from './types';

function readShard<T>(name: string): T {
  const url = new URL(`../../../public/data/${name}.json`, import.meta.url);
  return JSON.parse(fs.readFileSync(url, 'utf8')) as T;
}

let scenarios: AppData['scenarios'] | undefined;
try {
  scenarios = readShard<AppData['scenarios']>('scenarios');
} catch {
  scenarios = undefined;
}
const data: AppData = {
  meta: readShard('meta'), creatures: readShard('creatures'), traits: readShard('traits'), materials: readShard('materials'),
  spells: readShard('spells'), specs: readShard('specs'), perks: readShard('perks'), relics: readShard('relics'),
  cards: readShard('cards'), artifactMods: readShard('artifactMods'), gemProps: readShard('gemProps'),
  reference: readShard('reference'), rules: readShard('rules'), communityBuilds: readShard('communityBuilds'),
  ...(scenarios ? { scenarios } : { scenarios: { meta: { snapshot: 'test', ruleset: 'Siralim Ultimate', gameBuildId: 'test', counts: {} }, scenarios: [], notes: [] } }),
};
const index = buildIndexes(data);
const creature = (name: string) => {
  const c = data.creatures.find((x) => x.name === name);
  if (!c) throw new Error(`Missing creature ${name}`);
  return c;
};
function buildWith(names: (string | null)[]): Build {
  const b = createEmptyBuild(data.meta.snapshot, 'burning cap test');
  b.party = b.party.map((slot, i) => ({ ...slot, creatureId: names[i] ? creature(names[i]!).id : null }));
  return b;
}

describe('Burning potency cap', () => {
  it('caps repeated multiplicative boosts at burningPotencyMultiplierCap x starting potency', () => {
    const base = 42;
    let potency = base;
    for (let i = 0; i < 500; i += 1) {
      potency = boostBurningPotencyValue(base, potency, 1.65);
      expect(potency).toBeLessThanOrEqual(base * SIM_CONSTANTS.burningPotencyMultiplierCap + 1e-9);
    }
    expect(potency).toBeCloseTo(base * SIM_CONSTANTS.burningPotencyMultiplierCap, 6);
    expect(SIM_CONSTANTS.burningPotencyMultiplierCap).toBe(1000);
    expect(capBurningPotencyValue(base, Number.POSITIVE_INFINITY)).toBe(base * 1000);
    expect(boostBurningPotencyValue(base, base, 1)).toBe(base);
  });

  it('keeps long Burning-stacking scenarios finite (no trillions from compounding Stoke)', () => {
    const b = buildWith(['Wildfire Efreet', 'Dreadful Efreet', 'Dreadful Efreet', 'Dreadful Efreet', 'Dreadful Efreet', 'Dreadful Efreet']);
    const opts = {
      ...DEFAULT_SIM_OPTIONS,
      scenario: 'custom' as const,
      level: 100,
      horizon: 10,
      enemyLevel: 100,
      encounter: {
        waves: [[{
          creatureId: creature('Fallen Carnage').id,
          isBoss: true,
          level: 100,
          label: 'Cap Target',
        }]],
      },
    };
    const derived = deriveParty(b, data, index, opts);
    expect(derived.enemyTemplates[0].maxHp).toBeGreaterThan(1000);
    const res = evaluateBuild(b, data, index, opts, 'burning-cap');
    const m = res.expected;
    const burning = m.breakdown.find((x) => x.source === 'Burning');
    expect(burning).toBeTruthy();
    expect(Number.isFinite(m.totalDamage)).toBe(true);
    expect(Number.isFinite(burning!.amount)).toBe(true);
    // Clear scoring also caps damage credit at encounter HP.
    expect(m.totalDamage).toBeLessThanOrEqual(m.targetHp + 1);
    expect(burning!.amount).toBeLessThan(1e12);
  });
});

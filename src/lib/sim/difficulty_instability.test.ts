// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { AppData } from '../types';
import { buildIndexes } from './dataCore';
import {
  DIFFICULTY_DEFAULT,
  GATE_DIFFICULTY_TIERS,
  applyDifficultyOverride,
  describeDifficultySetting,
  difficultyOptions,
  normalizeDifficultySetting,
  resolveDifficultyApplication,
  resolveDifficultyOverride,
} from './difficulty';
import {
  INSTABILITY_NOT_MODELED_LABEL,
  describeInstability,
  instabilityOptions,
  instabilityStatusSummary,
  normalizeInstabilityLevel,
  resolveInstabilityMetadata,
} from './instability';
import { resolveSimScenario, describeScenario } from './scenarios';
import { normalizeSimOptions, withSimOverrides } from './settings';
import { DEFAULT_SIM_OPTIONS, type SimOptions } from './types';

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

function opts(patch: Partial<SimOptions> = {}): SimOptions {
  return normalizeSimOptions({ ...DEFAULT_SIM_OPTIONS, ...patch });
}

describe('difficulty 0-10 = real Gate of the Gods D1-D10 only', () => {
  it('normalizes 0-10 and exposes the real Gate table (Ally Lv 100, enemy Lv 100..1500)', () => {
    expect(normalizeDifficultySetting(null)).toBe(DIFFICULTY_DEFAULT);
    expect(normalizeDifficultySetting(-3)).toBe(0);
    expect(normalizeDifficultySetting(99)).toBe(10);
    expect(normalizeDifficultySetting('7')).toBe(7);
    expect(normalizeDifficultySetting('nope')).toBe(0);
    const options = difficultyOptions();
    expect(options.map((o) => o.value)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(GATE_DIFFICULTY_TIERS.map((t) => t.enemyLevel)).toEqual([100, 150, 200, 250, 300, 400, 500, 700, 1000, 1500]);
    expect(GATE_DIFFICULTY_TIERS.every((t) => t.allyLevel === 100 && t.indirectDamageReductionPct === 65)).toBe(true);
    expect(describeDifficultySetting(0)).toBe('None');
    expect(describeDifficultySetting(7)).toContain('Enemy Lv 500');
  });

  it('0=None keeps the Gate scenario own tier and 1..10 overrides tier/enemy level/ally/65% DR metadata', () => {
    const base = resolveSimScenario(opts({ scenario: 'library', scenarioId: 'gate:4080:d5', difficulty: 0 }), data, index);
    expect(base.allyLevel).toBe(100);
    expect(base.enemyLevel).toBe(300);
    expect(base.gateDifficulty).toBe(5);
    expect(base.difficultyApplication).toMatchObject({
      setting: 0, status: 'gate', applicable: true, applies: false, tier: 5, source: 'scenario', enemyLevel: 300, allyLevel: 100,
    });

    const overridden = resolveSimScenario(opts({ scenario: 'library', scenarioId: 'gate:4080:d1', difficulty: 7 }), data, index);
    expect(overridden.category).toBe('gate');
    expect(overridden.allyLevel).toBe(100);
    expect(overridden.enemyLevel).toBe(500);
    expect(overridden.gateDifficulty).toBe(7);
    expect(overridden.difficultyApplication).toMatchObject({
      setting: 7, status: 'gate', applicable: true, applies: true, tier: 7, isOverride: true, source: 'override',
      allyLevel: 100, enemyLevel: 500, indirectDamageReductionPct: 65,
    });
    expect(overridden.warnings.join(' ')).toContain('Difficulty override D7');

    const d10 = resolveSimScenario(opts({ scenario: 'library', scenarioId: 'gate:alexandria:d10', difficulty: 10 }), data, index);
    expect(d10.enemyLevel).toBe(1500);
    expect(d10.gateDifficulty).toBe(10);
  });

  it('non-Gate scenarios report not-applicable and never scale enemies (no invented difficulty)', () => {
    const ids = ['realm:pack:amalgam-gardens:rd64', 'nether:proxy:kiichi:t1', 'falsegod:proxy:saint-althea', 'master:efreet'];
    for (const scenarioId of ids) {
      const off = resolveSimScenario(opts({ scenario: 'library', scenarioId, difficulty: 0, level: 120 }), data, index);
      const on = resolveSimScenario(opts({ scenario: 'library', scenarioId, difficulty: 9, level: 120 }), data, index);
      expect(on.enemyLevel, scenarioId).toBe(off.enemyLevel);
      expect(on.allyLevel, scenarioId).toBe(off.allyLevel);
      expect(on.waves, scenarioId).toEqual(off.waves);
      expect(on.difficultyApplication).toMatchObject({ setting: 9, status: 'not-applicable', applicable: false, applies: false, tier: null });
      expect(on.warnings.join(' ')).toContain('Gate of the Gods D1-D10 only');
      expect(describeScenario(on).badges).toContain('Difficulty N/A · Gate only');
    }
    const custom = resolveSimScenario(opts({ scenario: 'custom', difficulty: 5, encounter: { waves: [[{ creatureId: 'creature:asura-bonebreaker' }]] } }), data, index);
    expect(custom.difficultyApplication?.status).toBe('not-applicable');
    expect(custom.warnings.join(' ')).toContain('Gate of the Gods D1-D10 only');
  });

  it('exposes Settings/Run override helpers', () => {
    expect(resolveDifficultyApplication({ setting: 4 }).status).toBe('not-applicable');
    expect(resolveDifficultyApplication({ setting: 4, category: 'realm' }).status).toBe('not-applicable');
    expect(resolveDifficultyApplication({ setting: 0, category: 'realm' }).status).toBe('none');
    const fromSettings = resolveDifficultyOverride({ settingsDefault: 3, runOverride: null, category: 'gate', scenarioId: 'gate:4080:d1', scenarioDifficulty: 1 });
    expect(fromSettings.value).toBe(3);
    expect(fromSettings.source).toBe('settings');
    expect(fromSettings.application?.tier).toBe(3);
    expect(fromSettings.application?.enemyLevel).toBe(200);
    const fromRun = resolveDifficultyOverride({ settingsDefault: 3, runOverride: 0, category: 'gate', scenarioId: 'gate:4080:d1', scenarioDifficulty: 1 });
    expect(fromRun.value).toBe(0);
    expect(fromRun.source).toBe('run');
    expect(fromRun.application?.tier).toBe(1);
    const base = opts();
    const next = applyDifficultyOverride(base, 8);
    expect(next.difficulty).toBe(8);
    expect(base.difficulty).toBe(0);
    const merged = withSimOverrides(base, { difficulty: 5, instability: 2, objective: 'no-loss', survivalTurns: 9 });
    expect(merged).toMatchObject({ difficulty: 5, instability: 2, objective: 'no-loss', survivalTurns: 9 });
  });

  it('normalizes new settings fields safely', () => {
    const clamped = normalizeSimOptions({ ...DEFAULT_SIM_OPTIONS, difficulty: 99, instability: -2, objective: 'survival', survivalTurns: 99 });
    expect(clamped.difficulty).toBe(10);
    expect(clamped.instability).toBe(0);
    expect(clamped.objective).toBe('survival');
    expect(clamped.survivalTurns).toBe(20);
    const bogus = normalizeSimOptions({ objective: 'weird' });
    expect(bogus.objective).toBe('clear');
  });
});

describe('Realm Instability 0-5 partially modeled status', () => {
  it('normalizes 0-5 and exposes partially_modeled metadata: fusion approx + property count only', () => {
    expect(normalizeInstabilityLevel(-5)).toBe(0);
    expect(normalizeInstabilityLevel(9)).toBe(5);
    expect(normalizeInstabilityLevel('3')).toBe(3);
    const meta = resolveInstabilityMetadata(3);
    expect(meta.status).toBe('partially_modeled');
    expect(meta.level).toBe(3);
    expect(meta.scale).toMatchObject({ min: 0, max: 5, off: 0 });
    expect(meta.statusLabel).toBe(INSTABILITY_NOT_MODELED_LABEL);
    expect(meta.appliesToSimulation).toBe(true);
    expect(meta.fusionChancePct).toBe(45);
    expect(meta.extraRealmProperties).toBe(6);
    expect(meta.modifiers.map((m) => m.id)).toEqual(['enemy-fusion-chance', 'realm-properties']);
    expect(meta.rewardEffectsModeled).toBe(false);
    expect(meta.documentedEffects.map((e) => e.id)).toEqual(expect.arrayContaining([
      'cross-realm-spawns', 'more-stronger-realm-properties', 'enemy-fusion-chance', 'greater-rewards', 'gate-key-fragments',
    ]));
    const fusion = meta.documentedEffects.find((e) => e.id === 'enemy-fusion-chance')!;
    expect(fusion.modeled).toBe(true);
    expect(fusion.modeling).toBe('modeled-approximation');
    expect(meta.documentedEffects.filter((e) => e.id !== 'enemy-fusion-chance').every((e) => e.modeled === false)).toBe(true);
    expect(meta.documentedEffects.every((e) => e.magnitudeDocumented === false)).toBe(true);
    expect(meta.sources.some((s) => s.text.includes('set from 1 to 5'))).toBe(true);
    expect(meta.neverSubstitute.toLowerCase()).toContain('nemesis');
    expect(meta.neverSubstitute.toLowerCase()).toContain('never');
    expect(meta.researchFile).toBe('pipeline/instability_research.json');
    expect(instabilityOptions().every((o) => o.status === 'partially_modeled')).toBe(true);
    expect(describeInstability(0)).toBe('Instability 0 (Off)');
    expect(describeInstability(4)).toContain('enemy fusion ~60% (modeled approx)');
    expect(instabilityStatusSummary(2)).toMatchObject({ status: 'partially_modeled', level: 2, appliesToSimulation: true });
    expect(instabilityStatusSummary(2).modifiers).toHaveLength(2);
    expect(resolveInstabilityMetadata(0).appliesToSimulation).toBe(false);
    expect(resolveInstabilityMetadata(0).modifiers).toEqual([]);
  });

  it('adds no flat stat/level multiplier; fusion applies deterministically only to eligible non-boss enemies', () => {
    const gateOff = resolveSimScenario(opts({ scenario: 'library', scenarioId: 'gate:4080:d5', instability: 0 }), data, index);
    const gateOn = resolveSimScenario(opts({ scenario: 'library', scenarioId: 'gate:4080:d5', instability: 3 }), data, index);
    expect(gateOn.enemyLevel).toBe(gateOff.enemyLevel);
    expect(gateOn.allyLevel).toBe(gateOff.allyLevel);
    expect(gateOn.waves).toEqual(gateOff.waves); // gate is not auto-fused
    expect(gateOff.instability?.status).toBe('partially_modeled');
    expect(gateOff.instability?.level).toBe(0);
    expect(gateOn.instability?.level).toBe(3);
    expect(gateOn.instability?.modifiers).toHaveLength(2);
    expect(gateOn.unmodeled.length).toBeGreaterThan(gateOff.unmodeled.length);
    expect(gateOn.unmodeled.join(' ')).toContain('Realm Properties');
    expect(gateOn.warnings.join(' ')).toContain('Realm Instability 3 is partially modeled');
    expect(gateOn.warnings.join(' ')).toContain('no flat enemy stat/level multiplier');
    expect(gateOff.warnings.join(' ')).not.toContain('Realm Instability');
    expect(describeScenario(gateOn).badges.some((b) => b.startsWith('Instability 3 · fusion ~45%'))).toBe(true);
    // Never substitutes reference nemesis modifiers or realm property labels.
    const blob = JSON.stringify(gateOn.instability);
    expect(blob).not.toContain('Agile');
    expect(blob).not.toContain('realmprop_');

    // Custom non-boss encounter at Instability 5: deterministic fusions with real creatures in the wave.
    const customOpts = (instability: number) => opts({
      scenario: 'custom',
      instability,
      level: 100,
      encounter: {
        waves: [[
          { creatureId: 'creature:asura-bonebreaker' },
          { creatureId: 'creature:ace-luckmantria' },
          { creatureId: 'creature:club-luckmantria' },
          { creatureId: 'creature:diamond-luckmantria' },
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
    // Bosses are excluded from auto-fusion.
    const boss = resolveSimScenario(opts({
      scenario: 'custom',
      instability: 5,
      encounter: { waves: [[
        { creatureId: 'creature:asura-bonebreaker', isBoss: true },
        { creatureId: 'creature:ace-luckmantria' },
      ]] },
    }), data, index);
    expect(boss.waves[0]![0]!.fusionId ?? null).toBeNull();
  });
});

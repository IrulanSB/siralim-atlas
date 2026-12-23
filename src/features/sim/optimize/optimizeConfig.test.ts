import { describe, expect, it } from 'vitest';
import { DEFAULT_SIM_OPTIONS, OPTIMIZER_MOVES } from '../../../lib/sim/types';
import type { OptimizeConfig } from '../../../lib/sim/optimizerTypes';
import {
  ADVANCED_SETUP_DEFAULT_OPEN, ALL_MOVES_OFF, ALL_MOVES_ON, DEFAULT_GOAL_PRESET, GOAL_DEFS, GOAL_PRESETS,
  GOAL_PRESET_IDS, LOCK_KEYS, MAX_RD, OPTIMIZE_CONFIG_SECTION_ORDER, advancedSummary, enabledMoveCount,
  goalPresetLabel, goalWeightEntries, goalWeightsSummary, mergeRestoredConfig, normalizeConstraints,
  normalizeLocks, optimizeConfigKey, requestSignature,
} from './optimizeConfig';

function baseConfig(): OptimizeConfig {
  return {
    version: 1,
    sim: { ...DEFAULT_SIM_OPTIONS, level: 100, horizon: 5, realmDepth: 1 },
    goals: { damage: 8, ttk: 5, survivability: 4, consistency: 3, speed: 2, acquisition: 0, control: 3 },
    preset: DEFAULT_GOAL_PRESET,
    moves: { ...ALL_MOVES_ON },
    fusionPolicy: 'prefer',
    gearPolicy: 'free',
    partnerPoolScope: 'same',
    candidateMode: 'all',
    customPoolIds: [],
    specMode: 'lock',
    allowedSpecIds: null,
    softCost: false,
    hardRdEnabled: false,
    hardRd: 240,
    maxCostEnabled: false,
    maxCost: 100000,
    constraints: normalizeConstraints(undefined),
    locks: {},
    stageId: null,
    gearCaps: null,
  };
}

describe('optimizeConfig defaults', () => {
  it('defines goal-first presets in the locked order', () => {
    expect(GOAL_PRESETS.map((p) => p.label)).toEqual(['Balanced', 'Max damage', 'Safe', 'Control', 'Budget']);
    expect(GOAL_PRESET_IDS).toEqual(['balanced', 'damage', 'safe', 'control', 'budget']);
    expect(DEFAULT_GOAL_PRESET).toBe('balanced');
    expect(goalPresetLabel('balanced')).toBe('Balanced');
    expect(goalPresetLabel('budget')).toBe('Budget');
    expect(goalPresetLabel('custom')).toBe('Custom weights');
    expect(goalPresetLabel('unknown')).toBe('Custom weights');
    expect(GOAL_PRESETS.find((p) => p.id === 'budget')).toMatchObject({ softCost: true, hardRd: true });
    expect(GOAL_PRESETS.filter((p) => p.id !== 'budget').every((p) => !p.softCost && !p.hardRd)).toBe(true);
    expect(GOAL_DEFS.map((d) => d.id)).toEqual(['damage', 'ttk', 'speed', 'survivability', 'control', 'consistency', 'acquisition']);
  });

  it('defaults all 9 move groups on with All/None constants', () => {
    expect(OPTIMIZER_MOVES).toHaveLength(9);
    expect(Object.keys(ALL_MOVES_ON).sort()).toEqual(OPTIMIZER_MOVES.map((m) => m.id).sort());
    expect(Object.values(ALL_MOVES_ON).every(Boolean)).toBe(true);
    expect(Object.values(ALL_MOVES_OFF).every((v) => v === false)).toBe(true);
    expect(enabledMoveCount(ALL_MOVES_ON)).toBe(9);
    expect(enabledMoveCount(ALL_MOVES_OFF)).toBe(0);
    expect(enabledMoveCount({ ...ALL_MOVES_ON, roster: false, cards: false })).toBe(7);
    expect(LOCK_KEYS.length).toBeGreaterThan(0);
  });

  it('uses goal-first config section order and collapsed Advanced setup', () => {
    expect(OPTIMIZE_CONFIG_SECTION_ORDER).toEqual(['goal', 'pool', 'moves', 'scoring', 'advanced']);
    expect(ADVANCED_SETUP_DEFAULT_OPEN).toBe(false);
    expect(MAX_RD).toBe(600);
  });

  it('summarizes current goal weights for the Scoring summary', () => {
    const entries = goalWeightEntries({ damage: 10, ttk: 4, survivability: 1, consistency: 1, speed: 1, acquisition: 0, control: 2 });
    expect(entries).toHaveLength(7);
    expect(entries[0]).toMatchObject({ id: 'damage', short: 'Damage', value: 10 });
    const summary = goalWeightsSummary({ damage: 8, ttk: 5, survivability: 4, consistency: 3, speed: 2, acquisition: 0, control: 3 });
    expect(summary).toContain('Damage 8');
    expect(summary).toContain('TTK 5');
    expect(summary).toContain('Control 3');
  });

  it('normalizes restored configs and rejects invalid values', () => {
    const base = baseConfig();
    const restored = mergeRestoredConfig(base, {
      ...base,
      sim: { ...base.sim, level: 250 },
      preset: 'safe',
      moves: { ...ALL_MOVES_ON, roster: false } as never,
      fusionPolicy: 'bogus' as never,
      gearPolicy: 'upgrade',
      partnerPoolScope: 'current',
      hardRdEnabled: true,
      hardRd: 9999,
      maxCostEnabled: true,
      maxCost: -50,
      specMode: 'choose',
      allowedSpecIds: ['spec:one', 42 as unknown as string],
      constraints: { requiredCreatures: ['Efreet', 7 as unknown as string] } as never,
      locks: { creature: [true, false, 'yes' as unknown as boolean], rest: [true] } as never,
      stageId: 'not-a-stage' as never,
    });
    expect(restored.sim.level).toBe(250);
    expect(restored.preset).toBe('safe');
    expect(restored.moves.roster).toBe(false);
    expect(restored.moves.fusions).toBe(true);
    expect(restored.fusionPolicy).toBe('prefer');
    expect(restored.gearPolicy).toBe('upgrade');
    expect(restored.partnerPoolScope).toBe('current');
    expect(restored.hardRd).toBe(MAX_RD);
    expect(restored.maxCost).toBe(0);
    expect(restored.specMode).toBe('choose');
    expect(restored.allowedSpecIds).toEqual(['spec:one']);
    expect(restored.constraints.requiredCreatures).toEqual(['Efreet']);
    expect(restored.locks.creature).toEqual([true, false, false, false, false, false]);
    expect(Object.keys(restored.locks)).toEqual(['creature']);
    expect(restored.stageId).toBeNull();
    expect(mergeRestoredConfig(base, null)).toBe(base);
  });

  it('builds stable config/request keys and compact advanced summaries', () => {
    const base = baseConfig();
    expect(optimizeConfigKey(base)).toBe(optimizeConfigKey(baseConfig()));
    expect(optimizeConfigKey({ ...base, preset: 'safe' })).not.toBe(optimizeConfigKey(base));
    const locks = normalizeLocks({ creature: [true] });
    expect(locks.creature).toEqual([true, false, false, false, false, false]);
    expect(normalizeConstraints({ bannedTraits: ['Smolder'] }).bannedTraits).toEqual(['Smolder']);
    const meta = advancedSummary({
      sim: { level: 100, realmDepth: 3 },
      gearPolicy: 'Optimize freely',
      partnerPoolScope: 'same',
      fusePolicy: 'prefer',
      hardRdEnabled: true,
      hardRd: 240,
      stageId: null,
      partnerLabel: 'Same as pool',
      fuseLabel: 'Prefer fusions',
    });
    expect(meta).toContain('Lv 100');
    expect(meta).toContain('RD 3');
    expect(meta).toContain('Gear: Optimize freely');
    expect(meta).toContain('Partner: Same as pool');
    expect(meta).toContain('Fusion: Prefer fusions');
    expect(meta).toContain('Hard RD ≤ 240');
    expect(typeof requestSignature).toBe('function');
  });
});

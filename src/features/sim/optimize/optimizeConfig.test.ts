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
  it('defines real-strategy goal presets with plain-language goal and sacrifices', () => {
    expect(GOAL_PRESETS.map((p) => p.label)).toEqual([
      'Balanced', 'Never die', 'Turn-0 clear', 'Speed farm', 'Boss killer',
      'DoT / attrition', 'Stat stack', 'Multi-cast & extra turns', 'Dodge / control lock', 'Minions / tribal',
    ]);
    expect(GOAL_PRESET_IDS).toEqual([
      'balanced', 'never-die', 'turn0-clear', 'speed-farm', 'boss-killer',
      'dot-attrition', 'stat-stack', 'multi-cast', 'dodge-control', 'minions-tribal',
    ]);
    expect(DEFAULT_GOAL_PRESET).toBe('balanced');
    expect(goalPresetLabel('balanced')).toBe('Balanced');
    expect(goalPresetLabel('never-die')).toBe('Never die');
    expect(goalPresetLabel('custom')).toBe('Custom weights');
    expect(goalPresetLabel('unknown')).toBe('Custom weights');
    const neverDie = GOAL_PRESETS.find((p) => p.id === 'never-die')!;
    expect(neverDie.weights).toMatchObject({ survivability: 8, worstSurvival: 10 });
    expect(neverDie.objective).toBe('no-loss');
    expect(neverDie.tagline).toContain('zero deaths');
    expect(neverDie.sacrifices.length).toBeGreaterThan(3);
    expect(GOAL_PRESETS.find((p) => p.id === 'turn0-clear')!.weights.ttk).toBe(10);
    expect(GOAL_PRESETS.every((p) => !p.softCost && !p.hardRd)).toBe(true);
    expect(GOAL_PRESETS.every((p) => p.tagline.length > 10 && p.sacrifices.length > 3)).toBe(true);
    expect(GOAL_DEFS.map((d) => d.id)).toEqual(['damage', 'ttk', 'speed', 'survivability', 'worstSurvival', 'control', 'consistency', 'acquisition']);
  });

  it('exposes All/None move-group constants (v4.2 default config selects none)', () => {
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
    expect(MAX_RD).toBe(99999);
  });

  it('summarizes current goal weights for the Scoring summary', () => {
    const entries = goalWeightEntries({ damage: 10, ttk: 4, survivability: 1, consistency: 1, speed: 1, acquisition: 0, control: 2 });
    expect(entries).toHaveLength(8);
    expect(entries[0]).toMatchObject({ id: 'damage', short: 'Damage', value: 10 });
    expect(entries.find((e) => e.id === 'worstSurvival')?.value).toBe(0);
    const summary = goalWeightsSummary({ damage: 8, ttk: 5, survivability: 4, consistency: 3, speed: 2, acquisition: 0, control: 3, worstSurvival: 6 });
    expect(summary).toContain('Damage 8');
    expect(summary).toContain('TTK 5');
    expect(summary).toContain('Control 3');
    expect(summary).toContain('Worst-case 6');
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
      hardRd: 999999,
      maxCostEnabled: true,
      maxCost: -50,
      specMode: 'choose',
      allowedSpecIds: ['spec:one', 42 as unknown as string],
      constraints: { requiredCreatures: ['Efreet', 7 as unknown as string] } as never,
      locks: { creature: [true, false, 'yes' as unknown as boolean], rest: [true] } as never,
      stageId: 'not-a-stage' as never,
    });
    expect(restored.sim.level).toBe(250);
    // v4.1 preset id 'safe' migrates to the nearest v4.2 preset and applies its objective/weights.
    expect(restored.preset).toBe('never-die');
    expect(restored.sim.objective).toBe('no-loss');
    expect(restored.goals.worstSurvival).toBe(10);
    expect(restored.moves.roster).toBe(false);
    expect(restored.moves.fusions).toBe(true);
    expect(restored.fusionPolicy).toBe('prefer');
    expect(restored.gearPolicy).toBe('upgrade');
    expect(restored.partnerPoolScope).toBe('current');
    expect(restored.hardRd).toBe(MAX_RD);
    expect(MAX_RD).toBe(99999);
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
    expect(meta).toContain('Artifact, Nether & gems: Optimize freely');
    expect(meta).toContain('Partner: Same as pool');
    expect(meta).toContain('Fusion: Prefer fusions');
    expect(meta).toContain('Hard RD ≤ 240');
    expect(typeof requestSignature).toBe('function');
  });
});

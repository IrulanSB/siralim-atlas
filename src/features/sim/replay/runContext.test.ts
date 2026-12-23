import { describe, expect, it } from 'vitest';
import { DEFAULT_SIM_OPTIONS } from '../../../lib/sim/types';
import {
  applyRunControlPatch,
  clearSucceeded,
  evaluateObjectiveOutcome,
  readFitScore,
  readRunControls as getRunControls,
  runOverrideSummary,
  RUN_ENGINE_CAPABILITIES,
} from './runContext';

const readRunControls = getRunControls;

describe('run overrides summary', () => {
  it('reports zero for untouched defaults and lists each changed field', () => {
    expect(runOverrideSummary(DEFAULT_SIM_OPTIONS, DEFAULT_SIM_OPTIONS)).toEqual({ count: 0, items: [] });
    const changed = {
      ...DEFAULT_SIM_OPTIONS,
      level: 200,
      horizon: 3,
      gearMode: 'max' as const,
      realmDepth: 240,
      enemyLevel: 450,
      dummy: { hp: 500000, defense: 12 },
      baseline: { ...DEFAULT_SIM_OPTIONS.baseline, mastery: true, knowledge: true },
    };
    const summary = runOverrideSummary(changed, DEFAULT_SIM_OPTIONS);
    expect(summary.count).toBe(8);
    expect(summary.items).toContain('Lv 200');
    expect(summary.items).toContain('3 turns');
    expect(summary.items).toContain('Max gear');
    expect(summary.items).toContain('RD 240');
    expect(summary.items).toContain('Enemy Lv 450');
    expect(summary.items).toContain('Dummy HP 500000');
    expect(summary.items).toContain('Dummy DEF 12');
    expect(summary.items).toContain('Baselines: Mastery, Knowledge C');
  });
});

describe('run controls adapter', () => {
  it('applies engine difficulty / objective / instability overrides and normalizes ranges', () => {
    expect(readRunControls(DEFAULT_SIM_OPTIONS)).toMatchObject({ difficulty: 0, objective: 'clear', instability: 0 });
    expect(RUN_ENGINE_CAPABILITIES).toMatchObject({ difficulty: true, objective: true, instability: true, benchmarkLadder: true });
    const diff = applyRunControlPatch(DEFAULT_SIM_OPTIONS, { difficulty: 7 });
    expect(diff.difficulty).toBe(7);
    expect(getRunControls(diff).difficulty).toBe(7);
    const noLoss = applyRunControlPatch(DEFAULT_SIM_OPTIONS, { objective: 'no-loss' });
    expect(noLoss.objective).toBe('no-loss');
    expect(runOverrideSummary(noLoss, DEFAULT_SIM_OPTIONS).items).toContain('Objective No-loss');
    const survival = applyRunControlPatch(DEFAULT_SIM_OPTIONS, { objective: 'survival', survivalTurns: 8 });
    expect(survival.objective).toBe('survival');
    expect(survival.survivalTurns).toBe(8);
    // Survival bumps the horizon so N turns can actually be evaluated.
    expect(survival.horizon).toBeGreaterThanOrEqual(8);
    const inst = applyRunControlPatch(DEFAULT_SIM_OPTIONS, { instability: 4 });
    expect(inst.instability).toBe(4);
    expect(runOverrideSummary(inst, DEFAULT_SIM_OPTIONS).items.join(' ')).toMatch(/Instability 4/);
    expect(readRunControls({ ...DEFAULT_SIM_OPTIONS, difficulty: 12, objective: 'survival', survivalTurns: 4, instability: 9 } as never))
      .toMatchObject({ difficulty: 10, objective: 'survival', survivalTurns: 4, instability: 5 });
  });
});

describe('objective pass/fail helper', () => {
  const base = {
    totalDamage: 20,
    targetHp: 20,
    enemyHpRemainingPct: 0,
    clearTurns: 2 as number | null,
    ttkTurns: 2 as number | null,
    waves: 2,
    wavesCleared: 2,
    deaths: 0,
    teamHpRemainingPct: 80,
    perTurn: [
      { turn: 1, damage: 10, damageTaken: 2, enemyHpRemainingPct: 50, teamHpRemainingPct: 92 },
      { turn: 2, damage: 10, damageTaken: 2, enemyHpRemainingPct: 0, teamHpRemainingPct: 80 },
    ],
  };

  it('evaluates clear, no-loss and survival objectives', () => {
    expect(clearSucceeded(base)).toBe(true);
    expect(evaluateObjectiveOutcome(base, 'clear', 5)).toMatchObject({ pass: true, label: 'PASS' });
    expect(evaluateObjectiveOutcome(base, 'no-loss', 5)).toMatchObject({ pass: true, label: 'PASS' });
    expect(evaluateObjectiveOutcome({ ...base, deaths: 1 }, 'no-loss', 5)).toMatchObject({ pass: false, label: 'FAIL' });
    expect(evaluateObjectiveOutcome(base, 'survival', 2)).toMatchObject({ pass: true, label: 'PASS' });
    // Engine rule (recent core fix): clearing early satisfies Survival N (clear OR survive N turns).
    expect(evaluateObjectiveOutcome(base, 'survival', 5)).toMatchObject({ pass: true, label: 'PASS' });
    const wiped = {
      ...base,
      clearTurns: null,
      ttkTurns: null,
      wavesCleared: 0,
      teamHpRemainingPct: 0,
      enemyHpRemainingPct: 60,
      perTurn: [{ turn: 1, damage: 8, damageTaken: 99, enemyHpRemainingPct: 60, teamHpRemainingPct: 0 }],
    };
    expect(evaluateObjectiveOutcome(wiped, 'survival', 5)).toMatchObject({ pass: false, label: 'FAIL' });
    expect(evaluateObjectiveOutcome({ ...base, clearTurns: null, wavesCleared: 1 }, 'clear', 5)).toMatchObject({ pass: false, label: 'FAIL' });
  });
});

describe('fit score adapter', () => {
  it('reads engine scores (0–1 or 0–100) and falls back honestly', () => {
    expect(readFitScore([{ fitScore: 0.86 }])).toEqual({ score: 86, label: 'Fit 86%' });
    expect(readFitScore([{ score: 72 }])).toEqual({ score: 72, label: 'Fit 72%' });
    expect(readFitScore([null, {}, { score: -1 }])).toEqual({ score: null, label: 'Rule-based pick' });
  });
});

import { describe, expect, it } from 'vitest';
import type { SimMetrics, SimOptions, SimTrace } from '../../../lib/sim/types';
import { DEFAULT_SIM_OPTIONS } from '../../../lib/sim/types';
import { buildReplayOutcome, replayTruncationMessage } from './outcome';

function metrics(patch: Partial<SimMetrics> = {}): SimMetrics {
  return {
    rng: 'expected',
    totalDamage: 100,
    damagePerTurn: [50, 50],
    perTurn: [
      { turn: 1, damage: 50, damageTaken: 0, enemyHpRemainingPct: 50, teamHpRemainingPct: 100 },
      { turn: 2, damage: 50, damageTaken: 0, enemyHpRemainingPct: 0, teamHpRemainingPct: 100 },
    ],
    ttkTurns: 2,
    targetHp: 100,
    enemyHpRemainingPct: 0,
    damageTaken: 0,
    healingDone: 0,
    teamHpRemainingPct: 100,
    deaths: 0,
    outcome: 'clear',
    firstActor: 'Ally',
    allyOrder: ['Ally'],
    breakdown: [],
    log: [],
    combatants: [
      { side: 'ally', name: 'Ally', klass: 'Chaos', slot: 0, base: { health: 100, attack: 10, intelligence: 10, defense: 0, speed: 10 }, final: { health: 100, attack: 10, intelligence: 10, defense: 0, speed: 10 }, maxHp: 100, hpRemaining: 100, spellGems: [], artifact: null, traits: [] },
      { side: 'enemy', name: 'Foe', klass: 'Death', slot: 0, base: { health: 100, attack: 10, intelligence: 10, defense: 0, speed: 1 }, final: { health: 100, attack: 10, intelligence: 10, defense: 0, speed: 1 }, maxHp: 100, hpRemaining: 0, spellGems: [], artifact: null, traits: [] },
    ],
    ...patch,
  };
}

function options(patch: Partial<SimOptions> = {}): SimOptions {
  return { ...DEFAULT_SIM_OPTIONS, horizon: 5, scenario: 'library', scenarioId: 'library:test', objective: 'clear', ...patch };
}

describe('mode-aware replay outcome banner', () => {
  it('reports CLEARED with turns/deaths/enemy HP and objective for the selected run', () => {
    const result = { options: options() };
    const info = buildReplayOutcome({
      metrics: metrics({ outcome: 'clear', clearTurns: 3, ttkTurns: 3, deaths: 0, enemyHpRemainingPct: 0, perTurn: [
        { turn: 1, damage: 40, damageTaken: 0, enemyHpRemainingPct: 60, teamHpRemainingPct: 100 },
        { turn: 2, damage: 40, damageTaken: 0, enemyHpRemainingPct: 20, teamHpRemainingPct: 100 },
        { turn: 3, damage: 20, damageTaken: 0, enemyHpRemainingPct: 0, teamHpRemainingPct: 100 },
      ] }),
      result,
      mode: 'expected',
    })!;
    expect(info.title).toBe('CLEARED');
    expect(info.tone).toBe('win');
    expect(info.turnsUsed).toBe(3);
    expect(info.totalTurns).toBe(3);
    expect(info.detail).toBe('3 turns · 0 deaths · Enemy HP 0%');
    expect(info.headline).toBe('CLEARED · 3 turns · 0 deaths · Enemy HP 0%');
    expect(info.modeTag).toBe('Expected run');
    expect(info.objective?.text).toBe('Clear PASS');
    expect(info.objective?.status).toBe('pass');
  });

  it('reports FAILED for timeout with reason "not cleared within N turns" and horizon turns', () => {
    const info = buildReplayOutcome({
      metrics: metrics({
        outcome: 'timeout',
        clearTurns: null,
        ttkTurns: null,
        enemyHpRemainingPct: 37,
        teamHpRemainingPct: 80,
        deaths: 1,
        perTurn: [
          { turn: 1, damage: 20, damageTaken: 5, enemyHpRemainingPct: 80, teamHpRemainingPct: 95 },
          { turn: 2, damage: 20, damageTaken: 5, enemyHpRemainingPct: 60, teamHpRemainingPct: 90 },
        ],
      }),
      result: { options: options({ horizon: 5 }) },
      mode: 'worst',
    })!;
    expect(info.title).toBe('FAILED');
    expect(info.tone).toBe('fail');
    expect(info.reason).toBe('not cleared within 5 turns');
    expect(info.detail).toContain('not cleared within 5 turns');
    expect(info.detail).toContain('Enemy HP 37%');
    expect(info.turnsUsed).toBe(5);
    expect(info.totalTurns).toBe(5);
    expect(info.modeTag).toBe('Worst case run');
    expect(info.objective?.text).toBe('Clear FAIL');
    expect(info.objective?.status).toBe('fail');
  });

  it('reports WIPED with all allies defeated on the wipe turn', () => {
    const info = buildReplayOutcome({
      metrics: metrics({
        outcome: 'wipe',
        clearTurns: null,
        ttkTurns: null,
        enemyHpRemainingPct: 62,
        teamHpRemainingPct: 0,
        deaths: 2,
        perTurn: [
          { turn: 1, damage: 10, damageTaken: 60, enemyHpRemainingPct: 90, teamHpRemainingPct: 40 },
          { turn: 2, damage: 10, damageTaken: 60, enemyHpRemainingPct: 80, teamHpRemainingPct: 0 },
        ],
      }),
      result: { options: options({ horizon: 5 }) },
      mode: 'expected',
    })!;
    expect(info.title).toBe('WIPED');
    expect(info.tone).toBe('wipe');
    expect(info.reason).toBe('all allies defeated');
    expect(info.detail).toContain('all allies defeated on turn 2');
    expect(info.detail).toContain('2 deaths');
    expect(info.turnsUsed).toBe(2);
    expect(info.totalTurns).toBe(2);
    expect(info.objective?.text).toBe('Clear FAIL');
  });

  it('follows the selected RNG mode (Best clear vs Worst wipe) and objective per mode', () => {
    const res = { options: options({ objective: 'no-loss' }) };
    const clearWithDeath = metrics({
      outcome: 'clear', clearTurns: 2, ttkTurns: 2, deaths: 1, enemyHpRemainingPct: 0,
    });
    const best = buildReplayOutcome({ metrics: clearWithDeath, result: res, mode: 'best' })!;
    expect(best.title).toBe('CLEARED');
    expect(best.modeTag).toBe('Best case run');
    expect(best.objective?.text).toBe('No-loss FAIL');

    const wiped = metrics({
      outcome: 'wipe', clearTurns: null, ttkTurns: null, deaths: 6, enemyHpRemainingPct: 45, teamHpRemainingPct: 0,
      perTurn: [{ turn: 1, damage: 5, damageTaken: 100, enemyHpRemainingPct: 45, teamHpRemainingPct: 0 }],
    });
    const worst = buildReplayOutcome({ metrics: wiped, result: res, mode: 'worst' })!;
    expect(worst.title).toBe('WIPED');
    expect(worst.modeTag).toBe('Worst case run');
    expect(worst.objective?.text).toBe('No-loss FAIL');
  });

  it('Survival N objective can PASS on a timeout when the party survived N turns', () => {
    const info = buildReplayOutcome({
      metrics: metrics({
        outcome: 'timeout', clearTurns: null, ttkTurns: null, enemyHpRemainingPct: 55, teamHpRemainingPct: 70,
        perTurn: [
          { turn: 1, damage: 10, damageTaken: 5, enemyHpRemainingPct: 80, teamHpRemainingPct: 90 },
          { turn: 2, damage: 10, damageTaken: 5, enemyHpRemainingPct: 70, teamHpRemainingPct: 80 },
          { turn: 3, damage: 10, damageTaken: 5, enemyHpRemainingPct: 55, teamHpRemainingPct: 70 },
        ],
      }),
      result: { options: options({ horizon: 3, objective: 'survival', survivalTurns: 3 }) },
      mode: 'expected',
    })!;
    expect(info.title).toBe('FAILED');
    expect(info.objective?.label).toBe('Survival 3');
    expect(info.objective?.status).toBe('pass');
    expect(info.objective?.text).toBe('Survival 3 PASS');
  });

  it('marks Training Dummy objective N/A and uses the engine truth for turns', () => {
    const dummyTrace: SimTrace = {
      events: [],
      combatants: [{ uid: 'enemy:dummy:0', side: 'enemy', slot: 0, wave: 0, name: 'Training Dummy', klass: 'Neutral', maxHp: 100, startHp: 100, isDummy: true }],
    };
    const info = buildReplayOutcome({
      metrics: metrics({
        outcome: 'clear', clearTurns: 2, ttkTurns: 2, deaths: 0, enemyHpRemainingPct: 0,
        perTurn: [{ turn: 1, damage: 50, damageTaken: 0, enemyHpRemainingPct: 50, teamHpRemainingPct: 100 }],
      }),
      result: { options: options({ scenario: 'dummy', scenarioId: null, horizon: 5 }) },
      mode: 'expected',
      trace: dummyTrace,
    })!;
    expect(info.isDummy).toBe(true);
    expect(info.title).toBe('CLEARED');
    expect(info.turnsUsed).toBe(2);
    expect(info.objective?.status).toBe('not-applicable');
    expect(info.objective?.text).toBe('Objective N/A');
  });

  it('builds truncation banner copy from the true outcome (never assumes a win)', () => {
    const truncatedTrace: SimTrace = { events: [], combatants: [], truncated: true, limit: 1200 };
    const cleared = buildReplayOutcome({
      metrics: metrics({ outcome: 'clear', clearTurns: 3, ttkTurns: 3, deaths: 0, enemyHpRemainingPct: 0 }),
      result: { options: options() },
      mode: 'expected',
      trace: truncatedTrace,
    })!;
    expect(cleared.truncated).toBe(true);
    expect(cleared.traceLimit).toBe(1200);
    expect(replayTruncationMessage(cleared)).toBe(
      'Trace truncated at 1,200 events — simulation outcome: CLEARED in 3 turns · 0 deaths · Enemy HP 0%',
    );

    const wiped = buildReplayOutcome({
      metrics: metrics({
        outcome: 'wipe', clearTurns: null, ttkTurns: null, deaths: 4, enemyHpRemainingPct: 48, teamHpRemainingPct: 0,
        perTurn: [{ turn: 1, damage: 5, damageTaken: 100, enemyHpRemainingPct: 48, teamHpRemainingPct: 0 }],
      }),
      result: { options: options() },
      mode: 'worst',
      trace: { ...truncatedTrace, limit: 6000 },
    })!;
    expect(wiped.title).toBe('WIPED');
    expect(replayTruncationMessage(wiped)).toBe(
      'Trace truncated at 6,000 events — simulation outcome: WIPED on turn 1 · 4 deaths · Enemy HP 48%',
    );

    const failed = buildReplayOutcome({
      metrics: metrics({
        outcome: 'timeout', clearTurns: null, ttkTurns: null, deaths: 1, enemyHpRemainingPct: 37, teamHpRemainingPct: 80,
        perTurn: [{ turn: 1, damage: 10, damageTaken: 5, enemyHpRemainingPct: 37, teamHpRemainingPct: 80 }],
      }),
      result: { options: options({ horizon: 5 }) },
      mode: 'expected',
      trace: truncatedTrace,
    })!;
    expect(replayTruncationMessage(failed)).toBe(
      'Trace truncated at 1,200 events — simulation outcome: FAILED · not cleared within 5 turns · 1 death · Enemy HP 37%',
    );
  });
});

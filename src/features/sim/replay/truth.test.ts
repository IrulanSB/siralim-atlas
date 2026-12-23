import { describe, expect, it } from 'vitest';
import type { SimTrace, SimTraceCombatant, SimTraceEvent } from '../../../lib/sim/types';
import { SIM_TRACE_FULL_MAX_EVENTS, SIM_TRACE_MAX_EVENTS } from '../../../lib/sim/types';
import {
  buildReplayPlan,
  causalKindForEvent,
  causalKindForNote,
} from './plan';

const combatants: SimTraceCombatant[] = [
  { uid: 'ally:0', side: 'ally', slot: 0, name: 'Asura', klass: 'Chaos', maxHp: 1000, startHp: 1000 },
  { uid: 'ally:1', side: 'ally', slot: 1, name: 'Shadow Reaper', klass: 'Death', maxHp: 1000, startHp: 1000 },
  { uid: 'enemy:w0:s0', side: 'enemy', slot: 0, wave: 0, name: 'Delirious Ghoul', klass: 'Death', maxHp: 2000, startHp: 2000 },
  { uid: 'enemy:w1:s0', side: 'enemy', slot: 0, wave: 1, name: 'Lich Priest', klass: 'Death', maxHp: 1500, startHp: 1500 },
];

function ev(seq: number, turn: number, patch: Partial<SimTraceEvent> & Pick<SimTraceEvent, 'kind' | 'actor' | 'actorSide'>): SimTraceEvent {
  return { seq, turn, ...patch };
}

describe('replay plan truth annotations', () => {
  it('marks enemy turn boundaries/phases and keeps real enemy cast names', () => {
    const trace: SimTrace = {
      combatants,
      events: [
        ev(0, 1, { kind: 'attack', actor: 'Asura', actorSide: 'ally', actorUid: 'ally:0', target: 'Delirious Ghoul', targetSide: 'enemy', targetUid: 'enemy:w0:s0', amount: 100, targetHp: 1900 }),
        ev(1, 1, { kind: 'attack', actor: 'Delirious Ghoul', actorSide: 'enemy', actorUid: 'enemy:w0:s0', target: 'Asura', targetSide: 'ally', targetUid: 'ally:0', amount: 50, targetHp: 950 }),
        ev(2, 1, { kind: 'cast', actor: 'Delirious Ghoul', actorSide: 'enemy', actorUid: 'enemy:w0:s0', target: 'Asura', targetSide: 'ally', targetUid: 'ally:0', spellName: 'Blight', action: 'casts Blight at', amount: 80, targetHp: 870 }),
        ev(3, 1, { kind: 'cast', actor: 'Shadow Reaper', actorSide: 'ally', actorUid: 'ally:1', target: 'Delirious Ghoul', targetSide: 'enemy', targetUid: 'enemy:w0:s0', spellName: 'Flame Lash', action: 'casts Flame Lash at', amount: 60, targetHp: 1840 }),
      ],
    };
    const plan = buildReplayPlan(trace);
    const [a, e1, e2, a2] = plan.beats;
    expect(a!.enemyTurnStart).toBe(false);
    expect(a!.enemyPhase).toBe(false);
    expect(e1!.enemyTurnStart).toBe(true);
    expect(e1!.enemyPhase).toBe(true);
    expect(e2!.enemyTurnStart).toBe(false);
    expect(e2!.enemyPhase).toBe(true);
    expect(e2!.spellName).toBe('Blight');
    expect(e2!.label).toContain('Delirious Ghoul casts Blight at Asura for 80');
    expect(a2!.enemyTurnStart).toBe(false);
    expect(a2!.enemyPhase).toBe(false);
    expect(a2!.label).toContain('Shadow Reaper casts Flame Lash at Delirious Ghoul for 60');
    expect(plan.traceLimit).toBe(SIM_TRACE_MAX_EVENTS);
  });

  it('carries causal control notes + kinds and appends them to narration', () => {
    expect(causalKindForNote('Confused → redirected to ally')).toBe('confused');
    expect(causalKindForNote('Confused → redirected to ally (weighted)')).toBe('confused');
    expect(causalKindForNote('Blinded → random target')).toBe('blind');
    expect(causalKindForNote('Blinded → random target (weighted)')).toBe('blind');
    expect(causalKindForNote('gem tier 15')).toBeNull();
    expect(causalKindForEvent({ control: 'confused', note: undefined })).toBe('confused');
    expect(causalKindForEvent({ note: 'Blinded → random target' })).toBe('blind');

    const trace: SimTrace = {
      combatants,
      events: [
        ev(0, 1, { kind: 'attack', actor: 'Asura', actorSide: 'ally', actorUid: 'ally:0', target: 'Shadow Reaper', targetSide: 'ally', targetUid: 'ally:1', amount: 120, targetHp: 880, control: 'confused', note: 'Confused → redirected to ally' }),
        ev(1, 1, { kind: 'attack', actor: 'Asura', actorSide: 'ally', actorUid: 'ally:0', target: 'Delirious Ghoul', targetSide: 'enemy', targetUid: 'enemy:w0:s0', amount: 90, targetHp: 1910, control: 'blind', note: 'Blinded → random target (weighted)' }),
      ],
    };
    const plan = buildReplayPlan(trace);
    expect(plan.beats[0]!.causalKind).toBe('confused');
    expect(plan.beats[0]!.label).toContain('Confused → redirected to ally');
    expect(plan.beats[1]!.causalKind).toBe('blind');
    expect(plan.beats[1]!.label).toContain('Blinded → random target (weighted)');
  });

  it('tracks dead units and records a custom trace cap', () => {
    const trace: SimTrace = {
      combatants,
      truncated: true,
      limit: SIM_TRACE_FULL_MAX_EVENTS,
      events: [
        ev(0, 1, { kind: 'death', actor: 'Asura', actorSide: 'ally', actorUid: 'ally:0', target: 'Delirious Ghoul', targetSide: 'enemy', targetUid: 'enemy:w0:s0', targetHp: 0, action: 'is defeated' }),
        ev(1, 1, { kind: 'attack', actor: 'Shadow Reaper', actorSide: 'ally', actorUid: 'ally:1', target: 'Lich Priest', targetSide: 'enemy', targetUid: 'enemy:w1:s0', amount: 40, targetHp: 1460 }),
      ],
    };
    const plan = buildReplayPlan(trace);
    expect(plan.truncated).toBe(true);
    expect(plan.traceLimit).toBe(SIM_TRACE_FULL_MAX_EVENTS);
    expect(plan.beats[0]!.deadAfter).toContain('enemy:w0:s0');
    expect(plan.beats[1]!.deadAfter).toContain('enemy:w0:s0');
    expect(plan.beats[0]!.hpAfter['enemy:w0:s0']).toBe(0);
    // Distinct waves remain available on combatants for the stage multi-wave indicator.
    expect(plan.combatants.filter((c) => c.side === 'enemy').map((c) => c.wave)).toEqual([0, 1]);
  });
});

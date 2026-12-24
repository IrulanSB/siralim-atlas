import { describe, expect, it } from 'vitest';
import type { SimTrace, SimTraceCombatant, SimTraceEvent } from '../../../lib/sim/types';
import { buildReplayPlan } from './plan';
import { buildReplayInsights } from './insights';

const combatants: SimTraceCombatant[] = [
  { uid: 'ally:0', side: 'ally', slot: 0, name: 'Ally One', klass: 'Chaos', creatureId: 'creature:a', level: 100, maxHp: 1000, startHp: 1000 },
  { uid: 'enemy:w0:s0', side: 'enemy', slot: 0, wave: 0, name: 'Boss One', klass: 'Death', creatureId: 'creature:c', level: 100, maxHp: 2000, startHp: 2000 },
];

function ev(seq: number, turn: number, patch: Partial<SimTraceEvent> & Pick<SimTraceEvent, 'kind' | 'actor' | 'actorSide'>): SimTraceEvent {
  return { seq, turn, ...patch };
}

const events: SimTraceEvent[] = [
  ev(0, 1, { kind: 'statusApply', actor: 'Ally One', actorSide: 'ally', actorUid: 'ally:0', actorSlot: 0, actorHp: 1000, target: 'Boss One', targetSide: 'enemy', targetUid: 'enemy:w0:s0', targetSlot: 0, targetHp: 2000, action: 'applies burning', statusId: 'burning', source: 'Trait: Test' }),
  ev(1, 1, { kind: 'attack', actor: 'Ally One', actorSide: 'ally', actorUid: 'ally:0', actorSlot: 0, actorHp: 1000, target: 'Boss One', targetSide: 'enemy', targetUid: 'enemy:w0:s0', targetSlot: 0, targetHp: 1500, action: 'attacks', amount: 500, source: 'Attack' }),
  ev(2, 1, { kind: 'cast', actor: 'Ally One', actorSide: 'ally', actorUid: 'ally:0', target: 'Boss One', targetSide: 'enemy', targetUid: 'enemy:w0:s0', targetHp: 1000, amount: 500, spellName: 'Trace Bolt', source: 'Spell: Trace Bolt' }),
  ev(3, 1, { kind: 'attack', actor: 'Boss One', actorSide: 'enemy', actorUid: 'enemy:w0:s0', target: 'Ally One', targetSide: 'ally', targetUid: 'ally:0', targetHp: 900, action: 'attacks', amount: 100, source: 'Attack' }),
  ev(4, 2, { kind: 'attack', actor: 'Ally One', actorSide: 'ally', actorUid: 'ally:0', target: 'Boss One', targetSide: 'enemy', targetUid: 'enemy:w0:s0', targetHp: 700, action: 'attacks', amount: 300, source: 'Attack' }),
  ev(5, 2, { kind: 'statusExpire', actor: 'Boss One', actorSide: 'enemy', actorUid: 'enemy:w0:s0', target: 'Boss One', targetSide: 'enemy', targetUid: 'enemy:w0:s0', targetHp: 700, action: 'status expires', statusId: 'burning' }),
];

describe('replay insights (trace truth charts)', () => {
  it('derives HP curves, damage recap, actor/source contributions and status counts from the plan', () => {
    const plan = buildReplayPlan({ events, combatants } as SimTrace);
    const ins = buildReplayInsights(plan);
    expect(ins.hasTrace).toBe(true);
    expect(ins.turns).toEqual([1, 2]);

    // Enemy lane 2000 -> 1500 -> 1000 -> 700 HP; ally 1000 -> 900.
    expect(ins.hpByTurn[0]!.enemyPct).toBe(50);
    expect(ins.hpByTurn[1]!.enemyPct).toBe(35);
    expect(ins.hpByTurn[0]!.allyPct).toBe(90);

    expect(ins.turnDamage.map((t) => t.dealt)).toEqual([1000, 300]);
    expect(ins.turnDamage.map((t) => t.taken)).toEqual([100, 0]);

    // Actor contribution: Ally One 500 + 500 + 300 = 1300; Boss One 100.
    expect(ins.damageByActor[0]).toMatchObject({ name: 'Ally One', side: 'ally', amount: 1300 });
    expect(ins.damageByActor.find((a) => a.name === 'Boss One')).toMatchObject({ amount: 100, side: 'enemy' });
    expect(ins.damageBySource.some((s) => s.label === 'Trace Bolt' && s.amount === 500)).toBe(true);
    expect(ins.damageByKind.find((k) => k.kind === 'attack')?.amount).toBe(900);
    expect(ins.damageByKind.find((k) => k.kind === 'spell')?.amount).toBe(500);

    // Burning is applied on turn 1 and expires on turn 2.
    expect(ins.statusesByTurn).toEqual([
      { turn: 1, ally: 0, enemy: 1 },
      { turn: 2, ally: 0, enemy: 0 },
    ]);
    expect(ins.totals).toMatchObject({ damageDealt: 1300, damageTaken: 100, statusApps: 1 });
  });

  it('handles empty traces without inventing data', () => {
    const ins = buildReplayInsights(buildReplayPlan(null));
    expect(ins.hasTrace).toBe(false);
    expect(ins.hpByTurn).toEqual([]);
    expect(ins.damageByActor).toEqual([]);
    expect(ins.statusesByTurn).toEqual([]);
  });
});

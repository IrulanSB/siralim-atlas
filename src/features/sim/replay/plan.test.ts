import { describe, expect, it, vi } from 'vitest';
import type { SimResult, SimTrace, SimTraceCombatant, SimTraceEvent } from '../../../lib/sim/types';
import {
  MAX_REPLAY_BEAT_MS,
  MIN_REPLAY_BEAT_MS,
  MIN_REPLAY_STEP_MS,
  baseDurationForKind,
  beatDurationMs,
  buildReplayPlan,
  causalKindForEvent,
  causalKindForNote,
  findBeatIndexBySeq,
  firstBeatIndexOfTurn,
  isBigReplayHit,
  loadReplaySpeed,
  normalizeReplaySpeed,
  replayModeDescription,
  replayTraceForMode,
  saveReplaySpeed,
  statusesAtBeat,
  turnAtBeat,
} from './plan';
import { buildReplayInsights } from './insights';
import { SIM_TRACE_FULL_MAX_EVENTS, SIM_TRACE_MAX_EVENTS } from '../../../lib/sim/types';

const combatants: SimTraceCombatant[] = [
  { uid: 'ally:0', side: 'ally', slot: 0, name: 'Ally One', klass: 'Chaos', creatureId: 'creature:a', level: 100, maxHp: 1000, startHp: 1000 },
  { uid: 'ally:1', side: 'ally', slot: 1, name: 'Ally Two', klass: 'Life', creatureId: 'creature:b', level: 100, maxHp: 1000, startHp: 1000 },
  { uid: 'enemy:w0:s0', side: 'enemy', slot: 0, wave: 0, name: 'Boss One', klass: 'Death', creatureId: 'creature:c', level: 100, maxHp: 2000, startHp: 2000, isBoss: true },
  { uid: 'enemy:w0:s1', side: 'enemy', slot: 1, wave: 0, name: 'Training Dummy', klass: 'Nature', creatureId: null, level: 1, maxHp: 5000, startHp: 5000, isDummy: true },
  { uid: 'enemy:w1:s0', side: 'enemy', slot: 0, wave: 1, name: 'Proxy Two', klass: 'Sorcery', creatureId: null, level: null, maxHp: 800, startHp: 800, isProxy: true },
  { uid: 'unused:ally', side: 'ally', slot: null, name: 'Bench Ally', klass: 'Nature', level: 1, maxHp: 10, startHp: 10 },
];

function ev(seq: number, turn: number, patch: Partial<SimTraceEvent> & Pick<SimTraceEvent, 'kind' | 'actor' | 'actorSide'>): SimTraceEvent {
  return { seq, turn, ...patch };
}

const events: SimTraceEvent[] = [
  ev(0, 1, { kind: 'statusApply', actor: 'Ally One', actorSide: 'ally', actorUid: 'ally:0', actorSlot: 0, actorHp: 1000, target: 'Boss One', targetSide: 'enemy', targetUid: 'enemy:w0:s0', targetSlot: 0, targetHp: 2000, action: 'applies burning', statusId: 'burning', source: 'Trait: Test', approx: true }),
  ev(1, 1, { kind: 'attack', actor: 'Ally One', actorSide: 'ally', actorUid: 'ally:0', actorSlot: 0, actorHp: 1000, target: 'Boss One', targetSide: 'enemy', targetUid: 'enemy:w0:s0', targetSlot: 0, targetHp: 1500, action: 'attacks', amount: 500, source: 'Attack' }),
  ev(2, 1, { kind: 'crit', actor: 'Ally One', actorSide: 'ally', actorUid: 'ally:0', target: 'Boss One', targetSide: 'enemy', targetUid: 'enemy:w0:s0', targetHp: 1500, action: 'critical hit', amount: 500, crit: true }),
  ev(3, 1, { kind: 'cast', actor: 'Ally Two', actorSide: 'ally', actorUid: 'ally:1', actorSlot: 1, actorHp: 1000, target: 'Boss One', targetSide: 'enemy', targetUid: 'enemy:w0:s0', targetSlot: 0, targetHp: 800, action: 'casts at', amount: 700, spellName: 'Trace Bolt', source: 'Spell: Trace Bolt' }),
  ev(4, 1, { kind: 'death', actor: 'Ally Two', actorSide: 'ally', actorUid: 'ally:1', target: 'Boss One', targetSide: 'enemy', targetUid: 'enemy:w0:s0', targetSlot: 0, targetHp: 0, action: 'is defeated', source: 'Spell: Trace Bolt' }),
  ev(5, 1, { kind: 'revive', actor: 'Ally Two', actorSide: 'ally', actorUid: 'ally:1', target: 'Boss One', targetSide: 'enemy', targetUid: 'enemy:w0:s0', targetSlot: 0, targetHp: 300, action: 'is resurrected', amount: 300, source: 'Rebirth' }),
  ev(6, 1, { kind: 'heal', actor: 'Ally Two', actorSide: 'ally', actorUid: 'ally:1', target: 'Ally One', targetSide: 'ally', targetUid: 'ally:0', targetSlot: 0, targetHp: 1000, action: 'heals', amount: 120, source: 'Spell: Mend' }),
  ev(7, 1, { kind: 'barrier', actor: 'Ally Two', actorSide: 'ally', actorUid: 'ally:1', target: 'Ally Two', targetSide: 'ally', targetUid: 'ally:1', targetSlot: 1, targetHp: 1000, action: 'grants Barrier', amount: 200, statusId: 'barrier' }),
  ev(8, 1, { kind: 'statusTick', actor: 'Ally One', actorSide: 'ally', actorUid: 'ally:0', target: 'Boss One', targetSide: 'enemy', targetUid: 'enemy:w0:s0', targetHp: 260, action: 'takes Burning damage', amount: 40, statusId: 'burning' }),
  ev(9, 1, { kind: 'statusExpire', actor: 'Boss One', actorSide: 'enemy', actorUid: 'enemy:w0:s0', target: 'Boss One', targetSide: 'enemy', targetUid: 'enemy:w0:s0', targetHp: 260, action: 'status expires', statusId: 'burning', note: 'expire' }),
  ev(10, 1, { kind: 'attack', actor: 'Training Dummy', actorSide: 'enemy', actorUid: 'enemy:w0:s1', target: 'Ally One', targetSide: 'ally', targetUid: 'ally:0', targetHp: 920, action: 'attacks', amount: 80, source: 'Attack' }),
  ev(11, 1, { kind: 'dodge', actor: 'Training Dummy', actorSide: 'enemy', actorUid: 'enemy:w0:s1', target: 'Ally Two', targetSide: 'ally', targetUid: 'ally:1', action: 'dodges', dodge: true }),
  ev(12, 1, { kind: 'summon', actor: 'Ally Two', actorSide: 'ally', actorUid: 'ally:1', action: 'summons Zombies', amount: 2, source: 'Trait: Necro' }),
  ev(13, 1, { kind: 'extraTurn', actor: 'Ally One', actorSide: 'ally', actorUid: 'ally:0', action: 'gains an extra turn', amount: 1 }),
  ev(14, 1, { kind: 'timeline', actor: 'Proxy Two', actorSide: 'enemy', actorUid: 'enemy:w1:s0', action: 'moves to bottom of Timeline' }),
  ev(15, 1, { kind: 'proc', actor: 'Ally One', actorSide: 'ally', actorUid: 'ally:0', source: 'Trait: Test', note: 'trigger: battle_start', approx: true }),
  ev(16, 2, { kind: 'other', actor: 'System', actorSide: 'system', action: 'Something happened', amount: 5 }),
  ev(17, 2, { kind: 'attack', actor: 'Ally One', actorSide: 'ally', actorSlot: 0, target: 'Ghost', targetSide: 'enemy', targetUid: 'enemy:missing', action: 'attacks', amount: 25 }),
  ev(18, 2, { kind: 'other', actor: 'Enemy Two', actorSide: 'enemy', actorSlot: 0, target: 'Ally One', targetSide: 'ally', action: 'defends', targetSlot: 0 }),
];

const trace: SimTrace = { events, combatants };

describe('replay plan: trace → deterministic scene plan', () => {
  it('handles missing or empty traces gracefully', () => {
    const missing = buildReplayPlan(null);
    expect(missing.hasTrace).toBe(false);
    expect(missing.beats).toEqual([]);
    expect(missing.turns).toEqual([]);
    expect(missing.lanes).toEqual([]);
    const empty = buildReplayPlan({ events: [], combatants });
    expect(empty.hasTrace).toBe(true);
    expect(empty.beats).toEqual([]);
    expect(empty.maxTurn).toBe(0);
    expect(turnAtBeat(empty, 99)).toBe(1);
    expect(findBeatIndexBySeq(empty, 4)).toBe(0);
  });

  it('keeps every event as a beat with seq/turn order, tones and flags', () => {
    const plan = buildReplayPlan(trace);
    expect(plan.hasTrace).toBe(true);
    expect(plan.beats).toHaveLength(events.length);
    expect(plan.beats.map((b) => b.seq)).toEqual(events.map((e) => e.seq));
    expect(plan.beats.map((b) => b.index)).toEqual(events.map((_, i) => i));

    const bySeq = new Map(plan.beats.map((b) => [b.seq, b]));
    expect(bySeq.get(0)!.kind).toBe('statusApply');
    expect(bySeq.get(0)!.tone).toBe('status');
    expect(bySeq.get(0)!.approx).toBe(true);
    expect(bySeq.get(0)!.actorKey).toBe('ally:0');
    expect(bySeq.get(0)!.targetKey).toBe('enemy:w0:s0');
    expect(bySeq.get(0)!.label).toContain('Ally One');
    expect(bySeq.get(0)!.label).toContain('Boss One');

    expect(bySeq.get(1)!.tone).toBe('damage');
    expect(bySeq.get(1)!.isDamage).toBe(true);
    expect(bySeq.get(1)!.amount).toBe(500);
    expect(bySeq.get(2)!.tone).toBe('crit');
    expect(bySeq.get(2)!.crit).toBe(true);
    expect(bySeq.get(3)!.tone).toBe('damage');
    expect(bySeq.get(3)!.spellName).toBe('Trace Bolt');
    expect(bySeq.get(3)!.label).toContain('Trace Bolt');
    expect(bySeq.get(4)!.tone).toBe('death');
    expect(bySeq.get(4)!.actorKey).toBe('ally:1');
    expect(bySeq.get(4)!.targetKey).toBe('enemy:w0:s0');
    expect(bySeq.get(5)!.tone).toBe('revive');
    expect(bySeq.get(6)!.tone).toBe('heal');
    expect(bySeq.get(6)!.isHeal).toBe(true);
    expect(bySeq.get(6)!.isDamage).toBe(false);
    expect(bySeq.get(7)!.tone).toBe('barrier');
    expect(bySeq.get(7)!.isBarrier).toBe(true);
    expect(bySeq.get(8)!.tone).toBe('damage');
    expect(bySeq.get(8)!.isDamage).toBe(true);
    expect(bySeq.get(9)!.tone).toBe('neutral');
    expect(bySeq.get(10)!.tone).toBe('damage');
    expect(bySeq.get(11)!.tone).toBe('dodge');
    expect(bySeq.get(11)!.dodge).toBe(true);
    expect(bySeq.get(12)!.tone).toBe('summon');
    expect(bySeq.get(13)!.tone).toBe('turn');
    expect(bySeq.get(14)!.tone).toBe('turn');
    expect(bySeq.get(15)!.tone).toBe('neutral');
    expect(bySeq.get(16)!.tone).toBe('neutral');
    expect(bySeq.get(16)!.actorKey).toBeNull();
    expect(bySeq.get(16)!.approx).toBe(false);

    // Cast with no damage amount is a cast beat without damage.
    const castOnly = buildReplayPlan({
      combatants,
      events: [ev(0, 1, { kind: 'cast', actor: 'Ally One', actorSide: 'ally', actorUid: 'ally:0', spellName: 'Buff', action: 'casts Buff' })],
    });
    expect(castOnly.beats[0]!.tone).toBe('turn');
    expect(castOnly.beats[0]!.isDamage).toBe(false);

    // Status tick healing reads as heal tone.
    const healTick = buildReplayPlan({
      combatants,
      events: [ev(0, 1, { kind: 'statusTick', actor: 'Ally One', actorSide: 'ally', actorUid: 'ally:0', target: 'Ally One', targetSide: 'ally', targetUid: 'ally:0', action: 'Mending heals', amount: 30, statusId: 'mending' })],
    });
    expect(healTick.beats[0]!.tone).toBe('heal');
    expect(healTick.beats[0]!.isHeal).toBe(true);
  });

  it('resolves actors/targets by uid, then side+slot, then name; handles unknown targets', () => {
    const plan = buildReplayPlan(trace);
    // seq 17: missing actor uid, resolved via actorSide + actorSlot; unknown target uid + unknown name → null
    const b17 = plan.beats.find((b) => b.seq === 17)!;
    expect(b17.actorKey).toBe('ally:0');
    expect(b17.targetKey).toBeNull();
    expect(b17.targetSide).toBe('enemy');
    expect(b17.targetKeys).toEqual([]);
    // seq 18: enemy wave ambiguity for slot 0 resolved by name ("Enemy Two" unknown; slot picks first enemy wave 0)
    const b18 = plan.beats.find((b) => b.seq === 18)!;
    expect(b18.actorKey).toBe('enemy:w0:s0');
    expect(b18.targetKey).toBe('ally:0');
    // wave metadata prefers enemy target's wave (Proxy Two wave 1 on timeline move has no target → actor wave 1)
    expect(plan.beats.find((b) => b.seq === 14)!.wave).toBe(1);
    expect(plan.beats.find((b) => b.seq === 1)!.wave).toBe(0);
  });

  it('tracks post-event HP, deaths, revives and lane curves', () => {
    const plan = buildReplayPlan(trace);
    const bySeq = new Map(plan.beats.map((b) => [b.seq, b]));
    expect(bySeq.get(1)!.hpAfter['enemy:w0:s0']).toBe(1500);
    expect(bySeq.get(3)!.hpAfter['enemy:w0:s0']).toBe(800);
    expect(bySeq.get(4)!.hpAfter['enemy:w0:s0']).toBe(0);
    expect(bySeq.get(4)!.deadAfter).toContain('enemy:w0:s0');
    expect(bySeq.get(5)!.hpAfter['enemy:w0:s0']).toBe(300);
    expect(bySeq.get(5)!.deadAfter).not.toContain('enemy:w0:s0');
    expect(bySeq.get(6)!.hpAfter['ally:0']).toBe(1000);
    expect(bySeq.get(10)!.hpAfter['ally:0']).toBe(920);
    expect(bySeq.get(8)!.hpAfter['enemy:w0:s0']).toBe(260);

    const bossLane = plan.lanes.find((l) => l.key === 'enemy:w0:s0')!;
    expect(bossLane.hpPoints[0]!.beatIndex).toBe(-1);
    expect(bossLane.hpPoints[0]!.pct).toBe(100);
    expect(bossLane.finalHp).toBe(260);
    expect(bossLane.finalPct).toBeCloseTo(13, 5);
    expect(bossLane.minHpPct).toBe(0);
    expect(bossLane.deaths).toBe(1);
    expect(bossLane.revives).toBe(1);
    expect(bossLane.damaged).toBe(500 + 700 + 40);

    const allyLane = plan.lanes.find((l) => l.key === 'ally:0')!;
    expect(allyLane.finalHp).toBe(920);
    expect(allyLane.healed).toBe(120);

    // Marker coverage
    expect(bossLane.markers.some((m) => m.kind === 'death')).toBe(true);
    expect(bossLane.markers.some((m) => m.kind === 'revive')).toBe(true);
    expect(bossLane.markers.some((m) => m.kind === 'status' && m.statusId === 'burning' && m.approx)).toBe(true);
    expect(allyLane.markers.some((m) => m.kind === 'heal' && m.amount === 120)).toBe(true);
    expect(allyLane.markers.some((m) => m.kind === 'action')).toBe(true);
    expect(plan.lanes.find((l) => l.key === 'ally:1')!.markers.some((m) => m.kind === 'dodge')).toBe(true);
    expect(plan.lanes.find((l) => l.key === 'ally:1')!.markers.some((m) => m.kind === 'summon')).toBe(true);
  });

  it('derives active statuses at any beat, including clears on death/revive and expiry', () => {
    const plan = buildReplayPlan(trace);
    expect(statusesAtBeat(plan, 0)['enemy:w0:s0']).toEqual(['burning']);
    expect(statusesAtBeat(plan, 3)['enemy:w0:s0']).toEqual(['burning']);
    // Death clears statuses on the dead lane.
    expect(statusesAtBeat(plan, 4)['enemy:w0:s0']).toBeUndefined();
    // Revive starts clean; tick keeps, expiry removes.
    expect(statusesAtBeat(plan, 5)['enemy:w0:s0']).toBeUndefined();
    expect(statusesAtBeat(plan, 9)['enemy:w0:s0']).toBeUndefined();

    // Expire without death
    const expirePlan = buildReplayPlan({
      combatants,
      events: [
        ev(0, 1, { kind: 'statusApply', actor: 'Ally One', actorSide: 'ally', actorUid: 'ally:0', target: 'Boss One', targetSide: 'enemy', targetUid: 'enemy:w0:s0', statusId: 'weak' }),
        ev(1, 1, { kind: 'statusApply', actor: 'Ally One', actorSide: 'ally', actorUid: 'ally:0', target: 'Boss One', targetSide: 'enemy', targetUid: 'enemy:w0:s0', statusId: 'weak' }),
        ev(2, 1, { kind: 'statusApply', actor: 'Ally One', actorSide: 'ally', actorUid: 'ally:0', target: 'Boss One', targetSide: 'enemy', targetUid: 'enemy:w0:s0', statusId: 'vulnerable' }),
        ev(3, 1, { kind: 'statusExpire', actor: 'Boss One', actorSide: 'enemy', actorUid: 'enemy:w0:s0', target: 'Boss One', targetSide: 'enemy', targetUid: 'enemy:w0:s0', statusId: 'weak', note: 'expire' }),
      ],
    });
    expect(statusesAtBeat(expirePlan, 0)['enemy:w0:s0']).toEqual(['weak']);
    expect(statusesAtBeat(expirePlan, 1)['enemy:w0:s0']).toEqual(['weak']);
    expect(statusesAtBeat(expirePlan, 2)['enemy:w0:s0']).toEqual(['weak', 'vulnerable']);
    expect(statusesAtBeat(expirePlan, 3)['enemy:w0:s0']).toEqual(['vulnerable']);
  });

  it('groups turns, computes turn order per turn and exposes turn lookups', () => {
    const plan = buildReplayPlan(trace);
    expect(plan.maxTurn).toBe(2);
    expect(plan.turns.map((t) => t.turn)).toEqual([1, 2]);
    expect(plan.turns[0]!.firstBeatIndex).toBe(0);
    expect(plan.turns[0]!.lastBeatIndex).toBe(15);
    expect(plan.turns[0]!.beatIndices).toHaveLength(16);
    expect(plan.turns[1]!.firstBeatIndex).toBe(16);
    expect(plan.turns[1]!.lastBeatIndex).toBe(18);
    expect(plan.turnOrder[1]).toEqual(['ally:0', 'ally:1', 'enemy:w0:s1', 'enemy:w1:s0']);
    expect(plan.turnOrder[2]).toEqual(['ally:0', 'enemy:w0:s0']);
    expect(firstBeatIndexOfTurn(plan, 2)).toBe(16);
    expect(firstBeatIndexOfTurn(plan, 9)).toBe(0);
    expect(turnAtBeat(plan, 16)).toBe(2);
    expect(findBeatIndexBySeq(plan, 17)).toBe(17);
    expect(findBeatIndexBySeq(plan, 999)).toBe(18); // last beat <= seq
    expect(findBeatIndexBySeq(plan, -5)).toBe(0);
    expect(findBeatIndexBySeq(plan, null)).toBe(0);
  });

  it('aggregates replay stats and approx markers honestly', () => {
    const plan = buildReplayPlan(trace);
    expect(plan.stats.damageDealt).toBe(500 + 700 + 40 + 25 + 0);
    expect(plan.stats.damageTaken).toBe(80);
    expect(plan.stats.healing).toBe(120);
    expect(plan.stats.barrierGranted).toBe(200);
    expect(plan.stats.statusApplications).toBe(1);
    expect(plan.stats.statusTicks).toBe(1);
    expect(plan.stats.triggers).toBe(1);
    expect(plan.stats.crits).toBe(1);
    expect(plan.stats.dodges).toBe(1);
    expect(plan.stats.enemyDeaths).toBe(1);
    expect(plan.stats.allyDeaths).toBe(0);
    expect(plan.stats.revives).toBe(1);
    expect(plan.stats.summons).toBe(1);
    expect(plan.stats.extraTurns).toBe(1);
    expect(plan.stats.timelineMoves).toBe(1);
    expect(plan.approxCount).toBe(2);
    expect(plan.approxCount).toBe(plan.beats.filter((b) => b.approx).length);
    expect(plan.traceEvents).toBe(events.length);
    expect(plan.truncated).toBe(false);
    const truncated = buildReplayPlan({ ...trace, truncated: true });
    expect(truncated.truncated).toBe(true);
  });

  it('scales beat durations deterministically with speed and clamps base durations', () => {
    const allKinds: SimTraceEvent['kind'][] = [
      'attack', 'cast', 'statusApply', 'statusTick', 'statusExpire', 'heal', 'barrier', 'proc',
      'extraTurn', 'timeline', 'death', 'summon', 'revive', 'dodge', 'crit', 'other',
    ];
    for (const kind of allKinds) {
      expect(baseDurationForKind(kind)).toBeGreaterThanOrEqual(MIN_REPLAY_BEAT_MS);
      expect(baseDurationForKind(kind)).toBeLessThanOrEqual(MAX_REPLAY_BEAT_MS);
      expect(beatDurationMs(kind, 1)).toBe(baseDurationForKind(kind));
      expect(beatDurationMs(kind, 2)).toBe(Math.max(MIN_REPLAY_STEP_MS, Math.round(baseDurationForKind(kind) / 2)));
      expect(beatDurationMs(kind, 4)).toBe(Math.max(MIN_REPLAY_STEP_MS, Math.round(baseDurationForKind(kind) / 4)));
      expect(beatDurationMs(kind, 0.5)).toBe(Math.max(MIN_REPLAY_STEP_MS, Math.round(baseDurationForKind(kind) / 0.5)));
    }
    const p1 = buildReplayPlan(trace, { speed: 1 });
    const p2 = buildReplayPlan(trace, { speed: 2 });
    const p4 = buildReplayPlan(trace, { speed: 4 });
    const p05 = buildReplayPlan(trace, { speed: 0.5 });
    expect(p1.beats[1]!.durationMs).toBe(540);
    expect(p2.beats[1]!.durationMs).toBe(270);
    expect(p4.beats[1]!.durationMs).toBe(135);
    expect(p05.beats[1]!.durationMs).toBe(1080);
    expect(p2.turns[0]!.durationMs).toBe(p2.beats.slice(0, 16).reduce((s, b) => s + b.durationMs, 0));
    expect(p1.speed).toBe(1);
    expect(p2.speed).toBe(2);
    // Speed changes never alter beats or line structure.
    expect(p2.beats.map((b) => b.label)).toEqual(p1.beats.map((b) => b.label));
    expect(p2.lanes.map((l) => l.hpPoints)).toEqual(p1.lanes.map((l) => l.hpPoints));
  });

  it('selects traces by RNG mode and labels modes without claiming real capture', () => {
    const expectedTrace: SimTrace = { combatants, events: [ev(0, 1, { kind: 'other', actor: 'Ally One', actorSide: 'ally', actorUid: 'ally:0', action: 'expected only' })] };
    const bestTrace: SimTrace = { combatants, events: [ev(0, 1, { kind: 'other', actor: 'Ally One', actorSide: 'ally', actorUid: 'ally:0', action: 'best only' })] };
    const worstTrace: SimTrace = { combatants, events: [ev(0, 1, { kind: 'other', actor: 'Ally One', actorSide: 'ally', actorUid: 'ally:0', action: 'worst only' })] };
    const fakeResult = {
      expected: { trace: expectedTrace },
      best: { trace: bestTrace },
      worst: { trace: worstTrace },
    } as unknown as Pick<SimResult, 'expected' | 'best' | 'worst'>;
    expect(replayTraceForMode(fakeResult, 'expected').trace).toBe(expectedTrace);
    expect(replayTraceForMode(fakeResult, 'best').trace).toBe(bestTrace);
    expect(replayTraceForMode(fakeResult, 'worst').trace).toBe(worstTrace);
    expect(replayTraceForMode(null, 'expected').trace).toBeNull();
    expect(replayTraceForMode({ expected: {}, best: {}, worst: {} } as unknown as Pick<SimResult, 'expected' | 'best' | 'worst'>, 'best').trace).toBeNull();

    const bestPlan = buildReplayPlan(bestTrace, { rngMode: 'best' });
    expect(bestPlan.rngMode).toBe('best');
    expect(bestPlan.beats[0]!.label).toContain('best only');
    expect(replayModeDescription('best')).toMatch(/Best-case/i);
    expect(replayModeDescription('worst')).toMatch(/Worst-case/i);
    expect(replayModeDescription('expected')).toMatch(/Expected/i);
  });

  it('is deterministic for identical trace/options', () => {
    const a = buildReplayPlan(trace, { rngMode: 'expected', speed: 2 });
    const b = buildReplayPlan(trace, { rngMode: 'expected', speed: 2 });
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });

  it('falls back to event-derived lanes when trace combatants are missing and tolerates sparse events', () => {
    const sparse: SimTrace = {
      combatants: [],
      events: [
        ev(0, 1, { kind: 'attack', actor: 'Solo', actorSide: 'ally', actorUid: 'ally:solo', target: 'Foe', targetSide: 'enemy', targetUid: 'enemy:foe', actorHp: 50, targetHp: 30, amount: 20, action: 'attacks' }),
        ev(1, 1, { kind: 'attack', actor: 'Solo', actorSide: 'ally', actorUid: 'ally:solo', target: 'Foe', targetSide: 'enemy', targetUid: 'enemy:foe', targetHp: 10, amount: 20, action: 'attacks' }),
        ev(2, 1, { kind: 'death', actor: 'Solo', actorSide: 'ally', actorUid: 'ally:solo', target: 'Foe', targetSide: 'enemy', targetUid: 'enemy:foe', targetHp: 0, action: 'is defeated' }),
      ],
    };
    const plan = buildReplayPlan(sparse);
    expect(plan.combatants).toHaveLength(2);
    expect(plan.combatants.map((c) => c.side)).toEqual(['ally', 'enemy']);
    expect(plan.lanes.find((l) => l.key === 'ally:solo')!.finalHp).toBe(50);
    expect(plan.lanes.find((l) => l.key === 'enemy:foe')!.finalHp).toBe(0);
    expect(plan.beats[0]!.actorKey).toBe('ally:solo');
    expect(plan.beats[2]!.deadAfter).toEqual(['enemy:foe']);

    // Events with no resolvable fighter at all still produce beats.
    const systemOnly = buildReplayPlan({
      combatants,
      events: [ev(0, 1, { kind: 'other', actor: 'System', actorSide: 'system', action: 'nothing to resolve' })],
    });
    expect(systemOnly.beats).toHaveLength(1);
    expect(systemOnly.beats[0]!.actorKey).toBeNull();
    expect(systemOnly.beats[0]!.targetKey).toBeNull();
    expect(systemOnly.stats.damageDealt).toBe(0);
  });

  it('highlights big hits and crits for ember accents', () => {
    const plan = buildReplayPlan(trace);
    const bySeq = new Map(plan.beats.map((b) => [b.seq, b]));
    expect(isBigReplayHit(plan, bySeq.get(2))).toBe(true); // crit beat
    expect(isBigReplayHit(plan, bySeq.get(0))).toBe(false); // status apply
    expect(isBigReplayHit(plan, bySeq.get(17))).toBe(false); // 25 damage
    // average enemy maxHp = (2000+5000+800)/3 = 2600; 500 >= 12% (312) → big; 80 is not.
    expect(isBigReplayHit(plan, bySeq.get(1))).toBe(true);
    expect(isBigReplayHit(plan, bySeq.get(10))).toBe(false);
    expect(isBigReplayHit(plan, null)).toBe(false);
  });

  it('normalizes and persists replay speed safely', () => {
    expect(normalizeReplaySpeed(2)).toBe(2);
    expect(normalizeReplaySpeed('4')).toBe(4);
    expect(normalizeReplaySpeed(' 0.5 ')).toBe(0.5);
    expect(normalizeReplaySpeed('banana')).toBe(1);
    expect(normalizeReplaySpeed('')).toBe(1);
    expect(normalizeReplaySpeed(3)).toBe(1);
    expect(normalizeReplaySpeed(undefined)).toBe(1);
    // No localStorage in the Node test environment: helpers stay safe no-ops.
    expect(loadReplaySpeed()).toBe(1);
    expect(() => saveReplaySpeed(2)).not.toThrow();

    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => (store.has(key) ? store.get(key)! : null),
      setItem: (key: string, value: string) => { store.set(key, String(value)); },
      removeItem: (key: string) => { store.delete(key); },
    });
    saveReplaySpeed(4);
    expect(store.get('siralim-atlas.replay.speed.v1')).toBe('4');
    expect(loadReplaySpeed()).toBe(4);
    store.set('siralim-atlas.replay.speed.v1', '2');
    expect(loadReplaySpeed()).toBe(2);
    store.set('siralim-atlas.replay.speed.v1', 'not-a-speed');
    expect(loadReplaySpeed()).toBe(1);
    store.set('siralim-atlas.replay.speed.v1', '   ');
    expect(loadReplaySpeed()).toBe(1);
    store.delete('siralim-atlas.replay.speed.v1');
    expect(loadReplaySpeed()).toBe(1);
    vi.unstubAllGlobals();
  });
});

{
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
}

{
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
}

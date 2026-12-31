import { afterEach, describe, expect, it, vi } from 'vitest';
import type { MetricRow } from '../../../lib/compareReport';
import type { AppData, Build, Creature, Trait } from '../../../lib/types';
import { createEmptyBuild } from '../../../lib/build';
import { buildIndexes } from '../../../lib/sim/dataCore';
import { evaluateBuild } from '../../../lib/sim/evaluate';
import type { EffectAction, EffectClause, EffectIR, TargetSelector } from '../../../lib/sim/ir';
import type { TriggerId } from '../../../lib/sim/triggerRegistry';
import {
  DEFAULT_SIM_OPTIONS, SIM_TRACE_FULL_MAX_EVENTS, SIM_TRACE_MAX_EVENTS,
  type SimMetrics, type SimOptions, type SimResult, type SimTrace, type SimTraceCombatant, type SimTraceEvent,
} from '../../../lib/sim/types';
import { testData, testIndex } from '../../playbook/playbookTestFixtures';
import {
  MAX_REPLAY_BEAT_MS, MIN_REPLAY_BEAT_MS, MIN_REPLAY_STEP_MS, baseDurationForKind, beatDurationMs, buildReplayPlan,
  causalKindForEvent, causalKindForNote, findBeatIndexBySeq, firstBeatIndexOfTurn, isBigReplayHit, loadReplaySpeed,
  normalizeReplaySpeed, replayModeDescription, replayTraceForMode, saveReplaySpeed, statusesAtBeat, turnAtBeat,
} from './plan';
import { buildReplayInsights } from './insights';
import { buildReplayOutcome, replayTruncationMessage } from './outcome';
import {
  approxSummary, clampConsistencyPct, consistencyValue, damageCreditOf, normalizeCompareMetricRows,
  statusTriggerCounts, turnsToClearOf,
} from './metrics';
import {
  NUMBERS_TABS, parseBeat, parseNumbersTab, parseRngMode, readNumbersUrlState, readRunParam, readSearchParam,
  resolveActiveCompareScenario, scenarioDepthTag, setSearchParam, shortScenarioLabel, writeNumbersUrlState,
} from './urlState';
import { normalizeFxToken, parseAnimAtlasManifest, selectFxAtlasForBeat } from './fxAtlas';
import {
  applyRunOptionsPatch, clearStoredNumbersRun, decodeRunOptionsParam, encodeRunOptionsParam, extractRunOptionsPatch,
  readRunOptionsPatchFromSearch, resolveReplayRouteOptions, writeStoredNumbersRun,
} from './numbersScenario';
import {
  applyRunControlPatch, clearSucceeded, evaluateObjectiveOutcome, readFitScore, readRunControls,
  runOverrideSummary, RUN_ENGINE_CAPABILITIES,
} from './runContext';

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

function metrics(patch: Partial<SimMetrics> = {}): SimMetrics {
  return {
    rng: 'expected', totalDamage: 100, damagePerTurn: [50, 50],
    perTurn: [
      { turn: 1, damage: 50, damageTaken: 0, enemyHpRemainingPct: 50, teamHpRemainingPct: 100 },
      { turn: 2, damage: 50, damageTaken: 0, enemyHpRemainingPct: 0, teamHpRemainingPct: 100 },
    ],
    ttkTurns: 2, targetHp: 100, enemyHpRemainingPct: 0, damageTaken: 0, healingDone: 0, teamHpRemainingPct: 100,
    deaths: 0, outcome: 'clear', firstActor: 'Ally', allyOrder: ['Ally'], breakdown: [], log: [],
    combatants: [], ...patch,
  };
}

function options(patch: Partial<SimOptions> = {}): SimOptions {
  return { ...DEFAULT_SIM_OPTIONS, horizon: 5, scenario: 'library', scenarioId: 'library:test', objective: 'clear', ...patch };
}

function consistencyRow(raws: (number | null)[]): MetricRow {
  return {
    key: 'cons', label: 'Consistency (floor / expected)', group: 'reliability', groupLabel: 'Reliability & plan',
    definition: 'Worst-case floor / expected', dir: 'max', grade: 'outcome', deltaKind: 'pp', format: 'percent',
    cells: raws.map((raw) => ({ raw, text: raw == null ? '—' : `${Math.round(raw)}%`, delta: null })),
    bestIndices: [0], isTie: false, comparable: true, countsTowardLeads: true,
  };
}

const FULL_RUN_OPTIONS: SimOptions = {
  ...DEFAULT_SIM_OPTIONS, level: 100, horizon: 1, scenario: 'library', scenarioId: 'realm:pack:damarel:rd64',
  realmDepth: 64, enemyLevel: 120, gearMode: 'max',
  baseline: { guildBonuses: true, mastery: false, knowledge: true, personality: true },
  dummy: { hp: 12345, defense: 77 }, difficulty: 7, instability: 3, objective: 'no-loss', survivalTurns: 4,
};

function replayContextBuild(id = 'replay-context-build'): Build {
  const build = createEmptyBuild(testData.meta.snapshot, 'Replay context build');
  build.id = id;
  const creatures = testData.creatures.filter((c) => c.hasStats && c.baseStats && c.sprite && !c.id.startsWith('creature:test')).slice(0, 6);
  build.party = build.party.map((slot, i) => ({ ...slot, creatureId: creatures[i]?.id ?? null }));
  return build;
}

function memoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() { return map.size; },
    clear() { map.clear(); },
    getItem(key: string) { return map.has(key) ? map.get(key)! : null; },
    key(i: number) { return [...map.keys()][i] ?? null; },
    removeItem(key: string) { map.delete(key); },
    setItem(key: string, value: string) { map.set(key, String(value)); },
  };
}

afterEach(() => { vi.unstubAllGlobals(); });

describe('replay plan, insights and truth annotations', () => {
  it('handles empty traces, keeps every event beat/order/tone and resolves actors/targets/HP/lanes', () => {
    const missing = buildReplayPlan(null);
    expect(missing).toMatchObject({ hasTrace: false, beats: [], turns: [], lanes: [] });
    const empty = buildReplayPlan({ events: [], combatants });
    expect(empty).toMatchObject({ hasTrace: true, beats: [], maxTurn: 0 });
    expect(turnAtBeat(empty, 99)).toBe(1);
    expect(findBeatIndexBySeq(empty, 4)).toBe(0);

    const plan = buildReplayPlan(trace);
    expect(plan.hasTrace).toBe(true);
    expect(plan.beats.map((b) => b.seq)).toEqual(events.map((e) => e.seq));
    expect(plan.beats.map((b) => b.index)).toEqual(events.map((_, i) => i));
    const bySeq = new Map(plan.beats.map((b) => [b.seq, b]));
    expect(bySeq.get(0)).toMatchObject({
      kind: 'statusApply', tone: 'status', approx: true, actorKey: 'ally:0', targetKey: 'enemy:w0:s0',
    });
    expect(bySeq.get(0)!.label).toContain('Ally One');
    expect(bySeq.get(0)!.label).toContain('Boss One');
    expect(bySeq.get(1)).toMatchObject({ tone: 'damage', isDamage: true, amount: 500 });
    expect(bySeq.get(2)).toMatchObject({ tone: 'crit', crit: true });
    expect(bySeq.get(3)).toMatchObject({ tone: 'damage', spellName: 'Trace Bolt' });
    expect(bySeq.get(3)!.label).toContain('Trace Bolt');
    expect(bySeq.get(4)).toMatchObject({ tone: 'death', actorKey: 'ally:1', targetKey: 'enemy:w0:s0' });
    expect(bySeq.get(5)).toMatchObject({ tone: 'revive' });
    expect(bySeq.get(6)).toMatchObject({ tone: 'heal', isHeal: true, isDamage: false });
    expect(bySeq.get(7)).toMatchObject({ tone: 'barrier', isBarrier: true });
    expect(bySeq.get(8)).toMatchObject({ tone: 'damage', isDamage: true });
    expect(bySeq.get(9)).toMatchObject({ tone: 'neutral' });
    expect(bySeq.get(10)).toMatchObject({ tone: 'damage' });
    expect(bySeq.get(11)).toMatchObject({ tone: 'dodge', dodge: true });
    expect(bySeq.get(12)).toMatchObject({ tone: 'summon' });
    expect(bySeq.get(13)).toMatchObject({ tone: 'turn' });
    expect(bySeq.get(14)).toMatchObject({ tone: 'turn' });
    expect(bySeq.get(15)).toMatchObject({ tone: 'neutral' });
    expect(bySeq.get(16)).toMatchObject({ tone: 'neutral', actorKey: null, approx: false });
    const castOnly = buildReplayPlan({
      combatants,
      events: [ev(0, 1, { kind: 'cast', actor: 'Ally One', actorSide: 'ally', actorUid: 'ally:0', spellName: 'Buff', action: 'casts Buff' })],
    });
    expect(castOnly.beats[0]).toMatchObject({ tone: 'turn', isDamage: false });
    const healTick = buildReplayPlan({
      combatants,
      events: [ev(0, 1, { kind: 'statusTick', actor: 'Ally One', actorSide: 'ally', actorUid: 'ally:0', target: 'Ally One', targetSide: 'ally', targetUid: 'ally:0', action: 'Mending heals', amount: 30, statusId: 'mending' })],
    });
    expect(healTick.beats[0]).toMatchObject({ tone: 'heal', isHeal: true });
    expect(healTick.stats.healing).toBe(30);
    expect(healTick.lanes.find((l) => l.key === 'ally:0')).toMatchObject({ healed: 30 });

    expect(plan.beats.find((b) => b.seq === 17)).toMatchObject({ actorKey: 'ally:0', targetKey: null, targetSide: 'enemy', targetKeys: [] });
    expect(plan.beats.find((b) => b.seq === 18)).toMatchObject({ actorKey: 'enemy:w0:s0', targetKey: 'ally:0' });
    expect(plan.beats.find((b) => b.seq === 14)!.wave).toBe(1);
    expect(plan.beats.find((b) => b.seq === 1)!.wave).toBe(0);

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
    expect(bossLane.hpPoints[0]).toMatchObject({ beatIndex: -1, pct: 100 });
    expect(bossLane).toMatchObject({ finalHp: 260, minHpPct: 0, deaths: 1, revives: 1, damaged: 500 + 700 + 40 });
    expect(bossLane.finalPct).toBeCloseTo(13, 5);
    expect(plan.lanes.find((l) => l.key === 'ally:0')).toMatchObject({ finalHp: 920, healed: 120 });
    expect(bossLane.markers.some((m) => m.kind === 'death')).toBe(true);
    expect(bossLane.markers.some((m) => m.kind === 'revive')).toBe(true);
    expect(bossLane.markers.some((m) => m.kind === 'status' && m.statusId === 'burning' && m.approx)).toBe(true);
    expect(plan.lanes.find((l) => l.key === 'ally:0')!.markers.some((m) => m.kind === 'heal' && m.amount === 120)).toBe(true);
    expect(plan.lanes.find((l) => l.key === 'ally:0')!.markers.some((m) => m.kind === 'action')).toBe(true);
    expect(plan.lanes.find((l) => l.key === 'ally:1')!.markers.some((m) => m.kind === 'dodge')).toBe(true);
    expect(plan.lanes.find((l) => l.key === 'ally:1')!.markers.some((m) => m.kind === 'summon')).toBe(true);
  });

  it('tracks statuses over time, turn grouping/order/lookups, stats and sparse/truncated plans', () => {
    const plan = buildReplayPlan(trace);
    expect(statusesAtBeat(plan, 0)['enemy:w0:s0']).toEqual(['burning']);
    expect(statusesAtBeat(plan, 3)['enemy:w0:s0']).toEqual(['burning']);
    expect(statusesAtBeat(plan, 4)['enemy:w0:s0']).toBeUndefined();
    expect(statusesAtBeat(plan, 5)['enemy:w0:s0']).toBeUndefined();
    expect(statusesAtBeat(plan, 9)['enemy:w0:s0']).toBeUndefined();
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

    expect(plan.maxTurn).toBe(2);
    expect(plan.turns.map((t) => t.turn)).toEqual([1, 2]);
    expect(plan.turns[0]).toMatchObject({ firstBeatIndex: 0, lastBeatIndex: 15 });
    expect(plan.turns[0]!.beatIndices).toHaveLength(16);
    expect(plan.turns[1]).toMatchObject({ firstBeatIndex: 16, lastBeatIndex: 18 });
    expect(plan.turnOrder[1]).toEqual(['ally:0', 'ally:1', 'enemy:w0:s1', 'enemy:w1:s0']);
    expect(plan.turnOrder[2]).toEqual(['ally:0', 'enemy:w0:s0']);
    expect(firstBeatIndexOfTurn(plan, 2)).toBe(16);
    expect(firstBeatIndexOfTurn(plan, 9)).toBe(0);
    expect(turnAtBeat(plan, 16)).toBe(2);
    expect(findBeatIndexBySeq(plan, 17)).toBe(17);
    expect(findBeatIndexBySeq(plan, 999)).toBe(18);
    expect(findBeatIndexBySeq(plan, -5)).toBe(0);
    expect(findBeatIndexBySeq(plan, null)).toBe(0);

    expect(plan.stats).toMatchObject({
      damageDealt: 500 + 700 + 40 + 25 + 0, damageTaken: 80, healing: 120, barrierGranted: 200,
      statusApplications: 1, statusTicks: 1, triggers: 1, crits: 1, dodges: 1, enemyDeaths: 1,
      allyDeaths: 0, revives: 1, summons: 1, extraTurns: 1, timelineMoves: 1,
    });
    expect(plan.approxCount).toBe(2);
    expect(plan.approxCount).toBe(plan.beats.filter((b) => b.approx).length);
    expect(plan.traceEvents).toBe(events.length);
    expect(plan.truncated).toBe(false);
    expect(buildReplayPlan({ ...trace, truncated: true }).truncated).toBe(true);

    const sparse = buildReplayPlan({
      combatants: [],
      events: [
        ev(0, 1, { kind: 'attack', actor: 'Solo', actorSide: 'ally', actorUid: 'ally:solo', target: 'Foe', targetSide: 'enemy', targetUid: 'enemy:foe', actorHp: 50, targetHp: 30, amount: 20, action: 'attacks' }),
        ev(1, 1, { kind: 'attack', actor: 'Solo', actorSide: 'ally', actorUid: 'ally:solo', target: 'Foe', targetSide: 'enemy', targetUid: 'enemy:foe', targetHp: 10, amount: 20, action: 'attacks' }),
        ev(2, 1, { kind: 'death', actor: 'Solo', actorSide: 'ally', actorUid: 'ally:solo', target: 'Foe', targetSide: 'enemy', targetUid: 'enemy:foe', targetHp: 0, action: 'is defeated' }),
      ],
    });
    expect(sparse.combatants).toHaveLength(2);
    expect(sparse.combatants.map((c) => c.side)).toEqual(['ally', 'enemy']);
    expect(sparse.lanes.find((l) => l.key === 'ally:solo')!.finalHp).toBe(50);
    expect(sparse.lanes.find((l) => l.key === 'enemy:foe')!.finalHp).toBe(0);
    expect(sparse.beats[0]!.actorKey).toBe('ally:solo');
    expect(sparse.beats[2]!.deadAfter).toEqual(['enemy:foe']);
    const systemOnly = buildReplayPlan({
      combatants,
      events: [ev(0, 1, { kind: 'other', actor: 'System', actorSide: 'system', action: 'nothing to resolve' })],
    });
    expect(systemOnly.beats).toHaveLength(1);
    expect(systemOnly.beats[0]).toMatchObject({ actorKey: null, targetKey: null });
    expect(systemOnly.stats.damageDealt).toBe(0);

    const bySeq = new Map(plan.beats.map((b) => [b.seq, b]));
    expect(isBigReplayHit(plan, bySeq.get(2))).toBe(true);
    expect(isBigReplayHit(plan, bySeq.get(0))).toBe(false);
    expect(isBigReplayHit(plan, bySeq.get(17))).toBe(false);
    expect(isBigReplayHit(plan, bySeq.get(1))).toBe(true);
    expect(isBigReplayHit(plan, bySeq.get(10))).toBe(false);
    expect(isBigReplayHit(plan, null)).toBe(false);
  });

  it('scales durations by speed, selects RNG traces, persists speed and derives insights/honest annotations', () => {
    const allKinds: SimTraceEvent['kind'][] = [
      'attack', 'cast', 'statusApply', 'statusTick', 'statusExpire', 'heal', 'barrier', 'proc',
      'extraTurn', 'timeline', 'death', 'summon', 'revive', 'dodge', 'crit', 'other',
    ];
    for (const kind of allKinds) {
      const base = baseDurationForKind(kind);
      expect(base).toBeGreaterThanOrEqual(MIN_REPLAY_BEAT_MS);
      expect(base).toBeLessThanOrEqual(MAX_REPLAY_BEAT_MS);
      expect(beatDurationMs(kind, 1)).toBe(base);
      for (const speed of [2, 4, 0.5]) {
        expect(beatDurationMs(kind, speed)).toBe(Math.max(MIN_REPLAY_STEP_MS, Math.round(base / speed)));
      }
    }
    const p1 = buildReplayPlan(trace, { speed: 1 });
    const p2 = buildReplayPlan(trace, { speed: 2 });
    const p4 = buildReplayPlan(trace, { speed: 4 });
    const p05 = buildReplayPlan(trace, { speed: 0.5 });
    expect([p1.beats[1]!.durationMs, p2.beats[1]!.durationMs, p4.beats[1]!.durationMs, p05.beats[1]!.durationMs]).toEqual([540, 270, 135, 1080]);
    expect(p2.turns[0]!.durationMs).toBe(p2.beats.slice(0, 16).reduce((s, b) => s + b.durationMs, 0));
    expect(p1.speed).toBe(1);
    expect(p2.speed).toBe(2);
    expect(p2.beats.map((b) => b.label)).toEqual(p1.beats.map((b) => b.label));
    expect(p2.lanes.map((l) => l.hpPoints)).toEqual(p1.lanes.map((l) => l.hpPoints));
    expect(JSON.stringify(buildReplayPlan(trace, { rngMode: 'expected', speed: 2 }))).toBe(JSON.stringify(buildReplayPlan(trace, { rngMode: 'expected', speed: 2 })));

    const expectedTrace: SimTrace = { combatants, events: [ev(0, 1, { kind: 'other', actor: 'Ally One', actorSide: 'ally', actorUid: 'ally:0', action: 'expected only' })] };
    const bestTrace: SimTrace = { combatants, events: [ev(0, 1, { kind: 'other', actor: 'Ally One', actorSide: 'ally', actorUid: 'ally:0', action: 'best only' })] };
    const worstTrace: SimTrace = { combatants, events: [ev(0, 1, { kind: 'other', actor: 'Ally One', actorSide: 'ally', actorUid: 'ally:0', action: 'worst only' })] };
    const fakeResult = { expected: { trace: expectedTrace }, best: { trace: bestTrace }, worst: { trace: worstTrace } } as unknown as Pick<SimResult, 'expected' | 'best' | 'worst'>;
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

    expect(normalizeReplaySpeed(2)).toBe(2);
    expect(normalizeReplaySpeed('4')).toBe(4);
    expect(normalizeReplaySpeed(' 0.5 ')).toBe(0.5);
    expect(normalizeReplaySpeed('banana')).toBe(1);
    expect(normalizeReplaySpeed('')).toBe(1);
    expect(normalizeReplaySpeed(3)).toBe(1);
    expect(normalizeReplaySpeed(undefined)).toBe(1);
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

    const insightCombatants: SimTraceCombatant[] = [
      { uid: 'ally:0', side: 'ally', slot: 0, name: 'Ally One', klass: 'Chaos', maxHp: 1000, startHp: 1000 },
      { uid: 'enemy:w0:s0', side: 'enemy', slot: 0, wave: 0, name: 'Boss One', klass: 'Death', maxHp: 2000, startHp: 2000 },
    ];
    const insightEvents: SimTraceEvent[] = [
      ev(0, 1, { kind: 'statusApply', actor: 'Ally One', actorSide: 'ally', actorUid: 'ally:0', actorSlot: 0, actorHp: 1000, target: 'Boss One', targetSide: 'enemy', targetUid: 'enemy:w0:s0', targetSlot: 0, targetHp: 2000, action: 'applies burning', statusId: 'burning', source: 'Trait: Test' }),
      ev(1, 1, { kind: 'attack', actor: 'Ally One', actorSide: 'ally', actorUid: 'ally:0', actorSlot: 0, actorHp: 1000, target: 'Boss One', targetSide: 'enemy', targetUid: 'enemy:w0:s0', targetSlot: 0, targetHp: 1500, action: 'attacks', amount: 500, source: 'Attack' }),
      ev(2, 1, { kind: 'cast', actor: 'Ally One', actorSide: 'ally', actorUid: 'ally:0', target: 'Boss One', targetSide: 'enemy', targetUid: 'enemy:w0:s0', targetHp: 1000, amount: 500, spellName: 'Trace Bolt', source: 'Spell: Trace Bolt' }),
      ev(3, 1, { kind: 'attack', actor: 'Boss One', actorSide: 'enemy', actorUid: 'enemy:w0:s0', target: 'Ally One', targetSide: 'ally', targetUid: 'ally:0', targetHp: 900, action: 'attacks', amount: 100, source: 'Attack' }),
      ev(4, 2, { kind: 'attack', actor: 'Ally One', actorSide: 'ally', actorUid: 'ally:0', target: 'Boss One', targetSide: 'enemy', targetUid: 'enemy:w0:s0', targetHp: 700, action: 'attacks', amount: 300, source: 'Attack' }),
      ev(5, 2, { kind: 'statusExpire', actor: 'Boss One', actorSide: 'enemy', actorUid: 'enemy:w0:s0', target: 'Boss One', targetSide: 'enemy', targetUid: 'enemy:w0:s0', targetHp: 700, action: 'status expires', statusId: 'burning' }),
    ];
    const insightPlan = buildReplayPlan({ events: insightEvents, combatants: insightCombatants } as SimTrace);
    const ins = buildReplayInsights(insightPlan);
    expect(ins.hasTrace).toBe(true);
    expect(ins.turns).toEqual([1, 2]);
    expect(ins.hpByTurn[0]).toMatchObject({ enemyPct: 50, allyPct: 90 });
    expect(ins.hpByTurn[1]!.enemyPct).toBe(35);
    expect(ins.turnDamage.map((t) => t.dealt)).toEqual([1000, 300]);
    expect(ins.turnDamage.map((t) => t.taken)).toEqual([100, 0]);
    expect(ins.damageByActor[0]).toMatchObject({ name: 'Ally One', side: 'ally', amount: 1300 });
    expect(ins.damageByActor.find((a) => a.name === 'Boss One')).toMatchObject({ amount: 100, side: 'enemy' });
    expect(ins.damageBySource.some((s) => s.label === 'Trace Bolt' && s.amount === 500)).toBe(true);
    expect(ins.damageByKind.find((k) => k.kind === 'attack')?.amount).toBe(900);
    expect(ins.damageByKind.find((k) => k.kind === 'spell')?.amount).toBe(500);
    expect(ins.statusesByTurn).toEqual([{ turn: 1, ally: 0, enemy: 1 }, { turn: 2, ally: 0, enemy: 0 }]);
    expect(ins.totals).toMatchObject({ damageDealt: 1300, damageTaken: 100, statusApps: 1 });
    const emptyIns = buildReplayInsights(buildReplayPlan(null));
    expect(emptyIns).toMatchObject({ hasTrace: false, hpByTurn: [], damageByActor: [], statusesByTurn: [] });

    expect(causalKindForNote('Confused → redirected to ally')).toBe('confused');
    expect(causalKindForNote('Confused → redirected to ally (weighted)')).toBe('confused');
    expect(causalKindForNote('Blinded → random target')).toBe('blind');
    expect(causalKindForNote('Blinded → random target (weighted)')).toBe('blind');
    expect(causalKindForNote('gem tier 15')).toBeNull();
    expect(causalKindForEvent({ control: 'confused', note: undefined })).toBe('confused');
    expect(causalKindForEvent({ note: 'Blinded → random target' })).toBe('blind');

    const truthCombatants: SimTraceCombatant[] = [
      { uid: 'ally:0', side: 'ally', slot: 0, name: 'Asura', klass: 'Chaos', maxHp: 1000, startHp: 1000 },
      { uid: 'ally:1', side: 'ally', slot: 1, name: 'Shadow Reaper', klass: 'Death', maxHp: 1000, startHp: 1000 },
      { uid: 'enemy:w0:s0', side: 'enemy', slot: 0, wave: 0, name: 'Delirious Ghoul', klass: 'Death', maxHp: 2000, startHp: 2000 },
      { uid: 'enemy:w1:s0', side: 'enemy', slot: 0, wave: 1, name: 'Lich Priest', klass: 'Death', maxHp: 1500, startHp: 1500 },
    ];
    const truthPlan = buildReplayPlan({
      combatants: truthCombatants, truncated: true, limit: SIM_TRACE_FULL_MAX_EVENTS,
      events: [
        ev(0, 1, { kind: 'attack', actor: 'Asura', actorSide: 'ally', actorUid: 'ally:0', target: 'Delirious Ghoul', targetSide: 'enemy', targetUid: 'enemy:w0:s0', amount: 100, targetHp: 1900 }),
        ev(1, 1, { kind: 'attack', actor: 'Delirious Ghoul', actorSide: 'enemy', actorUid: 'enemy:w0:s0', target: 'Asura', targetSide: 'ally', targetUid: 'ally:0', amount: 50, targetHp: 950 }),
        ev(2, 1, { kind: 'cast', actor: 'Delirious Ghoul', actorSide: 'enemy', actorUid: 'enemy:w0:s0', target: 'Asura', targetSide: 'ally', targetUid: 'ally:0', spellName: 'Blight', action: 'casts Blight at', amount: 80, targetHp: 870 }),
        ev(3, 1, { kind: 'cast', actor: 'Shadow Reaper', actorSide: 'ally', actorUid: 'ally:1', target: 'Delirious Ghoul', targetSide: 'enemy', targetUid: 'enemy:w0:s0', spellName: 'Flame Lash', action: 'casts Flame Lash at', amount: 60, targetHp: 1840 }),
        ev(4, 1, { kind: 'attack', actor: 'Asura', actorSide: 'ally', actorUid: 'ally:0', target: 'Shadow Reaper', targetSide: 'ally', targetUid: 'ally:1', amount: 120, targetHp: 880, control: 'confused', note: 'Confused → redirected to ally' }),
        ev(5, 1, { kind: 'attack', actor: 'Asura', actorSide: 'ally', actorUid: 'ally:0', target: 'Delirious Ghoul', targetSide: 'enemy', targetUid: 'enemy:w0:s0', amount: 90, targetHp: 1910, control: 'blind', note: 'Blinded → random target (weighted)' }),
      ],
    });
    const [a, e1, e2, a2, c1, c2] = truthPlan.beats;
    expect(a).toMatchObject({ enemyTurnStart: false, enemyPhase: false });
    expect(e1).toMatchObject({ enemyTurnStart: true, enemyPhase: true });
    expect(e2).toMatchObject({ enemyTurnStart: false, enemyPhase: true, spellName: 'Blight' });
    expect(e2!.label).toContain('Delirious Ghoul casts Blight at Asura for 80');
    expect(a2).toMatchObject({ enemyTurnStart: false, enemyPhase: false });
    expect(a2!.label).toContain('Shadow Reaper casts Flame Lash at Delirious Ghoul for 60');
    expect(c1).toMatchObject({ causalKind: 'confused' });
    expect(c1!.label).toContain('Confused → redirected to ally');
    expect(c2).toMatchObject({ causalKind: 'blind' });
    expect(c2!.label).toContain('Blinded → random target (weighted)');
    expect(truthPlan).toMatchObject({ truncated: true, traceLimit: SIM_TRACE_FULL_MAX_EVENTS });
    expect(buildReplayPlan(trace).traceLimit).toBe(SIM_TRACE_MAX_EVENTS);
    const deadPlan = buildReplayPlan({
      combatants: truthCombatants, truncated: true, limit: SIM_TRACE_FULL_MAX_EVENTS,
      events: [
        ev(0, 1, { kind: 'death', actor: 'Asura', actorSide: 'ally', actorUid: 'ally:0', target: 'Delirious Ghoul', targetSide: 'enemy', targetUid: 'enemy:w0:s0', targetHp: 0, action: 'is defeated' }),
        ev(1, 1, { kind: 'attack', actor: 'Shadow Reaper', actorSide: 'ally', actorUid: 'ally:1', target: 'Lich Priest', targetSide: 'enemy', targetUid: 'enemy:w1:s0', amount: 40, targetHp: 1460 }),
      ],
    });
    expect(deadPlan.beats[0]!.deadAfter).toContain('enemy:w0:s0');
    expect(deadPlan.beats[1]!.deadAfter).toContain('enemy:w0:s0');
    expect(deadPlan.beats[0]!.hpAfter['enemy:w0:s0']).toBe(0);
    expect(deadPlan.combatants.filter((c) => c.side === 'enemy').map((c) => c.wave)).toEqual([0, 1]);
  });
});

describe('replay outcome banner, metrics, URL state, fxAtlas and run context', () => {
  it('reports CLEARED/timeout/WIPED banners, mode tags, objectives and truncation copy truthfully', () => {
    const cleared = buildReplayOutcome({
      metrics: metrics({
        outcome: 'clear', clearTurns: 3, ttkTurns: 3, deaths: 0, enemyHpRemainingPct: 0,
        perTurn: [
          { turn: 1, damage: 40, damageTaken: 0, enemyHpRemainingPct: 60, teamHpRemainingPct: 100 },
          { turn: 2, damage: 40, damageTaken: 0, enemyHpRemainingPct: 20, teamHpRemainingPct: 100 },
          { turn: 3, damage: 20, damageTaken: 0, enemyHpRemainingPct: 0, teamHpRemainingPct: 100 },
        ],
      }),
      result: { options: options() }, mode: 'expected',
    })!;
    expect(cleared).toMatchObject({
      title: 'CLEARED', tone: 'win', turnsUsed: 3, totalTurns: 3, detail: '3 turns · 0 deaths · Enemy HP 0%',
      headline: 'CLEARED · 3 turns · 0 deaths · Enemy HP 0%', modeTag: 'Expected run', objective: { text: 'Clear PASS', status: 'pass' },
    });
    const failed = buildReplayOutcome({
      metrics: metrics({
        outcome: 'timeout', clearTurns: null, ttkTurns: null, enemyHpRemainingPct: 37, teamHpRemainingPct: 80, deaths: 1,
        perTurn: [
          { turn: 1, damage: 20, damageTaken: 5, enemyHpRemainingPct: 80, teamHpRemainingPct: 95 },
          { turn: 2, damage: 20, damageTaken: 5, enemyHpRemainingPct: 60, teamHpRemainingPct: 90 },
        ],
      }),
      result: { options: options({ horizon: 5 }) }, mode: 'worst',
    })!;
    expect(failed).toMatchObject({
      title: 'FAILED', tone: 'fail', reason: 'not cleared within 5 turns', turnsUsed: 5, totalTurns: 5,
      modeTag: 'Worst case run', objective: { text: 'Clear FAIL', status: 'fail' },
    });
    expect(failed.detail).toContain('not cleared within 5 turns');
    expect(failed.detail).toContain('Enemy HP 37%');
    const wiped = buildReplayOutcome({
      metrics: metrics({
        outcome: 'wipe', clearTurns: null, ttkTurns: null, enemyHpRemainingPct: 62, teamHpRemainingPct: 0, deaths: 2,
        perTurn: [
          { turn: 1, damage: 10, damageTaken: 60, enemyHpRemainingPct: 90, teamHpRemainingPct: 40 },
          { turn: 2, damage: 10, damageTaken: 60, enemyHpRemainingPct: 80, teamHpRemainingPct: 0 },
        ],
      }),
      result: { options: options({ horizon: 5 }) }, mode: 'expected',
    })!;
    expect(wiped).toMatchObject({ title: 'WIPED', tone: 'wipe', reason: 'all allies defeated', turnsUsed: 2, totalTurns: 2, objective: { text: 'Clear FAIL' } });
    expect(wiped.detail).toContain('all allies defeated on turn 2');
    expect(wiped.detail).toContain('2 deaths');

    const res = { options: options({ objective: 'no-loss' }) };
    const best = buildReplayOutcome({
      metrics: metrics({ outcome: 'clear', clearTurns: 2, ttkTurns: 2, deaths: 1, enemyHpRemainingPct: 0 }), result: res, mode: 'best',
    })!;
    expect(best).toMatchObject({ title: 'CLEARED', modeTag: 'Best case run', objective: { text: 'No-loss FAIL' } });
    const worst = buildReplayOutcome({
      metrics: metrics({
        outcome: 'wipe', clearTurns: null, ttkTurns: null, deaths: 6, enemyHpRemainingPct: 45, teamHpRemainingPct: 0,
        perTurn: [{ turn: 1, damage: 5, damageTaken: 100, enemyHpRemainingPct: 45, teamHpRemainingPct: 0 }],
      }),
      result: res, mode: 'worst',
    })!;
    expect(worst).toMatchObject({ title: 'WIPED', modeTag: 'Worst case run', objective: { text: 'No-loss FAIL' } });

    const survival = buildReplayOutcome({
      metrics: metrics({
        outcome: 'timeout', clearTurns: null, ttkTurns: null, enemyHpRemainingPct: 55, teamHpRemainingPct: 70,
        perTurn: [
          { turn: 1, damage: 10, damageTaken: 5, enemyHpRemainingPct: 80, teamHpRemainingPct: 90 },
          { turn: 2, damage: 10, damageTaken: 5, enemyHpRemainingPct: 70, teamHpRemainingPct: 80 },
          { turn: 3, damage: 10, damageTaken: 5, enemyHpRemainingPct: 55, teamHpRemainingPct: 70 },
        ],
      }),
      result: { options: options({ horizon: 3, objective: 'survival', survivalTurns: 3 }) }, mode: 'expected',
    })!;
    expect(survival).toMatchObject({ title: 'FAILED', objective: { label: 'Survival 3', status: 'pass', text: 'Survival 3 PASS' } });

    const dummyTrace: SimTrace = {
      events: [],
      combatants: [{ uid: 'enemy:dummy:0', side: 'enemy', slot: 0, wave: 0, name: 'Training Dummy', klass: 'Neutral', maxHp: 100, startHp: 100, isDummy: true }],
    };
    const dummy = buildReplayOutcome({
      metrics: metrics({
        outcome: 'clear', clearTurns: 2, ttkTurns: 2, deaths: 0, enemyHpRemainingPct: 0,
        perTurn: [{ turn: 1, damage: 50, damageTaken: 0, enemyHpRemainingPct: 50, teamHpRemainingPct: 100 }],
      }),
      result: { options: options({ scenario: 'dummy', scenarioId: null, horizon: 5 }) }, mode: 'expected', trace: dummyTrace,
    })!;
    expect(dummy).toMatchObject({ isDummy: true, title: 'CLEARED', turnsUsed: 2, objective: { status: 'not-applicable', text: 'Objective N/A' } });

    const truncatedTrace: SimTrace = { events: [], combatants: [], truncated: true, limit: 1200 };
    const clearedTrunc = buildReplayOutcome({
      metrics: metrics({ outcome: 'clear', clearTurns: 3, ttkTurns: 3, deaths: 0, enemyHpRemainingPct: 0 }),
      result: { options: options() }, mode: 'expected', trace: truncatedTrace,
    })!;
    expect(clearedTrunc).toMatchObject({ truncated: true, traceLimit: 1200 });
    expect(replayTruncationMessage(clearedTrunc)).toBe('Trace truncated at 1,200 events — simulation outcome: CLEARED in 3 turns · 0 deaths · Enemy HP 0%');
    const wipedTrunc = buildReplayOutcome({
      metrics: metrics({
        outcome: 'wipe', clearTurns: null, ttkTurns: null, deaths: 4, enemyHpRemainingPct: 48, teamHpRemainingPct: 0,
        perTurn: [{ turn: 1, damage: 5, damageTaken: 100, enemyHpRemainingPct: 48, teamHpRemainingPct: 0 }],
      }),
      result: { options: options() }, mode: 'worst', trace: { ...truncatedTrace, limit: 6000 },
    })!;
    expect(replayTruncationMessage(wipedTrunc)).toBe('Trace truncated at 6,000 events — simulation outcome: WIPED on turn 1 · 4 deaths · Enemy HP 48%');
    const failedTrunc = buildReplayOutcome({
      metrics: metrics({
        outcome: 'timeout', clearTurns: null, ttkTurns: null, deaths: 1, enemyHpRemainingPct: 37, teamHpRemainingPct: 80,
        perTurn: [{ turn: 1, damage: 10, damageTaken: 5, enemyHpRemainingPct: 37, teamHpRemainingPct: 80 }],
      }),
      result: { options: options({ horizon: 5 }) }, mode: 'expected', trace: truncatedTrace,
    })!;
    expect(replayTruncationMessage(failedTrunc)).toBe('Trace truncated at 1,200 events — simulation outcome: FAILED · not cleared within 5 turns · 1 death · Enemy HP 37%');
  });

  it('caps consistency metrics, credits damage honestly and reads scores/controls/objective/fit helpers', () => {
    expect(clampConsistencyPct(1260296)).toBe(100);
    expect(clampConsistencyPct(-5)).toBe(0);
    expect(clampConsistencyPct(Number.NaN)).toBe(0);
    expect(clampConsistencyPct(10.4)).toBe(10);
    expect(consistencyValue({ expected: { totalDamage: 6450 } as never, worst: { totalDamage: 662 } as never })).toBe(10);
    expect(consistencyValue({ expected: { totalDamage: 100 } as never, worst: { totalDamage: 500 } as never })).toBe(100);
    expect(consistencyValue({ expected: { totalDamage: 0 } as never, worst: { totalDamage: 500 } as never })).toBe(0);
    expect(damageCreditOf({ totalDamage: 6450, rawDamage: 31181, overkillDamage: 24731 })).toEqual({
      credited: 6450, raw: 31181, overkill: 24731, hasOverkill: true,
    });
    expect(damageCreditOf({ totalDamage: 500 })).toEqual({ credited: 500, raw: 500, overkill: 0, hasOverkill: false });
    expect(turnsToClearOf({ clearTurns: 2, ttkTurns: 1 })).toBe(2);
    expect(turnsToClearOf({ clearTurns: null, ttkTurns: 1 })).toBe(1);
    expect(turnsToClearOf({ clearTurns: null, ttkTurns: null })).toBeNull();
    expect(statusTriggerCounts({ statusApplications: 61, triggersFired: 33, statusTicks: 0, crits: 0, dodges: 0 }, {
      statusApplications: 10, triggers: 57, statusTicks: 2, crits: 1, dodges: 1,
    })).toEqual({ statuses: 10, triggers: 57, ticks: 2, crits: 1, dodges: 1 });
    expect(statusTriggerCounts({ statusApplications: 61, triggersFired: 33, statusTicks: 4, crits: 2, dodges: 1 }, null))
      .toEqual({ statuses: 61, triggers: 33, ticks: 4, crits: 2, dodges: 1 });
    expect(approxSummary(6)).toBe('6 approx');
    expect(approxSummary(0, true)).toBe('truncated');
    const row = consistencyRow([1260296, 76, 0]);
    const [out] = normalizeCompareMetricRows([row]);
    expect(out!.cells.map((c) => c.raw)).toEqual([100, 76, 0]);
    expect(out!.cells.map((c) => c.text)).toEqual(['100%', '76%', '0%']);
    expect(out).toMatchObject({ bestIndices: [0], isTie: false });
    expect(out!.cells[1]!.delta?.text).toBe('−24 pp');
    expect(out!.cells[2]!.delta?.text).toBe('−100 pp');
    const tied = normalizeCompareMetricRows([consistencyRow([100, 100, 100])])[0]!;
    expect(tied).toMatchObject({ bestIndices: [0, 1, 2], isTie: true });
    expect(tied.cells.map((c) => c.delta?.text ?? null)).toEqual([null, '±0 pp', '±0 pp']);
    const exp: MetricRow = { ...consistencyRow([10, 20]), key: 'exp', label: 'Expected damage' };
    const rows = [exp];
    expect(normalizeCompareMetricRows(rows)).toBe(rows);

    const base = {
      totalDamage: 20, targetHp: 20, enemyHpRemainingPct: 0, clearTurns: 2 as number | null, ttkTurns: 2 as number | null,
      waves: 2, wavesCleared: 2, deaths: 0, teamHpRemainingPct: 80,
      perTurn: [
        { turn: 1, damage: 10, damageTaken: 2, enemyHpRemainingPct: 50, teamHpRemainingPct: 92 },
        { turn: 2, damage: 10, damageTaken: 2, enemyHpRemainingPct: 0, teamHpRemainingPct: 80 },
      ],
    };
    expect(clearSucceeded(base)).toBe(true);
    expect(evaluateObjectiveOutcome(base, 'clear', 5)).toMatchObject({ pass: true, label: 'PASS' });
    expect(evaluateObjectiveOutcome(base, 'no-loss', 5)).toMatchObject({ pass: true, label: 'PASS' });
    expect(evaluateObjectiveOutcome({ ...base, deaths: 1 }, 'no-loss', 5)).toMatchObject({ pass: false, label: 'FAIL' });
    expect(evaluateObjectiveOutcome(base, 'survival', 2)).toMatchObject({ pass: true, label: 'PASS' });
    expect(evaluateObjectiveOutcome(base, 'survival', 5)).toMatchObject({ pass: true, label: 'PASS' });
    const wipedBase = { ...base, clearTurns: null, ttkTurns: null, wavesCleared: 0, teamHpRemainingPct: 0, enemyHpRemainingPct: 60, perTurn: [{ turn: 1, damage: 8, damageTaken: 99, enemyHpRemainingPct: 60, teamHpRemainingPct: 0 }] };
    expect(evaluateObjectiveOutcome(wipedBase, 'survival', 5)).toMatchObject({ pass: false, label: 'FAIL' });
    expect(evaluateObjectiveOutcome({ ...base, clearTurns: null, wavesCleared: 1 }, 'clear', 5)).toMatchObject({ pass: false, label: 'FAIL' });
    expect(readFitScore([{ fitScore: 0.86 }])).toEqual({ score: 86, label: 'Fit 86%' });
    expect(readFitScore([{ score: 72 }])).toEqual({ score: 72, label: 'Fit 72%' });
    expect(readFitScore([null, {}, { score: -1 }])).toEqual({ score: null, label: 'Rule-based pick' });

    expect(readRunControls(DEFAULT_SIM_OPTIONS)).toMatchObject({ difficulty: 0, objective: 'clear', instability: 0 });
    expect(RUN_ENGINE_CAPABILITIES).toMatchObject({ difficulty: true, objective: true, instability: true, benchmarkLadder: true });
    const diff = applyRunControlPatch(DEFAULT_SIM_OPTIONS, { difficulty: 7 });
    expect(diff.difficulty).toBe(7);
    expect(readRunControls(diff).difficulty).toBe(7);
    expect(applyRunControlPatch(DEFAULT_SIM_OPTIONS, { objective: 'no-loss' }).objective).toBe('no-loss');
    expect(runOverrideSummary(applyRunControlPatch(DEFAULT_SIM_OPTIONS, { objective: 'no-loss' }), DEFAULT_SIM_OPTIONS).items).toContain('Objective No-loss');
    const survivalOpts = applyRunControlPatch(DEFAULT_SIM_OPTIONS, { objective: 'survival', survivalTurns: 8 });
    expect(survivalOpts).toMatchObject({ objective: 'survival', survivalTurns: 8 });
    expect(survivalOpts.horizon).toBeGreaterThanOrEqual(8);
    const inst = applyRunControlPatch(DEFAULT_SIM_OPTIONS, { instability: 4 });
    expect(inst.instability).toBe(4);
    expect(runOverrideSummary(inst, DEFAULT_SIM_OPTIONS).items.join(' ')).toMatch(/Instability 4/);
    expect(readRunControls({ ...DEFAULT_SIM_OPTIONS, difficulty: 12, objective: 'survival', survivalTurns: 4, instability: 9 } as never))
      .toMatchObject({ difficulty: 10, objective: 'survival', survivalTurns: 4, instability: 5 });
    expect(runOverrideSummary(DEFAULT_SIM_OPTIONS, DEFAULT_SIM_OPTIONS)).toEqual({ count: 0, items: [] });
    const changedOpts = {
      ...DEFAULT_SIM_OPTIONS, level: 200, horizon: 3, gearMode: 'max' as const, realmDepth: 240, enemyLevel: 450,
      dummy: { hp: 500000, defense: 12 }, baseline: { ...DEFAULT_SIM_OPTIONS.baseline, mastery: true, knowledge: true },
    };
    const overrideSummary = runOverrideSummary(changedOpts, DEFAULT_SIM_OPTIONS);
    expect(overrideSummary.count).toBe(8);
    for (const item of ['Lv 200', '3 turns', 'Max gear', 'RD 240', 'Enemy Lv 450', 'Dummy HP 500000', 'Dummy DEF 12', 'Baselines: Mastery, Knowledge C']) {
      expect(overrideSummary.items).toContain(item);
    }
  });

  it('round-trips run URL/session options and parses URL state/labels', () => {
    expect(readNumbersUrlState('?tab=replay&beat=72&rng=worst&scenario=library%3Agate%3A4080%3Ad1')).toEqual({
      tab: 'replay', beat: 72, rng: 'worst', scenario: 'library:gate:4080:d1', target: null,
    });
    expect(readNumbersUrlState('')).toEqual({ tab: 'breakdown', beat: null, rng: 'expected', scenario: null, target: null });
    expect(readNumbersUrlState('?tab=bogus&beat=-3&rng=nope')).toEqual({ tab: 'breakdown', beat: null, rng: 'expected', scenario: null, target: null });
    expect(parseNumbersTab('Coverage')).toBe('coverage');
    expect(parseNumbersTab('optimize')).toBe('optimize');
    expect(parseNumbersTab('OPTIMIZE')).toBe('optimize');
    expect(parseNumbersTab('upgrade')).toBe('upgrade');
    expect(parseNumbersTab('UPGRADE')).toBe('upgrade');
    expect(NUMBERS_TABS).toContain('upgrade');
    expect(readNumbersUrlState('?tab=optimize')).toEqual({ tab: 'optimize', beat: null, rng: 'expected', scenario: null, target: null });
    expect(readNumbersUrlState('?tab=upgrade&target=saved%3Abuild_a')).toEqual({
      tab: 'upgrade', beat: null, rng: 'expected', scenario: null, target: 'saved:build_a',
    });
    expect(writeNumbersUrlState({ tab: 'optimize' })).toBe('?tab=optimize');
    expect(writeNumbersUrlState({ tab: 'optimize', search: '?pick=dummy', scenario: 'dummy' })).toBe('?pick=dummy&tab=optimize&scenario=dummy');
    const upgradeSearch = writeNumbersUrlState({ tab: 'upgrade', target: 'saved:build_a' });
    expect(upgradeSearch).toBe('?tab=upgrade&target=saved%3Abuild_a');
    expect(readNumbersUrlState(upgradeSearch)).toMatchObject({ tab: 'upgrade', target: 'saved:build_a' });
    expect(writeNumbersUrlState({ tab: 'upgrade', target: null, search: '?tab=upgrade&target=saved%3Abuild_a' })).toBe('?tab=upgrade');
    expect(writeNumbersUrlState({ tab: 'upgrade', search: '?target=shared%3Ar1' })).toBe('?target=shared%3Ar1&tab=upgrade');
    expect(parseRngMode('BEST')).toBe('best');
    expect(parseBeat('12.9')).toBe(12);
    expect(parseBeat('nope')).toBeNull();
    expect(writeNumbersUrlState({ tab: 'breakdown', beat: null, rng: 'expected' })).toBe('');
    expect(writeNumbersUrlState({ tab: 'replay', beat: 72, rng: 'best', scenario: 'dummy' })).toBe('?tab=replay&beat=72&rng=best&scenario=dummy');
    expect(writeNumbersUrlState({ tab: 'coverage', search: '?pick=dummy&scenario=old', scenario: 'library%3Ax' })).toContain('tab=coverage');
    expect(writeNumbersUrlState({ tab: 'breakdown', search: '?pick=dummy&scenario=old', scenario: null })).toBe('?pick=dummy');
    expect(setSearchParam('?b=mine%3Aa&scenario=dummy', 'scenario', 'library%3Ax')).toBe('?b=mine%3Aa&scenario=library%253Ax');
    expect(setSearchParam('?b=mine%3Aa&scenario=dummy', 'scenario', null)).toBe('?b=mine%3Aa');
    expect(setSearchParam('', 'tab', 'replay')).toBe('?tab=replay');
    expect(readSearchParam('?scenario=library%3Ax', 'scenario')).toBe('library:x');
    expect(readSearchParam('?scenario=', 'scenario')).toBeNull();
    const scenarioKeys = ['dummy', 'enemy-attack', 'library:realm:pack:amalgam-gardens:rd64'];
    expect(resolveActiveCompareScenario('?scenario=enemy-attack', scenarioKeys)).toBe('enemy-attack');
    expect(resolveActiveCompareScenario('?scenario=missing', scenarioKeys, 'library:realm:pack:amalgam-gardens:rd64')).toBe('library:realm:pack:amalgam-gardens:rd64');
    expect(resolveActiveCompareScenario('', scenarioKeys)).toBe('dummy');
    expect(resolveActiveCompareScenario('?scenario=dummy', [])).toBe('');
    expect(shortScenarioLabel('Amalgam Gardens — representative pack (RD 64)')).toBe('Amalgam Gardens');
    expect(shortScenarioLabel('Training Dummy')).toBe('Training Dummy');
    expect(shortScenarioLabel('A very long scenario name that exceeds the compact limit', 18)).toBe('A very long scena…');
    expect(scenarioDepthTag('Amalgam Gardens — representative pack (RD 64)')).toBe('RD 64');
    expect(scenarioDepthTag('Training Dummy')).toBeNull();

    const token = encodeRunOptionsParam(FULL_RUN_OPTIONS);
    expect(token).toBeTruthy();
    const decoded = decodeRunOptionsParam(token);
    expect(decoded).toMatchObject({
      scenario: 'library', scenarioId: 'realm:pack:damarel:rd64', realmDepth: 64, enemyLevel: 120, level: 100,
      horizon: 1, gearMode: 'max', baseline: FULL_RUN_OPTIONS.baseline, dummy: FULL_RUN_OPTIONS.dummy,
      difficulty: 7, instability: 3, objective: 'no-loss', survivalTurns: 4,
    });
    expect(readRunOptionsPatchFromSearch(`?tab=replay&run=${token}`)).toEqual(decoded);
    expect(decodeRunOptionsParam('not-valid-base64!!!')).toBeNull();
    expect(decodeRunOptionsParam('')).toBeNull();
    const build = replayContextBuild('replay-exact');
    const search = writeNumbersUrlState({
      tab: 'replay', beat: 12, rng: 'worst', scenario: 'library:realm:pack:damarel:rd64', run: token,
    });
    expect(search).toContain('run=');
    expect(readRunParam(search)).toBe(token);
    const resolved = resolveReplayRouteOptions({
      baseOptions: { ...DEFAULT_SIM_OPTIONS, level: 100, horizon: 5 }, build, buildId: build.id, data: testData, index: testIndex, search,
    });
    expect(resolved).toMatchObject({ restoredFromRunParam: true, source: 'link' });
    expect(resolved.options).toMatchObject({
      horizon: 1, objective: 'no-loss', survivalTurns: 4, difficulty: 7, instability: 3, gearMode: 'max',
      baseline: FULL_RUN_OPTIONS.baseline, dummy: FULL_RUN_OPTIONS.dummy, scenario: 'library',
      scenarioId: 'realm:pack:damarel:rd64', enemyLevel: 120, realmDepth: 64, level: 100,
    });
    const legacyResolved = resolveReplayRouteOptions({
      baseOptions: { ...DEFAULT_SIM_OPTIONS, level: 100, horizon: 5 }, build, buildId: build.id, data: testData, index: testIndex,
      search: '?scenario=library%3Arealm%3Apack%3Adamarel%3Ard64',
    });
    expect(legacyResolved).toMatchObject({ restoredFromRunParam: false, source: 'link' });
    expect(legacyResolved.options).toMatchObject({ scenario: 'library', scenarioId: 'realm:pack:damarel:rd64', horizon: 5 });

    const storage = memoryStorage();
    vi.stubGlobal('window', { sessionStorage: storage });
    const sessionBuild = replayContextBuild('replay-session');
    writeStoredNumbersRun(sessionBuild.id, FULL_RUN_OPTIONS);
    const sessionResolved = resolveReplayRouteOptions({
      baseOptions: { ...DEFAULT_SIM_OPTIONS, level: 100, horizon: 5 }, build: sessionBuild, buildId: sessionBuild.id,
      data: testData, index: testIndex, search: '',
    });
    expect(sessionResolved).toMatchObject({ source: 'session', restoredFromRunParam: false });
    expect(sessionResolved.options).toMatchObject({ horizon: 1, objective: 'no-loss', difficulty: 7, scenarioId: 'realm:pack:damarel:rd64' });
    clearStoredNumbersRun(sessionBuild.id);
    expect(resolveReplayRouteOptions({
      baseOptions: { ...DEFAULT_SIM_OPTIONS, level: 100 }, build: sessionBuild, buildId: sessionBuild.id,
      data: testData, index: testIndex, search: '',
    }).source).toBe('auto');
    const patch = extractRunOptionsPatch(FULL_RUN_OPTIONS);
    expect(patch).toMatchObject({ horizon: 1, gearMode: 'max', difficulty: 7, instability: 3, objective: 'no-loss', survivalTurns: 4 });
    const merged = applyRunOptionsPatch({ ...DEFAULT_SIM_OPTIONS, horizon: 5 }, patch);
    expect(merged).toMatchObject({ horizon: 1, objective: 'no-loss' });
    expect(merged.traceLimit).toBeUndefined();
    expect(merged.lightweight).toBeUndefined();
  });

  it('parses real animation atlases, selects matching FX beats and normalizes tokens', () => {
    const manifest = parseAnimAtlasManifest({
      sheets: [
        { kind: 'spell', id: 'spe_flamestrike', name: 'Flamestrike', src: 'fx/flamestrike.webp', frameWidth: 128, frameHeight: 128, columns: 4, frameCount: 8, fps: 16 },
        { kind: 'creature', sprite: 'anim_badapple', subject: 'Bad Apple', file: 'fx/badapple.webp', frames: [1, 3, 5, 7], columns: 4, cellPx: 96 },
        { kind: 'relic', name: 'Blazefury', url: 'https://cdn.example/blazefury.webp', frameWidth: 64, frameHeight: 64, frames: [{ x: 0, y: 0, w: 64, h: 64 }, { x: 64, y: 0, w: 64, h: 64 }] },
      ],
    }, 'https://atlas.example/app/');
    expect(manifest).not.toBeNull();
    const sheets = manifest!.sheets;
    expect(sheets).toHaveLength(3);
    const spell = sheets.find((s) => s.kind === 'spell')!;
    expect(spell.src).toBe('https://atlas.example/app/fx/flamestrike.webp');
    expect(spell.frames).toHaveLength(8);
    expect(spell.frames[5]).toEqual({ x: 128, y: 128, w: 128, h: 128 });
    expect(spell.tokens).toContain('flamestrike');
    const creatureSheet = sheets.find((s) => s.kind === 'creature')!;
    expect(creatureSheet.frames).toEqual([
      { x: 96, y: 0, w: 96, h: 96 }, { x: 288, y: 0, w: 96, h: 96 },
      { x: 96, y: 96, w: 96, h: 96 }, { x: 288, y: 96, w: 96, h: 96 },
    ]);
    expect(sheets.find((s) => s.kind === 'relic')!.src).toBe('https://cdn.example/blazefury.webp');
    const grouped = parseAnimAtlasManifest({ atlases: { spell: { flamestrike: { file: 'spell/flamestrike.webp', columns: 4, frames: 8 } } } }, 'https://atlas.example/');
    expect(grouped?.sheets[0]).toMatchObject({ kind: 'spell', id: 'flamestrike', frameWidth: 64 });
    expect(parseAnimAtlasManifest({ sheets: [] }, 'https://x/')).toBeNull();
    expect(parseAnimAtlasManifest(null, 'https://x/')).toBeNull();

    const selectManifest = parseAnimAtlasManifest({
      sheets: [
        { kind: 'spell', id: 'spe_flamestrike', name: 'Flamestrike', src: 'a.webp', frameCount: 8 },
        { kind: 'relic', id: 'anim_relic_blazefury', name: 'Blazefury', src: 'b.webp', frameCount: 6 },
        { kind: 'creature', id: 'anim_badapple', name: 'Bad Apple', src: 'c.webp', frameCount: 6 },
      ],
    }, 'https://atlas.example/')!;
    expect(selectFxAtlasForBeat(selectManifest, { kind: 'cast', spellName: 'Flame Lash' })).toBeNull();
    expect(selectFxAtlasForBeat(selectManifest, { kind: 'cast', spellName: 'Flamestrike', source: 'Artifact: Flamestrike' })?.sheet.id).toBe('spe_flamestrike');
    expect(selectFxAtlasForBeat(selectManifest, { kind: 'proc', source: 'Relic: Blazefury' })?.sheet.id).toBe('anim_relic_blazefury');
    expect(selectFxAtlasForBeat(selectManifest, { kind: 'death', actorName: 'Bad Apple' })?.sheet.id).toBe('anim_badapple');
    expect(selectFxAtlasForBeat(selectManifest, { kind: 'attack', actorName: 'Bad Apple' })).toBeNull();
    expect(selectFxAtlasForBeat(null, { kind: 'cast', spellName: 'Flamestrike' })).toBeNull();

    const publicManifest = parseAnimAtlasManifest({
      atlases: {
        'spell-04': { url: 'anim/spell-04-abc.webp', width: 1024, height: 2112, frames: 512 },
        'relic-00': { url: 'anim/relic-00-def.webp', width: 1024, height: 1728, frames: 429 },
      },
      sprites: {
        spe_flamestrike: {
          category: 'spell', atlas: 'spell-04', fps: 12, loop: false,
          frames: [[0, 0, 64, 64], [64, 0, 64, 64]], mapping: { kind: 'spell', id: 'spell:flamestrike', name: 'Flamestrike' },
        },
        spe_unmapped: { category: 'spell', atlas: 'spell-04', fps: 12, loop: false, frames: [[0, 64, 64, 64]], mapping: null },
        anim_relic_blazefury: {
          category: 'relic', atlas: 'relic-00', fps: 12, loop: false, frames: [[0, 0, 64, 64]],
          mapping: { kind: 'relic', id: 'relic:blazefury', name: 'Blazefury' },
        },
      },
    }, 'https://atlas.example/');
    expect(publicManifest!.sheets).toHaveLength(2);
    const publicSpell = publicManifest!.sheets.find((s) => s.kind === 'spell')!;
    expect(publicSpell).toMatchObject({ id: 'spell:flamestrike', src: 'https://atlas.example/anim/spell-04-abc.webp' });
    expect(publicSpell.frames).toEqual([{ x: 0, y: 0, w: 64, h: 64 }, { x: 64, y: 0, w: 64, h: 64 }]);
    expect(publicSpell.tokens).toContain('flamestrike');
    expect(selectFxAtlasForBeat(publicManifest, { kind: 'cast', spellName: 'Flamestrike' })?.sheet.id).toBe('spell:flamestrike');
    expect(selectFxAtlasForBeat(publicManifest, { kind: 'cast', spellName: 'Unmapped' })).toBeNull();
    expect(normalizeFxToken('spe_flamestrike')).toBe('flamestrike');
    expect(normalizeFxToken('Relic: Blazefury')).toBe('blazefury');
    expect(normalizeFxToken('Artifact: Flame Lash')).toBe('flamelash');
    expect(normalizeFxToken('spell:flamestrike')).toBe('flamestrike');
  });
});

describe('engine causal trace annotations', () => {
  function statBlock(health: number, attack: number, intelligence: number, defense: number, speed: number) {
    return { health, attack, intelligence, defense, speed, total: health + attack + intelligence + defense + speed };
  }
  function synthCreature(id: string, name: string, klass: string, stats: ReturnType<typeof statBlock>): Creature {
    return {
      id, name, family: 'TestFamily', race: 'TestFamily', klass, baseStats: stats,
      traitName: '', traitId: null, materialName: '', materialId: '', sprite: '', isNew2_0: false,
      masteryTrait: '', realmDepth: 0, acquisition: [], hasStats: true,
    } as unknown as Creature;
  }
  const TEST_CREATURES: Creature[] = [
    synthCreature('creature:causal-ally', 'Causal Ally', 'Chaos', statBlock(400000, 100, 100, 0, 2000)),
    synthCreature('creature:causal-buddy', 'Causal Buddy', 'Chaos', statBlock(400000, 100, 100, 0, 1000)),
    synthCreature('creature:causal-enemy-a', 'Causal Enemy A', 'Nature', statBlock(1_000_000, 200, 200, 0, 1)),
    synthCreature('creature:causal-enemy-b', 'Causal Enemy B', 'Life', statBlock(1_000_000, 200, 200, 0, 1)),
    synthCreature('creature:causal-brute-a', 'Causal Brute A', 'Death', statBlock(1_000_000, 300, 0, 0, 2000)),
    synthCreature('creature:causal-brute-b', 'Causal Brute B', 'Death', statBlock(1_000_000, 300, 0, 0, 2000)),
  ];
  let irSeq = 0;
  function makeClause(trigger: TriggerId, target: TargetSelector, actions: EffectAction[]): EffectClause {
    return {
      id: `causal-clause-${++irSeq}`, text: 'synthetic causal clause', trigger, conditions: [], target, actions,
      tier: 'exact', assumptionIds: [], tags: [],
    };
  }
  function makeWorld(traitName: string, clauses: EffectClause[]) {
    const traitId = 'trait:causal-test';
    const rawTrait = {
      id: traitId, name: traitName, text: '', textConfidence: 'verified', class: '', family: '', creature: '',
      materialName: '', materialId: '', slots: ['artifact'], doesNotStack: false, tags: [], acquisition: [],
      ir: { sourceKind: 'trait', sourceId: traitId, name: traitName, text: '', clauses, tags: [] } as EffectIR,
    } as unknown as Trait;
    const data: AppData = { ...testData, creatures: [...testData.creatures, ...TEST_CREATURES], traits: [...testData.traits, rawTrait] };
    return { data, index: buildIndexes(data), traitId };
  }
  function buildWithParty(data: AppData, traitId: string, creatures: string[]): Build {
    const build = createEmptyBuild(data.meta.snapshot, 'Causal test');
    build.party = build.party.map((slot, i) => {
      if (i >= creatures.length) return { ...slot, creatureId: null, artifactTraitId: null };
      return { ...slot, creatureId: creatures[i]!, artifactTraitId: i === 0 ? traitId : null };
    });
    return build;
  }
  function encounter(creatures: string[]): SimOptions {
    return {
      ...DEFAULT_SIM_OPTIONS, level: 1, enemyLevel: 1, horizon: 1, scenario: 'custom',
      encounter: { waves: [creatures.map((creatureId) => ({ creatureId, level: 1, label: creatureId }))] },
    };
  }

  it('annotates Confused redirects only where applied and Blinded random-target selection in all modes', () => {
    const { data, index, traitId } = makeWorld('Causal Confusion', [
      makeClause('battle_start', { kind: 'allEnemies' }, [{ type: 'applyStatus', status: 'confused', turns: 3, potency: 1 }]),
    ]);
    const build = buildWithParty(data, traitId, ['creature:causal-buddy']);
    const opts = encounter(['creature:causal-brute-a', 'creature:causal-brute-b']);
    const result = evaluateBuild(build, data, index, opts, 'causal-confused');
    const bestAttacks = (result.best.trace?.events ?? []).filter((e) => e.kind === 'attack' && e.actorSide === 'enemy');
    const confused = bestAttacks.filter((e) => e.control === 'confused');
    expect(confused.length).toBeGreaterThan(0);
    expect(confused[0]).toMatchObject({ note: 'Confused → redirected to ally', targetSide: 'enemy' });
    const expectedAttacks = (result.expected.trace?.events ?? []).filter((e) => e.kind === 'attack' && e.actorSide === 'enemy' && e.control === 'confused');
    expect(expectedAttacks.length).toBeGreaterThan(0);
    expect(expectedAttacks[0]).toMatchObject({ note: 'Confused → redirected to ally (weighted)', targetSide: 'enemy' });
    const worstAttacks = (result.worst.trace?.events ?? []).filter((e) => e.kind === 'attack' && e.actorSide === 'enemy');
    expect(worstAttacks.some((e) => e.control === 'confused')).toBe(false);
    expect(worstAttacks.some((e) => e.targetSide === 'ally')).toBe(true);

    const blind = makeWorld('Causal Blind', [
      makeClause('battle_start', { kind: 'allAllies' }, [{ type: 'applyStatus', status: 'blind', turns: 3, potency: 1 }]),
    ]);
    const blindBuild = buildWithParty(blind.data, blind.traitId, ['creature:causal-ally', 'creature:causal-buddy']);
    const blindResult = evaluateBuild(blindBuild, blind.data, blind.index, encounter(['creature:causal-enemy-a', 'creature:causal-enemy-b']), 'causal-blind');
    for (const mode of ['expected', 'best', 'worst'] as const) {
      const attacks = (blindResult[mode].trace?.events ?? []).filter((e) => (e.kind === 'attack' || e.kind === 'dodge') && e.actorSide === 'ally');
      const blinded = attacks.filter((e) => e.control === 'blind');
      expect(blinded.length, `${mode} blinded attacks`).toBeGreaterThan(0);
      const expectedNote = mode === 'expected' ? 'Blinded → random target (weighted)' : 'Blinded → random target';
      expect(blinded[0]!.note?.startsWith(expectedNote)).toBe(true);
      expect(blinded[0]!.targetSide).toBe('enemy');
    }
  });

  it('honors traceLimit defaults/full caps without changing engine truth', async () => {
    // @ts-ignore -- seed helper is plain ESM outside src
    const { seedBuilds } = await import('../../../../scripts/lib/seed.mjs');
    const builds = seedBuilds() as Build[];
    const build = builds.find((b) => b.id === 'demo_anim_end');
    expect(build).toBeTruthy();
    const index = buildIndexes(testData);
    const opts: SimOptions = {
      ...DEFAULT_SIM_OPTIONS, level: 100, horizon: 5, scenario: 'library', scenarioId: 'realm:pack:path-of-the-damned:rd415',
    };
    const capped = evaluateBuild(build!, testData, index, opts, 'numbers', ['expected']);
    expect(capped.expected.trace?.limit).toBe(SIM_TRACE_MAX_EVENTS);
    expect(capped.expected.trace!.events.length).toBeLessThanOrEqual(SIM_TRACE_MAX_EVENTS);
    const small = evaluateBuild(build!, testData, index, { ...opts, traceLimit: 25 }, 'numbers', ['expected']);
    expect(small.expected.trace).toMatchObject({ limit: 25, truncated: true });
    expect(small.expected.trace?.events.length).toBe(25);
    expect(small.expected.outcome).toBe(capped.expected.outcome);
    expect(capped.expected.trace?.truncated).toBe(true);
    expect(capped.expected.trace!.events.length).toBe(SIM_TRACE_MAX_EVENTS);
    const full = evaluateBuild(build!, testData, index, { ...opts, traceLimit: SIM_TRACE_FULL_MAX_EVENTS }, 'numbers', ['expected']);
    expect(full.expected.trace?.limit).toBe(SIM_TRACE_FULL_MAX_EVENTS);
    expect(full.expected.trace!.events.length).toBeGreaterThan(capped.expected.trace!.events.length);
    expect(full.expected).toMatchObject({ outcome: capped.expected.outcome, clearTurns: capped.expected.clearTurns });
  });
});

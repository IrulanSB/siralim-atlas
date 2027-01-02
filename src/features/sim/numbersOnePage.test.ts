// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import fs from 'node:fs';
// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import path from 'node:path';
// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { ReplayBeat, ReplayPlan } from './replay/plan';
import { NUMBERS_TABS, type NumbersTab } from './replay/urlState';
import { isBackupExcludedKey, isSlimBackupPrefKey, isAppPrefKey } from '../../lib/backup';
import { perBuildKeyOwner } from '../../lib/storageCleanup';
import {
  DEFAULT_REPLAY_FILTERS, ENEMIES_PREVIEW_LIMIT, EVENTS_PREVIEW_LIMIT, KEY_REPLAY_KINDS, LOG_PREVIEW_LIMIT,
  NUMBERS_SECTIONS, NUMBERS_SECTION_TARGETS, REPLAY_IMPORTANCE_PRESETS, SOURCES_PREVIEW_LIMIT,
  beatImportance, beatPassesReplayFilters, computeReplayImportance, countHiddenReplayBeats,
  countHiddenRoutineBeats, filterReplayBeats, isKeyReplayBeat, isLogLineActiveTurn, logLineTurn,
  nearestVisibleReplayIndex, nextKeyReplayBeatIndex, nextVisibleKeyReplayIndex, nextVisibleReplayIndex,
  numbersSectionAnchor, numbersSectionForTab, numbersSectionFromAnchor, numbersSectionScrollTarget,
  numbersTabForSection, parseReplayJumpEvent, previewList, readNumbersSectionRequest,
  replayClampBeatIndex, replaySeekTurnIndex, replayStepTurnIndex, replayStepVisibleTurnIndex,
  visibleTurnStartIndex, type BeatImportance, type ReplayEventFilters,
} from './numbersOnePage';
import {
  NUMBERS_TICKS_MAX_SELECTION, NUMBERS_TICKS_PREFIX, clearNumbersTicksFields, countRememberedTicks,
  hasNumbersTicks, isNumbersTicksStorageKey, loadNumbersTicks, memoryStorage, numbersTicksKey,
  resetNumbersTicks, sanitizeNumbersTicks, saveNumbersTicks,
} from './numbersTicks';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const readFile = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

describe('one-page Numbers section mapping (no section navigation)', () => {
  it('covers all eight sections in DOM order with distinct anchors and legacy tab values', () => {
    expect(NUMBERS_SECTION_TARGETS.map((s) => s.id)).toEqual([
      'overview', 'timeline', 'breakdown', 'advisor', 'coverage', 'log', 'optimize', 'upgrade',
    ]);
    expect(NUMBERS_SECTIONS).toEqual(NUMBERS_SECTION_TARGETS.map((s) => s.id));
    expect(new Set(NUMBERS_SECTION_TARGETS.map((s) => s.anchor)).size).toBe(8);
    expect(NUMBERS_SECTION_TARGETS.map((s) => s.label)).toEqual([
      'Overview', 'Timeline', 'Breakdown', 'Advisor', 'Coverage', 'Log', 'Optimize', 'Upgrade',
    ]);
  });

  it('maps every legacy ?tab= value onto the matching in-page section and round-trips back', () => {
    expect(NUMBERS_TABS).toEqual(['breakdown', 'replay', 'log', 'advisor', 'coverage', 'optimize', 'upgrade']);
    for (const tab of NUMBERS_TABS) {
      const section = numbersSectionForTab(tab);
      expect(NUMBERS_SECTIONS).toContain(section);
      expect(numbersTabForSection(section)).toBe(tab);
      expect(NUMBERS_SECTION_TARGETS.some((s) => s.id === section)).toBe(true);
    }
    expect(numbersSectionForTab('replay')).toBe('timeline');
    expect(numbersTabForSection('timeline')).toBe('replay');
    expect(numbersTabForSection('overview')).toBe('breakdown');
    expect(numbersSectionForTab('breakdown')).toBe('breakdown');
  });

  it('reads explicit landing sections from legacy ?tab= and section anchors, with Overview as the natural top', () => {
    expect(readNumbersSectionRequest('')).toEqual({ section: 'overview', explicit: false });
    expect(readNumbersSectionRequest('?tab=bogus')).toEqual({ section: 'overview', explicit: false });
    expect(readNumbersSectionRequest('?tab=breakdown')).toEqual({ section: 'breakdown', explicit: true });
    expect(readNumbersSectionRequest('?tab=replay&beat=12')).toEqual({ section: 'timeline', explicit: true });
    expect(readNumbersSectionRequest('?tab=log')).toEqual({ section: 'log', explicit: true });
    expect(readNumbersSectionRequest('?tab=advisor')).toEqual({ section: 'advisor', explicit: true });
    expect(readNumbersSectionRequest('?tab=coverage')).toEqual({ section: 'coverage', explicit: true });
    expect(readNumbersSectionRequest('?tab=optimize&run=abc')).toEqual({ section: 'optimize', explicit: true });
    expect(readNumbersSectionRequest('?tab=upgrade&target=saved%3Ab1')).toEqual({ section: 'upgrade', explicit: true });
    expect(readNumbersSectionRequest('?tab=%20OPTIMIZE%20')).toEqual({ section: 'optimize', explicit: true });
    expect(readNumbersSectionRequest('?tab=advice')).toEqual({ section: 'advisor', explicit: true });
    expect(readNumbersSectionRequest('?tab=overview')).toEqual({ section: 'overview', explicit: true });
    expect(readNumbersSectionRequest('?tab=timeline')).toEqual({ section: 'timeline', explicit: true });
    expect(readNumbersSectionRequest('', '#numbers-panel-log')).toEqual({ section: 'log', explicit: true });
    expect(readNumbersSectionRequest('', '#numbers-timeline')).toEqual({ section: 'timeline', explicit: true });
    expect(readNumbersSectionRequest('?tab=coverage', '#numbers-panel-log')).toEqual({ section: 'coverage', explicit: true });
    expect(readNumbersSectionRequest('', '#elsewhere')).toEqual({ section: 'overview', explicit: false });
  });

  it('resolves section anchors both ways and computes a landing scroll offset under the workspace nav', () => {
    for (const section of NUMBERS_SECTIONS) {
      const anchor = numbersSectionAnchor(section);
      expect(numbersSectionFromAnchor(`#${anchor}`)).toBe(section);
      expect(numbersSectionFromAnchor(anchor)).toBe(section);
    }
    expect(numbersSectionFromAnchor('#numbers-timeline')).toBe('timeline');
    expect(numbersSectionFromAnchor('')).toBeNull();
    expect(numbersSectionFromAnchor('#numbers-nope')).toBeNull();
    expect(numbersSectionScrollTarget(1000, 34, 10)).toBe(956);
    expect(numbersSectionScrollTarget(20, 34, 10)).toBe(0);
    expect(numbersSectionScrollTarget(500, 0, 10)).toBe(490);
  });
});

describe('one-page progressive disclosure + replay-driven emphasis', () => {
  it('previews long lists in place and expands to every item', () => {
    const lines = Array.from({ length: 215 }, (_, i) => `T${(i % 5) + 1} line ${i + 1}`);
    const collapsed = previewList(lines, LOG_PREVIEW_LIMIT, false);
    expect(collapsed.items).toHaveLength(LOG_PREVIEW_LIMIT);
    expect(collapsed.total).toBe(215);
    expect(collapsed.hidden).toBe(215 - LOG_PREVIEW_LIMIT);
    expect(collapsed.canExpand).toBe(true);
    const expanded = previewList(lines, LOG_PREVIEW_LIMIT, true);
    expect(expanded.items).toHaveLength(215);
    expect(expanded.hidden).toBe(0);
    expect(expanded.canExpand).toBe(true);
    const short = previewList(lines.slice(0, 4), LOG_PREVIEW_LIMIT, false);
    expect(short.items).toHaveLength(4);
    expect(short.canExpand).toBe(false);
    expect(short.hidden).toBe(0);
    expect(LOG_PREVIEW_LIMIT).toBeGreaterThan(0);
    expect(EVENTS_PREVIEW_LIMIT).toBeGreaterThan(0);
    expect(ENEMIES_PREVIEW_LIMIT).toBeGreaterThan(0);
    expect(SOURCES_PREVIEW_LIMIT).toBeGreaterThan(0);
  });

  it('maps log lines to turns for playback emphasis', () => {
    expect(logLineTurn('T1 Asura Bonebreaker: is defeated')).toBe(1);
    expect(logLineTurn('T12 Something happened')).toBe(12);
    expect(logLineTurn('No turn prefix')).toBeNull();
    expect(isLogLineActiveTurn('T2 line', 2)).toBe(true);
    expect(isLogLineActiveTurn('T2 line', 1)).toBe(false);
    expect(isLogLineActiveTurn('No prefix', 2)).toBe(false);
    expect(isLogLineActiveTurn('T1 line', null)).toBe(false);
  });

  it('steps turns and seeks turn chips from the replay plan', () => {
    const plan = {
      beats: [
        { seq: 0, turn: 1 }, { seq: 1, turn: 1 }, { seq: 2, turn: 2 }, { seq: 3, turn: 2 }, { seq: 4, turn: 3 },
      ],
      turns: [
        { turn: 1, beatIndices: [0, 1], firstBeatIndex: 0, lastBeatIndex: 1, durationMs: 1 },
        { turn: 2, beatIndices: [2, 3], firstBeatIndex: 2, lastBeatIndex: 3, durationMs: 1 },
        { turn: 3, beatIndices: [4], firstBeatIndex: 4, lastBeatIndex: 4, durationMs: 1 },
      ],
    } as unknown as ReplayPlan;
    expect(replayClampBeatIndex(plan, -3)).toBe(0);
    expect(replayClampBeatIndex(plan, 99)).toBe(4);
    expect(replayClampBeatIndex(plan, 2)).toBe(2);
    expect(replayStepTurnIndex(plan, 0, 1)).toBe(2);
    expect(replayStepTurnIndex(plan, 1, 1)).toBe(2);
    expect(replayStepTurnIndex(plan, 3, 1)).toBe(4);
    expect(replayStepTurnIndex(plan, 4, 1)).toBe(4);
    expect(replayStepTurnIndex(plan, 4, -1)).toBe(2);
    expect(replayStepTurnIndex(plan, 3, -1)).toBe(2);
    expect(replayStepTurnIndex(plan, 1, -1)).toBe(0);
    expect(replayStepTurnIndex(plan, 0, -1)).toBe(0);
    expect(replaySeekTurnIndex(plan, 2)).toBe(2);
    expect(replaySeekTurnIndex(plan, 3)).toBe(4);
    expect(replaySeekTurnIndex(plan, 9)).toBeNull();
  });
});

function beat(over: Partial<ReplayBeat> & { kind: ReplayBeat['kind'] }): ReplayBeat {
  return {
    index: 0, seq: 0, turn: 1, tone: 'neutral', event: {} as ReplayBeat['event'], actorKey: null, actorName: 'A',
    actorSide: 'ally', targetKey: null, targetName: null, targetSide: null, targetKeys: [], action: null, amount: null,
    statusId: null, source: null, spellName: null, isDamage: false, isHeal: false, isBarrier: false, crit: false,
    dodge: false, approx: false, note: null, causalKind: null, enemyTurnStart: false, enemyPhase: false, wave: null,
    durationMs: 100, hpAfter: {}, deadAfter: [], statusEvents: [], label: over.kind, ...over,
  } as ReplayBeat;
}

describe('smart replay importance, presets, key events and jump-to-event mapping', () => {
  const beats = [
    beat({ seq: 0, kind: 'proc', tone: 'neutral' }), // 0 trigger (noise)
    beat({ seq: 1, kind: 'attack', tone: 'damage', isDamage: true, amount: 100 }), // 1 key action (outcome)
    beat({ seq: 2, kind: 'statusApply', tone: 'status', statusId: 'burning', targetKey: 'e1' }), // 2 status (detail)
    beat({ seq: 3, kind: 'cast', tone: 'damage', isDamage: true, amount: 200, crit: true }), // 3 key crit cast (outcome)
    beat({ seq: 4, kind: 'heal', tone: 'heal', isHeal: true, amount: 50 }), // 4 key heal (outcome)
    beat({ seq: 5, kind: 'other', tone: 'neutral', isDamage: true, amount: 30 }), // 5 action (other damage outcome)
    beat({ seq: 6, kind: 'other', tone: 'neutral', isHeal: true, amount: 20 }), // 6 heal (other heal outcome)
    beat({ seq: 7, kind: 'statusTick', tone: 'damage', amount: 5, approx: true, targetKey: 'e1' }), // 7 status approx (detail)
    beat({ seq: 8, kind: 'summon', tone: 'summon', enemyPhase: true }), // 8 key summon enemy phase (outcome)
    beat({ seq: 9, kind: 'death', tone: 'death', targetKey: 'e1' }), // 9 key death (outcome)
  ];

  it('classifies outcomes, details and noise with sensible defaults', () => {
    expect(REPLAY_IMPORTANCE_PRESETS.map((p) => p.id)).toEqual(['important', 'all']);
    expect(beats.map((b) => beatImportance(b))).toEqual([
      'noise', 'outcome', 'detail', 'outcome', 'outcome', 'outcome', 'outcome', 'detail', 'outcome', 'outcome',
    ]);
    expect(beatImportance(beat({ kind: 'attack', amount: 0 }))).toBe('detail');
    expect(beatImportance(beat({ kind: 'attack', dodge: true }))).toBe('detail');
    expect(beatImportance(beat({ kind: 'cast' }))).toBe('detail');
    expect(beatImportance(beat({ kind: 'cast', crit: true }))).toBe('outcome');
    expect(beatImportance(beat({ kind: 'heal', amount: 0 }))).toBe('detail');
    expect(beatImportance(beat({ kind: 'barrier', amount: 5 }))).toBe('outcome');
    for (const kind of ['death', 'revive', 'summon', 'extraTurn', 'timeline'] as const) {
      expect(beatImportance(beat({ kind }))).toBe('outcome');
    }
    expect(beatImportance(beat({ kind: 'statusTick', amount: 0 }))).toBe('noise');
    expect(beatImportance(beat({ kind: 'statusTick' }))).toBe('noise');
    expect(beatImportance(beat({ kind: 'statusTick', amount: 5, targetKey: 'e1' }))).toBe('detail');
    // ≥3% max-HP tick is an outcome; just under stays detail.
    expect(beatImportance(beat({ kind: 'statusTick', amount: 30, targetKey: 'e1' }), { targetMaxHp: 1000 })).toBe('outcome');
    expect(beatImportance(beat({ kind: 'statusTick', amount: 29, targetKey: 'e1' }), { targetMaxHp: 1000 })).toBe('detail');
    // Lethal tick is an outcome even when small.
    expect(beatImportance(beat({ kind: 'statusTick', amount: 5, targetKey: 'e1', deadAfter: ['e1'], hpAfter: { e1: 0 } }))).toBe('outcome');
    expect(beatImportance(beat({ kind: 'statusApply', statusId: 'burning' }))).toBe('detail');
    expect(beatImportance(beat({ kind: 'statusApply', statusId: 'burning' }), { refresh: true })).toBe('noise');
    for (const kind of ['statusExpire', 'proc', 'crit', 'dodge'] as const) {
      expect(beatImportance(beat({ kind }))).toBe('noise');
    }
    expect(beatImportance(beat({ kind: 'other' }))).toBe('noise');
    // Control-modified events always count as outcomes.
    expect(beatImportance(beat({ kind: 'other', causalKind: 'confused' }))).toBe('outcome');
    expect(beatImportance(beat({ kind: 'proc', event: { control: 'blind' } as never }))).toBe('outcome');
    expect(beatImportance(beat({ kind: 'proc' }), { control: false })).toBe('noise');
  });

  it('tracks status refreshes, expiry and post-death re-applies per target', () => {
    const sequence = [
      beat({ seq: 0, kind: 'statusApply', statusId: 'burning', targetKey: 'e1' }), // first apply: detail
      beat({ seq: 1, kind: 'statusApply', statusId: 'burning', targetKey: 'e1' }), // refresh: noise
      beat({ seq: 2, kind: 'statusTick', statusId: 'burning', targetKey: 'e1', amount: 50 }), // outcome (≥3% of 1000)
      beat({ seq: 3, kind: 'statusTick', statusId: 'burning', targetKey: 'e1', amount: 10 }), // detail
      beat({ seq: 4, kind: 'statusTick', statusId: 'burning', targetKey: 'e1', amount: 0 }), // noise
      beat({ seq: 5, kind: 'statusExpire', statusId: 'burning', targetKey: 'e1' }), // noise
      beat({ seq: 6, kind: 'statusApply', statusId: 'burning', targetKey: 'e1' }), // re-apply after expiry: detail
      beat({ seq: 7, kind: 'death', targetKey: 'e1', deadAfter: ['e1'], hpAfter: { e1: 0 } }), // clears statuses
      beat({ seq: 8, kind: 'statusApply', statusId: 'burning', targetKey: 'e1' }), // first apply again: detail
    ];
    const levels: BeatImportance[] = computeReplayImportance(sequence, { e1: 1000 });
    expect(levels).toEqual([
      'detail', 'noise', 'outcome', 'detail', 'noise', 'noise', 'detail', 'outcome', 'detail',
    ]);
    expect(computeReplayImportance([])).toEqual([]);
    expect(computeReplayImportance(sequence, new Map([['e1', 1000]]))).toEqual(levels);
  });

  it('filters with the Important preset by default (hides noise only), preserving original seek indices', () => {
    expect(DEFAULT_REPLAY_FILTERS).toEqual({ preset: 'important', approx: true, enemy: true });
    const visible = filterReplayBeats(beats, DEFAULT_REPLAY_FILTERS);
    expect(visible.map((e) => e.index)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(visible.every((e) => e.importance !== 'noise')).toBe(true);
    expect(visible.filter((e) => e.key).map((e) => e.index)).toEqual([1, 3, 4, 8, 9]);

    const all = filterReplayBeats(beats, { ...DEFAULT_REPLAY_FILTERS, preset: 'all' });
    expect(all.map((e) => e.index)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);

    const noApprox: ReplayEventFilters = { ...DEFAULT_REPLAY_FILTERS, approx: false };
    expect(filterReplayBeats(beats, noApprox).map((e) => e.index)).not.toContain(7);

    const noEnemy: ReplayEventFilters = { ...DEFAULT_REPLAY_FILTERS, enemy: false };
    expect(filterReplayBeats(beats, noEnemy).map((e) => e.index)).not.toContain(8);
    expect(beatPassesReplayFilters(beats[8]!, noEnemy)).toBe(false);
    expect(beatPassesReplayFilters(beats[1]!, noEnemy)).toBe(true);
    expect(beatPassesReplayFilters(beats[0]!, DEFAULT_REPLAY_FILTERS)).toBe(false);
    expect(beatPassesReplayFilters(beats[0]!, { ...DEFAULT_REPLAY_FILTERS, preset: 'all' })).toBe(true);

    const levels = computeReplayImportance(beats);
    expect(filterReplayBeats(beats, DEFAULT_REPLAY_FILTERS, levels).map((e) => e.index)).toEqual(visible.map((e) => e.index));
    expect(countHiddenReplayBeats(beats.length, visible.length)).toBe(1);
    expect(countHiddenRoutineBeats(beats, levels, DEFAULT_REPLAY_FILTERS)).toBe(1);
    expect(countHiddenRoutineBeats(beats, levels, { ...DEFAULT_REPLAY_FILTERS, preset: 'all' })).toBe(0);
  });

  it('flags key events and steps key/visible navigation inside the filtered set', () => {
    expect(beats.map(isKeyReplayBeat)).toEqual([false, true, false, true, true, false, false, false, true, true]);
    expect(KEY_REPLAY_KINDS).toContain('attack');
    expect(KEY_REPLAY_KINDS).toContain('timeline');
    expect(isKeyReplayBeat(beat({ kind: 'proc', crit: true }))).toBe(true);
    expect(isKeyReplayBeat(beat({ kind: 'statusApply', dodge: true }))).toBe(true);

    expect(nextKeyReplayBeatIndex(beats, 1, 1)).toBe(3);
    expect(nextKeyReplayBeatIndex(beats, 3, 1)).toBe(4);
    expect(nextKeyReplayBeatIndex(beats, 4, 1)).toBe(8);
    expect(nextKeyReplayBeatIndex(beats, 8, 1)).toBe(9);
    expect(nextKeyReplayBeatIndex(beats, 9, 1)).toBeNull();
    expect(nextKeyReplayBeatIndex(beats, 4, -1)).toBe(3);
    expect(nextKeyReplayBeatIndex(beats, 0, 1)).toBe(1);
    expect(nextKeyReplayBeatIndex(beats, 0, -1)).toBeNull();
    expect(nextKeyReplayBeatIndex([], 0, 1)).toBeNull();

    const visibleIndices = [1, 2, 4, 8];
    expect(nextVisibleReplayIndex(visibleIndices, 0, 1)).toBe(1);
    expect(nextVisibleReplayIndex(visibleIndices, 2, 1)).toBe(4);
    expect(nextVisibleReplayIndex(visibleIndices, 4, 1)).toBe(8);
    expect(nextVisibleReplayIndex(visibleIndices, 8, 1)).toBeNull();
    expect(nextVisibleReplayIndex(visibleIndices, 8, -1)).toBe(4);
    expect(nextVisibleReplayIndex(visibleIndices, 1, -1)).toBeNull();
    expect(nextVisibleReplayIndex([], 0, 1)).toBeNull();
    expect(nearestVisibleReplayIndex(visibleIndices, 0)).toBe(1);
    expect(nearestVisibleReplayIndex(visibleIndices, 3)).toBe(4);
    expect(nearestVisibleReplayIndex(visibleIndices, 99)).toBe(8);
    expect(nearestVisibleReplayIndex([], 3)).toBeNull();

    const filtered = [
      { index: 1, beat: { turn: 1 } },
      { index: 2, beat: { turn: 1 } },
      { index: 4, beat: { turn: 2 } },
    ];
    expect(visibleTurnStartIndex(filtered, 2)).toBe(4);
    expect(visibleTurnStartIndex(filtered, 9)).toBeNull();
    expect(replayStepVisibleTurnIndex(filtered, 1, 1)).toBe(4);
    expect(replayStepVisibleTurnIndex(filtered, 2, 1)).toBe(4);
    expect(replayStepVisibleTurnIndex(filtered, 4, 1)).toBe(4);
    expect(replayStepVisibleTurnIndex(filtered, 4, -1)).toBe(1);
    expect(replayStepVisibleTurnIndex(filtered, 2, -1)).toBe(1);
    expect(replayStepVisibleTurnIndex(filtered, 1, -1)).toBe(1);
    expect(replayStepVisibleTurnIndex([], 5, 1)).toBe(5);

    const filteredKeys = [
      { index: 1, key: true },
      { index: 2, key: false },
      { index: 4, key: true },
    ];
    expect(nextVisibleKeyReplayIndex(filteredKeys, 1, 1)).toBe(4);
    expect(nextVisibleKeyReplayIndex(filteredKeys, 4, 1)).toBeNull();
    expect(nextVisibleKeyReplayIndex(filteredKeys, 4, -1)).toBe(1);
    expect(nextVisibleKeyReplayIndex(filteredKeys, 2, -1)).toBe(1);
    expect(nextVisibleKeyReplayIndex([], 0, 1)).toBeNull();

    expect(parseReplayJumpEvent('1', 228)).toBe(0);
    expect(parseReplayJumpEvent(' 228 ', 228)).toBe(227);
    expect(parseReplayJumpEvent('0', 228)).toBeNull();
    expect(parseReplayJumpEvent('229', 228)).toBeNull();
    expect(parseReplayJumpEvent('12abc', 228)).toBeNull();
    expect(parseReplayJumpEvent('-3', 228)).toBeNull();
    expect(parseReplayJumpEvent('', 228)).toBeNull();
    expect(parseReplayJumpEvent('1', 0)).toBeNull();
  });
});

describe('remembered ticks store (local-only per build)', () => {
  it('saves, restores and sanitizes goal weights, moves, planning cap and Upgrade selection', () => {
    const storage = memoryStorage();
    expect(loadNumbersTicks('b1', storage)).toBeNull();
    expect(hasNumbersTicks('b1', storage)).toBe(false);

    saveNumbersTicks('b1', { goals: { damage: 10, ttk: 3, speed: 99, bogus: 4 } as never }, storage);
    saveNumbersTicks('b1', { moves: { roster: true, gems: false, nope: true as never } }, storage);
    saveNumbersTicks('b1', { stageId: 'late' }, storage);
    saveNumbersTicks('b1', { upgradeSelected: ['slot-0-artifact-type', 'slot-0-artifact-type', 'missing'], upgradeTargetKey: 'saved:t1' }, storage);

    const loaded = loadNumbersTicks('b1', storage)!;
    expect(loaded.goals).toEqual({ damage: 10, ttk: 3, speed: 10 });
    expect(loaded.moves).toEqual({ roster: true, gems: false });
    expect(loaded.stageId).toBe('late');
    expect(loaded.upgradeSelected).toEqual(['slot-0-artifact-type', 'missing']);
    expect(loaded.upgradeTargetKey).toBe('saved:t1');
    expect(countRememberedTicks(loaded)).toBe(3 + 1 + 1 + 2);
    expect(hasNumbersTicks('b1', storage)).toBe(true);
    expect(loadNumbersTicks('other-build', storage)).toBeNull();

    // Planning cap can be explicitly cleared to None (null) and survives sanitize.
    saveNumbersTicks('b1', { stageId: null }, storage);
    expect(loadNumbersTicks('b1', storage)?.stageId).toBeNull();
    // selection 'all' is stored as null and preserved.
    saveNumbersTicks('b1', { upgradeSelected: null }, storage);
    expect(loadNumbersTicks('b1', storage)?.upgradeSelected).toBeNull();
  });

  it('persists the replay detail preset per build with sanitization and clearing', () => {
    const storage = memoryStorage();
    saveNumbersTicks('b-preset', { replayPreset: 'all' }, storage);
    expect(loadNumbersTicks('b-preset', storage)?.replayPreset).toBe('all');
    expect(countRememberedTicks(loadNumbersTicks('b-preset', storage))).toBe(1);
    expect(hasNumbersTicks('b-preset', storage)).toBe(true);
    expect(sanitizeNumbersTicks({ v: 1, replayPreset: 'bogus' })).toBeNull();
    expect(sanitizeNumbersTicks({ v: 1, replayPreset: 'important' })?.replayPreset).toBe('important');
    saveNumbersTicks('b-preset', { replayPreset: 'important' }, storage);
    expect(loadNumbersTicks('b-preset', storage)?.replayPreset).toBe('important');
    clearNumbersTicksFields('b-preset', ['replayPreset'], storage);
    expect(loadNumbersTicks('b-preset', storage)).toBeNull();
    expect(hasNumbersTicks('b-preset', storage)).toBe(false);
  });

  it('rejects corrupt payloads, bounds selection size and clears fields/reset safely', () => {
    const storage = memoryStorage();
    storage.setItem(numbersTicksKey('bad'), '{not json');
    expect(loadNumbersTicks('bad', storage)).toBeNull();
    expect(sanitizeNumbersTicks('nope')).toBeNull();
    expect(sanitizeNumbersTicks({ v: 1 })).toBeNull();
    expect(sanitizeNumbersTicks({ v: 1, stageId: 'bogus' })).toBeNull();

    const huge = Array.from({ length: NUMBERS_TICKS_MAX_SELECTION + 25 }, (_, i) => `a${i}`);
    saveNumbersTicks('b2', { upgradeSelected: huge, upgradeTargetKey: 'saved:t' }, storage);
    expect(loadNumbersTicks('b2', storage)?.upgradeSelected).toHaveLength(NUMBERS_TICKS_MAX_SELECTION);

    saveNumbersTicks('b2', { goals: { damage: 5 } }, storage);
    clearNumbersTicksFields('b2', ['goals'], storage);
    const afterClear = loadNumbersTicks('b2', storage)!;
    expect(afterClear.goals).toBeUndefined();
    expect(afterClear.upgradeSelected).toHaveLength(NUMBERS_TICKS_MAX_SELECTION);

    resetNumbersTicks('b2', storage);
    expect(loadNumbersTicks('b2', storage)).toBeNull();
    expect(hasNumbersTicks('b2', storage)).toBe(false);
    expect(storage.getItem(numbersTicksKey('b2'))).toBeNull();
  });

  it('uses a per-build localStorage key excluded from backups and owned for cleanup', () => {
    const key = numbersTicksKey('build_1');
    expect(key).toBe(`${NUMBERS_TICKS_PREFIX}build_1.v1`);
    expect(isNumbersTicksStorageKey(key)).toBe(true);
    expect(isNumbersTicksStorageKey('atlas.optimize.config.build.x.v1')).toBe(false);
    expect(isAppPrefKey(key)).toBe(true);
    expect(isBackupExcludedKey(key)).toBe(true);
    expect(isSlimBackupPrefKey(key)).toBe(false);
    expect(perBuildKeyOwner(key)).toBe('build_1');
  });
});

describe('Numbers Observatory Rail page structure (source guards)', () => {
  const numbersSrc = readFile('NumbersPage.tsx');
  const stickySrc = readFile('numbersSticky.tsx');
  const numbersCss = readFile('numbers.css');
  const optimizeSrc = readFile('OptimizePage.tsx');
  const upgradeSrc = readFile('../upgrade/UpgradePage.tsx');
  const resultPanelSrc = readFile('optimize/OptimizeResultPanel.tsx');
  const simSettingsSrc = readFile('SimSettingsPanel.tsx');

  it('renders every section on one continuous page with NO section navigation, rail or tablist', () => {
    for (const section of NUMBERS_SECTIONS) {
      expect(numbersSrc).toContain(`data-numbers-section="${section}"`);
    }
    for (const anchor of ['numbers-overview', 'numbers-panel-replay', 'numbers-panel-breakdown', 'numbers-panel-advisor', 'numbers-panel-coverage', 'numbers-panel-log', 'numbers-panel-optimize', 'numbers-panel-upgrade']) {
      expect(numbersSrc).toContain(`id="${anchor}"`);
    }
    expect(numbersSrc).not.toContain('NumbersStickyBar');
    expect(numbersSrc).not.toContain('NumbersJumpRail');
    expect(numbersSrc).not.toContain('NUMBERS_JUMP_SECTIONS');
    expect(numbersSrc).not.toContain('numbers-jump');
    expect(numbersSrc).not.toContain('numbers-sticky-bar');
    expect(numbersSrc).not.toContain('activeNumbersSection');
    expect(numbersSrc).not.toContain('SegmentedTabs');
    expect(numbersSrc).not.toContain('role="tab"');
    expect(numbersSrc).not.toContain('role="tabpanel"');
    expect(numbersSrc).not.toContain('aria-selected');
    expect(numbersSrc).not.toContain('<select');
    expect(numbersSrc).not.toContain(' scrollspy');
    expect(stickySrc).not.toContain('NumbersJumpRail');
    expect(stickySrc).not.toContain('NumbersStickyBar');
    expect(stickySrc).not.toContain('aria-label="Numbers sections"');
    expect(numbersCss).not.toContain('.numbers-jump-rail');
    expect(numbersCss).not.toContain('.numbers-sticky-bar');
    expect(numbersCss).not.toContain('.numbers-jump-link');
    // URL sync must not hijack a route transition while a lazy route is loading.
    expect(numbersSrc).toContain('if (livePath !== location.pathname) return;');
  });

  it('uses the Observatory layout: main column + sticky right rail, real replay arena/timeline, filters & jump', () => {
    expect(numbersSrc).toContain('NumbersObservatoryRail');
    expect(numbersSrc).toContain('numbers-obs-layout');
    expect(numbersSrc).toContain('numbers-obs-main');
    expect(numbersSrc).toContain('<ReplayStage');
    expect(numbersSrc).toContain('<ReplayControls');
    expect(numbersSrc).toContain('<BattleTimeline');
    expect(numbersSrc).toContain('onKeyDown={onReplayKeyDown}');
    expect(numbersSrc).toContain('data-event-filter');
    expect(numbersSrc).toContain('data-jump-input');
    expect(numbersSrc).toContain('data-jump-go');
    expect(numbersSrc).toContain('data-key-prev');
    expect(numbersSrc).toContain('data-key-next');
    expect(numbersSrc).toContain('Showing {visibleReplayEvents.length} of {stagePlan.beats.length} events');
    expect(numbersSrc).toContain('data-replay-preset');
    expect(numbersSrc).toContain('numbers-replay-toolbar');
    expect(numbersSrc).toContain('computeReplayImportance');
    expect(numbersSrc).toContain('ReplayEventRow');
    expect(numbersSrc).toContain('TurnChipButton');
    expect(numbersSrc).toContain('ContextMenu');
    expect(numbersSrc).not.toContain('numbers-event-strip');
    expect(numbersSrc).not.toContain('numbers-stage-turn-detail');
    expect(numbersSrc).not.toContain('REPLAY_EVENT_CATEGORIES');
    expect(numbersSrc).toContain('handleRngChange');
    expect(numbersSrc).toContain('replay-outcome');
    // Legacy ?tab= / #anchor deep links scroll once on load (no nav UI).
    expect(numbersSrc).toContain('readNumbersSectionRequest');
    expect(numbersSrc).toContain('scrollToSectionStable(initialRequest.section)');
    expect(numbersSrc).toContain('numbersSectionAnchor');
    // Empty builds keep all sections + Optimize/Upgrade reachable, with no nav.
    expect(numbersSrc).toContain('numbers-empty-section');
    expect(numbersSrc).toContain('{optimizePanel}');
    expect(numbersSrc).toContain('{upgradePanel}');
    // Observatory rail styling (sticky right panel, 300px column, verdict hero + linear bars + stat rows).
    expect(numbersCss).toContain('.numbers-obs-layout');
    expect(numbersCss).toMatch(/\.numbers-obs-layout\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)\s*300px/);
    expect(numbersCss).toMatch(/\.numbers-obs-rail\s*\{[^}]*position:\s*sticky/);
    expect(numbersCss).toContain('.numbers-obs-verdict');
    expect(numbersCss).toContain('.numbers-obs-bars');
    expect(numbersCss).toContain('.numbers-obs-stats');
    expect(numbersCss).toContain('.numbers-obs-range-track');
    expect(numbersCss).toContain('.numbers-replay-toolbar');
    expect(numbersCss).not.toContain('.numbers-obs-dial');
    expect(numbersCss).not.toContain('.numbers-obs-facts');
    expect(stickySrc).not.toContain('ObservatoryDial');
    expect(stickySrc).not.toContain('numbers-obs-dial');
    expect(stickySrc).not.toContain('numbers-obs-facts');
    expect(stickySrc).not.toContain('<svg');
    expect(stickySrc).toContain('numbers-obs-rail');
    expect(stickySrc).toContain('Observatory');
    expect(stickySrc).toContain('Simulated');
    expect(stickySrc).toContain('data-observatory-verdict');
    expect(stickySrc).toContain('numbers-obs-range-track');
    // Native title attributes are banned (InfoTip only).
    expect(numbersSrc).not.toMatch(/<[a-z][a-zA-Z0-9]*\b[^>]*\stitle="/);
    expect(stickySrc).not.toMatch(/<[a-z][a-zA-Z0-9]*\b[^>]*\stitle="/);
  });

  it('ships tick benches with no presets/selects/wizard remnants in Optimize and Upgrade', () => {
    // Optimize: no goal preset cards, no stage preset select, no tablist, weight ticks + slider + stage ticks.
    expect(optimizeSrc).not.toContain('opt-preset-list');
    expect(optimizeSrc).not.toContain('opt-preset-card');
    expect(optimizeSrc).not.toContain('applyPreset');
    expect(optimizeSrc).not.toContain('presetUiDef');
    expect(optimizeSrc).not.toContain('role="tablist"');
    expect(optimizeSrc).not.toContain('role="tab"');
    expect(optimizeSrc).not.toContain('<select');
    expect(optimizeSrc).not.toContain('Stage preset');
    expect(optimizeSrc).toContain('data-goal-weight');
    expect(optimizeSrc).toContain('data-weight-cell');
    expect(optimizeSrc).toContain('data-weight-slider');
    expect(optimizeSrc).toContain('data-weight-value');
    expect(optimizeSrc).toContain('data-stage-cap="none"');
    expect(optimizeSrc).toContain('data-stage-cap={sid}');
    expect(optimizeSrc).toContain('data-opt-tick');
    expect(optimizeSrc).toContain('loadNumbersTicks');
    expect(optimizeSrc).toContain('saveNumbersTicks');
    expect(optimizeSrc).toContain('NumbersTickMemory');
    // Upgrade: 2-step Target → Plan & Apply, no presets, group All/None, unified count, next-best ticks.
    expect(upgradeSrc).not.toContain('up-preset');
    expect(upgradeSrc).not.toContain('UPGRADE_PRESETS');
    expect(upgradeSrc).not.toContain('renderPresets');
    expect(upgradeSrc).not.toContain('<select');
    expect(upgradeSrc).not.toContain('upgrade-step-review');
    expect(upgradeSrc).not.toContain('upgrade-step-apply');
    expect(upgradeSrc).not.toContain('upgrade-next-review');
    expect(upgradeSrc).not.toContain('upgrade-next-apply');
    expect(upgradeSrc).toContain('data-testid="upgrade-step-target"');
    expect(upgradeSrc).toContain('data-testid="upgrade-step-plan"');
    expect(upgradeSrc).toContain('data-testid="upgrade-next-plan"');
    expect(upgradeSrc).toContain('data-testid={`group-all-${group.category}`}');
    expect(upgradeSrc).toContain('data-testid={`group-none-${group.category}`}');
    expect(upgradeSrc).toContain('data-proxy-action');
    expect(upgradeSrc).toContain('actions selected');
    expect(upgradeSrc).toContain('Apply {selectedCount} of {totalCount} actions');
    expect(upgradeSrc).toContain('setGroupSelection');
    expect(upgradeSrc).toContain('loadNumbersTicks');
    expect(upgradeSrc).toContain('saveNumbersTicks');
    // Other surfaces on the Numbers page emit no <select> / tablist either.
    expect(resultPanelSrc).not.toContain('<select');
    expect(simSettingsSrc).not.toContain('<select');
    expect(simSettingsSrc).toContain('sim-gear-ticks');
    // Desktop-only Optimize config-rail sizing must not override optimize.css's <=680px reset.
    expect(numbersCss).toMatch(/@media \(min-width: 681px\) \{\s*\.numbers-page \.opt-config \{/);
    const optCss = readFile('optimize.css');
    expect(optCss).toMatch(/\.opt-config \{[^}]*order: 3;[^}]*position: static;[^}]*top: auto;[^}]*max-height: none;[^}]*overflow: visible;[^}]*width: 100%;/);
  });
});

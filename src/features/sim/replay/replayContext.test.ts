// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import fs from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AppData, Build } from '../../../lib/types';
import { createEmptyBuild } from '../../../lib/build';
import { buildIndexes } from '../../../lib/sim/dataCore';
import { DEFAULT_SIM_OPTIONS, type SimOptions } from '../../../lib/sim/types';
import {
  applyRunOptionsPatch,
  clearStoredNumbersRun,
  decodeRunOptionsParam,
  encodeRunOptionsParam,
  extractRunOptionsPatch,
  readRunOptionsPatchFromSearch,
  resolveReplayRouteOptions,
  writeStoredNumbersRun,
} from './numbersScenario';
import { readRunParam, writeNumbersUrlState } from './urlState';
import {
  applyRunControlPatch, clearSucceeded, evaluateObjectiveOutcome, readFitScore, readRunControls as getRunControls,
  runOverrideSummary, RUN_ENGINE_CAPABILITIES,
} from './runContext';

function readShard<T>(name: string): T {
  const url = new URL(`../../../../public/data/${name}.json`, import.meta.url);
  return JSON.parse(fs.readFileSync(url, 'utf8')) as T;
}

const data: AppData = {
  meta: readShard('meta'), creatures: readShard('creatures'), traits: readShard('traits'), materials: readShard('materials'),
  spells: readShard('spells'), specs: readShard('specs'), perks: readShard('perks'), relics: readShard('relics'),
  cards: readShard('cards'), artifactMods: readShard('artifactMods'), gemProps: readShard('gemProps'),
  reference: readShard('reference'), rules: readShard('rules'), sharedBuilds: readShard('sharedBuilds'),
  scenarios: readShard('scenarios'),
};
const index = buildIndexes(data);

function makeBuild(id = 'replay-context-build'): Build {
  const build = createEmptyBuild(data.meta.snapshot, 'Replay context build');
  build.id = id;
  const creatures = data.creatures.filter((c) => c.hasStats && c.baseStats && c.sprite && !c.id.startsWith('creature:test')).slice(0, 6);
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

function baseOptions(patch: Partial<SimOptions> = {}): SimOptions {
  return { ...DEFAULT_SIM_OPTIONS, level: 100, horizon: 5, ...patch };
}

const FULL_RUN_OPTIONS: SimOptions = {
  ...DEFAULT_SIM_OPTIONS,
  level: 100,
  horizon: 1,
  scenario: 'library',
  scenarioId: 'realm:pack:damarel:rd64',
  realmDepth: 64,
  enemyLevel: 120,
  gearMode: 'max',
  baseline: { guildBonuses: true, mastery: false, knowledge: true, personality: true },
  dummy: { hp: 12345, defense: 77 },
  difficulty: 7,
  instability: 3,
  objective: 'no-loss',
  survivalTurns: 4,
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('direct replay run-context preservation', () => {
  it('round-trips every SimOptions override through the run token', () => {
    const token = encodeRunOptionsParam(FULL_RUN_OPTIONS);
    expect(token).toBeTruthy();
    const decoded = decodeRunOptionsParam(token);
    expect(decoded).toMatchObject({
      scenario: 'library',
      scenarioId: 'realm:pack:damarel:rd64',
      realmDepth: 64,
      enemyLevel: 120,
      level: 100,
      horizon: 1,
      gearMode: 'max',
      baseline: { guildBonuses: true, mastery: false, knowledge: true, personality: true },
      dummy: { hp: 12345, defense: 77 },
      difficulty: 7,
      instability: 3,
      objective: 'no-loss',
      survivalTurns: 4,
    });
    expect(readRunOptionsPatchFromSearch(`?tab=replay&run=${token}`)).toEqual(decoded);
    expect(decodeRunOptionsParam('not-valid-base64!!!')).toBeNull();
    expect(decodeRunOptionsParam('')).toBeNull();
  });

  it('ReplayPage route restores exact options from the run token instead of saved Settings defaults', () => {
    const build = makeBuild('replay-exact');
    const token = encodeRunOptionsParam(FULL_RUN_OPTIONS)!;
    const search = writeNumbersUrlState({
      tab: 'replay',
      beat: 12,
      rng: 'worst',
      scenario: 'library:realm:pack:damarel:rd64',
      run: token,
    });
    expect(search).toContain('run=');
    expect(readRunParam(search)).toBe(token);
    const resolved = resolveReplayRouteOptions({
      baseOptions: baseOptions({ horizon: 5 }),
      build,
      buildId: build.id,
      data,
      index,
      search,
    });
    expect(resolved.restoredFromRunParam).toBe(true);
    expect(resolved.source).toBe('link');
    expect(resolved.options.horizon).toBe(1);
    expect(resolved.options.objective).toBe('no-loss');
    expect(resolved.options.survivalTurns).toBe(4);
    expect(resolved.options.difficulty).toBe(7);
    expect(resolved.options.instability).toBe(3);
    expect(resolved.options.gearMode).toBe('max');
    expect(resolved.options.baseline).toEqual(FULL_RUN_OPTIONS.baseline);
    expect(resolved.options.dummy).toEqual(FULL_RUN_OPTIONS.dummy);
    expect(resolved.options.scenario).toBe('library');
    expect(resolved.options.scenarioId).toBe('realm:pack:damarel:rd64');
    expect(resolved.options.enemyLevel).toBe(120);
    expect(resolved.options.realmDepth).toBe(64);
    expect(resolved.options.level).toBe(100);
  });

  it('stays backwards compatible with old scenario-only links (settings defaults for missing overrides)', () => {
    const build = makeBuild('replay-legacy');
    const resolved = resolveReplayRouteOptions({
      baseOptions: baseOptions({ horizon: 5 }),
      build,
      buildId: build.id,
      data,
      index,
      search: '?scenario=library%3Arealm%3Apack%3Adamarel%3Ard64',
    });
    expect(resolved.restoredFromRunParam).toBe(false);
    expect(resolved.source).toBe('link');
    expect(resolved.options.scenario).toBe('library');
    expect(resolved.options.scenarioId).toBe('realm:pack:damarel:rd64');
    expect(resolved.options.horizon).toBe(5);
  });

  it('uses the session run context when the direct route has no run/scenario params', () => {
    const storage = memoryStorage();
    vi.stubGlobal('window', { sessionStorage: storage });
    const build = makeBuild('replay-session');
    writeStoredNumbersRun(build.id, FULL_RUN_OPTIONS);
    const resolved = resolveReplayRouteOptions({
      baseOptions: baseOptions({ horizon: 5 }),
      build,
      buildId: build.id,
      data,
      index,
      search: '',
    });
    expect(resolved.source).toBe('session');
    expect(resolved.restoredFromRunParam).toBe(false);
    expect(resolved.options.horizon).toBe(1);
    expect(resolved.options.objective).toBe('no-loss');
    expect(resolved.options.difficulty).toBe(7);
    expect(resolved.options.scenarioId).toBe('realm:pack:damarel:rd64');
    clearStoredNumbersRun(build.id);
    // After clearing session, falls back to normal scenario resolution.
    const fallback = resolveReplayRouteOptions({ baseOptions: baseOptions(), build, buildId: build.id, data, index, search: '' });
    expect(fallback.source).toBe('auto');
  });

  it('extracts the exact options patch used by Numbers URL/session state', () => {
    const patch = extractRunOptionsPatch(FULL_RUN_OPTIONS);
    expect(patch).toMatchObject({
      horizon: 1, gearMode: 'max', difficulty: 7, instability: 3, objective: 'no-loss', survivalTurns: 4,
    });
    const merged = applyRunOptionsPatch(baseOptions({ horizon: 5 }), patch);
    expect(merged.horizon).toBe(1);
    expect(merged.objective).toBe('no-loss');
    expect(merged.traceLimit).toBeUndefined();
    expect(merged.lightweight).toBeUndefined();
  });
});

{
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
}

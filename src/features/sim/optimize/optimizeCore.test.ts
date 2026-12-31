import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_SIM_OPTIONS, FUSION_POLICIES, OPTIMIZER_MOVES, type SimOptions } from '../../../lib/sim/types';
import type { OptimizeConfig, OptimizerCandidateResultV2, OptimizerResultV2 } from '../../../lib/sim/optimizerTypes';
import {
  ADVANCED_SETUP_DEFAULT_OPEN, ALL_MOVES_OFF, ALL_MOVES_ON, DEFAULT_GOAL_PRESET, GOAL_DEFS, GOAL_PRESETS,
  GOAL_PRESET_IDS, LOCK_KEYS, MAX_RD, OPTIMIZE_CONFIG_SECTION_ORDER, advancedSummary, enabledMoveCount,
  goalPresetLabel, goalWeightEntries, goalWeightsSummary, mergeRestoredConfig, normalizeConstraints,
  normalizeLocks, optimizeConfigKey, requestSignature,
} from './optimizeConfig';
import {
  aggregateTaskProgress, clearPersistedOptimizeJobs, clearPersistedOptimizeJobsIdb, loadPersistedOptimizeJobs,
  loadPersistedOptimizeJobsIdb, normalizePersistedJobs, OptimizeJobStore, OPTIMIZE_JOBS_KEY, persistJobResult,
  savePersistedOptimizeJobs, savePersistedOptimizeJobsIdb, startingProgress, jobDedupeKey,
  type OptimizeJob, type OptimizeJobInput, type VariantTaskProgress,
} from '../../../lib/optimizeJobsCore';
import { cancelAllAndClearOptimizerData, subscribeOptimizerDataCleared } from '../../../lib/optimizeJobs';
import {
  createMemoryStorage, loadOptimizeResultState, OPTIMIZE_CONFIG_GLOBAL_KEY, OPTIMIZE_RESULT_BUILD_PREFIX,
  OPTIMIZE_RESULT_GLOBAL_KEY, resetOptimizeResultSessionForTests, saveOptimizeResultState,
} from '../../../lib/optimizeStore';
import { idbGet, idbSet, resetIdbStoreForTests } from '../../../lib/idbStore';
import { mergeOptimizerResults } from '../../../lib/sim/optimizer';
import {
  RESULT_ALTERNATIVES_PREVIEW, RESULT_SECTION_ORDER, RESULT_TOP_CHANGES_PREVIEW, RESULT_TRUST_SECTIONS,
  buildOutcomeChart, buildOutcomeTiles, previewAlternativeRows, previewChangeRows, shouldShowEmptyPlaceholder,
} from './optimizeResultModel';
import {
  benchmarkWeightShare, CHANGE_PREVIEW_ROWS, conciseChangeLine, fmtInt, fmtPct, fmtScore, formatJobElapsed,
  fusionPolicyLabel, gearCapsSummary, gearPolicyNote, parseChangeRows, pctDelta, replayBenchmarkSpec,
  replayCacheKey, replayOptionsFor, replayOptionsKey,
} from './optimizeUi';
import {
  applyPresetSimOverrides, listPresetUiDefs, normalizePresetId, presetUiDef, presetUiDefs,
} from './optimizePresetUi';
import {
  OptimizeJobToastView, OptimizeJobsList, TopbarJobsMenu, isOptimizeWorkspaceRoute,
  type OptimizeJobsListProps, type TopbarJobsMenuProps,
} from './OptimizeJobsStrip';

function baseConfig(): OptimizeConfig {
  return {
    version: 1, sim: { ...DEFAULT_SIM_OPTIONS, level: 100, horizon: 5, realmDepth: 1 },
    goals: { damage: 8, ttk: 5, survivability: 4, consistency: 3, speed: 2, acquisition: 0, control: 3 },
    preset: DEFAULT_GOAL_PRESET, moves: { ...ALL_MOVES_ON }, fusionPolicy: 'prefer', gearPolicy: 'free',
    partnerPoolScope: 'same', candidateMode: 'all', customPoolIds: [], specMode: 'lock', allowedSpecIds: null,
    softCost: false, hardRdEnabled: false, hardRd: 240, maxCostEnabled: false, maxCost: 100000,
    constraints: normalizeConstraints(undefined), locks: {}, stageId: null, gearCaps: null,
  };
}

function jobInput(buildId: string, requestKey: string, overrides: Partial<OptimizeJobInput> = {}): OptimizeJobInput {
  return {
    buildId, buildName: `Build ${buildId}`, requestKey, request: { buildId } as OptimizeJobInput['request'],
    fusionPolicy: 'prefer', presetLabel: 'Balanced', movesSummary: 'Fusion partners', poolLabel: 'All creatures', ...overrides,
  };
}

function fakeResult(signature = 'best-sig'): OptimizerResultV2 {
  return { best: { signature }, alternatives: [] } as unknown as OptimizerResultV2;
}

function candidate(
  signature: string, score: number,
  opts: { fused?: number; damage?: number; survival?: number; control?: number; consistency?: number; changes?: string[] } = {},
): OptimizerCandidateResultV2 {
  const damage = opts.damage ?? 1000;
  const metrics = {
    expectedDamage: damage, bestDamage: damage, worstDamage: damage, ttkTurns: 4, survivabilityPct: opts.survival ?? 80,
    consistencyPct: opts.consistency ?? 90, coveragePct: 50, speedScore: 100, acquisitionCost: null,
    objectiveScore: score, fusedCount: opts.fused ?? 0,
  };
  const dummyMetrics = {
    expectedDamage: damage, bestDamage: damage, worstDamage: damage, rawDamage: damage, overkillDamage: 0, ttkTurns: 4,
    clearTurns: null, targetHp: 1, survivabilityPct: 0, consistencyPct: 100, speedScore: 100, damageTaken: 0,
    healingDone: 0, deaths: 0, enemyHpRemainingPct: 100, controlRaw: 0, controlQuality: 0, statusApplications: 0,
    debuffsApplied: 0, triggersFired: 0, dodges: 0, crits: 0, resurrections: 0, minionsSummoned: 0, coveragePct: 50,
    fusedCount: opts.fused ?? 0,
  };
  const enemyMetrics = {
    ...dummyMetrics, expectedDamage: 0, bestDamage: 0, worstDamage: 0, rawDamage: 0, ttkTurns: null, clearTurns: 4,
    survivabilityPct: opts.survival ?? 80, consistencyPct: opts.consistency ?? 90, enemyHpRemainingPct: 0,
    controlRaw: 1, controlQuality: opts.control ?? 1, debuffsApplied: 1,
  };
  return {
    rank: 1, score, label: signature, summary: signature, metrics,
    build: { id: signature } as unknown as OptimizerCandidateResultV2['build'],
    changes: opts.changes ?? [`Changes ${signature}`],
    benchmarks: {
      dummy: {
        id: 'dummy', label: 'Training Dummy', scenarioName: 'Training Dummy', description: '', objective: 'dummy',
        metrics: dummyMetrics, coverageTiers: { exact: 0, approx: 0, unmodeled: 0, exactPct: 0, modeledPct: 0, approxPct: 0 } as never,
        coveragePct: 50, options: {} as never,
      },
      enemy: {
        id: 'enemy', label: 'Enemy attack', scenarioName: 'Enemy attack', description: '', objective: 'clear',
        metrics: enemyMetrics, coverageTiers: { exact: 0, approx: 0, unmodeled: 0, exactPct: 0, modeledPct: 0, approxPct: 0 } as never,
        coveragePct: 50, options: {} as never,
      },
    },
    scoreBreakdown: [{ key: 'dummy.damage', label: 'Damage', benchmark: 'dummy', weight: 8, quality: score / 10, contribution: score, detail: '' }],
    signature, coverage: {} as never, enemyCoverage: {} as never,
    coverageTiers: { exact: 0, approx: 0, unmodeled: 0, exactPct: 0, modeledPct: 0, approxPct: 0 } as never,
    warnings: [], unmodeledPicks: [], inertPicks: [], approxPicks: [],
  } as unknown as OptimizerCandidateResultV2;
}

function variantResult(
  name: string, best: OptimizerCandidateResultV2, alternatives: OptimizerCandidateResultV2[] = [], over: Partial<OptimizerResultV2> = {},
): OptimizerResultV2 {
  return {
    judged: 100, evaluatedCreatures: 55, poolSize: 55, shortlistSize: 48, specMode: 'lock', chosenSpecName: null,
    fusionPolicy: 'prefer', best, alternatives, baseline: {} as never, notes: [`note ${name}`], elapsedMs: 1000,
    coverage: {} as never, assumptions: [], benchmarks: {} as never, enemyBenchmarkDefinition: {} as never,
    enemyBenchmarkOptions: {} as never, dummyBenchmarkOptions: {} as never, gearPolicy: 'free', partnerPoolScope: 'same',
    locks: {}, constraints: {} as never, gearCaps: null, stageId: null, infeasible: false, infeasibleReason: null,
    warnings: [`warn ${name}`], scoreBreakdown: best.scoreBreakdown, coverageTiers: {} as never,
    searchedFields: [`field ${name}`], notSearchedFields: [`not ${name}`], ...over,
  } as unknown as OptimizerResultV2;
}

describe('optimize config and job store', () => {
  it('defines strategy presets, move constants, weights, advanced defaults and normalized restores', () => {
    expect(GOAL_PRESETS.map((p) => p.label)).toEqual([
      'Balanced', 'Never die', 'Turn-0 clear', 'Speed farm', 'Boss killer',
      'DoT / attrition', 'Stat stack', 'Multi-cast & extra turns', 'Dodge / control lock', 'Minions / tribal',
    ]);
    expect(GOAL_PRESET_IDS).toEqual([
      'balanced', 'never-die', 'turn0-clear', 'speed-farm', 'boss-killer',
      'dot-attrition', 'stat-stack', 'multi-cast', 'dodge-control', 'minions-tribal',
    ]);
    expect(DEFAULT_GOAL_PRESET).toBe('balanced');
    expect(goalPresetLabel('never-die')).toBe('Never die');
    expect(goalPresetLabel('custom')).toBe('Custom weights');
    expect(goalPresetLabel('unknown')).toBe('Custom weights');
    const neverDie = GOAL_PRESETS.find((p) => p.id === 'never-die')!;
    expect(neverDie.weights).toMatchObject({ survivability: 8, worstSurvival: 10 });
    expect(neverDie.objective).toBe('no-loss');
    expect(neverDie.tagline).toContain('zero deaths');
    expect(GOAL_PRESETS.find((p) => p.id === 'turn0-clear')!.weights.ttk).toBe(10);
    expect(GOAL_PRESETS.every((p) => !p.softCost && !p.hardRd && p.tagline.length > 10 && p.sacrifices.length > 3)).toBe(true);
    expect(GOAL_DEFS.map((d) => d.id)).toEqual(['damage', 'ttk', 'speed', 'survivability', 'worstSurvival', 'control', 'consistency', 'acquisition']);

    expect(OPTIMIZER_MOVES).toHaveLength(9);
    expect(Object.keys(ALL_MOVES_ON).sort()).toEqual(OPTIMIZER_MOVES.map((m) => m.id).sort());
    expect(Object.values(ALL_MOVES_OFF).every((v) => v === false)).toBe(true);
    expect(enabledMoveCount(ALL_MOVES_ON)).toBe(9);
    expect(enabledMoveCount(ALL_MOVES_OFF)).toBe(0);
    expect(enabledMoveCount({ ...ALL_MOVES_ON, roster: false, cards: false })).toBe(7);
    expect(LOCK_KEYS.length).toBeGreaterThan(0);
    expect(OPTIMIZE_CONFIG_SECTION_ORDER).toEqual(['goal', 'pool', 'moves', 'scoring', 'advanced']);
    expect(ADVANCED_SETUP_DEFAULT_OPEN).toBe(false);
    expect(MAX_RD).toBe(99999);

    const entries = goalWeightEntries({ damage: 10, ttk: 4, survivability: 1, consistency: 1, speed: 1, acquisition: 0, control: 2 });
    expect(entries).toHaveLength(8);
    expect(entries[0]).toMatchObject({ id: 'damage', short: 'Damage', value: 10 });
    expect(entries.find((e) => e.id === 'worstSurvival')?.value).toBe(0);
    const summary = goalWeightsSummary({ damage: 8, ttk: 5, survivability: 4, consistency: 3, speed: 2, acquisition: 0, control: 3, worstSurvival: 6 });
    for (const text of ['Damage 8', 'TTK 5', 'Control 3', 'Worst-case 6']) expect(summary).toContain(text);

    const base = baseConfig();
    const restored = mergeRestoredConfig(base, {
      ...base, sim: { ...base.sim, level: 250 }, preset: 'safe', moves: { ...ALL_MOVES_ON, roster: false } as never,
      fusionPolicy: 'bogus' as never, gearPolicy: 'upgrade', partnerPoolScope: 'current', hardRdEnabled: true,
      hardRd: 999999, maxCostEnabled: true, maxCost: -50, specMode: 'choose',
      allowedSpecIds: ['spec:one', 42 as unknown as string],
      constraints: { requiredCreatures: ['Efreet', 7 as unknown as string] } as never,
      locks: { creature: [true, false, 'yes' as unknown as boolean], rest: [true] } as never,
      stageId: 'not-a-stage' as never,
    });
    expect(restored).toMatchObject({
      sim: { level: 250, objective: 'no-loss' }, preset: 'never-die', goals: { worstSurvival: 10 },
      fusionPolicy: 'prefer', gearPolicy: 'upgrade', partnerPoolScope: 'current', hardRd: MAX_RD, maxCost: 0,
      specMode: 'choose', allowedSpecIds: ['spec:one'], stageId: null,
    });
    expect(restored.moves).toMatchObject({ roster: false, fusions: true });
    expect(restored.constraints.requiredCreatures).toEqual(['Efreet']);
    expect(restored.locks.creature).toEqual([true, false, false, false, false, false]);
    expect(Object.keys(restored.locks)).toEqual(['creature']);
    expect(mergeRestoredConfig(base, null)).toBe(base);
    expect(optimizeConfigKey(base)).toBe(optimizeConfigKey(baseConfig()));
    expect(optimizeConfigKey({ ...base, preset: 'safe' })).not.toBe(optimizeConfigKey(base));
    expect(normalizeLocks({ creature: [true] }).creature).toEqual([true, false, false, false, false, false]);
    expect(normalizeConstraints({ bannedTraits: ['Smolder'] }).bannedTraits).toEqual(['Smolder']);
    const meta = advancedSummary({
      sim: { level: 100, realmDepth: 3 }, gearPolicy: 'Optimize freely', partnerPoolScope: 'same', fusePolicy: 'prefer',
      hardRdEnabled: true, hardRd: 240, stageId: null, partnerLabel: 'Same as pool', fuseLabel: 'Prefer fusions',
    });
    for (const text of ['Lv 100', 'RD 3', 'Artifact, Nether & gems: Optimize freely', 'Partner: Same as pool', 'Fusion: Prefer fusions', 'Hard RD ≤ 240']) {
      expect(meta).toContain(text);
    }
    expect(typeof requestSignature).toBe('function');
  });

  it('runs one job at a time, dedupes, clamps progress, cancels/dismisses/reorders and caps history', () => {
    let now = 1000;
    const store = new OptimizeJobStore({ now: () => now, idPrefix: 'job-' });
    const first = store.start(jobInput('b1', 'k1'));
    expect(first).toMatchObject({ deduped: false, job: { id: 'job-1', status: 'running', startedAt: 1000 } });
    expect(first.job.progress?.pct).toBe(1);
    now = 1100;
    const second = store.start(jobInput('b2', 'k2'));
    expect(second.job).toMatchObject({
      status: 'queued',
      progress: { phase: 'Queued', pct: 0, detail: 'Waiting for the active optimizer job to finish.' },
    });
    expect(second.job.startedAt).toBeUndefined();
    expect(store.getSnapshot()).toMatchObject({ activeJobId: 'job-1' });
    expect(store.getSnapshot().jobs.map((j) => j.id)).toEqual(['job-1', 'job-2']);
    now = 1500;
    expect(store.complete('job-1', fakeResult('a'))).toMatchObject({
      status: 'done', finishedAt: 1500, result: { best: { signature: 'a' } }, progress: { pct: 100 },
    });
    expect(store.getSnapshot().activeJobId).toBe('job-2');
    expect(store.getSnapshot().jobs.find((j) => j.id === 'job-2')).toMatchObject({
      status: 'running', startedAt: 1500, progress: { phase: 'Starting worker' },
    });

    const dedupeStore = new OptimizeJobStore({ now: () => 1000, idPrefix: 'job-' });
    const d1 = dedupeStore.start(jobInput('b1', 'same-key'));
    expect(dedupeStore.start(jobInput('b1', 'same-key'))).toMatchObject({ deduped: true, job: { id: d1.job.id } });
    const otherBuild = dedupeStore.start(jobInput('b2', 'same-key'));
    expect(otherBuild.deduped).toBe(false);
    expect(dedupeStore.start(jobInput('b2', 'same-key'))).toMatchObject({ deduped: true, job: { status: 'queued' } });
    expect(jobDedupeKey('b1', 'k')).not.toBe(jobDedupeKey('b1', 'k '));
    dedupeStore.complete(d1.job.id, fakeResult());
    dedupeStore.complete(otherBuild.job.id, fakeResult());
    const rerun = dedupeStore.start(jobInput('b1', 'same-key'));
    expect(rerun).toMatchObject({ deduped: false, job: { status: 'running' } });
    expect(rerun.job.id).not.toBe(d1.job.id);

    const progressStore = new OptimizeJobStore({ now: () => 100 });
    const a = progressStore.start(jobInput('b1', 'a'));
    const b = progressStore.start(jobInput('b2', 'b'));
    expect(progressStore.setProgress(a.job.id, { phase: 'Searching Artifacts', pct: 42.6, detail: 'slot 2' })?.progress)
      .toEqual({ phase: 'Searching Artifacts', pct: 43, detail: 'slot 2' });
    expect(progressStore.setProgress(a.job.id, { phase: 'Searching Relics', pct: 10 })?.progress?.pct).toBe(43);
    expect(progressStore.setProgress(b.job.id, { phase: 'Ignored', pct: 50 })).toBeNull();
    expect(progressStore.fail(a.job.id, 'boom')).toMatchObject({ status: 'error', error: 'boom', progress: null });
    expect(progressStore.getSnapshot().activeJobId).toBe(b.job.id);
    expect(progressStore.getSnapshot().jobs.find((j) => j.id === b.job.id)?.status).toBe('running');

    const cancelStore = new OptimizeJobStore({ now: () => 500 });
    const ca = cancelStore.start(jobInput('b1', 'a'));
    const cb = cancelStore.start(jobInput('b2', 'b'));
    const cc = cancelStore.start(jobInput('b3', 'c'));
    expect(cancelStore.cancel(cc.job.id)).toMatchObject({ cancelled: true, wasActive: false });
    expect(cancelStore.getSnapshot().activeJobId).toBe(ca.job.id);
    expect(cancelStore.cancel(cc.job.id).cancelled).toBe(false);
    expect(cancelStore.cancel(ca.job.id)).toMatchObject({ cancelled: true, wasActive: true });
    expect(cancelStore.getSnapshot().activeJobId).toBe(cb.job.id);
    cancelStore.complete(cb.job.id, fakeResult());
    expect(cancelStore.dismiss(cb.job.id)).toBe(true);
    expect(cancelStore.dismiss(cc.job.id)).toBe(true);
    const cd = cancelStore.start(jobInput('b4', 'd'));
    expect(cancelStore.dismiss(cd.job.id)).toBe(false);
    cancelStore.dismissBuildTerminal('b1');
    expect(cancelStore.getSnapshot().jobs.some((j) => j.id === ca.job.id)).toBe(false);
    expect(cancelStore.getSnapshot().activeJobId).toBe(cd.job.id);

    const capStore = new OptimizeJobStore({ now: () => 1 });
    for (let i = 0; i < 11; i += 1) {
      const res = capStore.start(jobInput(`b${i}`, `k${i}`));
      capStore.complete(res.job.id, fakeResult(`sig-${i}`));
    }
    expect(capStore.getSnapshot().jobs.map((j) => j.buildId)).toEqual(['b3', 'b4', 'b5', 'b6', 'b7', 'b8', 'b9', 'b10']);
    expect(capStore.getSnapshot().activeJobId).toBeNull();

    const reorderStorage = createMemoryStorage();
    const reorderStore = new OptimizeJobStore({ now: () => 100, storage: reorderStorage });
    const ra = reorderStore.start(jobInput('b1', 'a'));
    const rb = reorderStore.start(jobInput('b2', 'b'));
    const rc = reorderStore.start(jobInput('b3', 'c'));
    reorderStore.setProgress(ra.job.id, { phase: 'Searching Gems', pct: 30 });
    const rd = reorderStore.start(jobInput('b4', 'd'));
    expect(reorderStore.moveQueuedJob(rd.job.id, -1)).toBe(true);
    expect(reorderStore.getSnapshot().jobs.map((j) => j.id)).toEqual([ra.job.id, rb.job.id, rd.job.id, rc.job.id]);
    expect(reorderStore.moveQueuedJob(rb.job.id, -1)).toBe(false);
    expect(reorderStore.moveQueuedJob(rd.job.id, 1)).toBe(true);
    expect(reorderStore.getSnapshot().jobs.map((j) => j.id)).toEqual([ra.job.id, rb.job.id, rc.job.id, rd.job.id]);
    const restored = new OptimizeJobStore({ now: () => 900, storage: reorderStorage, restore: true });
    expect(restored.resume('missing')).toBeNull();
    const order = restored.getSnapshot().jobs.map((j) => j.id);
    expect(restored.getSnapshot().jobs.find((j) => j.id === ra.job.id)?.status).toBe('paused');
    expect(restored.cancel(ra.job.id)).toMatchObject({ cancelled: true, wasActive: true });
    expect(restored.getSnapshot().activeJobId).toBe(order[1]);
    expect(restored.getSnapshot().jobs.find((j) => j.id === order[1])?.status).toBe('running');
    expect(restored.getSnapshot().jobs.find((j) => j.id === order[2])?.status).toBe('queued');

    const clearStorage = createMemoryStorage();
    const clearStore = new OptimizeJobStore({ now: () => 100, storage: clearStorage });
    clearStore.start(jobInput('b1', 'a'));
    clearStore.start(jobInput('b2', 'b'));
    expect(clearStore.clearAll()).toBe(2);
    expect(clearStore.getSnapshot()).toEqual({ jobs: [], activeJobId: null });
    expect(clearStorage.getItem(OPTIMIZE_JOBS_KEY)).toBeNull();
    clearPersistedOptimizeJobs(clearStorage);
    expect(loadPersistedOptimizeJobs(clearStorage)).toEqual([]);
    clearStore.start(jobInput('b3', 'c'));
    expect(clearStorage.getItem(OPTIMIZE_JOBS_KEY)).toBeTruthy();
  });

  it('persists/restores paused and terminal jobs, survives corrupt/quota storage and aggregates variant progress', () => {
    const storage = createMemoryStorage();
    const first = new OptimizeJobStore({ now: () => 1000, storage, storageKey: OPTIMIZE_JOBS_KEY });
    const running = first.start(jobInput('b1', 'run-key'));
    first.setProgress(running.job.id, { phase: 'Searching Artifacts', pct: 45, detail: 'slot 2' });
    const queued = first.start(jobInput('b2', 'queued-key'));
    expect(first.getSnapshot().jobs.map((j) => j.status)).toEqual(['running', 'queued']);
    const restored = new OptimizeJobStore({ now: () => 5000, storage, storageKey: OPTIMIZE_JOBS_KEY, restore: true });
    const snap = restored.getSnapshot();
    expect(snap.jobs).toHaveLength(2);
    expect(snap.jobs.some((j) => j.status === 'running')).toBe(false);
    expect(snap.activeJobId).toBe(running.job.id);
    expect(snap.jobs.find((j) => j.id === running.job.id)).toMatchObject({
      status: 'paused', progress: { phase: 'Searching Artifacts', pct: 45, detail: 'slot 2' },
    });
    expect(snap.jobs.find((j) => j.id === running.job.id)?.result).toBeUndefined();
    expect(snap.jobs.find((j) => j.id === queued.job.id)?.status).toBe('queued');
    expect(restored.start(jobInput('b1', 'run-key'))).toMatchObject({ deduped: true, job: { status: 'paused' } });
    expect(restored.resume(running.job.id)).toMatchObject({ status: 'running', progress: startingProgress() });
    expect(restored.getSnapshot().jobs.find((j) => j.id === queued.job.id)?.status).toBe('queued');
    const next = restored.start(jobInput('b3', 'next-key'));
    expect(next.job.id).not.toBe(running.job.id);
    expect(next.job.id).not.toBe(queued.job.id);
    expect(next.job.status).toBe('queued');

    const terminalStorage = createMemoryStorage();
    const terminalStore = new OptimizeJobStore({ now: () => 1000, storage: terminalStorage });
    const doneJob = terminalStore.start(jobInput('b1', 'done-key'));
    terminalStore.complete(doneJob.job.id, fakeResult('done-sig'));
    const errJob = terminalStore.start(jobInput('b2', 'err-key'));
    terminalStore.fail(errJob.job.id, 'worker exploded');
    const cancelJob = terminalStore.start(jobInput('b3', 'cancel-key'));
    terminalStore.cancel(cancelJob.job.id);
    const restoredTerminal = new OptimizeJobStore({ now: () => 2000, storage: terminalStorage, restore: true }).getSnapshot();
    expect(restoredTerminal.jobs.map((j) => [j.buildId, j.status])).toEqual([['b1', 'done'], ['b2', 'error'], ['b3', 'cancelled']]);
    expect(restoredTerminal.jobs[1].error).toBe('worker exploded');
    expect(restoredTerminal.jobs[0].finishedAt).toBe(1000);
    expect(restoredTerminal.jobs[0].result).toBeUndefined();

    const corruptStorage = createMemoryStorage();
    corruptStorage.setItem(OPTIMIZE_JOBS_KEY, '{bad json');
    expect(loadPersistedOptimizeJobs(corruptStorage)).toEqual([]);
    expect(new OptimizeJobStore({ storage: corruptStorage, restore: true }).getSnapshot().jobs).toEqual([]);
    const normalized = normalizePersistedJobs({
      version: 1,
      jobs: [
        { id: 'ok', buildId: 'b1', requestKey: 'k', request: {}, status: 'running', createdAt: 5, progress: { phase: 'Searching Relics', pct: 150 } },
        { id: 'bad-status', buildId: 'b2', requestKey: 'k', request: {}, status: 'mystery', createdAt: 5 },
        { id: '', buildId: 'b3', requestKey: 'k', request: {}, status: 'done' },
        { id: 'no-request', buildId: 'b4', requestKey: 'k', status: 'done' },
      ],
    }, 99);
    expect(normalized).toHaveLength(1);
    expect(normalized[0]).toMatchObject({ id: 'ok', status: 'paused', progress: { phase: 'Searching Relics', pct: 100 } });
    const map = new Map<string, string>();
    const quota = {
      getItem: (k: string) => map.get(k) ?? null,
      removeItem: (k: string) => { map.delete(k); },
      setItem: (k: string, v: string) => {
        if (v.includes('"result"')) throw new Error('QuotaExceededError');
        map.set(k, v);
      },
    };
    const job: OptimizeJob = { ...jobInput('b1', 'k'), id: 'job-1', status: 'done', createdAt: 1, finishedAt: 2, result: fakeResult('saved-sig') };
    expect(savePersistedOptimizeJobs([job], quota, { includeResults: true })).toBe(true);
    const restoredQuota = loadPersistedOptimizeJobs(quota);
    expect(restoredQuota).toHaveLength(1);
    expect(restoredQuota[0].status).toBe('done');
    expect(restoredQuota[0].result).toBeUndefined();

    const tasks = (over: Partial<VariantTaskProgress>[]): VariantTaskProgress[] => over.map((t, i) => ({
      variant: `v${i}`, label: `Variant ${i}`, weight: 1, status: 'pending', progress: null, ...t,
    }));
    expect(aggregateTaskProgress([])).toEqual({ phase: 'Queued', pct: 0 });
    expect(aggregateTaskProgress(tasks([{}, {}]))).toMatchObject({ phase: 'Starting workers', pct: 1 });
    const weighted = aggregateTaskProgress(tasks([
      { variant: 'a', weight: 1, status: 'running', progress: { phase: 'Searching Artifacts', pct: 50, detail: 'slot 2' } },
      { variant: 'b', weight: 2, status: 'pending', progress: null },
    ]));
    expect(weighted).toMatchObject({ pct: 17, phase: 'Searching Artifacts' });
    expect(weighted.detail).toContain('0/2 variants done');
    const half = aggregateTaskProgress(tasks([
      { variant: 'a', weight: 1, status: 'done', progress: { phase: 'Done', pct: 100 } },
      { variant: 'b', weight: 1, status: 'running', progress: { phase: 'Searching Relics', pct: 50 } },
    ]));
    expect(half).toMatchObject({ pct: 75, phase: 'Searching Relics' });
    expect(half.detail).toContain('1/2 variants done');
    expect(half.detail).toContain('Variant 1');
    expect(aggregateTaskProgress(tasks([
      { status: 'done', progress: { phase: 'Done', pct: 100 } }, { status: 'done', progress: { phase: 'Done', pct: 100 } },
    ]))).toMatchObject({ pct: 99, phase: 'Merging variant results' });
    expect(aggregateTaskProgress(tasks([
      { status: 'done', progress: { phase: 'Done', pct: 100 } }, { status: 'running', progress: { phase: 'Searching Artifacts', pct: 100 } },
    ]))).toMatchObject({ pct: 99, phase: 'Searching Artifacts' });
    expect(aggregateTaskProgress(tasks([
      { status: 'done', progress: { phase: 'Done', pct: 100 } }, { status: 'error', progress: null },
    ]))).toMatchObject({ phase: 'Handling variant error', pct: 50 });
  });

  it('persists slim optimizer job metadata in IndexedDB without result payloads', async () => {
    resetIdbStoreForTests();
    const job: OptimizeJob = {
      ...jobInput('b1', 'k-idb'), id: 'optjob-1', status: 'done', createdAt: 1, finishedAt: 2,
      result: fakeResult('session-only-sig'),
    };
    expect(await savePersistedOptimizeJobsIdb([job])).toBe(true);
    const raw = await idbGet(OPTIMIZE_JOBS_KEY);
    expect(raw).toBeTruthy();
    expect(raw).not.toContain('session-only-sig');
    expect(raw).not.toContain('"result"');
    const loaded = await loadPersistedOptimizeJobsIdb();
    expect(loaded).toHaveLength(1);
    expect(loaded[0]).toMatchObject({ id: 'optjob-1', buildId: 'b1', status: 'done' });
    expect(loaded[0].result).toBeUndefined();
    await clearPersistedOptimizeJobsIdb();
    expect(await idbGet(OPTIMIZE_JOBS_KEY)).toBeNull();
    expect(await loadPersistedOptimizeJobsIdb()).toEqual([]);
    // Corrupt IDB payloads degrade safely.
    await idbSet(OPTIMIZE_JOBS_KEY, '{bad json');
    expect(await loadPersistedOptimizeJobsIdb()).toEqual([]);
    await clearPersistedOptimizeJobsIdb();
  });

  it('keeps result snapshots session-only preserving pins, clears optimizer data with notifications and merges variants', async () => {
    resetOptimizeResultSessionForTests();
    resetIdbStoreForTests();
    const storage = createMemoryStorage();
    const input = jobInput('build-1', 'rk-1');
    expect(persistJobResult(input, fakeResult('first-sig'), storage)).toBe(true);
    const storeKey = 'atlas.optimize.result.build.build-1.v1';
    // Results are session-only: no legacy result keys are ever written.
    expect(storage.getItem(storeKey)).toBeNull();
    expect(storage.getItem(OPTIMIZE_RESULT_GLOBAL_KEY)).toBeNull();
    saveOptimizeResultState('build-1', { ...loadOptimizeResultState('build-1'), pins: ['pin-a', 'pin-b'] });
    expect(persistJobResult(input, fakeResult('second-sig'), storage)).toBe(true);
    const loaded = loadOptimizeResultState('build-1', storage);
    expect(loaded.pins).toEqual(['pin-a', 'pin-b']);
    expect(loaded.snapshot).toMatchObject({ selectedSignature: 'second-sig', requestKey: 'rk-1', fusionPolicy: 'prefer', poolLabel: 'All creatures' });
    expect(loaded.snapshot?.result.best.signature).toBe('second-sig');
    expect(startingProgress()).toMatchObject({ phase: 'Starting worker', pct: 1 });

    const map = new Map<string, string>();
    const webStorage = {
      getItem: (key: string) => map.get(key) ?? null,
      setItem: (key: string, value: string) => { map.set(key, value); },
      removeItem: (key: string) => { map.delete(key); },
      get length() { return map.size; },
      key: (index: number) => Array.from(map.keys())[index] ?? null,
    };
    map.set(OPTIMIZE_JOBS_KEY, JSON.stringify({ version: 1, jobs: [] }));
    map.set(OPTIMIZE_RESULT_GLOBAL_KEY, '{"snapshot":null,"pins":[]}');
    map.set(`${OPTIMIZE_RESULT_BUILD_PREFIX}b1.v1`, '{"snapshot":null,"pins":[]}');
    map.set(OPTIMIZE_CONFIG_GLOBAL_KEY, '{"keep":true}');
    await idbSet(OPTIMIZE_JOBS_KEY, JSON.stringify({ version: 1, jobs: [{ id: 'j1', status: 'done' }] }));
    vi.stubGlobal('window', { localStorage: webStorage });
    let notified = 0;
    const unsubscribe = subscribeOptimizerDataCleared(() => { notified += 1; });
    try {
      cancelAllAndClearOptimizerData();
      expect(map.has(OPTIMIZE_JOBS_KEY)).toBe(false);
      expect(map.has(OPTIMIZE_RESULT_GLOBAL_KEY)).toBe(false);
      expect(map.has(`${OPTIMIZE_RESULT_BUILD_PREFIX}b1.v1`)).toBe(false);
      expect(map.get(OPTIMIZE_CONFIG_GLOBAL_KEY)).toBe('{"keep":true}');
      expect(notified).toBe(1);
      expect(loadOptimizeResultState('build-1', storage).snapshot).toBeNull();
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(await idbGet(OPTIMIZE_JOBS_KEY)).toBeNull();
    } finally {
      unsubscribe();
      vi.unstubAllGlobals();
    }

    const aBest = candidate('a-best', 10, { fused: 1, damage: 1200 });
    const aAlt = candidate('a-alt', 9, { fused: 1, damage: 1100 });
    const bBest = candidate('b-best', 12, { fused: 2, damage: 1500, survival: 95 });
    const bAlt = candidate('b-alt', 11, { fused: 2, damage: 1400 });
    const duplicate = candidate('b-alt-copy', 11, { fused: 2, damage: 1400, changes: ['Changes b-alt'] });
    const ra = variantResult('A', aBest, [aAlt], { judged: 100, elapsedMs: 4000, warnings: ['warn A', 'warn shared'] });
    const rb = variantResult('B', bBest, [bAlt, duplicate], { judged: 250, elapsedMs: 2500, warnings: ['warn B', 'warn shared'], notes: ['note B', 'note shared'] });
    const merged = mergeOptimizerResults([ra, rb]);
    expect(merged.best).toMatchObject({ signature: 'b-best', rank: 1, score: 12 });
    expect(merged).toMatchObject({ judged: 350, elapsedMs: 4000 });
    expect(merged.alternatives.map((c) => c.signature)).toEqual(['b-alt', 'a-best', 'a-alt']);
    expect(merged.alternatives.map((c) => c.rank)).toEqual([2, 3, 4]);
    expect(merged.notes).toEqual(expect.arrayContaining(['note A', 'note B', 'note shared']));
    expect(merged.warnings).toEqual(expect.arrayContaining(['warn A', 'warn B', 'warn shared']));
    expect(new Set(merged.warnings).size).toBe(merged.warnings.length);
    expect(merged.searchedFields).toEqual(expect.arrayContaining(['field A', 'field B']));
    expect(merged.notSearchedFields).toEqual(expect.arrayContaining(['not A', 'not B']));
    expect(merged.scoreBreakdown).toEqual(merged.best.scoreBreakdown);
    const reversed = mergeOptimizerResults([rb, ra]);
    expect(reversed.best.signature).toBe(merged.best.signature);
    expect(reversed.alternatives.map((c) => c.signature)).toEqual(merged.alternatives.map((c) => c.signature));
    expect(reversed.notes).toEqual(merged.notes);

    const fused = Array.from({ length: 11 }, (_, i) => candidate(`fused-${String(i).padStart(2, '0')}`, 20 - i, { fused: 1 }));
    const unfused = candidate('unfused', 1, { fused: 0 });
    const diverse = mergeOptimizerResults([variantResult('A', fused[0], fused.slice(1), {}), variantResult('B', unfused, [], {})]);
    expect(diverse.best.signature).toBe('fused-00');
    expect(diverse.alternatives).toHaveLength(9);
    expect(diverse.alternatives.some((c) => (c.metrics.fusedCount ?? 0) === 0)).toBe(true);

    const r1 = variantResult('A', candidate('x', 1), [], { infeasible: true, infeasibleReason: 'no', warnings: ['w1'], notes: ['n1'], judged: 10, elapsedMs: 500 });
    const r2 = variantResult('B', candidate('y', 1), [], { infeasible: true, infeasibleReason: 'no', warnings: ['w2'], notes: ['n2'], judged: 20, elapsedMs: 900 });
    const infeasible = mergeOptimizerResults([r1, r2]);
    expect(infeasible).toMatchObject({ infeasible: true, judged: 30, elapsedMs: 900 });
    expect(infeasible.notes).toEqual(expect.arrayContaining(['n1', 'n2']));
    expect(infeasible.warnings).toEqual(expect.arrayContaining(['w1', 'w2']));
  });
});

describe('optimize jobs strip, result model and UI formatting', () => {
  function job(overrides: Partial<OptimizeJob> & { id: string; buildName: string }): OptimizeJob {
    return {
      buildId: 'build-1', requestKey: `key-${overrides.id}`, request: {} as OptimizeJob['request'], fusionPolicy: 'prefer',
      presetLabel: 'Balanced', movesSummary: 'Replace creatures, Fusion partners', poolLabel: 'All creatures',
      status: 'queued', createdAt: 1000, ...overrides,
    };
  }
  const noopJob = () => ({ cancelled: false, wasActive: false, job: null });
  const listProps = (overrides: Partial<OptimizeJobsListProps>): OptimizeJobsListProps => ({
    jobs: [], activeJobId: null, workerLimit: 4, now: 2500, onResumeJob: () => null, onCancelJob: noopJob,
    onMoveQueuedJob: () => false, onDismissJob: () => undefined, onClose: () => undefined, ...overrides,
  });
  const menuProps = (overrides: Partial<TopbarJobsMenuProps>): TopbarJobsMenuProps => ({
    jobs: [], activeJobId: null, workerLimit: 4, onResumeJob: () => null, onCancelJob: noopJob,
    onMoveQueuedJob: () => false, onDismissJob: () => undefined, ...overrides,
  });
  const renderList = (props: OptimizeJobsListProps) => renderToStaticMarkup(
    createElement(MemoryRouter, { initialEntries: ['/build/build-1/numbers?tab=optimize'] }, createElement(OptimizeJobsList, props)),
  );
  const renderMenu = (props: TopbarJobsMenuProps) => renderToStaticMarkup(
    createElement(MemoryRouter, { initialEntries: ['/build/build-1/numbers?tab=optimize'] }, createElement(TopbarJobsMenu, props)),
  );

  it('renders topbar trigger, grouped job list and toasts truthfully', () => {
    const jobs: OptimizeJob[] = [
      job({ id: 'active', buildName: 'Active Build', status: 'running', startedAt: 1000, progress: { phase: 'Searching Artifacts', pct: 42, detail: 'slot 2' } }),
      job({ id: 'q1', buildName: 'Queued One', status: 'queued', progress: { phase: 'Queued', pct: 0 } }),
      job({ id: 'done', buildName: 'Done Build', status: 'done', finishedAt: 1500 }),
    ];
    const menu = renderMenu(menuProps({ jobs, activeJobId: 'active', workerLimit: 3 }));
    for (const text of [
      'info-tip is-as-child', 'topbar-jobs-wrap', 'topbar-jobs-trigger', 'is-active', 'is-running', '42%', 'topbar-jobs-count',
      'topbar-jobs-bar', 'width:42%', 'aria-expanded="false"', 'aria-haspopup="dialog"',
      'Background jobs: Active Build running 42%, 3 jobs. Open jobs.',
    ]) expect(menu).toContain(text);
    for (const absent of ['opt-jobstrip', 'All jobs (', 'title=', 'topbar-jobs-label', '>Jobs<', '>3<']) expect(menu).not.toContain(absent);
    const paused = renderMenu(menuProps({ jobs: [job({ id: 'paused', buildName: 'Paused Build', status: 'paused', progress: { phase: 'Searching Relics', pct: 51 } })], activeJobId: 'paused' }));
    expect(paused).toContain('Background jobs: Paused Build paused. Open jobs.');
    expect(paused).toContain('>1<');
    expect(paused).toContain('is-active');
    expect(paused).not.toContain('is-running');
    expect(paused).not.toContain('topbar-jobs-bar');
    expect(paused).not.toContain('>Paused<');
    const queuedHtml = renderMenu(menuProps({ jobs: [job({ id: 'q', buildName: 'Queued Build', status: 'queued', progress: { phase: 'Queued', pct: 0 } })], activeJobId: 'q' }));
    expect(queuedHtml).toContain('Background jobs (1). Open jobs.');
    expect(queuedHtml).toContain('>1<');
    expect(queuedHtml).not.toContain('>Jobs<');
    expect(queuedHtml).not.toContain('topbar-jobs-bar');
    const idle = renderMenu(menuProps({ jobs: [job({ id: 'done', buildName: 'Done Build', status: 'done', finishedAt: 2000 })] }));
    expect(idle).toContain('Background jobs (1). Open jobs.');
    expect(idle).toContain('>1<');
    expect(idle).not.toContain('>Jobs<');

    const list = renderList(listProps({
      jobs: [
        job({ id: 'paused', buildName: 'Build active', status: 'paused', startedAt: 100, progress: { phase: 'Searching Artifacts', pct: 37, detail: 'slot 1' } }),
        job({ id: 'q1', buildName: 'Build q1', status: 'queued', progress: { phase: 'Queued', pct: 0 } }),
        job({ id: 'q2', buildName: 'Build q2', status: 'queued', progress: { phase: 'Queued', pct: 0 } }),
        job({ id: 'done', buildName: 'Build done', status: 'done', finishedAt: 3000 }),
        job({ id: 'err', buildName: 'Build err', status: 'error', finishedAt: 2500, error: 'worker crashed' }),
        job({ id: 'cancel', buildName: 'Build cancel', status: 'cancelled', finishedAt: 2000 }),
      ],
      activeJobId: 'paused',
    }));
    for (const text of [
      'Active', 'Queued', 'Finished', 'Resume optimization for Build active', 'Cancel paused optimization for Build active',
      'Move queued job Build q1 up', 'Move queued job Build q2 down', 'Cancel queued optimization for Build q1', 'Open results',
      '/build/build-1/numbers?tab=optimize', 'worker crashed', 'Dismiss failed job for Build err', 'Dismiss cancelled job for Build cancel',
      'Results ready', 'Paused', 'Cancel', '37%', 'data-worker-limit="4"',
    ]) expect(list).toContain(text);
    const active = renderList(listProps({
      jobs: [job({ id: 'active', buildName: 'Active Build', status: 'running', startedAt: 1000, progress: { phase: 'Done', pct: 100, detail: '2440 builds evaluated' } })],
      activeJobId: 'active', now: 2500,
    }));
    expect(active).toContain('Merging variant results');
    expect(active).not.toContain('>Results ready<');
    expect(active).toContain('100%');
    expect(active).toContain('1.5s');
    expect(renderList(listProps({}))).toContain('No optimizer jobs — start a run from Optimize.');

    const doneToast = renderToStaticMarkup(createElement(MemoryRouter, { initialEntries: ['/build/build-1/numbers?tab=optimize'] },
      createElement(OptimizeJobToastView, {
        inline: true,
        toast: { id: 1, jobId: 'done-1', buildId: 'build-1', buildName: 'Done Build', kind: 'done', message: 'Optimization complete for “Done Build” — results ready.' },
        onDismiss: () => undefined,
      })));
    for (const text of ['opt-job-toast is-done is-inline', 'Optimization complete', 'Open results', 'Dismiss notification', '/build/build-1/numbers?tab=optimize']) {
      expect(doneToast).toContain(text);
    }
    // Fixed job toast is suppressed only while on the Numbers Optimize sub-tab.
    expect(isOptimizeWorkspaceRoute('/build/build-1/numbers', '?tab=optimize')).toBe(true);
    expect(isOptimizeWorkspaceRoute('/build/build-1/numbers/', '?tab=optimize&run=abc')).toBe(true);
    expect(isOptimizeWorkspaceRoute('/build/build-1/numbers', '?tab=OPTIMIZE')).toBe(true);
    expect(isOptimizeWorkspaceRoute('/build/build-1/numbers', '')).toBe(false);
    expect(isOptimizeWorkspaceRoute('/build/build-1/numbers', '?tab=replay')).toBe(false);
    expect(isOptimizeWorkspaceRoute('/build/build-1/optimize', '')).toBe(false);
    expect(isOptimizeWorkspaceRoute('/build/build-1/upgrade', '?tab=optimize')).toBe(false);
    const errorToast = renderToStaticMarkup(createElement(MemoryRouter, { initialEntries: ['/'] },
      createElement(OptimizeJobToastView, {
        toast: { id: 2, jobId: 'err-1', buildId: 'build-1', buildName: 'Broken Build', kind: 'error', message: 'Optimizer failed.' },
        onDismiss: () => undefined,
      })));
    expect(errorToast).toContain('opt-job-toast is-error is-fixed');
    expect(errorToast).toContain('Optimizer failed.');
    expect(errorToast).not.toContain('Open results');
    expect(errorToast).toContain('Dismiss notification');
  });

  it('locks result sections/previews and computes outcome tiles/chart deltas honestly', () => {
    expect(RESULT_SECTION_ORDER).toEqual(['header', 'outcome', 'party', 'changes', 'alternatives', 'details']);
    expect(RESULT_TRUST_SECTIONS).toEqual(['why', 'next-steps', 'made-compare', 'coverage', 'score-math', 'assumptions', 'loadout', 'notes', 'turn-logs']);
    expect(RESULT_TOP_CHANGES_PREVIEW).toBe(5);
    expect(RESULT_ALTERNATIVES_PREVIEW).toBe(3);
    const changes = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];
    expect(previewChangeRows(changes, false)).toEqual(['a', 'b', 'c', 'd', 'e']);
    expect(previewChangeRows(changes, true)).toEqual(changes);
    expect(previewAlternativeRows([1, 2, 3, 4, 5], false)).toEqual([1, 2, 3]);
    expect(previewAlternativeRows([1, 2, 3, 4, 5], true)).toEqual([1, 2, 3, 4, 5]);
    expect(shouldShowEmptyPlaceholder(false, false)).toBe(true);
    expect(shouldShowEmptyPlaceholder(true, false)).toBe(false);
    expect(shouldShowEmptyPlaceholder(false, true)).toBe(false);
    expect(shouldShowEmptyPlaceholder(true, true)).toBe(false);

    const fixture = (baselineOverrides: { damage?: number; ttk?: number | null; survival?: number } = {}, viewOverrides: {
      damage?: number; ttk?: number | null; survival?: number; score?: number; rank?: number; control?: number; speed?: number;
    } = {}) => {
      const result = {
        baseline: {
          label: 'Starting build',
          benchmarks: {
            dummy: { metrics: { expectedDamage: baselineOverrides.damage ?? 1000, ttkTurns: baselineOverrides.ttk === undefined ? 5 : baselineOverrides.ttk, speedScore: 100 } },
            enemy: { metrics: { survivabilityPct: baselineOverrides.survival ?? 0, controlQuality: 1 } },
          },
        },
        benchmarks: { dummy: { options: { horizon: 5 } } },
      } as unknown as OptimizerResultV2;
      const view = {
        rank: viewOverrides.rank ?? 1, score: viewOverrides.score ?? 200,
        benchmarks: {
          dummy: { metrics: { expectedDamage: viewOverrides.damage ?? 2000, ttkTurns: viewOverrides.ttk === undefined ? 2 : viewOverrides.ttk, speedScore: viewOverrides.speed ?? 200 } },
          enemy: { metrics: { survivabilityPct: viewOverrides.survival ?? 80, controlQuality: viewOverrides.control ?? 3 } },
        },
      } as unknown as OptimizerCandidateResultV2;
      return { result, view };
    };
    const { result, view } = fixture();
    const tiles = buildOutcomeTiles(result, view, 10);
    expect(tiles.map((t) => t.id)).toEqual(['dummy-damage', 'enemy-survival', 'dummy-ttk', 'score']);
    expect(tiles[0]).toMatchObject({ label: 'Dummy damage', before: '1.00k', after: '2.00k', delta: '+100%', tone: 'better' });
    expect(tiles[1]).toMatchObject({ label: 'Enemy survival', before: '0%', after: '80%', delta: '+80 pts', tone: 'better' });
    expect(tiles[2]).toMatchObject({ label: 'Dummy TTK', before: '5 turns', after: '2 turns', delta: '3 turns faster', tone: 'better' });
    expect(tiles[3]).toMatchObject({ label: 'Weighted score', before: 'Starting build', after: '200', delta: '#1 of 10', tone: 'better' });
    const worse = fixture({ damage: 5000, ttk: 2, survival: 80 }, { damage: 1000, ttk: null, survival: 50, score: 12.5, rank: 3, control: 0.5, speed: 80 });
    const worseTiles = buildOutcomeTiles(worse.result, worse.view, 5);
    expect(worseTiles[0].tone).toBe('worse');
    expect(worseTiles[1]).toMatchObject({ delta: '-30 pts', tone: 'worse' });
    expect(worseTiles[2]).toMatchObject({ after: 'No kill in 5t', tone: 'worse', delta: 'No longer kills in horizon' });
    expect(worseTiles[3]).toMatchObject({ after: '12.5', delta: '#3 of 5', tone: 'same' });
    const same = fixture({}, { damage: 1000, ttk: 5, survival: 0, score: 200, rank: 1 });
    const sameTiles = buildOutcomeTiles(same.result, same.view, 1);
    for (const i of [0, 1, 2]) expect(sameTiles[i]).toMatchObject({ delta: 'No change', tone: 'same' });
    const improved = fixture({ ttk: null }, { ttk: 1 });
    expect(buildOutcomeTiles(improved.result, improved.view, 1)[2]).toMatchObject({
      before: 'No kill in 5t', after: '1 turn', delta: 'Kills in 1 turn', tone: 'better',
    });

    const rows = buildOutcomeChart(result, view);
    expect(rows.map((r) => r.id)).toEqual(['dummy-damage', 'enemy-survival', 'dummy-speed', 'enemy-control']);
    expect(rows[0]).toMatchObject({ beforeText: '1.00k', afterText: '2.00k', beforePct: 50, afterPct: 100 });
    expect(rows[1]).toMatchObject({ label: 'Team HP left', beforePct: 0, afterPct: 80 });
    expect(rows[2]).toMatchObject({ beforePct: 50, afterPct: 100 });
    expect(rows[3]).toMatchObject({ beforePct: 33.33333333333333, afterPct: 100 });
    const { result: worstResult, view: worstView } = fixture();
    (worstResult.baseline.benchmarks.enemy.metrics as { worstSurvivabilityPct?: number }).worstSurvivabilityPct = 40;
    (worstView.benchmarks.enemy.metrics as { worstSurvivabilityPct?: number }).worstSurvivabilityPct = 90;
    const worstRows = buildOutcomeChart(worstResult, worstView);
    expect(worstRows.map((r) => r.id)).toEqual(['dummy-damage', 'enemy-survival', 'enemy-worst-survival', 'dummy-speed', 'enemy-control']);
    expect(worstRows[2]).toMatchObject({ label: 'Worst-case HP', beforeText: '40%', afterText: '90%', beforePct: 40, afterPct: 90 });
    expect(buildOutcomeChart(fixture().result, fixture().view).map((r) => r.id)).not.toContain('enemy-worst-survival');
    const clamped = fixture({ damage: 0, survival: 120 }, { damage: 0, survival: -10, control: 0, speed: 0 });
    const clampedRows = buildOutcomeChart(clamped.result, clamped.view);
    expect(clampedRows[0].beforePct).toBe(0);
    expect(clampedRows[1]).toMatchObject({ afterPct: 0, beforePct: 100 });
    expect(clampedRows[2]).toMatchObject({ beforePct: 100, afterPct: 0 });
    expect(clampedRows[3]).toMatchObject({ beforePct: 100, afterPct: 0 });
  });

  it('formats UI values, parses change rows, weights benchmarks, keys replays and adapts presets', () => {
    expect(fmtInt(12345.4)).toBe('12,345');
    expect(fmtPct(42)).toBe('42');
    expect(fmtPct(42.345)).toBe('42.3');
    expect(fmtPct(Number.NaN)).toBe('—');
    expect(fmtScore(12.3456)).toBe('12.35');
    expect(fmtScore(Number.POSITIVE_INFINITY)).toBe('—');
    expect(formatJobElapsed(0)).toBe('0.0s');
    expect(formatJobElapsed(4200)).toBe('4.2s');
    expect(formatJobElapsed(12600)).toBe('13s');
    expect(formatJobElapsed(65000)).toBe('1m 5s');
    expect(formatJobElapsed(Number.NaN)).toBe('0.0s');
    expect(pctDelta(150, 100)).toBe('+50.0%');
    expect(pctDelta(2400, 100)).toBe('\u00d724');
    expect(pctDelta(100, 100)).toBe('');
    expect(pctDelta(0, 0)).toBe('');
    expect(fusionPolicyLabel('require-all')).toBe('Require all slots fused');
    expect(fusionPolicyLabel(undefined)).toBe('Prefer fusions');
    expect(fusionPolicyLabel('unknown')).toBe('Prefer fusions');
    const preferHint = FUSION_POLICIES.find((p) => p.id === 'prefer')?.hint ?? '';
    expect(FUSION_POLICIES.find((p) => p.id === 'prefer')?.label).toBe('Prefer fusions');
    expect(preferHint).toMatch(/Default:/);
    expect(preferHint).toMatch(/tie-break/i);
    expect(preferHint).not.toMatch(/near-ties/i);
    const capsText = gearCapsSummary({
      maxArtifactTier: 50, allowExtraUpgrade: true, maxGemTier: 10, maxRelicRank: 0, maxCardTier: 2, allowNether: false,
      allowGuilds: true, allowAnointments: true, allowAscension: false, maxCreatureRd: 80, allowExotics: false,
    });
    for (const text of ['artifacts T50+', 'gems T10', 'no relics', 'cards ≤T2', 'no Nether', 'Guilds', 'no Ascension', 'creature RD ≤80', 'no exotics']) {
      expect(capsText).toContain(text);
    }
    expect(gearPolicyNote('free')).toMatch(/Artifacts, Nether, gems/);
    expect(gearPolicyNote('upgrade')).toMatch(/Keeps existing Artifact, Nether, Spell Gem/);
    expect(gearPolicyNote('keep')).toMatch(/Never adds/);
    expect(gearPolicyNote('unknown')).toBe(gearPolicyNote('free'));
    expect(gearPolicyNote('free').toLowerCase()).not.toContain('gear');

    const parsed = parseChangeRows([
      'Party: Aegis Angel, Efreet', 'Fusions: Aegis Angel + Efreet', 'Specialization: Animator',
      'Spell Gems: Fireball · tiers 10/15 · properties: Greater Spell Damage', 'Nether spells: Replicate',
      'Artifacts: Staff T50+ · Intelligence/Intelligence/Health', 'Trait placement: Artifact: Flesh Rot · Nether: Burning',
      'Relics: Crown (rank 100, slot 1)',
    ]);
    expect(parsed.map((r) => r.area)).toEqual(['party', 'fusions', 'spec', 'gems', 'nether-spells', 'artifacts', 'traits', 'relics']);
    expect(parsed[0]).toMatchObject({ label: 'Party order', body: 'Aegis Angel, Efreet' });
    expect(parsed.map((r) => r.label)).toEqual(expect.arrayContaining(['Fusions', 'Specialization', 'Nether spells', 'Trait placement']));
    const split = parseChangeRows([
      'Perks: Charcoal R2, Pyromancy R1 · Anointments: Blazing Soul, Kindling',
      'Cards: Brimstone T3 · Guilds: Pyromancy Guild rank 25',
    ]);
    expect(split.map((r) => [r.area, r.label, r.body])).toEqual([
      ['perks', 'Perks', 'Charcoal R2, Pyromancy R1'], ['anointments', 'Anointments', 'Blazing Soul, Kindling'],
      ['cards', 'Cards', 'Brimstone T3'], ['guilds', 'Guilds', 'Pyromancy Guild rank 25'],
    ]);
    expect(parseChangeRows(['Perks: none · Anointments: none', 'Cards: none · Guilds: none']).map((r) => r.area))
      .toEqual(['perks', 'anointments', 'cards', 'guilds']);
    expect(parseChangeRows(['Perks: Dark Anima R2'])).toHaveLength(1);
    expect(parseChangeRows(['Cards: Brimstone T2'])).toHaveLength(1);
    const noChanges = parseChangeRows(['', '   ', 'Fusions:   ', 'No changes — the current build already scored best under these settings.']);
    expect(noChanges).toHaveLength(1);
    expect(noChanges[0]).toMatchObject({ area: 'no-changes', label: 'No changes', body: 'the current build already scored best under these settings.' });
    const unknown = parseChangeRows(['Mystery Area: some detail', 'Something happened']);
    expect(unknown[0]).toMatchObject({ area: 'other', label: 'Mystery Area', body: 'some detail' });
    expect(unknown[1]).toMatchObject({ area: 'other', label: 'Change', body: 'Something happened' });
    const longRaw = `Artifacts: ${'Long artifact description, '.repeat(12)}end`;
    const longRows = parseChangeRows([longRaw]);
    expect(longRows).toHaveLength(1);
    expect(longRows[0]).toMatchObject({ body: longRaw.replace(/^Artifacts:\s*/i, ''), raw: longRaw });
    expect(CHANGE_PREVIEW_ROWS).toBe(4);

    expect(conciseChangeLine(['Party: A, B', 'Specialization: Animator', 'Relics: X'])).toBe('Specialization: Animator · +2 more areas');
    expect(conciseChangeLine(['Relics: Crown (rank 100, slot 1)'])).toBe('Relics: Crown (rank 100, slot 1)');
    expect(conciseChangeLine([])).toBe('No changes — current build already best');
    expect(conciseChangeLine(['No changes — already best'])).toBe('No changes — current build already best');
    expect(conciseChangeLine(['Party: One, Two, Three, Four, Five'])).toContain('One, Two, Three +2 more');
    const longLine = `Relics: ${'x'.repeat(120)}`;
    expect(conciseChangeLine([longLine]).length).toBeLessThanOrEqual(80);
    expect(conciseChangeLine([longLine])).toMatch(/…$/);

    const breakdown = [
      { benchmark: 'dummy' as const, weight: 8 }, { benchmark: 'dummy' as const, weight: 5 },
      { benchmark: 'dummy' as const, weight: 2 }, { benchmark: 'enemy' as const, weight: 4 },
      { benchmark: 'enemy' as const, weight: 3 }, { benchmark: 'enemy' as const, weight: 3 },
      { benchmark: 'acquisition' as const, weight: 0 },
    ];
    expect(benchmarkWeightShare(breakdown, 'dummy')).toBeCloseTo(60, 5);
    expect(benchmarkWeightShare(breakdown, 'enemy')).toBeCloseTo(40, 5);
    const weighted = [
      { benchmark: 'dummy' as const, weight: 16 }, { benchmark: 'enemy' as const, weight: 4 },
      { benchmark: 'acquisition' as const, weight: 5 },
    ];
    expect(benchmarkWeightShare(weighted, 'dummy')).toBeCloseTo(64, 5);
    expect(benchmarkWeightShare(weighted, 'enemy')).toBeCloseTo(16, 5);
    expect(benchmarkWeightShare([{ benchmark: 'dummy', weight: -3 }, { benchmark: 'enemy', weight: 2 }], 'enemy')).toBe(100);
    expect(benchmarkWeightShare([], 'dummy')).toBe(0);
    expect(benchmarkWeightShare(null, 'enemy')).toBe(0);
    expect(benchmarkWeightShare([{ benchmark: 'dummy', weight: 0 }], 'dummy')).toBe(0);

    const base = {
      ...DEFAULT_SIM_OPTIONS, level: 100, horizon: 5, scenario: 'custom' as const, enemyLevel: null,
      baseline: { guildBonuses: false, mastery: false, knowledge: false, personality: true }, dummy: { hp: 123, defense: null },
    } as SimOptions;
    expect(replayBenchmarkSpec('dummy')).toMatchObject({ title: 'Battle replay — Training Dummy', scenarioLabel: 'Training Dummy benchmark' });
    expect(replayBenchmarkSpec('enemy')).toMatchObject({ title: 'Battle replay — Enemy attack', scenarioLabel: 'Enemy attack benchmark' });
    expect(replayBenchmarkSpec('dummy').buttonAriaLabel).toContain('Training Dummy');
    expect(replayBenchmarkSpec('enemy').buttonAriaLabel).toContain('enemy attack');
    const lightweight: SimOptions = { ...base, lightweight: true };
    const full = replayOptionsFor(lightweight);
    expect(full.lightweight).toBeUndefined();
    expect(lightweight.lightweight).toBe(true);
    expect(full).toMatchObject({ horizon: 5, encounter: base.encounter });
    expect(replayOptionsKey({ ...base, lightweight: true })).toBe(replayOptionsKey(base));
    expect(replayOptionsKey({ ...base, horizon: 9 })).not.toBe(replayOptionsKey(base));
    expect(replayOptionsKey({ ...base, dummy: { hp: null, defense: null } })).not.toBe(replayOptionsKey(base));
    const reordered: SimOptions = {
      encounter: base.encounter, enemyLevel: base.enemyLevel, realmDepth: base.realmDepth, scenarioId: base.scenarioId,
      dummy: base.dummy, baseline: base.baseline, gearMode: base.gearMode, scenario: base.scenario,
      horizon: base.horizon, level: base.level,
    };
    expect(replayOptionsKey(reordered)).toBe(replayOptionsKey(base));
    expect(replayCacheKey('sig-a', 'dummy', base)).not.toBe(replayCacheKey('sig-b', 'dummy', base));
    expect(replayCacheKey('sig-a', 'dummy', base)).not.toBe(replayCacheKey('sig-a', 'enemy', base));
    expect(replayCacheKey('sig-a', 'dummy', base)).not.toBe(replayCacheKey('sig-a', 'dummy', { ...base, horizon: 9 }));
    expect(replayCacheKey('sig-a', 'dummy', base)).toBe(replayCacheKey('sig-a', 'dummy', { ...base, lightweight: true }));
    expect(replayCacheKey('sig-a', 'dummy', undefined)).toContain('missing-options');

    const defs = listPresetUiDefs();
    expect(defs.length).toBeGreaterThanOrEqual(5);
    expect(defs).toEqual(presetUiDefs());
    for (const p of defs) {
      expect(p.id).toBeTruthy();
      expect(p.label.length).toBeGreaterThan(1);
      expect(p.optimizes.length).toBeGreaterThan(4);
      expect(p.description).toContain(p.optimizes);
      expect(p.weightSummary.length).toBeGreaterThan(0);
    }
    expect(presetUiDef('never-die')).toMatchObject({ label: 'Never die', objective: 'no-loss' });
    expect(presetUiDef('never-die')?.objectiveLabel).toMatch(/no-loss/i);
    expect(presetUiDef('never-die')?.sacrifices.toLowerCase()).toContain('damage');
    expect(presetUiDef('never-die')?.weightSummary).toContain('Worst-case 10');
    expect(presetUiDef('never-die')?.weightSummary.split('·').length).toBe(8);
    expect(presetUiDef('never-die')?.optimizes.toLowerCase()).not.toContain('zero deaths');
    expect(presetUiDef('never-die')?.optimizes.toLowerCase()).not.toContain('no-loss');
    expect(presetUiDef('boss-killer')?.optimizes).toContain('False God');
    expect(presetUiDef('dodge-control')?.optimizes).toContain('Confusion');
    expect(normalizePresetId('never-die')).toBe('never-die');
    expect(normalizePresetId('custom')).toBe('custom');
    expect(presetUiDef(normalizePresetId('some-removed-preset'))).not.toBeNull();
    const def = presetUiDef('never-die')!;
    const sim = { ...DEFAULT_SIM_OPTIONS, level: 321 };
    const next = applyPresetSimOverrides(sim, def);
    expect(next.objective).toBe('no-loss');
    expect(next.level).toBe(321);
    expect(sim.objective).toBe(DEFAULT_SIM_OPTIONS.objective);
  });
});

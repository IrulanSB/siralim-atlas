import { describe, expect, it, vi } from 'vitest';
import {
  aggregateTaskProgress, clearPersistedOptimizeJobs, loadPersistedOptimizeJobs, normalizePersistedJobs,
  OptimizeJobStore, OPTIMIZE_JOBS_KEY, persistJobResult, savePersistedOptimizeJobs, startingProgress,
  jobDedupeKey,
  type OptimizeJob, type OptimizeJobInput, type VariantTaskProgress,
} from '../../../lib/optimizeJobsCore';
import { cancelAllAndClearOptimizerData, subscribeOptimizerDataCleared } from '../../../lib/optimizeJobs';
import {
  createMemoryStorage, loadOptimizeResultState, OPTIMIZE_CONFIG_GLOBAL_KEY,
  OPTIMIZE_RESULT_BUILD_PREFIX, OPTIMIZE_RESULT_GLOBAL_KEY,
} from '../../../lib/optimizeStore';
import { mergeOptimizerResults } from '../../../lib/sim/optimizer';
import type { OptimizerCandidateResultV2, OptimizerResultV2 } from '../../../lib/sim/optimizerTypes';

function jobInput(buildId: string, requestKey: string, overrides: Partial<OptimizeJobInput> = {}): OptimizeJobInput {
  return {
    buildId,
    buildName: `Build ${buildId}`,
    requestKey,
    request: { buildId } as OptimizeJobInput['request'],
    fusionPolicy: 'prefer',
    presetLabel: 'Balanced',
    movesSummary: 'Fusion partners',
    poolLabel: 'All creatures',
    ...overrides,
  };
}

function fakeResult(signature = 'best-sig'): OptimizerResultV2 {
  return { best: { signature }, alternatives: [] } as unknown as OptimizerResultV2;
}

describe('OptimizeJobStore', () => {
  it('starts immediately, queues additional jobs FIFO and runs one at a time', () => {
    let now = 1000;
    const store = new OptimizeJobStore({ now: () => now, idPrefix: 'job-' });
    const first = store.start(jobInput('b1', 'k1'));
    expect(first.deduped).toBe(false);
    expect(first.job.status).toBe('running');
    expect(first.job.id).toBe('job-1');
    expect(first.job.startedAt).toBe(1000);
    expect(first.job.progress?.pct).toBe(1);

    now = 1100;
    const second = store.start(jobInput('b2', 'k2'));
    expect(second.job.status).toBe('queued');
    expect(second.job.startedAt).toBeUndefined();
    expect(second.job.progress).toEqual({ phase: 'Queued', pct: 0, detail: 'Waiting for the active optimizer job to finish.' });
    const snap = store.getSnapshot();
    expect(snap.jobs.map((j) => j.id)).toEqual(['job-1', 'job-2']);
    expect(snap.activeJobId).toBe('job-1');

    // Completing the active job stores its result and promotes the queued job to running (FIFO).
    now = 1500;
    const done = store.complete('job-1', fakeResult('a'));
    expect(done?.status).toBe('done');
    expect(done?.finishedAt).toBe(1500);
    expect(done?.result?.best.signature).toBe('a');
    expect(done?.progress?.pct).toBe(100);
    const after = store.getSnapshot();
    expect(after.activeJobId).toBe('job-2');
    const promoted = after.jobs.find((j) => j.id === 'job-2');
    expect(promoted?.status).toBe('running');
    expect(promoted?.startedAt).toBe(1500);
    expect(promoted?.progress?.phase).toBe('Starting worker');
  });

  it('dedupes identical active/queued requests for the same build and allows re-run after finishing', () => {
    const store = new OptimizeJobStore({ now: () => 1000, idPrefix: 'job-' });
    const first = store.start(jobInput('b1', 'same-key'));
    const dup = store.start(jobInput('b1', 'same-key'));
    expect(dup.deduped).toBe(true);
    expect(dup.job.id).toBe(first.job.id);
    expect(store.getSnapshot().jobs).toHaveLength(1);

    // Same request key on a different build is a distinct job; queued duplicates dedupe too.
    const otherBuild = store.start(jobInput('b2', 'same-key'));
    expect(otherBuild.deduped).toBe(false);
    const dupQueued = store.start(jobInput('b2', 'same-key'));
    expect(dupQueued.deduped).toBe(true);
    expect(dupQueued.job.status).toBe('queued');
    expect(store.getSnapshot().jobs).toHaveLength(2);
    expect(jobDedupeKey('b1', 'k')).not.toBe(jobDedupeKey('b1', 'k '));

    store.complete(first.job.id, fakeResult());
    expect(store.getSnapshot().activeJobId).toBe(otherBuild.job.id);
    store.complete(otherBuild.job.id, fakeResult());
    const rerun = store.start(jobInput('b1', 'same-key'));
    expect(rerun.deduped).toBe(false);
    expect(rerun.job.id).not.toBe(first.job.id);
    expect(rerun.job.status).toBe('running');
  });

  it('clamps progress monotonically, fails jobs and promotes the next queued job', () => {
    const store = new OptimizeJobStore({ now: () => 100 });
    const a = store.start(jobInput('b1', 'a'));
    const b = store.start(jobInput('b2', 'b'));
    const p1 = store.setProgress(a.job.id, { phase: 'Searching Artifacts', pct: 42.6, detail: 'slot 2' });
    expect(p1?.progress).toEqual({ phase: 'Searching Artifacts', pct: 43, detail: 'slot 2' });
    const p2 = store.setProgress(a.job.id, { phase: 'Searching Relics', pct: 10 });
    expect(p2?.progress?.pct).toBe(43);
    expect(store.setProgress(b.job.id, { phase: 'Ignored', pct: 50 })).toBeNull();

    const failed = store.fail(a.job.id, 'boom');
    expect(failed?.status).toBe('error');
    expect(failed?.error).toBe('boom');
    expect(failed?.progress).toBeNull();
    expect(store.getSnapshot().activeJobId).toBe(b.job.id);
    expect(store.getSnapshot().jobs.find((j) => j.id === b.job.id)?.status).toBe('running');
  });

  it('supports cancelling the active job, cancelling queued jobs and dismissing terminal history', () => {
    const store = new OptimizeJobStore({ now: () => 500 });
    const a = store.start(jobInput('b1', 'a'));
    const b = store.start(jobInput('b2', 'b'));
    const c = store.start(jobInput('b3', 'c'));

    const cancelQueued = store.cancel(c.job.id);
    expect(cancelQueued).toMatchObject({ cancelled: true, wasActive: false });
    expect(store.getSnapshot().activeJobId).toBe(a.job.id);
    expect(store.getSnapshot().jobs.find((j) => j.id === c.job.id)?.status).toBe('cancelled');
    expect(store.cancel(c.job.id).cancelled).toBe(false);

    const cancelActive = store.cancel(a.job.id);
    expect(cancelActive).toMatchObject({ cancelled: true, wasActive: true });
    expect(store.getSnapshot().activeJobId).toBe(b.job.id);
    expect(store.getSnapshot().jobs.find((j) => j.id === a.job.id)?.status).toBe('cancelled');

    store.complete(b.job.id, fakeResult());
    expect(store.dismiss(b.job.id)).toBe(true);
    expect(store.getSnapshot().jobs.some((j) => j.id === b.job.id)).toBe(false);
    expect(store.dismiss(c.job.id)).toBe(true);

    const d = store.start(jobInput('b4', 'd'));
    expect(store.dismiss(d.job.id)).toBe(false); // active jobs cannot be dismissed
    store.dismissBuildTerminal('b1');
    expect(store.getSnapshot().jobs.some((j) => j.id === a.job.id)).toBe(false);
    expect(store.getSnapshot().activeJobId).toBe(d.job.id);
  });

  it('caps terminal history while keeping active/queued jobs', () => {
    const store = new OptimizeJobStore({ now: () => 1 });
    for (let i = 0; i < 11; i += 1) {
      const res = store.start(jobInput(`b${i}`, `k${i}`));
      store.complete(res.job.id, fakeResult(`sig-${i}`));
    }
    const snap = store.getSnapshot();
    expect(snap.jobs).toHaveLength(8);
    expect(snap.jobs.map((j) => j.buildId)).toEqual(['b3', 'b4', 'b5', 'b6', 'b7', 'b8', 'b9', 'b10']);
    expect(snap.activeJobId).toBeNull();
  });

  it('persists queue/running/finished jobs and restores interrupted running jobs as paused (never auto-resumed)', () => {
    const storage = createMemoryStorage();
    const first = new OptimizeJobStore({ now: () => 1000, storage, storageKey: OPTIMIZE_JOBS_KEY });
    const running = first.start(jobInput('b1', 'run-key'));
    first.setProgress(running.job.id, { phase: 'Searching Artifacts', pct: 45, detail: 'slot 2' });
    const queued = first.start(jobInput('b2', 'queued-key'));
    expect(first.getSnapshot().jobs.map((j) => j.status)).toEqual(['running', 'queued']);
    expect(storage.getItem(OPTIMIZE_JOBS_KEY)).toBeTruthy();

    // Simulated reload: restored running job becomes paused with its last progress; queued stays queued.
    const restored = new OptimizeJobStore({ now: () => 5000, storage, storageKey: OPTIMIZE_JOBS_KEY, restore: true });
    const snap = restored.getSnapshot();
    expect(snap.jobs).toHaveLength(2);
    expect(snap.jobs.some((j) => j.status === 'running')).toBe(false);
    expect(snap.activeJobId).toBe(running.job.id);
    const restoredRunning = snap.jobs.find((j) => j.id === running.job.id)!;
    expect(restoredRunning.status).toBe('paused');
    expect(restoredRunning.progress).toEqual({ phase: 'Searching Artifacts', pct: 45, detail: 'slot 2' });
    expect(restoredRunning.result).toBeUndefined();
    const restoredQueued = snap.jobs.find((j) => j.id === queued.job.id)!;
    expect(restoredQueued.status).toBe('queued');

    // A deduped start while paused does not spawn a new run.
    const dup = restored.start(jobInput('b1', 'run-key'));
    expect(dup.deduped).toBe(true);
    expect(dup.job.status).toBe('paused');

    // Resume explicitly restarts the paused job; queued jobs wait behind it.
    const resumed = restored.resume(running.job.id);
    expect(resumed?.status).toBe('running');
    expect(resumed?.progress).toEqual(startingProgress());
    expect(restored.getSnapshot().jobs.find((j) => j.id === queued.job.id)?.status).toBe('queued');

    // A new ID continues past restored IDs (no collision).
    const next = restored.start(jobInput('b3', 'next-key'));
    expect(next.job.id).not.toBe(running.job.id);
    expect(next.job.id).not.toBe(queued.job.id);
    expect(next.job.status).toBe('queued');
  });

  it('restores finished done/error/cancelled jobs across reload', () => {
    const storage = createMemoryStorage();
    const store = new OptimizeJobStore({ now: () => 1000, storage });
    const doneJob = store.start(jobInput('b1', 'done-key'));
    store.complete(doneJob.job.id, fakeResult('done-sig'));
    const errJob = store.start(jobInput('b2', 'err-key'));
    store.fail(errJob.job.id, 'worker exploded');
    const cancelJob = store.start(jobInput('b3', 'cancel-key'));
    store.cancel(cancelJob.job.id);

    const restored = new OptimizeJobStore({ now: () => 2000, storage, restore: true }).getSnapshot();
    expect(restored.jobs.map((j) => [j.buildId, j.status])).toEqual([
      ['b1', 'done'], ['b2', 'error'], ['b3', 'cancelled'],
    ]);
    expect(restored.jobs[1].error).toBe('worker exploded');
    expect(restored.jobs[0].finishedAt).toBe(1000);
    expect(restored.jobs[0].result).toBeUndefined();
  });

  it('pauses/restores invalid persisted records safely and tolerates corrupt storage', () => {
    const storage = createMemoryStorage();
    storage.setItem(OPTIMIZE_JOBS_KEY, '{bad json');
    expect(loadPersistedOptimizeJobs(storage)).toEqual([]);
    expect(new OptimizeJobStore({ storage, restore: true }).getSnapshot().jobs).toEqual([]);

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
  });

  it('resumes/cancels paused jobs and reorders queued jobs', () => {
    const storage = createMemoryStorage();
    const store = new OptimizeJobStore({ now: () => 100, storage });
    const a = store.start(jobInput('b1', 'a'));
    const b = store.start(jobInput('b2', 'b'));
    const c = store.start(jobInput('b3', 'c'));
    store.setProgress(a.job.id, { phase: 'Searching Gems', pct: 30 });

    // Reorder b/c/d while a runs.
    const d = store.start(jobInput('b4', 'd'));
    expect(store.moveQueuedJob(d.job.id, -1)).toBe(true);
    expect(store.getSnapshot().jobs.map((j) => j.id)).toEqual([a.job.id, b.job.id, d.job.id, c.job.id]);
    expect(store.moveQueuedJob(b.job.id, -1)).toBe(false);
    expect(store.moveQueuedJob(d.job.id, 1)).toBe(true);
    expect(store.getSnapshot().jobs.map((j) => j.id)).toEqual([a.job.id, b.job.id, c.job.id, d.job.id]);
    expect(store.moveQueuedJob(c.job.id, 1)).toBe(true);
    expect(store.getSnapshot().jobs.map((j) => j.id)).toEqual([a.job.id, b.job.id, d.job.id, c.job.id]);

    // Simulate reload mid-run -> paused; cancel paused promotes the first queued job.
    const restored = new OptimizeJobStore({ now: () => 900, storage, restore: true });
    const order = restored.getSnapshot().jobs.map((j) => j.id);
    expect(restored.getSnapshot().jobs.find((j) => j.id === a.job.id)?.status).toBe('paused');
    const dup = restored.resume('missing');
    expect(dup).toBeNull();
    const cancelled = restored.cancel(a.job.id);
    expect(cancelled).toMatchObject({ cancelled: true, wasActive: true });
    const after = restored.getSnapshot();
    expect(after.jobs.find((j) => j.id === a.job.id)?.status).toBe('cancelled');
    // First queued job (b) is promoted and keeps the relative queue order.
    expect(after.activeJobId).toBe(order[1]);
    expect(after.jobs.find((j) => j.id === order[1])?.status).toBe('running');
    expect(after.jobs.find((j) => j.id === order[2])?.status).toBe('queued');
    expect(after.activeJobId).toBe(order[1]);
  });

  it('clearAll empties the strip, removes persisted jobs and does not re-persist the cleared queue', () => {
    const storage = createMemoryStorage();
    const store = new OptimizeJobStore({ now: () => 100, storage });
    store.start(jobInput('b1', 'a'));
    store.start(jobInput('b2', 'b'));
    expect(storage.getItem(OPTIMIZE_JOBS_KEY)).toBeTruthy();
    expect(store.clearAll()).toBe(2);
    expect(store.getSnapshot()).toEqual({ jobs: [], activeJobId: null });
    expect(storage.getItem(OPTIMIZE_JOBS_KEY)).toBeNull();
    clearPersistedOptimizeJobs(storage);
    expect(loadPersistedOptimizeJobs(storage)).toEqual([]);
    // New jobs after a clear persist again normally.
    store.start(jobInput('b3', 'c'));
    expect(storage.getItem(OPTIMIZE_JOBS_KEY)).toBeTruthy();
  });

  it('falls back to metadata-only persistence when full results exceed quota', () => {
    const map = new Map<string, string>();
    const quota = {
      getItem: (k: string) => map.get(k) ?? null,
      removeItem: (k: string) => { map.delete(k); },
      setItem: (k: string, v: string) => {
        if (v.includes('"result"')) throw new Error('QuotaExceededError');
        map.set(k, v);
      },
    };
    const job: OptimizeJob = {
      ...jobInput('b1', 'k'),
      id: 'job-1',
      status: 'done',
      createdAt: 1,
      finishedAt: 2,
      result: fakeResult('saved-sig'),
    };
    expect(savePersistedOptimizeJobs([job], quota, { includeResults: true })).toBe(true);
    const restored = loadPersistedOptimizeJobs(quota);
    expect(restored).toHaveLength(1);
    expect(restored[0].status).toBe('done');
    expect(restored[0].result).toBeUndefined();
  });
});

describe('aggregateTaskProgress', () => {
  const tasks = (over: Partial<VariantTaskProgress>[]): VariantTaskProgress[] => over.map((t, i) => ({
    variant: `v${i}`,
    label: `Variant ${i}`,
    weight: 1,
    status: 'pending',
    progress: null,
    ...t,
  }));

  it('returns queued for no tasks and a starting state while pending', () => {
    expect(aggregateTaskProgress([])).toEqual({ phase: 'Queued', pct: 0 });
    const agg = aggregateTaskProgress(tasks([{}, {}]));
    expect(agg.phase).toBe('Starting workers');
    expect(agg.pct).toBe(1);
  });

  it('weights progress across running/done/pending tasks and aggregates phases', () => {
    const weighted = aggregateTaskProgress(tasks([
      { variant: 'a', weight: 1, status: 'running', progress: { phase: 'Searching Artifacts', pct: 50, detail: 'slot 2' } },
      { variant: 'b', weight: 2, status: 'pending', progress: null },
    ]));
    expect(weighted.pct).toBe(17); // (50*1 + 0*2) / 3
    expect(weighted.phase).toBe('Searching Artifacts');
    expect(weighted.detail).toContain('0/2 variants done');

    const half = aggregateTaskProgress(tasks([
      { variant: 'a', weight: 1, status: 'done', progress: { phase: 'Done', pct: 100 } },
      { variant: 'b', weight: 1, status: 'running', progress: { phase: 'Searching Relics', pct: 50 } },
    ]));
    expect(half.pct).toBe(75);
    expect(half.phase).toBe('Searching Relics');
    expect(half.detail).toContain('1/2 variants done');
    expect(half.detail).toContain('Variant 1');

    const allDone = aggregateTaskProgress(tasks([
      { status: 'done', progress: { phase: 'Done', pct: 100 } },
      { status: 'done', progress: { phase: 'Done', pct: 100 } },
    ]));
    expect(allDone.pct).toBe(99);
    expect(allDone.phase).toBe('Merging variant results');

    const nearlyDone = aggregateTaskProgress(tasks([
      { status: 'done', progress: { phase: 'Done', pct: 100 } },
      { status: 'running', progress: { phase: 'Searching Artifacts', pct: 100 } },
    ]));
    expect(nearlyDone.pct).toBe(99);
    expect(nearlyDone.phase).toBe('Searching Artifacts');

    const errored = aggregateTaskProgress(tasks([
      { status: 'done', progress: { phase: 'Done', pct: 100 } },
      { status: 'error', progress: null },
    ]));
    expect(errored.phase).toBe('Handling variant error');
    expect(errored.pct).toBe(50);
  });
});

describe('persistJobResult', () => {
  it('saves the completed result snapshot and selected signature while preserving pins', () => {
    const storage = createMemoryStorage();
    const input = jobInput('build-1', 'rk-1');
    const first = fakeResult('first-sig');
    expect(persistJobResult(input, first, storage)).toBe(true);
    // Seed pins for the build, then persist a newer result.
    const store = storage.getItem('atlas.optimize.result.build.build-1.v1');
    expect(store).toBeTruthy();
    const parsed = JSON.parse(store as string) as { pins: string[]; snapshot: { selectedSignature: string; result: { best: { signature: string } } } };
    parsed.pins = ['pin-a', 'pin-b'];
    storage.setItem('atlas.optimize.result.build.build-1.v1', JSON.stringify(parsed));

    const second = fakeResult('second-sig');
    expect(persistJobResult(input, second, storage)).toBe(true);
    const loaded = loadOptimizeResultState('build-1', storage);
    expect(loaded.pins).toEqual(['pin-a', 'pin-b']);
    expect(loaded.snapshot?.result.best.signature).toBe('second-sig');
    expect(loaded.snapshot?.selectedSignature).toBe('second-sig');
    expect(loaded.snapshot?.requestKey).toBe('rk-1');
    expect(loaded.snapshot?.fusionPolicy).toBe('prefer');
    expect(loaded.snapshot?.poolLabel).toBe('All creatures');
  });

  it('startingProgress reports the initial worker phase', () => {
    expect(startingProgress()).toMatchObject({ phase: 'Starting worker', pct: 1 });
  });
});

/* -------------------------------------------------------------------------- */
/* Parallel merge                                                              */
/* -------------------------------------------------------------------------- */

function candidate(
  signature: string,
  score: number,
  opts: { fused?: number; damage?: number; survival?: number; control?: number; consistency?: number; changes?: string[] } = {},
): OptimizerCandidateResultV2 {
  const damage = opts.damage ?? 1000;
  const metrics = {
    expectedDamage: damage,
    bestDamage: damage,
    worstDamage: damage,
    ttkTurns: 4,
    survivabilityPct: opts.survival ?? 80,
    consistencyPct: opts.consistency ?? 90,
    coveragePct: 50,
    speedScore: 100,
    acquisitionCost: null,
    objectiveScore: score,
    fusedCount: opts.fused ?? 0,
  };
  return {
    rank: 1,
    score,
    label: signature,
    summary: signature,
    metrics,
    build: { id: signature } as unknown as OptimizerCandidateResultV2['build'],
    changes: opts.changes ?? [`Changes ${signature}`],
    benchmarks: {
      dummy: {
        id: 'dummy',
        label: 'Training Dummy',
        scenarioName: 'Training Dummy',
        description: '',
        objective: 'dummy',
        metrics: {
          expectedDamage: damage, bestDamage: damage, worstDamage: damage, rawDamage: damage, overkillDamage: 0,
          ttkTurns: 4, clearTurns: null, targetHp: 1, survivabilityPct: 0, consistencyPct: 100, speedScore: 100,
          damageTaken: 0, healingDone: 0, deaths: 0, enemyHpRemainingPct: 100, controlRaw: 0, controlQuality: 0,
          statusApplications: 0, debuffsApplied: 0, triggersFired: 0, dodges: 0, crits: 0, resurrections: 0,
          minionsSummoned: 0, coveragePct: 50, fusedCount: opts.fused ?? 0,
        },
        coverageTiers: { exact: 0, approx: 0, unmodeled: 0, exactPct: 0, modeledPct: 0, approxPct: 0 } as never,
        coveragePct: 50,
        options: {} as never,
      },
      enemy: {
        id: 'enemy',
        label: 'Enemy attack',
        scenarioName: 'Enemy attack',
        description: '',
        objective: 'clear',
        metrics: {
          expectedDamage: 0, bestDamage: 0, worstDamage: 0, rawDamage: 0, overkillDamage: 0,
          ttkTurns: null, clearTurns: 4, targetHp: 1, survivabilityPct: opts.survival ?? 80,
          consistencyPct: opts.consistency ?? 90, speedScore: 100, damageTaken: 0, healingDone: 0, deaths: 0,
          enemyHpRemainingPct: 0, controlRaw: 1, controlQuality: opts.control ?? 1, statusApplications: 0,
          debuffsApplied: 1, triggersFired: 0, dodges: 0, crits: 0, resurrections: 0, minionsSummoned: 0,
          coveragePct: 50, fusedCount: opts.fused ?? 0,
        },
        coverageTiers: { exact: 0, approx: 0, unmodeled: 0, exactPct: 0, modeledPct: 0, approxPct: 0 } as never,
        coveragePct: 50,
        options: {} as never,
      },
    },
    scoreBreakdown: [{ key: 'dummy.damage', label: 'Damage', benchmark: 'dummy', weight: 8, quality: score / 10, contribution: score, detail: '' }],
    signature,
    coverage: {} as never,
    enemyCoverage: {} as never,
    coverageTiers: { exact: 0, approx: 0, unmodeled: 0, exactPct: 0, modeledPct: 0, approxPct: 0 } as never,
    warnings: [],
    unmodeledPicks: [],
    inertPicks: [],
    approxPicks: [],
  } as unknown as OptimizerCandidateResultV2;
}

function variantResult(
  name: string,
  best: OptimizerCandidateResultV2,
  alternatives: OptimizerCandidateResultV2[] = [],
  over: Partial<OptimizerResultV2> = {},
): OptimizerResultV2 {
  return {
    judged: 100,
    evaluatedCreatures: 55,
    poolSize: 55,
    shortlistSize: 48,
    specMode: 'lock',
    chosenSpecName: null,
    fusionPolicy: 'prefer',
    best,
    alternatives,
    baseline: {} as never,
    notes: [`note ${name}`],
    elapsedMs: 1000,
    coverage: {} as never,
    assumptions: [],
    benchmarks: {} as never,
    enemyBenchmarkDefinition: {} as never,
    enemyBenchmarkOptions: {} as never,
    dummyBenchmarkOptions: {} as never,
    gearPolicy: 'free',
    partnerPoolScope: 'same',
    locks: {},
    constraints: {} as never,
    gearCaps: null,
    stageId: null,
    infeasible: false,
    infeasibleReason: null,
    warnings: [`warn ${name}`],
    scoreBreakdown: best.scoreBreakdown,
    coverageTiers: {} as never,
    searchedFields: [`field ${name}`],
    notSearchedFields: [`not ${name}`],
    ...over,
  } as unknown as OptimizerResultV2;
}

describe('mergeOptimizerResults', () => {
  it('picks the best candidate across variants, unions alternatives, sums judged, maxes elapsed and dedupes', () => {
    const aBest = candidate('a-best', 10, { fused: 1, damage: 1200 });
    const aAlt = candidate('a-alt', 9, { fused: 1, damage: 1100 });
    const bBest = candidate('b-best', 12, { fused: 2, damage: 1500, survival: 95 });
    const bAlt = candidate('b-alt', 11, { fused: 2, damage: 1400 });
    const duplicate = candidate('b-alt-copy', 11, { fused: 2, damage: 1400, changes: ['Changes b-alt'] }); // same visible key
    const ra = variantResult('A', aBest, [aAlt], { judged: 100, elapsedMs: 4000, warnings: ['warn A', 'warn shared'] });
    const rb = variantResult('B', bBest, [bAlt, duplicate], { judged: 250, elapsedMs: 2500, warnings: ['warn B', 'warn shared'], notes: ['note B', 'note shared'] });

    const merged = mergeOptimizerResults([ra, rb]);
    expect(merged.best.signature).toBe('b-best');
    expect(merged.best.rank).toBe(1);
    expect(merged.best.score).toBe(12);
    expect(merged.judged).toBe(350);
    expect(merged.elapsedMs).toBe(4000);
    expect(merged.alternatives.map((c) => c.signature)).toEqual(['b-alt', 'a-best', 'a-alt']);
    expect(merged.alternatives.map((c) => c.rank)).toEqual([2, 3, 4]);
    expect(new Set(merged.alternatives.map((c) => c.signature)).size).toBe(merged.alternatives.length);
    expect(merged.notes).toEqual(expect.arrayContaining(['note A', 'note B', 'note shared']));
    expect(merged.warnings).toEqual(expect.arrayContaining(['warn A', 'warn B', 'warn shared']));
    expect(new Set(merged.warnings).size).toBe(merged.warnings.length);
    expect(merged.searchedFields).toEqual(expect.arrayContaining(['field A', 'field B']));
    expect(merged.notSearchedFields).toEqual(expect.arrayContaining(['not A', 'not B']));
    expect(merged.scoreBreakdown).toEqual(merged.best.scoreBreakdown);

    // Deterministic regardless of input order.
    const mergedReversed = mergeOptimizerResults([rb, ra]);
    expect(mergedReversed.best.signature).toBe(merged.best.signature);
    expect(mergedReversed.alternatives.map((c) => c.signature)).toEqual(merged.alternatives.map((c) => c.signature));
    expect(mergedReversed.judged).toBe(merged.judged);
    expect(mergedReversed.notes).toEqual(merged.notes);
  });

  it('keeps fused/unfused diversity and caps alternatives at 10 rows total', () => {
    const fused = Array.from({ length: 11 }, (_, i) => candidate(`fused-${String(i).padStart(2, '0')}`, 20 - i, { fused: 1 }));
    const unfused = candidate('unfused', 1, { fused: 0 });
    const ra = variantResult('A', fused[0], fused.slice(1), {});
    const rb = variantResult('B', unfused, [], {});
    const merged = mergeOptimizerResults([ra, rb]);
    expect(merged.best.signature).toBe('fused-00');
    expect(merged.alternatives.length).toBe(9);
    expect(merged.best.metrics.fusedCount).toBe(1);
    expect(merged.alternatives.some((c) => (c.metrics.fusedCount ?? 0) === 0)).toBe(true);
  });

  it('handles all-infeasible variants by summing work and unioning notes/warnings', () => {
    const r1 = variantResult('A', candidate('x', 1), [], { infeasible: true, infeasibleReason: 'no', warnings: ['w1'], notes: ['n1'], judged: 10, elapsedMs: 500 });
    const r2 = variantResult('B', candidate('y', 1), [], { infeasible: true, infeasibleReason: 'no', warnings: ['w2'], notes: ['n2'], judged: 20, elapsedMs: 900 });
    const merged = mergeOptimizerResults([r1, r2]);
    expect(merged.infeasible).toBe(true);
    expect(merged.judged).toBe(30);
    expect(merged.elapsedMs).toBe(900);
    expect(merged.notes).toEqual(expect.arrayContaining(['n1', 'n2']));
    expect(merged.warnings).toEqual(expect.arrayContaining(['w1', 'w2']));
  });
});

describe('cancelAllAndClearOptimizerData', () => {
  it('clears persisted jobs/results, leaves config keys alone and notifies Optimize pages', () => {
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
    } finally {
      unsubscribe();
      vi.unstubAllGlobals();
    }
  });
});

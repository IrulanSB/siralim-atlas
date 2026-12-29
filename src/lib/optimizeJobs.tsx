import {
  createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore,
} from 'react';
import type { OptimizerProgress } from './sim/types';
import type { OptimizerRequestInput, OptimizerResultV2 } from './sim/optimizerTypes';
import { mergeOptimizerResults, OPTIMIZER_VARIANTS, type OptimizerVariantId } from './sim/optimizer';
import {
  aggregateTaskProgress, clearPersistedOptimizeJobs, clearPersistedOptimizeJobsIdb,
  loadPersistedOptimizeJobsIdb, OptimizeJobStore, persistJobResult, savePersistedOptimizeJobsIdb,
  type OptimizeJob, type OptimizeJobInput, type VariantTaskProgress,
} from './optimizeJobsCore';
import { clearAllOptimizeResultState } from './optimizeStore';
import type { JobToast } from '../features/sim/optimize/OptimizeJobsStrip';
import type { StorageLike } from './playbookStore';

export interface StartJobResult {
  job: OptimizeJob;
  deduped: boolean;
}

export interface CancelJobResult {
  cancelled: boolean;
  wasActive: boolean;
  job: OptimizeJob | null;
}

export interface OptimizeJobsContextValue {
  jobs: OptimizeJob[];
  activeJobId: string | null;
  startJob: (input: OptimizeJobInput) => StartJobResult;
  resumeJob: (jobId: string) => OptimizeJob | null;
  cancelJob: (jobId: string) => CancelJobResult;
  moveQueuedJob: (jobId: string, delta: -1 | 1) => boolean;
  dismissJob: (jobId: string) => void;
  dismissBuildTerminal: (buildId: string) => void;
  dismissToast: () => void;
  toast: JobToast | null;
  workerLimit: number;
}

const OptimizeJobsContext = createContext<OptimizeJobsContextValue | null>(null);

export function useOptimizeJobs(): OptimizeJobsContextValue {
  const ctx = useContext(OptimizeJobsContext);
  if (!ctx) throw new Error('useOptimizeJobs must be used inside OptimizeJobsProvider');
  return ctx;
}

function browserStorage(): StorageLike | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) return window.localStorage;
  } catch {
    // storage blocked
  }
  return null;
}

interface OptimizeJobsController {
  cancelAllAndClear: () => void;
}

let activeController: OptimizeJobsController | null = null;
const dataClearedListeners = new Set<() => void>();

/** Subscribe to global optimizer data clears (Settings Data tools → cancelAllAndClearOptimizerData). */
export function subscribeOptimizerDataCleared(listener: () => void): () => void {
  dataClearedListeners.add(listener);
  return () => { dataClearedListeners.delete(listener); };
}

/**
 * Settings Data tools helper: cancels the active/queued optimizer work, terminates workers,
 * clears the job strip and persisted results, and notifies mounted Optimize pages to drop their
 * in-memory snapshot so nothing re-persists cleared data. Configs/presets are left untouched.
 */
export function cancelAllAndClearOptimizerData(): void {
  try {
    activeController?.cancelAllAndClear();
  } finally {
    const storage = browserStorage();
    clearPersistedOptimizeJobs(storage);
    void clearPersistedOptimizeJobsIdb();
    clearAllOptimizeResultState(storage);
    for (const listener of dataClearedListeners) {
      try { listener(); } catch { /* listener failures must not block data clearing */ }
    }
  }
}

export function optimizeWorkerLimit(): number {
  const hc = typeof navigator !== 'undefined' && typeof navigator.hardwareConcurrency === 'number'
    ? navigator.hardwareConcurrency
    : 2;
  return Math.max(1, Math.min(4, hc || 2));
}

/* -------------------------------------------------------------------------- */
/* Worker protocol / persistent pool                                           */
/* -------------------------------------------------------------------------- */

interface WorkerProgressMessage {
  type: 'progress';
  jobId?: string;
  taskId?: string;
  progress: OptimizerProgress;
}

interface WorkerDoneMessage {
  type: 'done';
  jobId?: string;
  taskId?: string;
  result: OptimizerResultV2;
}

interface WorkerErrorMessage {
  type: 'error';
  jobId?: string;
  taskId?: string;
  message: string;
}

type WorkerOutgoing = WorkerProgressMessage | WorkerDoneMessage | WorkerErrorMessage;

interface PoolTask {
  jobId: string;
  taskId: string;
  variant: OptimizerVariantId;
  request: OptimizerRequestInput;
  onStart?: () => void;
  onProgress?: (progress: OptimizerProgress) => void;
  onDone?: (result: OptimizerResultV2) => void;
  onError?: (message: string) => void;
}

interface PooledWorker {
  worker: Worker;
  busy: boolean;
  jobId: string | null;
  taskId: string | null;
  task?: PoolTask;
}

/**
 * Persistent worker pool: up to 4 workers (hardwareConcurrency-capped) stay alive between jobs so
 * their loaded simulator data/index caches remain warm. Cancelling a job terminates only the
 * workers currently running that job (hard cancel; optimizer runs are synchronous).
 */
class OptimizerWorkerPool {
  private workers: PooledWorker[] = [];
  private queue: PoolTask[] = [];
  readonly maxWorkers: number;

  constructor(maxWorkers: number) {
    this.maxWorkers = maxWorkers;
  }

  private spawn(): PooledWorker | null {
    try {
      const worker = new Worker(new URL('./sim/optimizer.worker.ts', import.meta.url), { type: 'module' });
      const entry: PooledWorker = { worker, busy: false, jobId: null, taskId: null };
      worker.onmessage = (ev: MessageEvent<WorkerOutgoing>) => this.handleMessage(entry, ev.data);
      worker.onerror = (ev: ErrorEvent) => this.handleWorkerError(entry, ev.message);
      this.workers.push(entry);
      return entry;
    } catch {
      return null;
    }
  }

  runTask(task: PoolTask): void {
    this.queue.push(task);
    this.dispatch();
  }

  private attach(entry: PooledWorker, task: PoolTask): void {
    entry.busy = true;
    entry.jobId = task.jobId;
    entry.taskId = task.taskId;
    entry.task = task;
    task.onStart?.();
    try {
      entry.worker.postMessage({
        type: 'run',
        jobId: task.jobId,
        taskId: task.taskId,
        variant: task.variant,
        request: task.request,
        baseUrl: new URL(import.meta.env.BASE_URL || '/', window.location.href).href,
      });
    } catch (err) {
      this.handleTaskFailure(entry, err instanceof Error ? err.message : String(err));
    }
  }

  private dispatch(): void {
    while (this.queue.length > 0) {
      let entry = this.workers.find((w) => !w.busy);
      if (!entry) {
        if (this.workers.length < this.maxWorkers) {
          entry = this.spawn() ?? undefined;
        }
        if (!entry) {
          // No worker available (unsupported environment or all workers stuck) — fail queued tasks.
          if (this.workers.length === 0) {
            const pending = this.queue.splice(0, this.queue.length);
            for (const task of pending) task.onError?.('Background optimizer workers are unavailable in this browser.');
            return;
          }
          return;
        }
      }
      const task = this.queue.shift();
      if (!task) return;
      this.attach(entry, task);
    }
  }

  private release(entry: PooledWorker): PoolTask | undefined {
    const task = entry.task;
    entry.busy = false;
    entry.jobId = null;
    entry.taskId = null;
    entry.task = undefined;
    return task;
  }

  private handleMessage(entry: PooledWorker, msg: WorkerOutgoing): void {
    if (!msg || typeof msg !== 'object') return;
    if (!entry.busy || !entry.task || msg.jobId !== entry.jobId || msg.taskId !== entry.taskId) return;
    const task = entry.task;
    if (msg.type === 'progress') {
      task.onProgress?.(msg.progress);
      return;
    }
    if (msg.type === 'done') {
      this.release(entry);
      task.onDone?.(msg.result);
      this.dispatch();
      return;
    }
    if (msg.type === 'error') {
      this.release(entry);
      task.onError?.(msg.message || 'Optimizer task failed.');
      this.dispatch();
    }
  }

  private handleTaskFailure(entry: PooledWorker, message: string): void {
    const task = this.release(entry);
    entry.worker.terminate();
    this.workers = this.workers.filter((w) => w !== entry);
    task?.onError?.(message || 'Optimizer task failed.');
    this.dispatch();
  }

  private handleWorkerError(entry: PooledWorker, message: string): void {
    const task = entry.task;
    entry.task = undefined;
    entry.busy = false;
    entry.jobId = null;
    entry.taskId = null;
    try { entry.worker.terminate(); } catch { /* ignore */ }
    this.workers = this.workers.filter((w) => w !== entry);
    task?.onError?.(message || 'The optimizer worker failed to start.');
    this.dispatch();
  }

  /** Terminate only workers busy with this job and drop its queued tasks; idle workers stay warm. */
  cancelJob(jobId: string): void {
    this.queue = this.queue.filter((t) => t.jobId !== jobId);
    const cancelWorkers = this.workers.filter((w) => w.busy && w.jobId === jobId);
    if (cancelWorkers.length > 0) {
      this.workers = this.workers.filter((w) => !cancelWorkers.includes(w));
      for (const entry of cancelWorkers) {
        entry.busy = false;
        entry.task = undefined;
        entry.jobId = null;
        entry.taskId = null;
        try { entry.worker.terminate(); } catch { /* ignore */ }
      }
    }
    this.dispatch();
  }

  dispose(): void {
    this.queue = [];
    for (const entry of this.workers) {
      try { entry.worker.terminate(); } catch { /* ignore */ }
    }
    this.workers = [];
  }
}

/* -------------------------------------------------------------------------- */
/* Provider                                                                    */
/* -------------------------------------------------------------------------- */

interface JobRuntime {
  jobId: string;
  token: number;
  pool: OptimizerWorkerPool;
  tasks: Map<OptimizerVariantId, VariantTaskProgress>;
  results: Map<OptimizerVariantId, OptimizerResultV2>;
  clearTimers: () => void;
  /** Hard-stop this runtime (invalidate token, mark finished, cancel its worker tasks). */
  abort: () => void;
}

const JOB_PROGRESS_THROTTLE_MS = 80;

export function OptimizeJobsProvider({ children }: { children: React.ReactNode }) {
  const storeRef = useRef<OptimizeJobStore | null>(null);
  if (!storeRef.current) {
    // Jobs persist as slim metadata in IndexedDB (never localStorage); full results stay session-only.
    storeRef.current = new OptimizeJobStore();
  }
  const store = storeRef.current;
  const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
  const jobsHydratedRef = useRef(false);

  useEffect(() => {
    let alive = true;
    let persistTimer: number | null = null;
    // Legacy localStorage jobs are dropped; IndexedDB is the source of truth after reload.
    clearPersistedOptimizeJobs(browserStorage());
    const persist = () => {
      if (!alive || !jobsHydratedRef.current) return;
      void savePersistedOptimizeJobsIdb(store.getSnapshot().jobs);
    };
    const unsubscribe = store.subscribe(() => {
      if (!jobsHydratedRef.current) return;
      if (persistTimer != null) window.clearTimeout(persistTimer);
      persistTimer = window.setTimeout(() => {
        persistTimer = null;
        persist();
      }, 120);
    });
    void loadPersistedOptimizeJobsIdb().then((jobs) => {
      if (!alive) return;
      jobsHydratedRef.current = true;
      if (jobs.length > 0 && store.getSnapshot().jobs.length === 0) {
        store.hydrate(jobs);
      }
    });
    return () => {
      alive = false;
      unsubscribe();
      if (persistTimer != null) window.clearTimeout(persistTimer);
      if (jobsHydratedRef.current) void savePersistedOptimizeJobsIdb(store.getSnapshot().jobs);
    };
  }, [store]);

  const workerLimitRef = useRef<number>(1);
  const initializedRef = useRef(false);
  if (!initializedRef.current) {
    initializedRef.current = true;
    workerLimitRef.current = optimizeWorkerLimit();
  }
  const poolRef = useRef<OptimizerWorkerPool | null>(null);
  const runtimeRef = useRef<JobRuntime | null>(null);
  const tokenRef = useRef(0);
  const toastSeqRef = useRef(0);
  const pumpRef = useRef<() => void>(() => undefined);
  const [toast, setToast] = useState<JobToast | null>(null);

  const getPool = useCallback((): OptimizerWorkerPool => {
    if (!poolRef.current) poolRef.current = new OptimizerWorkerPool(workerLimitRef.current);
    return poolRef.current;
  }, []);

  const dismissToast = useCallback(() => setToast(null), []);

  const launchJob = useCallback((job: OptimizeJob) => {
    if (runtimeRef.current) return;
    const pool = getPool();
    const token = ++tokenRef.current;
    const variants = OPTIMIZER_VARIANTS;
    const tasks = new Map<OptimizerVariantId, VariantTaskProgress>();
    for (const v of variants) {
      tasks.set(v.id, { variant: v.id, label: v.label, weight: 1, status: 'pending', progress: null });
    }
    const results = new Map<OptimizerVariantId, OptimizerResultV2>();
    let timer: ReturnType<typeof setTimeout> | null = null;
    let lastEmit = 0;
    let finished = false;

    const clearTimers = () => {
      if (timer != null) { clearTimeout(timer); timer = null; }
    };
    const isCurrent = () => tokenRef.current === token && runtimeRef.current?.jobId === job.id && !finished;

    const flushProgress = () => {
      timer = null;
      if (!isCurrent()) return;
      const aggregate = aggregateTaskProgress([...tasks.values()]);
      store.setProgress(job.id, aggregate);
    };
    const scheduleProgress = (immediate: boolean) => {
      if (!isCurrent()) return;
      const now = Date.now();
      if (immediate || now - lastEmit >= JOB_PROGRESS_THROTTLE_MS) {
        lastEmit = now;
        clearTimers();
        flushProgress();
      } else if (timer == null) {
        timer = setTimeout(() => {
          lastEmit = Date.now();
          flushProgress();
        }, JOB_PROGRESS_THROTTLE_MS);
      }
    };

    const cleanupRuntime = () => {
      finished = true;
      clearTimers();
      if (runtimeRef.current?.jobId === job.id) runtimeRef.current = null;
      tokenRef.current += 1;
    };

    const failJob = (message: string) => {
      if (finished) return;
      cleanupRuntime();
      pool.cancelJob(job.id);
      store.fail(job.id, message);
      toastSeqRef.current += 1;
      setToast({
        id: toastSeqRef.current,
        jobId: job.id,
        buildId: job.buildId,
        buildName: job.buildName,
        kind: 'error',
        message,
      });
      pumpRef.current();
    };

    const finishJob = () => {
      if (finished || results.size !== variants.length) return;
      if (!isCurrent()) return;
      clearTimers();
      store.setProgress(job.id, { phase: 'Merging variant results', pct: 99, detail: 'Merging parallel search variants.' });
      const ordered = variants
        .map((v) => results.get(v.id))
        .filter((r): r is OptimizerResultV2 => !!r);
      let merged: OptimizerResultV2;
      try {
        merged = mergeOptimizerResults(ordered);
      } catch (err) {
        failJob(err instanceof Error ? err.message : String(err));
        return;
      }
      if (!isCurrent()) return;
      cleanupRuntime();
      try { persistJobResult(job, merged); } catch { /* storage blocked: in-memory result still shown */ }
      store.complete(job.id, merged);
      toastSeqRef.current += 1;
      setToast({
        id: toastSeqRef.current,
        jobId: job.id,
        buildId: job.buildId,
        buildName: job.buildName,
        kind: 'done',
        message: `Optimization complete for “${job.buildName}” — results ready.`,
      });
      pumpRef.current();
    };

    const abort = () => {
      if (finished) return;
      cleanupRuntime();
      pool.cancelJob(job.id);
    };

    const runtime: JobRuntime = {
      jobId: job.id,
      token,
      pool,
      tasks,
      results,
      clearTimers,
      abort,
    };
    runtimeRef.current = runtime;

    for (const v of variants) {
      const taskId = `${job.id}:${v.id}`;
      pool.runTask({
        jobId: job.id,
        taskId,
        variant: v.id,
        request: job.request,
        onStart: () => {
          const rec = tasks.get(v.id);
          if (!rec || !isCurrent()) return;
          rec.status = 'running';
          rec.progress = { phase: 'Starting worker', pct: 1 };
          scheduleProgress(true);
        },
        onProgress: (progress) => {
          const rec = tasks.get(v.id);
          if (!rec || !isCurrent()) return;
          if (rec.status !== 'running') rec.status = 'running';
          const prevPct = rec.progress?.pct ?? 0;
          rec.progress = { ...progress, pct: Math.max(prevPct, Math.min(100, progress.pct)) };
          scheduleProgress(false);
        },
        onDone: (result) => {
          if (!isCurrent()) return;
          const rec = tasks.get(v.id);
          if (rec) {
            rec.status = 'done';
            rec.progress = { phase: 'Done', pct: 100 };
          }
          results.set(v.id, result);
          if (results.size >= variants.length) {
            finishJob();
          } else {
            scheduleProgress(true);
          }
        },
        onError: (message) => {
          if (!isCurrent()) return;
          failJob(message || 'Optimizer task failed.');
        },
      });
    }
  }, [getPool, store]);

  const pumpQueue = useCallback(() => {
    if (runtimeRef.current) return;
    const active = store.getSnapshot().jobs.find((j) => j.status === 'running');
    if (active) launchJob(active);
  }, [launchJob, store]);
  pumpRef.current = pumpQueue;

  const startJob = useCallback((input: OptimizeJobInput): StartJobResult => {
    const res = store.start(input);
    if (!res.deduped) pumpRef.current();
    return res;
  }, [store]);

  const resumeJob = useCallback((jobId: string): OptimizeJob | null => {
    const resumed = store.resume(jobId);
    if (!resumed) return null;
    pumpRef.current();
    return resumed;
  }, [store]);

  const cancelJob = useCallback((jobId: string): CancelJobResult => {
    const activeBefore = store.getSnapshot().activeJobId === jobId;
    const res = store.cancel(jobId);
    if (res.cancelled && activeBefore) {
      const rt = runtimeRef.current;
      if (rt && rt.jobId === jobId) rt.abort();
      pumpRef.current();
    }
    return res;
  }, [store]);

  const moveQueuedJob = useCallback((jobId: string, delta: -1 | 1): boolean => (
    store.moveQueuedJob(jobId, delta)
  ), [store]);

  const dismissJob = useCallback((jobId: string) => {
    store.dismiss(jobId);
    setToast((cur) => (cur?.jobId === jobId ? null : cur));
  }, [store]);

  const dismissBuildTerminal = useCallback((buildId: string) => {
    store.dismissBuildTerminal(buildId);
    setToast((cur) => (cur?.buildId === buildId ? null : cur));
  }, [store]);

  const cancelAllAndClear = useCallback(() => {
    const rt = runtimeRef.current;
    if (rt) rt.abort();
    runtimeRef.current = null;
    tokenRef.current += 1;
    poolRef.current?.dispose();
    poolRef.current = null;
    store.clearAll({ clearPersisted: true });
    clearPersistedOptimizeJobs(browserStorage());
    void clearPersistedOptimizeJobsIdb();
    setToast(null);
  }, [store]);

  useEffect(() => {
    const controller: OptimizeJobsController = { cancelAllAndClear };
    activeController = controller;
    return () => {
      if (activeController === controller) activeController = null;
    };
  }, [cancelAllAndClear]);

  useEffect(() => {
    if (!toast) return undefined;
    const t = setTimeout(() => setToast((cur) => (cur?.id === toast.id ? null : cur)), 8000);
    return () => clearTimeout(t);
  }, [toast]);

  useEffect(() => () => {
    tokenRef.current += 1;
    runtimeRef.current?.clearTimers();
    runtimeRef.current = null;
    poolRef.current?.dispose();
    poolRef.current = null;
  }, []);

  const value = useMemo<OptimizeJobsContextValue>(() => ({
    jobs: snapshot.jobs,
    activeJobId: snapshot.activeJobId,
    startJob,
    resumeJob,
    cancelJob,
    moveQueuedJob,
    dismissJob,
    dismissBuildTerminal,
    dismissToast,
    toast,
    workerLimit: workerLimitRef.current,
  }), [snapshot.jobs, snapshot.activeJobId, startJob, resumeJob, cancelJob, moveQueuedJob, dismissJob, dismissBuildTerminal, dismissToast, toast]);

  return (
    <OptimizeJobsContext.Provider value={value}>
      {children}
    </OptimizeJobsContext.Provider>
  );
}

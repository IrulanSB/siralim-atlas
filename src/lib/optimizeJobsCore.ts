import type { FusionPolicy, OptimizerProgress } from './sim/types';
import type { OptimizerRequestInput, OptimizerResultV2 } from './sim/optimizerTypes';
import type { OptimizerVariantId } from './sim/optimizer';
import { loadOptimizeResultState, saveOptimizeResultState } from './optimizeStore';

export type OptimizeJobStatus = 'queued' | 'running' | 'done' | 'error' | 'cancelled';

export interface OptimizeJobInput {
  buildId: string;
  buildName: string;
  requestKey: string;
  request: OptimizerRequestInput;
  fusionPolicy?: FusionPolicy;
  presetLabel: string;
  movesSummary: string;
  poolLabel: string;
}

export interface OptimizeJob extends OptimizeJobInput {
  id: string;
  status: OptimizeJobStatus;
  createdAt: number;
  startedAt?: number;
  finishedAt?: number;
  progress?: OptimizerProgress | null;
  result?: OptimizerResultV2;
  error?: string;
}

export interface OptimizeJobsSnapshot {
  jobs: OptimizeJob[];
  activeJobId: string | null;
}

export function jobDedupeKey(buildId: string, requestKey: string): string {
  return `${buildId}\u0000${requestKey}`;
}

export function queuedProgress(): OptimizerProgress {
  return {
    phase: 'Queued',
    pct: 0,
    detail: 'Waiting for the active optimizer job to finish.',
  };
}

export function startingProgress(): OptimizerProgress {
  return {
    phase: 'Starting worker',
    pct: 1,
    detail: 'Starting background optimizer workers (data loads once per worker).',
  };
}

const MAX_TERMINAL_HISTORY = 8;

function cloneJob(job: OptimizeJob): OptimizeJob {
  return { ...job };
}

/**
 * Pure in-memory job queue store (no React/DOM/Worker access).
 * One job runs at a time (FIFO), identical active/queued requests dedupe to the existing job,
 * and terminal history is capped/dismissable. The provider subscribes via useSyncExternalStore.
 */
export class OptimizeJobStore {
  private jobs: OptimizeJob[] = [];
  private listeners = new Set<() => void>();
  private snapshot: OptimizeJobsSnapshot = { jobs: [], activeJobId: null };
  private seq = 0;
  private now: () => number;
  private idPrefix: string;

  constructor(options?: { now?: () => number; idPrefix?: string }) {
    this.now = options?.now ?? (() => Date.now());
    this.idPrefix = options?.idPrefix ?? 'optjob-';
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  getSnapshot = (): OptimizeJobsSnapshot => this.snapshot;

  private publish(): void {
    const active = this.jobs.find((j) => j.status === 'running');
    this.snapshot = {
      jobs: this.jobs.map(cloneJob),
      activeJobId: active?.id ?? null,
    };
    for (const listener of this.listeners) listener();
  }

  private updateJob(id: string, patch: Partial<OptimizeJob>): OptimizeJob | null {
    const idx = this.jobs.findIndex((j) => j.id === id);
    if (idx < 0) return null;
    const next = { ...this.jobs[idx], ...patch };
    this.jobs = [...this.jobs.slice(0, idx), next, ...this.jobs.slice(idx + 1)];
    return next;
  }

  private pruneTerminal(): void {
    const terminal = this.jobs.filter((j) => j.status !== 'running' && j.status !== 'queued');
    if (terminal.length <= MAX_TERMINAL_HISTORY) return;
    const removeIds = new Set(terminal.slice(0, terminal.length - MAX_TERMINAL_HISTORY).map((j) => j.id));
    this.jobs = this.jobs.filter((j) => !removeIds.has(j.id));
  }

  private promoteNext(): void {
    if (this.jobs.some((j) => j.status === 'running')) return;
    const next = this.jobs.find((j) => j.status === 'queued');
    if (!next) return;
    this.updateJob(next.id, { status: 'running', startedAt: this.now(), progress: startingProgress() });
  }

  getJob(id: string): OptimizeJob | null {
    return this.snapshot.jobs.find((j) => j.id === id) ?? null;
  }

  /** Active (running) job, or a queued job promoted immediately when none is running. */
  start(input: OptimizeJobInput): { job: OptimizeJob; deduped: boolean } {
    const key = jobDedupeKey(input.buildId, input.requestKey);
    const existing = this.jobs.find((j) => (j.status === 'running' || j.status === 'queued')
      && jobDedupeKey(j.buildId, j.requestKey) === key);
    if (existing) return { job: cloneJob(existing), deduped: true };
    const hasRunning = this.jobs.some((j) => j.status === 'running');
    const job: OptimizeJob = {
      ...input,
      id: `${this.idPrefix}${++this.seq}`,
      status: hasRunning ? 'queued' : 'running',
      createdAt: this.now(),
      startedAt: hasRunning ? undefined : this.now(),
      progress: hasRunning ? queuedProgress() : startingProgress(),
    };
    this.jobs = [...this.jobs, job];
    this.publish();
    return { job: cloneJob(job), deduped: false };
  }

  setProgress(jobId: string, progress: OptimizerProgress): OptimizeJob | null {
    const cur = this.jobs.find((j) => j.id === jobId);
    if (!cur || cur.status !== 'running') return null;
    const prev = cur.progress;
    const nextPct = Math.max(prev?.pct ?? 0, Math.min(100, Math.round(progress.pct)));
    const next: OptimizerProgress = {
      phase: progress.phase,
      pct: nextPct,
      ...(progress.detail ? { detail: progress.detail } : {}),
    };
    const job = this.updateJob(jobId, { progress: next });
    if (job) this.publish();
    return job ? cloneJob(job) : null;
  }

  complete(jobId: string, result: OptimizerResultV2): OptimizeJob | null {
    const cur = this.jobs.find((j) => j.id === jobId);
    if (!cur || cur.status !== 'running') return null;
    const updated = this.updateJob(jobId, {
      status: 'done',
      finishedAt: this.now(),
      progress: { phase: 'Done', pct: 100, detail: 'Results merged and saved.' },
      result,
    });
    this.pruneTerminal();
    this.promoteNext();
    this.publish();
    return updated ? cloneJob(updated) : null;
  }

  fail(jobId: string, message: string): OptimizeJob | null {
    const cur = this.jobs.find((j) => j.id === jobId);
    if (!cur || cur.status !== 'running') return null;
    const updated = this.updateJob(jobId, {
      status: 'error',
      finishedAt: this.now(),
      progress: null,
      error: message || 'Optimizer failed.',
    });
    this.pruneTerminal();
    this.promoteNext();
    this.publish();
    return updated ? cloneJob(updated) : null;
  }

  cancel(jobId: string): { cancelled: boolean; wasActive: boolean; job: OptimizeJob | null } {
    const cur = this.jobs.find((j) => j.id === jobId);
    if (!cur || (cur.status !== 'running' && cur.status !== 'queued')) {
      return { cancelled: false, wasActive: false, job: cur ? cloneJob(cur) : null };
    }
    const wasActive = cur.status === 'running';
    const updated = this.updateJob(jobId, {
      status: 'cancelled',
      finishedAt: this.now(),
      progress: null,
      error: undefined,
    });
    if (wasActive) this.promoteNext();
    this.pruneTerminal();
    this.publish();
    return { cancelled: true, wasActive, job: updated ? cloneJob(updated) : null };
  }

  dismiss(jobId: string): boolean {
    const cur = this.jobs.find((j) => j.id === jobId);
    if (!cur || cur.status === 'running' || cur.status === 'queued') return false;
    this.jobs = this.jobs.filter((j) => j.id !== jobId);
    this.publish();
    return true;
  }

  /** Dismiss all terminal (done/error/cancelled) jobs for a build (used by "Clear saved results"). */
  dismissBuildTerminal(buildId: string): number {
    const before = this.jobs.length;
    this.jobs = this.jobs.filter((j) => j.buildId !== buildId || j.status === 'running' || j.status === 'queued');
    const removed = before - this.jobs.length;
    if (removed > 0) this.publish();
    return removed;
  }
}

/* -------------------------------------------------------------------------- */
/* Progress aggregation across parallel variant tasks                          */
/* -------------------------------------------------------------------------- */

export type VariantTaskStatus = 'pending' | 'running' | 'done' | 'error';

export interface VariantTaskProgress {
  variant: OptimizerVariantId | string;
  label?: string;
  weight?: number;
  status: VariantTaskStatus;
  progress?: OptimizerProgress | null;
}

/**
 * Weighted-average progress across parallel variant tasks (pending = 0, done = 100), capped at 99
 * until the job enters the merge phase. Phase/detail summarize the most-advanced running tasks.
 */
export function aggregateTaskProgress(tasks: readonly VariantTaskProgress[]): OptimizerProgress {
  if (tasks.length === 0) return { phase: 'Queued', pct: 0 };
  const totalWeight = tasks.reduce((sum, t) => sum + Math.max(0.0001, t.weight ?? 1), 0);
  let weighted = 0;
  for (const t of tasks) {
    const w = Math.max(0.0001, t.weight ?? 1);
    const pct = t.status === 'done' ? 100 : t.status === 'running' ? Math.max(0, Math.min(100, t.progress?.pct ?? 0)) : 0;
    weighted += pct * w;
  }
  const doneCount = tasks.filter((t) => t.status === 'done').length;
  if (doneCount === tasks.length) {
    return { phase: 'Merging variant results', pct: 99, detail: `All ${tasks.length} variant searches finished.` };
  }
  const raw = totalWeight > 0 ? weighted / totalWeight : 0;
  const pct = Math.max(1, Math.min(99, Math.round(raw)));
  const running = tasks.filter((t) => t.status === 'running');
  if (running.length === 0) {
    return {
      phase: tasks.some((t) => t.status === 'error') ? 'Handling variant error' : 'Starting workers',
      pct,
      detail: `${doneCount}/${tasks.length} variants done`,
    };
  }
  const sorted = [...running].sort((a, b) => (
    (b.progress?.pct ?? 0) - (a.progress?.pct ?? 0)
    || String(a.variant).localeCompare(String(b.variant))
  ));
  const lead = sorted[0];
  const phase = lead.progress?.phase || 'Searching';
  const parts = running.slice(0, 3).map((t) => {
    const name = t.label || String(t.variant);
    const p = t.progress;
    const activeCount = tasks.filter((x) => x.status === 'running').length;
    if (activeCount <= 1 && t.progress?.detail) return t.progress.detail;
    return `${name}: ${p?.phase || 'searching'}${p?.detail ? ` — ${p.detail}` : ''}`;
  });
  const detail = tasks.length > 1
    ? `${doneCount}/${tasks.length} variants done · ${parts.join(' · ')}`
    : (lead.progress?.detail ?? `${doneCount}/${tasks.length} variants done`);
  return { phase, pct, detail };
}

/* -------------------------------------------------------------------------- */
/* Result persistence                                                          */
/* -------------------------------------------------------------------------- */

/** Save a completed job as the persisted Optimize result snapshot for its build (pins preserved). */
export function persistJobResult(
  job: Pick<OptimizeJob, 'buildId' | 'request' | 'requestKey' | 'fusionPolicy' | 'presetLabel' | 'movesSummary' | 'poolLabel'>,
  result: OptimizerResultV2,
  storage?: Parameters<typeof saveOptimizeResultState>[2],
): boolean {
  const previous = loadOptimizeResultState(job.buildId, storage);
  return saveOptimizeResultState(job.buildId, {
    snapshot: {
      result,
      request: job.request,
      requestKey: job.requestKey,
      fusionPolicy: job.fusionPolicy ?? job.request.fusionPolicy ?? 'prefer',
      presetLabel: job.presetLabel,
      movesSummary: job.movesSummary,
      poolLabel: job.poolLabel,
      selectedSignature: result.best.signature,
    },
    pins: previous.pins,
  }, storage);
}

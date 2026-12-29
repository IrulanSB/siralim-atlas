import type { StorageLike } from './playbookStore';
import type { FusionPolicy, OptimizerProgress } from './sim/types';
import type { OptimizerRequestInput, OptimizerResultV2 } from './sim/optimizerTypes';
import type { OptimizerVariantId } from './sim/optimizer';
import { loadOptimizeResultState, saveOptimizeResultState } from './optimizeStore';
import { idbDelete, idbGet, idbSet } from './idbStore';
import { IDB_OPTIMIZE_JOBS_KEY } from './storageKeys';

export type OptimizeJobStatus = 'queued' | 'running' | 'paused' | 'done' | 'error' | 'cancelled';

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

/** Persisted job metadata (id, request, status/progress); full results live in optimizeStore. */
export const OPTIMIZE_JOBS_KEY = 'atlas.optimize.jobs.v1';
export const OPTIMIZE_JOBS_VERSION = 1;

function cloneJob(job: OptimizeJob): OptimizeJob {
  return { ...job };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function defaultStorage(): StorageLike | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) return window.localStorage;
  } catch {
    // storage blocked
  }
  return null;
}

function isJobStatus(value: unknown): value is OptimizeJobStatus {
  return value === 'queued' || value === 'running' || value === 'paused' || value === 'done'
    || value === 'error' || value === 'cancelled';
}

function normalizeProgress(raw: unknown): OptimizerProgress | null {
  if (!isRecord(raw)) return null;
  const phase = typeof raw.phase === 'string' && raw.phase.trim() ? raw.phase : 'Paused';
  const pctRaw = typeof raw.pct === 'number' && Number.isFinite(raw.pct) ? raw.pct : 0;
  const pct = Math.max(0, Math.min(100, Math.round(pctRaw)));
  const detail = typeof raw.detail === 'string' && raw.detail ? raw.detail : undefined;
  return detail ? { phase, pct, detail } : { phase, pct };
}

/**
 * Validate and normalize persisted jobs. A job that was running when the page unloaded is
 * restored as `paused` (with its last progress snapshot) and never auto-resumed.
 */
export function normalizePersistedJobs(raw: unknown, now: number = Date.now()): OptimizeJob[] {
  const list = Array.isArray(raw)
    ? raw
    : (isRecord(raw) && Array.isArray(raw.jobs) ? raw.jobs : null);
  if (!list) return [];
  const out: OptimizeJob[] = [];
  const seenIds = new Set<string>();
  for (const item of list) {
    if (!isRecord(item)) continue;
    const id = typeof item.id === 'string' ? item.id.trim() : '';
    const buildId = typeof item.buildId === 'string' ? item.buildId : '';
    const requestKey = typeof item.requestKey === 'string' ? item.requestKey : '';
    if (!id || seenIds.has(id) || !isRecord(item.request) || !requestKey) continue;
    if (!isJobStatus(item.status)) continue;
    seenIds.add(id);
    const status: OptimizeJobStatus = item.status === 'running' ? 'paused' : item.status;
    const createdAt = typeof item.createdAt === 'number' && Number.isFinite(item.createdAt) ? item.createdAt : now;
    const startedAt = typeof item.startedAt === 'number' && Number.isFinite(item.startedAt) ? item.startedAt : undefined;
    const finishedAt = typeof item.finishedAt === 'number' && Number.isFinite(item.finishedAt) ? item.finishedAt : undefined;
    let progress = normalizeProgress(item.progress);
    if (status === 'paused' && !progress) {
      progress = { phase: 'Paused', pct: 0, detail: 'Interrupted by reload — resume or cancel.' };
    }
    if (status === 'queued' && !progress) progress = queuedProgress();
    const job: OptimizeJob = {
      id,
      buildId,
      buildName: typeof item.buildName === 'string' && item.buildName ? item.buildName : 'Build',
      requestKey,
      request: item.request as unknown as OptimizerRequestInput,
      presetLabel: typeof item.presetLabel === 'string' ? item.presetLabel : 'Custom weights',
      movesSummary: typeof item.movesSummary === 'string' ? item.movesSummary : '',
      poolLabel: typeof item.poolLabel === 'string' ? item.poolLabel : '',
      status,
      createdAt,
      ...(startedAt != null ? { startedAt } : {}),
      ...(finishedAt != null ? { finishedAt } : {}),
      progress,
      ...(isRecord(item.result) ? { result: item.result as unknown as OptimizerResultV2 } : {}),
      ...(typeof item.error === 'string' && item.error ? { error: item.error } : {}),
      ...(item.fusionPolicy === 'prefer' || item.fusionPolicy === 'any' || item.fusionPolicy === 'require-all' || item.fusionPolicy === 'preserve-existing'
        ? { fusionPolicy: item.fusionPolicy }
        : {}),
    };
    out.push(job);
  }
  // Keep all active/queued jobs; cap terminal history to the newest MAX_TERMINAL_HISTORY records.
  const terminal = out.filter((j) => j.status === 'done' || j.status === 'error' || j.status === 'cancelled');
  if (terminal.length > MAX_TERMINAL_HISTORY) {
    const drop = new Set(terminal.slice(0, terminal.length - MAX_TERMINAL_HISTORY).map((j) => j.id));
    return out.filter((j) => !drop.has(j.id));
  }
  return out;
}

export function loadPersistedOptimizeJobs(
  storage: StorageLike | null = defaultStorage(),
  options?: { key?: string; now?: number },
): OptimizeJob[] {
  if (!storage) return [];
  const key = options?.key ?? OPTIMIZE_JOBS_KEY;
  try {
    const raw = storage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return normalizePersistedJobs(parsed, options?.now);
  } catch {
    return [];
  }
}

function serializeJobs(jobs: readonly OptimizeJob[], includeResults: boolean): string {
  const payload = {
    version: OPTIMIZE_JOBS_VERSION,
    savedAt: Date.now(),
    jobs: jobs.map((job) => {
      if (includeResults) return job;
      const { result: _result, ...slim } = job;
      return slim;
    }),
  };
  return JSON.stringify(payload);
}

/**
 * Persist job records. When `includeResults` is true and the payload exceeds storage quota,
 * retries without result bodies so status/queue metadata still survives a reload.
 */
export function savePersistedOptimizeJobs(
  jobs: readonly OptimizeJob[],
  storage: StorageLike | null = defaultStorage(),
  options?: { key?: string; includeResults?: boolean },
): boolean {
  if (!storage) return false;
  const key = options?.key ?? OPTIMIZE_JOBS_KEY;
  const includeResults = options?.includeResults !== false;
  try {
    storage.setItem(key, serializeJobs(jobs, includeResults));
    return true;
  } catch {
    if (!includeResults) return false;
  }
  try {
    storage.setItem(key, serializeJobs(jobs, false));
    return true;
  } catch {
    return false;
  }
}

export function clearPersistedOptimizeJobs(
  storage: StorageLike | null = defaultStorage(),
  key: string = OPTIMIZE_JOBS_KEY,
): void {
  if (!storage) return;
  try { storage.removeItem(key); } catch { /* ignore */ }
}

/** Load optimizer job metadata from the IndexedDB cache (results are session-only). */
export async function loadPersistedOptimizeJobsIdb(
  options?: { key?: string; now?: number },
): Promise<OptimizeJob[]> {
  const key = options?.key ?? IDB_OPTIMIZE_JOBS_KEY;
  try {
    const raw = await idbGet(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return normalizePersistedJobs(parsed, options?.now);
  } catch {
    return [];
  }
}

/** Persist optimizer job metadata (slim, no result payloads) to IndexedDB. */
export async function savePersistedOptimizeJobsIdb(
  jobs: readonly OptimizeJob[],
  options?: { key?: string },
): Promise<boolean> {
  try {
    await idbSet(options?.key ?? IDB_OPTIMIZE_JOBS_KEY, serializeJobs(jobs, false));
    return true;
  } catch {
    return false;
  }
}

export async function clearPersistedOptimizeJobsIdb(key: string = IDB_OPTIMIZE_JOBS_KEY): Promise<void> {
  try { await idbDelete(key); } catch { /* ignore */ }
}

export interface OptimizeJobStoreOptions {
  now?: () => number;
  idPrefix?: string;
  /** Optional localStorage-like persistence for queue/running/finished jobs. */
  storage?: StorageLike | null;
  storageKey?: string;
  /** Restore persisted jobs on construction (interrupted running jobs become paused). */
  restore?: boolean;
}

const PAUSED_DETAIL = 'Interrupted by reload — resume or cancel.';

/**
 * Pure in-memory job queue store (no React/DOM/Worker access).
 * One job runs at a time (FIFO), identical active/queued requests dedupe to the existing job,
 * and terminal history is capped/dismissable. Running jobs restored from storage are paused.
 */
export class OptimizeJobStore {
  private jobs: OptimizeJob[] = [];
  private listeners = new Set<() => void>();
  private snapshot: OptimizeJobsSnapshot = { jobs: [], activeJobId: null };
  private seq = 0;
  private now: () => number;
  private idPrefix: string;
  private storage: StorageLike | null;
  private storageKey: string;

  constructor(options?: OptimizeJobStoreOptions) {
    this.now = options?.now ?? (() => Date.now());
    this.idPrefix = options?.idPrefix ?? 'optjob-';
    this.storage = options?.storage ?? null;
    this.storageKey = options?.storageKey ?? OPTIMIZE_JOBS_KEY;
    if (options?.restore && this.storage) this.restoreFromStorage();
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  getSnapshot = (): OptimizeJobsSnapshot => this.snapshot;

  private persist(): void {
    if (!this.storage) return;
    // Job persistence is metadata-only: full optimizer results are session-only since v4.6 (see optimizeStore).
    savePersistedOptimizeJobs(this.jobs, this.storage, { key: this.storageKey, includeResults: false });
  }

  private publish(persist = true): void {
    const active = this.jobs.find((j) => j.status === 'running') ?? this.jobs.find((j) => j.status === 'paused');
    this.snapshot = {
      jobs: this.jobs.map(cloneJob),
      activeJobId: active?.id ?? null,
    };
    if (persist) this.persist();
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
    const terminal = this.jobs.filter((j) => j.status !== 'running' && j.status !== 'queued' && j.status !== 'paused');
    if (terminal.length <= MAX_TERMINAL_HISTORY) return;
    const removeIds = new Set(terminal.slice(0, terminal.length - MAX_TERMINAL_HISTORY).map((j) => j.id));
    this.jobs = this.jobs.filter((j) => !removeIds.has(j.id));
  }

  private hasActive(): boolean {
    return this.jobs.some((j) => j.status === 'running' || j.status === 'paused');
  }

  private promoteNext(): void {
    if (this.hasActive()) return;
    const next = this.jobs.find((j) => j.status === 'queued');
    if (!next) return;
    this.updateJob(next.id, { status: 'running', startedAt: this.now(), progress: startingProgress() });
  }

  /** Restore persisted jobs from storage (never launches workers automatically). */
  restoreFromStorage(): number {
    if (!this.storage) return 0;
    const restored = loadPersistedOptimizeJobs(this.storage, { key: this.storageKey, now: this.now() });
    if (restored.length === 0) return 0;
    this.hydrate(restored);
    return restored.length;
  }

  /** Replace jobs with normalized records; any `running` job is converted to `paused`. */
  hydrate(jobs: readonly OptimizeJob[]): void {
    const normalized = normalizePersistedJobs(jobs, this.now());
    this.jobs = normalized.map(cloneJob);
    let maxSeq = 0;
    for (const job of this.jobs) {
      if (job.id.startsWith(this.idPrefix)) {
        const n = Number(job.id.slice(this.idPrefix.length));
        if (Number.isFinite(n) && n > maxSeq) maxSeq = n;
      }
    }
    this.seq = Math.max(this.seq, maxSeq);
    this.publish(false);
  }

  /** Remove every job (active/queued/terminal) without re-persisting them; clears stored queue. */
  clearAll(options?: { clearPersisted?: boolean }): number {
    const removed = this.jobs.length;
    this.jobs = [];
    this.publish(false);
    if (options?.clearPersisted !== false) clearPersistedOptimizeJobs(this.storage, this.storageKey);
    return removed;
  }

  getJob(id: string): OptimizeJob | null {
    return this.snapshot.jobs.find((j) => j.id === id) ?? null;
  }

  /** Active (running/paused) job, or a queued job promoted immediately when none is active. */
  start(input: OptimizeJobInput): { job: OptimizeJob; deduped: boolean } {
    const key = jobDedupeKey(input.buildId, input.requestKey);
    const existing = this.jobs.find((j) => (j.status === 'running' || j.status === 'queued' || j.status === 'paused')
      && jobDedupeKey(j.buildId, j.requestKey) === key);
    if (existing) return { job: cloneJob(existing), deduped: true };
    const active = this.hasActive();
    const job: OptimizeJob = {
      ...input,
      id: `${this.idPrefix}${++this.seq}`,
      status: active ? 'queued' : 'running',
      createdAt: this.now(),
      startedAt: active ? undefined : this.now(),
      progress: active ? queuedProgress() : startingProgress(),
    };
    this.jobs = [...this.jobs, job];
    this.publish();
    return { job: cloneJob(job), deduped: false };
  }

  /** Resume a paused (reload-interrupted) job as the active running job. */
  resume(jobId: string): OptimizeJob | null {
    const cur = this.jobs.find((j) => j.id === jobId);
    if (!cur || cur.status !== 'paused') return null;
    if (this.jobs.some((j) => j.status === 'running')) return null;
    const updated = this.updateJob(jobId, {
      status: 'running',
      startedAt: this.now(),
      finishedAt: undefined,
      error: undefined,
      progress: startingProgress(),
    });
    this.publish();
    return updated ? cloneJob(updated) : null;
  }

  /** Reorder a queued job up/down within the waiting queue (active job stays first). */
  moveQueuedJob(jobId: string, delta: -1 | 1): boolean {
    const queuedIndexes = this.jobs
      .map((job, index) => (job.status === 'queued' ? index : -1))
      .filter((index) => index >= 0);
    const pos = queuedIndexes.findIndex((index) => this.jobs[index].id === jobId);
    if (pos < 0) return false;
    const target = pos + delta;
    if (target < 0 || target >= queuedIndexes.length) return false;
    const next = [...this.jobs];
    const a = queuedIndexes[pos];
    const b = queuedIndexes[target];
    [next[a], next[b]] = [next[b], next[a]];
    this.jobs = next;
    this.publish();
    return true;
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
      progress: { phase: 'Done', pct: 100, detail: 'Results ready for this session.' },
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
    if (!cur || (cur.status !== 'running' && cur.status !== 'queued' && cur.status !== 'paused')) {
      return { cancelled: false, wasActive: false, job: cur ? cloneJob(cur) : null };
    }
    const wasActive = cur.status === 'running' || cur.status === 'paused';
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
    if (!cur || cur.status === 'running' || cur.status === 'queued' || cur.status === 'paused') return false;
    this.jobs = this.jobs.filter((j) => j.id !== jobId);
    this.publish();
    return true;
  }

  /** Dismiss all terminal (done/error/cancelled) jobs for a build (used by "Clear saved results"). */
  dismissBuildTerminal(buildId: string): number {
    const before = this.jobs.length;
    this.jobs = this.jobs.filter((j) => j.buildId !== buildId
      || j.status === 'running' || j.status === 'queued' || j.status === 'paused');
    const removed = before - this.jobs.length;
    if (removed > 0) this.publish();
    return removed;
  }
}

export const PAUSED_JOB_DETAIL = PAUSED_DETAIL;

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

/** Save a completed job as the session-only Optimize result snapshot for its build (pins preserved). */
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

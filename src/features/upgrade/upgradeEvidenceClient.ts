/**
 * Client for Upgrade Simulated evidence + bounded next-best scoring.
 *
 * Prefers a dedicated Web Worker (keeps data/index + evidence cache warm) and transparently
 * falls back to the cooperative main-thread runner (yields between chunks) when workers are
 * unavailable or fail. Every request is cancellable and cancellations never resolve with a
 * stale result for the caller's token-checked state.
 */
import type { AppData, DataIndexes } from '../../lib/types';
import {
  emptyUpgradeEvidenceResponse,
  runUpgradeEvidenceRequest,
  type UpgradeEvidenceProgress,
  type UpgradeEvidenceRequest,
  type UpgradeEvidenceResponse,
} from './upgradeEvidenceRunner';

export interface UpgradeEvidenceRequestHandle {
  promise: Promise<UpgradeEvidenceResponse | null>;
  cancel: () => void;
}

export interface RequestUpgradeEvidenceOptions {
  data: AppData;
  index: DataIndexes;
  onProgress?: (progress: UpgradeEvidenceProgress) => void;
}

interface WorkerDoneMessage {
  type: 'done';
  requestId: string;
  result: UpgradeEvidenceResponse;
}

interface WorkerProgressMessage {
  type: 'progress';
  requestId: string;
  progress: UpgradeEvidenceProgress;
}

interface WorkerErrorMessage {
  type: 'error';
  requestId: string;
  message?: string;
}

type WorkerOutgoing = WorkerDoneMessage | WorkerProgressMessage | WorkerErrorMessage;

interface PendingRequest {
  requestId: string;
  request: UpgradeEvidenceRequest;
  opts: RequestUpgradeEvidenceOptions;
  cancelled: boolean;
  settled: boolean;
  sentToWorker: boolean;
  fallbackStarted: boolean;
  resolve: (value: UpgradeEvidenceResponse | null) => void;
  cancelFallback: (() => void) | null;
}

const pending = new Map<string, PendingRequest>();
let worker: Worker | null = null;
let workerUnavailable = false;
let requestSeq = 0;

function workerBaseUrl(): string {
  try {
    if (typeof window !== 'undefined') {
      return new URL(import.meta.env.BASE_URL || '/', window.location.href).href;
    }
  } catch {
    // Fall through to root.
  }
  return '/';
}

function finishPending(p: PendingRequest, value: UpgradeEvidenceResponse | null): void {
  if (p.settled) return;
  p.settled = true;
  pending.delete(p.requestId);
  p.resolve(p.cancelled ? null : value);
}

function startFallbackFor(p: PendingRequest): void {
  if (p.fallbackStarted || p.cancelled || p.settled) return;
  p.fallbackStarted = true;
  p.sentToWorker = false;
  let fallbackCancelled = false;
  p.cancelFallback = () => { fallbackCancelled = true; };
  void runUpgradeEvidenceRequest(p.request, p.opts.data, p.opts.index, {
    isCancelled: () => p.cancelled || fallbackCancelled,
    onProgress: (progress) => {
      if (p.cancelled || p.settled || fallbackCancelled) return;
      p.opts.onProgress?.(progress);
    },
  }).then((result) => {
    if (p.cancelled || p.settled || fallbackCancelled) return;
    finishPending(p, result ?? emptyUpgradeEvidenceResponse(p.request));
  }, () => {
    if (p.cancelled || p.settled || fallbackCancelled) return;
    finishPending(p, emptyUpgradeEvidenceResponse(p.request));
  });
}

function cancelRequest(p: PendingRequest): void {
  if (p.settled) return;
  p.cancelled = true;
  p.settled = true;
  pending.delete(p.requestId);
  if (p.sentToWorker && worker) {
    try { worker.postMessage({ type: 'cancel', requestId: p.requestId }); } catch { /* ignore */ }
  }
  p.cancelFallback?.();
  p.resolve(null);
}

function handleWorkerMessage(w: Worker, msg: WorkerOutgoing): void {
  if (!msg || typeof msg !== 'object') return;
  const p = pending.get(msg.requestId);
  if (!p || p.cancelled || p.settled || !p.sentToWorker) return;
  if (msg.type === 'progress') {
    p.opts.onProgress?.(msg.progress);
    return;
  }
  if (msg.type === 'done') {
    pending.delete(p.requestId);
    p.settled = true;
    p.resolve(msg.result);
    return;
  }
  if (msg.type === 'error') {
    // Re-run this request cooperatively on the main thread.
    p.sentToWorker = false;
    startFallbackFor(p);
    void w;
  }
}

function handleWorkerGlobalFailure(w: Worker): void {
  if (worker === w) worker = null;
  workerUnavailable = true;
  try { w.terminate(); } catch { /* ignore */ }
  const affected = [...pending.values()].filter((p) => p.sentToWorker && !p.cancelled && !p.settled);
  for (const p of affected) {
    p.sentToWorker = false;
    startFallbackFor(p);
  }
}

function ensureWorker(): Worker | null {
  if (workerUnavailable || typeof Worker === 'undefined') return null;
  if (worker) return worker;
  try {
    const w = new Worker(new URL('./upgradeEvidenceWorker.ts', import.meta.url), { type: 'module' });
    w.onmessage = (ev: MessageEvent<WorkerOutgoing>) => handleWorkerMessage(w, ev.data);
    w.onerror = () => handleWorkerGlobalFailure(w);
    w.onmessageerror = () => handleWorkerGlobalFailure(w);
    worker = w;
    return w;
  } catch {
    workerUnavailable = true;
    return null;
  }
}

/** Request one Upgrade evidence/next-best computation; cancel to drop it without stale state. */
export function requestUpgradeEvidence(
  request: UpgradeEvidenceRequest,
  opts: RequestUpgradeEvidenceOptions,
): UpgradeEvidenceRequestHandle {
  const requestId = `upgrade-ev-${++requestSeq}`;
  let resolveFn!: (value: UpgradeEvidenceResponse | null) => void;
  const promise = new Promise<UpgradeEvidenceResponse | null>((resolve) => {
    resolveFn = resolve;
  });
  const p: PendingRequest = {
    requestId,
    request,
    opts,
    cancelled: false,
    settled: false,
    sentToWorker: false,
    fallbackStarted: false,
    resolve: resolveFn,
    cancelFallback: null,
  };
  pending.set(requestId, p);
  const w = ensureWorker();
  if (!w) {
    startFallbackFor(p);
  } else {
    p.sentToWorker = true;
    try {
      w.postMessage({ type: 'run', requestId, request, baseUrl: workerBaseUrl() });
    } catch {
      p.sentToWorker = false;
      startFallbackFor(p);
    }
  }
  return {
    promise,
    cancel: () => cancelRequest(p),
  };
}

/** Test/diagnostics helper: number of in-flight evidence requests. */
export function pendingUpgradeEvidenceRequests(): number {
  return pending.size;
}

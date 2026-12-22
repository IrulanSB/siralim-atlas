import { buildIndexes, loadAppData } from './dataCore';
import { runOptimization, type OptimizerVariantId } from './optimizer';
import type { AppData, DataIndexes } from '../types';
import type { OptimizerRequest } from './types';
import type { OptimizerRequestExtras, OptimizerResultV2 } from './optimizerTypes';
import type { OptimizerProgress } from './types';

type WorkerRequest = OptimizerRequest & OptimizerRequestExtras;

interface WorkerRunMessage {
  type: 'run';
  jobId?: string;
  taskId?: string;
  request: WorkerRequest;
  variant?: OptimizerVariantId;
  baseUrl?: string;
}

interface WorkerCancelMessage {
  type: 'cancel';
  jobId?: string;
  taskId?: string;
}

type WorkerIncoming = WorkerRunMessage | WorkerCancelMessage;

interface WorkerScope {
  onmessage: ((ev: MessageEvent<WorkerIncoming>) => void) | null;
  postMessage: (msg: unknown) => void;
}

const ctx = globalThis as unknown as WorkerScope;
let cached: { data: AppData; index: DataIndexes } | null = null;

async function handleRun(msg: WorkerRunMessage): Promise<void> {
  const jobId = msg.jobId ?? 'job';
  const taskId = msg.taskId ?? 'task';
  try {
    if (!cached) {
      const data = await loadAppData(msg.baseUrl);
      cached = { data, index: buildIndexes(data) };
    }
    // The request object (including customPoolIds and optional stageId/gearCaps/stageCaps) is
    // structured-cloned by postMessage and passed through intact.
    const result: OptimizerResultV2 = runOptimization(
      msg.request,
      cached.data,
      cached.index,
      (progress: OptimizerProgress) => {
        ctx.postMessage({ type: 'progress', jobId, taskId, variant: msg.variant, progress });
      },
      { variant: msg.variant },
    );
    ctx.postMessage({ type: 'done', jobId, taskId, variant: msg.variant, result });
  } catch (err) {
    ctx.postMessage({
      type: 'error',
      jobId,
      taskId,
      variant: msg.variant,
      message: err instanceof Error ? err.message : String(err),
    });
  }
}

// Serialize messages through a promise chain so a busy worker never overlaps data loading / runs.
// (Optimizer runs are synchronous; cancellation is performed by terminating the worker.)
let chain: Promise<void> = Promise.resolve();

ctx.onmessage = (ev) => {
  const msg = ev.data;
  if (!msg || typeof msg !== 'object') return;
  if (msg.type === 'cancel') return; // cancellation is handled by terminating this worker from the main thread
  if (msg.type !== 'run') return;
  const run = msg;
  chain = chain.then(() => handleRun(run)).catch(() => undefined);
};

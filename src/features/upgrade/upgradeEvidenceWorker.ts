/**
 * Web Worker for Upgrade Simulated evidence + bounded next-best scoring.
 *
 * Loads the same app data shards as the optimizer worker and keeps the simulator data/index plus
 * the bounded evidence cache warm between requests. Requests yield between chunks so cancel
 * messages are honored without blocking the page.
 */
import { buildIndexes, loadAppData } from '../../lib/sim/dataCore';
import type { AppData, DataIndexes } from '../../lib/types';
import {
  runUpgradeEvidenceRequest,
  type UpgradeEvidenceProgress,
  type UpgradeEvidenceRequest,
} from './upgradeEvidenceRunner';

interface WorkerRunMessage {
  type: 'run';
  requestId: string;
  request: UpgradeEvidenceRequest;
  baseUrl?: string;
}

interface WorkerCancelMessage {
  type: 'cancel';
  requestId: string;
}

type WorkerIncoming = WorkerRunMessage | WorkerCancelMessage;

interface WorkerScope {
  onmessage: ((ev: MessageEvent<WorkerIncoming>) => void) | null;
  postMessage: (msg: unknown) => void;
}

const ctx = globalThis as unknown as WorkerScope;
let cached: { data: AppData; index: DataIndexes; baseUrl: string } | null = null;
let loading: Promise<{ data: AppData; index: DataIndexes }> | null = null;
let loadingBaseUrl = '';
const cancelled = new Set<string>();

function ensureData(baseUrl: string | undefined): Promise<{ data: AppData; index: DataIndexes }> {
  const key = baseUrl ?? '';
  if (cached && cached.baseUrl === key) return Promise.resolve({ data: cached.data, index: cached.index });
  if (loading && loadingBaseUrl === key) return loading;
  loadingBaseUrl = key;
  loading = loadAppData(baseUrl || undefined).then((data) => {
    const index = buildIndexes(data);
    cached = { data, index, baseUrl: key };
    loading = null;
    return { data, index };
  }).catch((err) => {
    loading = null;
    throw err;
  });
  return loading;
}

async function handleRun(msg: WorkerRunMessage): Promise<void> {
  const { requestId, request } = msg;
  try {
    const { data, index } = await ensureData(msg.baseUrl);
    if (cancelled.has(requestId)) return;
    const result = await runUpgradeEvidenceRequest(request, data, index, {
      isCancelled: () => cancelled.has(requestId),
      onProgress: (progress: UpgradeEvidenceProgress) => {
        if (cancelled.has(requestId)) return;
        ctx.postMessage({ type: 'progress', requestId, progress });
      },
    });
    if (!result || cancelled.has(requestId)) return;
    ctx.postMessage({ type: 'done', requestId, result });
  } catch (err) {
    if (cancelled.has(requestId)) return;
    ctx.postMessage({
      type: 'error',
      requestId,
      message: err instanceof Error ? err.message : String(err),
    });
  } finally {
    cancelled.delete(requestId);
  }
}

ctx.onmessage = (ev) => {
  const msg = ev.data;
  if (!msg || typeof msg !== 'object') return;
  if (msg.type === 'cancel') {
    cancelled.add(msg.requestId);
    return;
  }
  if (msg.type !== 'run') return;
  void handleRun(msg);
};

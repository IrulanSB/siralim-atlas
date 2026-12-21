import { buildIndexes, loadAppData } from './dataCore';
import { runOptimization } from './optimizer';
import type { AppData, DataIndexes } from '../types';
import type { OptimizerRequest } from './types';
import type { OptimizerRequestExtras } from './optimizerTypes';

type WorkerRequest = OptimizerRequest & OptimizerRequestExtras;

interface WorkerScope {
  onmessage: ((ev: MessageEvent<{ type: 'run'; request: WorkerRequest; baseUrl?: string }>) => void) | null;
  postMessage: (msg: unknown) => void;
}

const ctx = globalThis as unknown as WorkerScope;
let cached: { data: AppData; index: DataIndexes } | null = null;

ctx.onmessage = (ev) => {
  const msg = ev.data;
  if (!msg || msg.type !== 'run') return;
  void (async () => {
    try {
      if (!cached) {
        const data = await loadAppData(msg.baseUrl);
        cached = { data, index: buildIndexes(data) };
      }
      // The request object (including customPoolIds and optional stageId/gearCaps/stageCaps) is
      // structured-cloned by postMessage and passed through intact.
      const result = runOptimization(msg.request, cached.data, cached.index, (progress) => {
        ctx.postMessage({ type: 'progress', progress });
      });
      ctx.postMessage({ type: 'done', result });
    } catch (err) {
      ctx.postMessage({ type: 'error', message: err instanceof Error ? err.message : String(err) });
    }
  })();
};

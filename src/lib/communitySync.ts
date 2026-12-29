/**
 * Keeps local submission receipts in sync with the backend review queue.
 * Statuses/notes are read from GET /v1/atlas/submissions/:id and persisted in the receipts
 * store; receipts with no backend counterpart are left untouched.
 */
import {
  fetchAtlasSubmission,
  getIruApiBaseUrl,
  type AtlasSubmissionDetail,
  type CacheStorage,
} from './iruApi';
import type { IdbKvBackend } from './idbStore';
import {
  loadReceipts,
  mergeReceiptWithSubmission,
  saveReceipts,
  type SubmissionReceipt,
} from './submissions';

export interface ReceiptSyncOptions {
  apiBaseUrl?: string | null;
  fetchImpl?: typeof fetch;
  storage?: CacheStorage | null;
  /** IndexedDB cache backend override (tests); default uses the app IDB cache. */
  cache?: IdbKvBackend | null;
  /** Max receipts refreshed per call (default 12). */
  limit?: number;
  /** Bypass the local 1h detail cache for non-approved receipts (default true). */
  refresh?: boolean;
}

export interface ReceiptSyncResult {
  receipts: SubmissionReceipt[];
  changed: boolean;
  checked: number;
  disabled?: boolean;
}

function receiptChanged(before: SubmissionReceipt, after: SubmissionReceipt): boolean {
  return before.status !== after.status
    || before.reviewerNote !== after.reviewerNote
    || before.slug !== after.slug
    || before.revision !== after.revision
    || before.updatedAt !== after.updatedAt
    || before.title !== after.title
    || (!before.snapshot && !!after.snapshot);
}

/**
 * Refreshes receipt status / reviewer note / slug from the backend. Never throws.
 * When the backend is disabled or unreachable the receipts are returned unchanged.
 */
export async function syncReceiptsWithBackend(
  inputReceipts?: readonly SubmissionReceipt[] | null,
  options: ReceiptSyncOptions = {},
): Promise<ReceiptSyncResult> {
  const receipts = inputReceipts ? [...inputReceipts] : loadReceipts(options.storage ?? undefined);
  if (receipts.length === 0) return { receipts, changed: false, checked: 0 };
  let base = '';
  try {
    base = options.apiBaseUrl !== undefined
      ? (options.apiBaseUrl ?? '')
      : await getIruApiBaseUrl({ fetchImpl: options.fetchImpl });
  } catch {
    base = '';
  }
  if (!base) return { receipts, changed: false, checked: 0, disabled: true };
  const limit = Math.max(1, Math.min(receipts.length, options.limit ?? 12));
  const targets = receipts.slice(0, limit);
  let changed = false;
  let checked = 0;
  const updates = new Map<string, SubmissionReceipt>();
  await Promise.all(targets.map(async (receipt) => {
    const id = receipt.id;
    if (!id) return;
    checked += 1;
    try {
      const result = await fetchAtlasSubmission(id, {
        apiBaseUrl: base,
        refresh: options.refresh ?? receipt.status !== 'approved',
        fetchImpl: options.fetchImpl,
        storage: options.storage,
        cache: options.cache,
        timeoutMs: 4000,
      });
      if (!result.ok) return;
      const merged = mergeReceiptWithSubmission(receipt, result.data as AtlasSubmissionDetail);
      if (receiptChanged(receipt, merged)) {
        updates.set(id, merged);
        changed = true;
      }
    } catch {
      // Ignore individual sync failures; keep the local receipt.
    }
  }));
  if (!changed) return { receipts, changed: false, checked };
  const next = receipts.map((receipt) => updates.get(receipt.id) ?? receipt);
  if (!inputReceipts) saveReceipts(next, options.storage ?? undefined);
  return { receipts: next, changed: true, checked };
}

/** Applies status/reviewerNote from a backend submission payload to one receipt (pure). */
export function applySubmissionToReceipt(
  receipt: SubmissionReceipt,
  submission: AtlasSubmissionDetail,
): SubmissionReceipt {
  return mergeReceiptWithSubmission(receipt, submission);
}

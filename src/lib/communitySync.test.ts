import { describe, expect, it } from 'vitest';
import { syncReceiptsWithBackend, applySubmissionToReceipt } from './communitySync';
import type { CacheStorage } from './iruApi';
import type { SubmissionReceipt } from './submissions';

function makeStorage(): CacheStorage & { entries: Map<string, string> } {
  const entries = new Map<string, string>();
  return {
    entries,
    getItem: (key) => entries.get(key) ?? null,
    setItem: (key, value) => { entries.set(key, value); },
    removeItem: (key) => { entries.delete(key); },
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return { ok: status >= 200 && status < 300, status, json: async () => body } as unknown as Response;
}

describe('syncReceiptsWithBackend', () => {
  const baseReceipt: SubmissionReceipt = {
    id: 'sub_sync01',
    title: 'Sync Build',
    slugHint: 'sync-build',
    createdAt: '2026-12-20T00:00:00.000Z',
    status: 'in-review',
    buildId: 'build_sync',
  };

  it('updates receipt status, reviewer note, slug and revision from the backend detail', async () => {
    const calls: string[] = [];
    const fetchImpl = ((input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      calls.push(url);
      return Promise.resolve(jsonResponse({
        ok: true,
        submission: {
          id: 'sub_sync01',
          status: 'needs_changes',
          slug: 'sync-build',
          meta: { title: 'Sync Build', credit: 'Author', era: 'story', summary: 'S', strategy: 'G' },
          reviewerNote: 'Please add relic tiers.',
          revision: 2,
          updatedAt: '2026-12-22T12:00:00.000Z',
        },
      }));
    }) as typeof fetch;
    const result = await syncReceiptsWithBackend([baseReceipt], {
      apiBaseUrl: 'https://mock-api.test',
      fetchImpl,
      storage: makeStorage(),
    });
    expect(result.disabled).toBeUndefined();
    expect(result.changed).toBe(true);
    expect(result.checked).toBe(1);
    expect(calls[0]).toBe('https://mock-api.test/v1/atlas/submissions/sub_sync01');
    const updated = result.receipts[0];
    expect(updated.status).toBe('needs-changes');
    expect(updated.reviewerNote).toBe('Please add relic tiers.');
    expect(updated.slug).toBe('sync-build');
    expect(updated.revision).toBe(2);
    expect(updated.updatedAt).toBe('2026-12-22T12:00:00.000Z');
  });

  it('returns receipts unchanged when disabled, unreachable, or not found', async () => {
    const disabled = await syncReceiptsWithBackend([baseReceipt], { apiBaseUrl: '', fetchImpl: (() => { throw new Error('should not fetch'); }) as unknown as typeof fetch });
    expect(disabled).toMatchObject({ changed: false, disabled: true });
    expect(disabled.receipts[0]).toEqual(baseReceipt);

    const notFound = ((() => Promise.resolve(jsonResponse({ ok: false, error: 'submission_not_found' }, 404))) as unknown as typeof fetch);
    const res404 = await syncReceiptsWithBackend([baseReceipt], { apiBaseUrl: 'https://mock-api.test', fetchImpl: notFound, storage: makeStorage() });
    expect(res404.changed).toBe(false);
    expect(res404.receipts[0].status).toBe('in-review');

    const failing = (() => Promise.reject(new Error('offline'))) as unknown as typeof fetch;
    const resNet = await syncReceiptsWithBackend([baseReceipt], { apiBaseUrl: 'https://mock-api.test', fetchImpl: failing, storage: makeStorage() });
    expect(resNet.changed).toBe(false);
    expect(resNet.receipts[0]).toEqual(baseReceipt);

    const empty = await syncReceiptsWithBackend([], { apiBaseUrl: 'https://mock-api.test' });
    expect(empty).toMatchObject({ changed: false, checked: 0 });
  });

  it('persists synced receipts when reading from local storage', async () => {
    const storage = makeStorage();
    storage.setItem('siralim-atlas.submissions.v1', JSON.stringify([baseReceipt]));
    const fetchImpl = (() => Promise.resolve(jsonResponse({
      ok: true,
      submission: { id: 'sub_sync01', status: 'approved', slug: 'sync-build', meta: { title: 'Sync Build', credit: 'Author', era: 'story', summary: 'S', strategy: 'G' }, reviewerNote: 'Approved.' },
    }))) as unknown as typeof fetch;
    const result = await syncReceiptsWithBackend(undefined, { apiBaseUrl: 'https://mock-api.test', fetchImpl, storage });
    expect(result.changed).toBe(true);
    expect(result.receipts[0].status).toBe('approved');
    const stored = JSON.parse(storage.entries.get('siralim-atlas.submissions.v1') ?? '[]');
    expect(stored[0].status).toBe('approved');
    expect(stored[0].reviewerNote).toBe('Approved.');
  });

  it('applies a backend submission to a receipt without mutating the input', () => {
    const next = applySubmissionToReceipt(baseReceipt, {
      id: 'sub_sync01', status: 'approved', slug: 'sync-build',
      meta: { title: 'Sync Build', credit: 'Author', era: 'story', summary: 'S', strategy: 'G' },
      reviewerNote: 'Looks good.',
    });
    expect(next.status).toBe('approved');
    expect(next.slug).toBe('sync-build');
    expect(baseReceipt.status).toBe('in-review');
  });
});

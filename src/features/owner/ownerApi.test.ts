import { describe, expect, it, vi } from 'vitest';
import {
  OWNER_REMEMBER_DEFAULT, OWNER_TOKEN_LOCAL_KEY, OWNER_TOKEN_SESSION_KEY,
  buildOwnerApprovePatch, buildOwnerReviewNotePatch, buildOwnerRevisionPatch, clearStoredOwnerToken, deleteOwnerSubmission,
  fetchOwnerQueue, fetchOwnerRevision, fetchOwnerRevisionQueue, fetchOwnerStats, isOpenOwnerRevisionStatus, isValidOwnerSubmissionId,
  mergeOwnerSubmission, nextOwnerRevisionSelection, normalizeOwnerToken, ownerApiRequest, ownerRevisionOpenCount,
  ownerRevisionOwnerLabel, ownerStatusLabel, ownerTabCount, patchOwnerRevision, patchOwnerSubmission, readStoredOwnerToken,
  storeOwnerToken, suggestOwnerSlug, validateOwnerNote, validateOwnerSlug, validateOwnerTitle,
  type StorageLike,
} from './ownerApi';

function makeStorage(): StorageLike & { entries: Map<string, string> } {
  const entries = new Map<string, string>();
  return {
    entries,
    getItem: (key) => entries.get(key) ?? null,
    setItem: (key, value) => { entries.set(key, value); },
    removeItem: (key) => { entries.delete(key); },
  };
}

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  const text = JSON.stringify(body);
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: new Headers(headers),
    text: async () => text,
  } as unknown as Response;
}

describe('owner token storage', () => {
  it('normalizes tokens and supports remember (localStorage) vs session-only with Lock clearing both', () => {
    expect(OWNER_REMEMBER_DEFAULT).toBe(false);
    expect(normalizeOwnerToken('  secret-token  ')).toBe('secret-token');
    expect(normalizeOwnerToken('')).toBeNull();
    expect(normalizeOwnerToken('bad\ntoken')).toBeNull();
    expect(normalizeOwnerToken('x'.repeat(513))).toBeNull();

    const local = makeStorage();
    const session = makeStorage();
    expect(storeOwnerToken(' tok-remember ', true, { local, session })).toBe(true);
    expect(local.entries.get(OWNER_TOKEN_LOCAL_KEY)).toBe('tok-remember');
    expect(readStoredOwnerToken({ local, session })).toEqual({ token: 'tok-remember', remember: true });

    expect(storeOwnerToken('tok-session', false, { local, session })).toBe(true);
    expect(session.entries.get(OWNER_TOKEN_SESSION_KEY)).toBe('tok-session');
    expect(local.entries.has(OWNER_TOKEN_LOCAL_KEY)).toBe(false);
    expect(readStoredOwnerToken({ local, session })).toEqual({ token: 'tok-session', remember: false });

    clearStoredOwnerToken({ local, session });
    expect(readStoredOwnerToken({ local, session })).toBeNull();
    expect(storeOwnerToken('   ', true, { local, session })).toBe(false);
  });
});

describe('owner validation + patch builders', () => {
  it('validates title, slug and reviewer notes', () => {
    expect(validateOwnerTitle('Cleric Angel Wall')).toEqual({ ok: true, value: 'Cleric Angel Wall' });
    expect(validateOwnerTitle('')).toMatchObject({ ok: false });
    expect(validateOwnerTitle('line\nbreak')).toMatchObject({ ok: false });
    expect(validateOwnerTitle('x'.repeat(71))).toMatchObject({ ok: false });
    expect(validateOwnerSlug('cleric-angel-wall')).toEqual({ ok: true, value: 'cleric-angel-wall' });
    expect(validateOwnerSlug('Bad Slug!')).toMatchObject({ ok: false });
    expect(validateOwnerNote('   ', { required: true })).toMatchObject({ ok: false });
    expect(validateOwnerNote('Not legal yet', { required: true })).toEqual({ ok: true, value: 'Not legal yet' });
    expect(validateOwnerNote('x'.repeat(1001), { required: true })).toMatchObject({ ok: false });
    expect(suggestOwnerSlug('Cleric Angel Wall!')).toBe('cleric-angel-wall');
    expect(isValidOwnerSubmissionId('sub_1280da3332078aa3e6e7')).toBe(true);
    expect(isValidOwnerSubmissionId('cleric-angel-wall')).toBe(true);
    expect(isValidOwnerSubmissionId('../etc')).toBe(false);
    expect(ownerStatusLabel('in_review')).toBe('In review');
    expect(ownerStatusLabel('declined')).toBe('Declined');
  });

  it('builds approve / review PATCH bodies with only the fields that should change', () => {
    const unchanged = buildOwnerApprovePatch({
      originalTitle: 'Cleric Angel Wall',
      title: 'Cleric Angel Wall',
      slug: '',
      note: '',
      reviewer: '',
    });
    expect(unchanged).toEqual({
      ok: true,
      patch: { status: 'approved' },
      suggestedSlug: 'cleric-angel-wall',
    });

    const tweaked = buildOwnerApprovePatch({
      originalTitle: 'Cleric Angel Wall',
      title: 'Cleric Angel Wall Deluxe',
      slug: 'cleric-deluxe',
      note: 'Tested at RD 90',
      reviewer: 'Owner',
    });
    expect(tweaked).toEqual({
      ok: true,
      patch: {
        status: 'approved',
        title: 'Cleric Angel Wall Deluxe',
        slug: 'cleric-deluxe',
        reviewer_note: 'Tested at RD 90',
        reviewer: 'Owner',
      },
      suggestedSlug: 'cleric-angel-wall-deluxe',
    });

    const bad = buildOwnerApprovePatch({ originalTitle: 'A', title: 'A', slug: 'Bad Slug', reviewer: 'x\ny' });
    expect(bad.ok).toBe(false);
    if (!bad.ok) {
      expect(bad.errors.slug).toBeTruthy();
      expect(bad.errors.reviewer).toBeTruthy();
    }

    const needsNote = buildOwnerReviewNotePatch('declined', { note: '' });
    expect(needsNote.ok).toBe(false);
    const declined = buildOwnerReviewNotePatch('declined', { note: 'Not a legal build', reviewer: 'Owner' });
    expect(declined).toEqual({
      ok: true,
      patch: { status: 'declined', reviewer_note: 'Not a legal build', reviewer: 'Owner' },
    });
  });
});

describe('owner admin API client', () => {
  it('sends the bearer token only in the Authorization header and maps errors without leaking it', async () => {
    const calls: { url: string; init?: RequestInit }[] = [];
    const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      calls.push({ url: String(input), init });
      const url = String(input);
      if (url.includes('/v1/admin/stats')) {
        return jsonResponse({ ok: true, generatedAt: '2026-12-23T00:00:00.000Z', counts: { pending: 1 }, votes: 2, reactions: 3 });
      }
      if (url.includes('/v1/admin/submissions/bad')) {
        return jsonResponse({ ok: false, error: 'unauthorized', message: 'Admin authorization is required.' }, 401);
      }
      if (url.includes('/v1/admin/submissions/limited')) {
        return jsonResponse({ ok: false, error: 'rate_limited', message: 'Too many failed admin authorization attempts.', retryAfter: 120 }, 429, { 'Retry-After': '120' });
      }
      if (url.includes('/v1/admin/submissions?status=review')) {
        return jsonResponse({ ok: true, status: 'review', generatedAt: '2026-12-23T00:00:00.000Z', counts: { pending: 1, in_review: 1 }, submissions: [] });
      }
      return jsonResponse({ ok: true, submission: { id: 'sub_1', status: 'approved', slug: 'cleric-angel-wall' }, published: true });
    }) as unknown as typeof fetch;

    const token = 'super-secret-admin-token';
    const stats = await fetchOwnerStats('https://api.example/', token, { fetchImpl });
    expect(stats.ok).toBe(true);
    expect(calls[0].url).toBe('https://api.example/v1/admin/stats');
    expect((calls[0].init?.headers as Record<string, string>).Authorization).toBe(`Bearer ${token}`);
    expect(calls[0].init?.cache).toBe('no-store');

    const queue = await fetchOwnerQueue('https://api.example', token, 'review', { limit: 100 }, { fetchImpl });
    expect(queue.ok).toBe(true);
    expect(calls[1].url).toBe('https://api.example/v1/admin/queue?status=review&limit=100');

    const unauthorized = await fetchOwnerStats('https://api.example', token, {
      fetchImpl: (async () => jsonResponse({ ok: false, error: 'unauthorized', message: `bad ${token}` }, 401)) as unknown as typeof fetch,
    });
    expect(unauthorized).toMatchObject({ ok: false, status: 401, error: 'unauthorized' });
    if (!unauthorized.ok) {
      expect(unauthorized.message).toMatch(/Token not accepted/);
      expect(unauthorized.message).not.toContain(token);
    }

    const limited = await fetchOwnerStats('https://api.example', token, {
      fetchImpl: (async () => jsonResponse({ ok: false, error: 'rate_limited', message: 'Too many failed admin authorization attempts.', retryAfter: 120 }, 429, { 'Retry-After': '120' })) as unknown as typeof fetch,
    });
    expect(limited).toMatchObject({ ok: false, status: 429, retryAfter: 120 });
    if (!limited.ok) expect(limited.message).toContain('Try again in 120s');

    const patched = await patchOwnerSubmission('https://api.example', token, 'sub_1', { status: 'approved' }, { fetchImpl });
    expect(patched.ok).toBe(true);
    expect(calls[2].url).toBe('https://api.example/v1/admin/submissions/sub_1');
    expect(calls[2].init?.method).toBe('PATCH');
    expect(JSON.parse(String(calls[2].init?.body))).toEqual({ status: 'approved' });

    const deleted = await deleteOwnerSubmission('https://api.example', token, 'sub_1', { fetchImpl });
    expect(deleted.ok).toBe(true);
    expect(calls[3].init?.method).toBe('DELETE');

    const merged = await mergeOwnerSubmission('https://api.example', token, 'sub_dup', 'sub_keep', { fetchImpl });
    expect(merged.ok).toBe(true);
    expect(calls[4].url).toBe('https://api.example/v1/admin/submissions/sub_dup/merge');
    expect(JSON.parse(String(calls[4].init?.body))).toEqual({ targetId: 'sub_keep' });

    const network = await ownerApiRequest('https://api.example', token, 'GET', '/v1/admin/stats', undefined, {
      fetchImpl: (async () => { throw new Error('offline'); }) as unknown as typeof fetch,
    });
    expect(network).toMatchObject({ ok: false, status: 0, error: 'network_error' });
  });

  it('maps queue tab counts truthfully', () => {
    const counts = { pending: 1, in_review: 2, review: 3, approved: 4, declined: 2, needs_changes: 1, held: 1, all: 10 };
    expect(ownerTabCount(counts, 'review')).toBe(3);
    expect(ownerTabCount(counts, 'approved')).toBe(4);
    expect(ownerTabCount(counts, 'declined')).toBe(2);
    expect(ownerTabCount(counts, 'needs_changes')).toBe(1);
    expect(ownerTabCount(counts, 'all')).toBe(10);
    expect(ownerTabCount({ pending: 2, in_review: 1 }, 'review')).toBe(3);
    expect(ownerTabCount(null, 'all')).toBe(0);
  });
});

describe('owner revision review client + patch builders', () => {
  it('builds validated revision decision patches (optional approve note, required needs_changes/declined note)', () => {
    expect(buildOwnerRevisionPatch('approved')).toEqual({ ok: true, patch: { status: 'approved' } });
    expect(buildOwnerRevisionPatch('approved', { note: 'Looks good', reviewer: 'Owner' })).toEqual({
      ok: true,
      patch: { status: 'approved', note: 'Looks good', reviewer: 'Owner' },
    });
    expect(buildOwnerRevisionPatch('approved', { reviewer: 'x\ny' }).ok).toBe(false);

    const missing = buildOwnerRevisionPatch('needs_changes', { note: '   ' });
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.errors.note).toContain('required');

    expect(buildOwnerRevisionPatch('declined', { note: 'Not a legal build', reviewer: 'Owner' })).toEqual({
      ok: true,
      patch: { status: 'declined', note: 'Not a legal build', reviewer: 'Owner' },
    });
    expect(buildOwnerRevisionPatch('needs_changes', { note: 'Update the gems' })).toEqual({
      ok: true,
      patch: { status: 'needs_changes', note: 'Update the gems' },
    });
    expect(buildOwnerRevisionPatch('declined', { note: 'x'.repeat(1001) }).ok).toBe(false);
  });

  it('fetches revision queue/detail and patches decisions with the admin bearer token + mapped errors', async () => {
    const calls: { url: string; init?: RequestInit }[] = [];
    const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      calls.push({ url, init });
      if (url.includes('/v1/admin/revision-queue')) {
        return jsonResponse({
          ok: true, generatedAt: '2026-12-23T00:00:00.000Z',
          counts: { pending: 1, in_review: 2, review: 3, approved: 0, needs_changes: 1, declined: 0, superseded: 0, held: 1, all: 4 },
          revisions: [{ id: 'rev_1', submissionId: 'sub_1', revisionNumber: 2, status: 'pending', title: 'T', submission: { id: 'sub_1', status: 'approved', slug: 'live-slug' } }],
          count: 1, limit: 50, offset: 0,
        });
      }
      if (url.endsWith('/v1/admin/revisions/rev_conflict')) {
        return jsonResponse({ ok: false, error: 'duplicate_build_hash', message: 'Another submission already uses this build.' }, 409);
      }
      if (url.endsWith('/v1/admin/revisions/rev_closed')) {
        return jsonResponse({ ok: false, error: 'revision_not_open', message: 'Revision is no longer open for review.' }, 409);
      }
      if (url.endsWith('/v1/admin/revisions/rev_1') && (init?.method ?? 'GET') === 'GET') {
        return jsonResponse({
          ok: true, generatedAt: '2026-12-23T00:00:00.000Z',
          revision: { id: 'rev_1', submissionId: 'sub_1', revisionNumber: 2, status: 'pending', title: 'T', build: { party: [] } },
          submission: { id: 'sub_1', status: 'approved', slug: 'live-slug', build: { party: [] } },
          revisionHistory: [], revisions: [],
        });
      }
      return jsonResponse({ ok: true, published: true, revision: { id: 'rev_1', submissionId: 'sub_1', revisionNumber: 2, status: 'approved' }, submission: { id: 'sub_1', status: 'approved', slug: 'live-slug' } });
    }) as unknown as typeof fetch;

    const token = 'admin-secret-token';
    const queue = await fetchOwnerRevisionQueue('https://api.example/', token, { limit: 50, offset: 0 }, { fetchImpl });
    expect(queue.ok).toBe(true);
    expect(calls[0].url).toBe('https://api.example/v1/admin/revision-queue?limit=50');
    expect((calls[0].init?.headers as Record<string, string>).Authorization).toBe(`Bearer ${token}`);

    const detail = await fetchOwnerRevision('https://api.example', token, 'rev_1', { fetchImpl });
    expect(detail.ok).toBe(true);
    expect(calls[1].url).toBe('https://api.example/v1/admin/revisions/rev_1');

    const badId = await fetchOwnerRevision('https://api.example', token, '../etc', { fetchImpl });
    expect(badId).toMatchObject({ ok: false, error: 'invalid_id' });

    const patched = await patchOwnerRevision('https://api.example', token, 'rev_1', { status: 'approved' }, { fetchImpl });
    expect(patched.ok).toBe(true);
    if (patched.ok) expect(patched.data.published).toBe(true);
    expect(calls[2].init?.method).toBe('PATCH');
    expect(JSON.parse(String(calls[2].init?.body))).toEqual({ status: 'approved' });

    const duplicate = await patchOwnerRevision('https://api.example', token, 'rev_conflict', { status: 'approved' }, { fetchImpl });
    expect(duplicate).toMatchObject({ ok: false, status: 409, error: 'duplicate_build_hash' });
    if (!duplicate.ok) expect(duplicate.message).toContain('already uses this build');

    const closed = await patchOwnerRevision('https://api.example', token, 'rev_closed', { status: 'declined', note: 'x' }, { fetchImpl });
    expect(closed).toMatchObject({ ok: false, status: 409, error: 'revision_not_open' });
    if (!closed.ok) expect(closed.message).toContain('no longer open');
  });

  it('maps revision counts, owner label, open status and selection', () => {
    expect(isOpenOwnerRevisionStatus('pending')).toBe(true);
    expect(isOpenOwnerRevisionStatus('in_review')).toBe(true);
    expect(isOpenOwnerRevisionStatus('approved')).toBe(false);
    expect(ownerRevisionOpenCount({ pending: 2, in_review: 1 })).toBe(3);
    expect(ownerRevisionOpenCount({ review: 4, pending: 2, in_review: 1 })).toBe(4);
    expect(ownerRevisionOwnerLabel({ ownerUsername: 'alice_01' })).toBe('alice_01');
    expect(ownerRevisionOwnerLabel({ submission: { owner_username: 'bob_02' } as never })).toBe('bob_02');
    expect(ownerRevisionOwnerLabel({ createdByUserId: 'usr_abc' })).toBe('');
    expect(nextOwnerRevisionSelection([{ id: 'rev_1' }, { id: 'rev_2' }], 'rev_2')).toBe('rev_2');
    expect(nextOwnerRevisionSelection([{ id: 'rev_1' }, { id: 'rev_2' }], 'rev_gone')).toBe('rev_1');
    expect(nextOwnerRevisionSelection([], 'rev_1')).toBeNull();
    expect(ownerStatusLabel('superseded')).toBe('Superseded');
  });
});

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import {
  OWNER_REMEMBER_DEFAULT, OWNER_TOKEN_LOCAL_KEY, OWNER_TOKEN_SESSION_KEY,
  buildOwnerApprovePatch, buildOwnerReviewNotePatch, buildOwnerRevisionPatch, buildOwnerVideoPayload,
  buildOwnerVideoSeriesPayload, clearStoredOwnerToken, createOwnerVideo, createOwnerVideoSeries,
  deleteOwnerSubmission, deleteOwnerVideo, deleteOwnerVideoSeries, emptyOwnerVideoForm,
  emptyOwnerVideoSeriesForm, fetchOwnerQueue, fetchOwnerRevision, fetchOwnerRevisionQueue, fetchOwnerStats,
  fetchOwnerVideoSeries, fetchOwnerVideos,
  isOpenOwnerRevisionStatus, isValidOwnerSubmissionId, mergeOwnerSubmission, nextOwnerRevisionSelection,
  normalizeOwnerToken, ownerApiRequest, ownerRevisionOpenCount, ownerRevisionOwnerLabel, ownerStatusLabel,
  ownerTabCount, ownerVideoFormFromVideo, ownerVideoSeriesFormFromSeries, parseOwnerVideoTags,
  patchOwnerRevision, patchOwnerSubmission,
  readStoredOwnerToken, resolveOwnerVideoFlag, storeOwnerToken, suggestOwnerSlug, updateOwnerVideo,
  updateOwnerVideoSeries,
  validateOwnerNote, validateOwnerSlug, validateOwnerTitle,
  type StorageLike,
} from './ownerApi';
import {
  VIDEO_CATEGORIES, VIDEO_CATEGORY_LABEL, VIDEO_FLAG_REASONS, fetchFallbackVideos, fetchLiveVideos,
  fetchVideosWithFallback, flagVideo, formatVideoDate, formatVideoDuration, isVideoCategory,
  parseYouTubeId, parseYouTubePlaylistId,
  youtubeEmbedUrl, youtubeMaxThumbnailUrl, youtubePlaylistEmbedUrl, youtubePlaylistUrl,
  youtubeThumbnailUrl, youtubeWatchUrl,
} from '../../lib/videos';
import { AUTH_STORAGE_KEY } from '../../lib/accountApi';
import { VideosAdmin } from './VideosAdmin';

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

function videoJsonResponse(body: unknown, status = 200): Response {
  const text = JSON.stringify(body);
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: new Headers(),
    text: async () => text,
    json: async () => body,
  } as unknown as Response;
}

describe('owner token, validation and patch builders', () => {
  it('stores remember vs session tokens, clears both and validates token/title/slug/note inputs', () => {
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
    expect(ownerStatusLabel('superseded')).toBe('Superseded');
  });

  it('builds approve/review/revision patches with only the fields that should change', () => {
    const unchanged = buildOwnerApprovePatch({
      originalTitle: 'Cleric Angel Wall', title: 'Cleric Angel Wall', slug: '', note: '', reviewer: '',
    });
    expect(unchanged).toEqual({ ok: true, patch: { status: 'approved' }, suggestedSlug: 'cleric-angel-wall' });
    const tweaked = buildOwnerApprovePatch({
      originalTitle: 'Cleric Angel Wall', title: 'Cleric Angel Wall Deluxe', slug: 'cleric-deluxe',
      note: 'Tested at RD 90', reviewer: 'Owner',
    });
    expect(tweaked).toEqual({
      ok: true,
      patch: { status: 'approved', title: 'Cleric Angel Wall Deluxe', slug: 'cleric-deluxe', reviewer_note: 'Tested at RD 90', reviewer: 'Owner' },
      suggestedSlug: 'cleric-angel-wall-deluxe',
    });
    const bad = buildOwnerApprovePatch({ originalTitle: 'A', title: 'A', slug: 'Bad Slug', reviewer: 'x\ny' });
    expect(bad.ok).toBe(false);
    if (!bad.ok) {
      expect(bad.errors.slug).toBeTruthy();
      expect(bad.errors.reviewer).toBeTruthy();
    }
    expect(buildOwnerReviewNotePatch('declined', { note: '' }).ok).toBe(false);
    expect(buildOwnerReviewNotePatch('declined', { note: 'Not a legal build', reviewer: 'Owner' })).toEqual({
      ok: true, patch: { status: 'declined', reviewer_note: 'Not a legal build', reviewer: 'Owner' },
    });

    expect(buildOwnerRevisionPatch('approved')).toEqual({ ok: true, patch: { status: 'approved' } });
    expect(buildOwnerRevisionPatch('approved', { note: 'Looks good', reviewer: 'Owner' })).toEqual({
      ok: true, patch: { status: 'approved', note: 'Looks good', reviewer: 'Owner' },
    });
    expect(buildOwnerRevisionPatch('approved', { reviewer: 'x\ny' }).ok).toBe(false);
    const missing = buildOwnerRevisionPatch('needs_changes', { note: '   ' });
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.errors.note).toContain('required');
    expect(buildOwnerRevisionPatch('declined', { note: 'Not a legal build', reviewer: 'Owner' })).toEqual({
      ok: true, patch: { status: 'declined', note: 'Not a legal build', reviewer: 'Owner' },
    });
    expect(buildOwnerRevisionPatch('needs_changes', { note: 'Update the gems' })).toEqual({
      ok: true, patch: { status: 'needs_changes', note: 'Update the gems' },
    });
    expect(buildOwnerRevisionPatch('declined', { note: 'x'.repeat(1001) }).ok).toBe(false);
  });
});

describe('owner admin API and revision review client', () => {
  it('sends bearer auth only in headers, maps errors without leaking tokens and handles CRUD routes', async () => {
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
    expect((await deleteOwnerSubmission('https://api.example', token, 'sub_1', { fetchImpl })).ok).toBe(true);
    expect(calls[3].init?.method).toBe('DELETE');
    expect((await mergeOwnerSubmission('https://api.example', token, 'sub_dup', 'sub_keep', { fetchImpl })).ok).toBe(true);
    expect(calls[4].url).toBe('https://api.example/v1/admin/submissions/sub_dup/merge');
    expect(JSON.parse(String(calls[4].init?.body))).toEqual({ targetId: 'sub_keep' });
    const network = await ownerApiRequest('https://api.example', token, 'GET', '/v1/admin/stats', undefined, {
      fetchImpl: (async () => { throw new Error('offline'); }) as unknown as typeof fetch,
    });
    expect(network).toMatchObject({ ok: false, status: 0, error: 'network_error' });

    const counts = { pending: 1, in_review: 2, review: 3, approved: 4, declined: 2, needs_changes: 1, held: 1, all: 10 };
    expect(ownerTabCount(counts, 'review')).toBe(3);
    expect(ownerTabCount(counts, 'approved')).toBe(4);
    expect(ownerTabCount(counts, 'declined')).toBe(2);
    expect(ownerTabCount(counts, 'needs_changes')).toBe(1);
    expect(ownerTabCount(counts, 'all')).toBe(10);
    expect(ownerTabCount({ pending: 2, in_review: 1 }, 'review')).toBe(3);
    expect(ownerTabCount(null, 'all')).toBe(0);
  });

  it('fetches revision queue/detail and patches decisions with mapped 409 errors and count/label helpers', async () => {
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
    expect((await fetchOwnerRevision('https://api.example', token, 'rev_1', { fetchImpl })).ok).toBe(true);
    expect(calls[1].url).toBe('https://api.example/v1/admin/revisions/rev_1');
    expect(await fetchOwnerRevision('https://api.example', token, '../etc', { fetchImpl })).toMatchObject({ ok: false, error: 'invalid_id' });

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
  });
});

// ---------------------------------------------------------------------------
// Community videos: owner admin API, validation, public helpers, flagging & UI
// ---------------------------------------------------------------------------

const VIDEO_ID = 'dQw4w9WgXcQ';
const SAMPLE_VIDEO = {
  id: VIDEO_ID,
  title: 'Cleric Angel Wall Guide',
  creator: 'Atlas Creator',
  creatorUrl: 'https://www.youtube.com/@AtlasCreator',
  description: 'A Siralim Ultimate guide.',
  category: 'guides',
  durationSeconds: 605,
  recordedOn: '2026-11-02',
  tags: ['beginner', 'endgame'],
  addedAt: 1767225600000,
  updatedAt: 1767225600000,
};

const SERIES_ID = 'PL08liXPDp6Hmrt5gCIc0C16uXVkdVf8NJ';
const SAMPLE_SERIES = {
  id: SERIES_ID,
  title: 'Siralim Ultimate (from Realm Depth 415 onwards)',
  creator: 'Sisyphus Reborn',
  creatorUrl: 'https://www.youtube.com/@aiqtidar',
  category: 'runs',
  description: 'Long-running realm depth playthrough.',
  videoCount: 663,
  thumbnailVideoId: 'zp7FOENlm0g',
  createdAt: '2027-01-02T00:00:00.000Z',
  updatedAt: '2027-01-02T00:00:00.000Z',
};

function makeSignedInStorage(): StorageLike & { entries: Map<string, string> } {
  const storage = makeStorage();
  storage.setItem(AUTH_STORAGE_KEY, JSON.stringify({
    token: 'acct-token-123',
    expiresAt: '2030-01-01T00:00:00.000Z',
    user: {
      id: 'usr_1', username: 'alice', displayName: 'Alice',
      createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z',
    },
  }));
  return storage;
}

describe('owner videos admin API and validation', () => {
  it('sends admin bearer auth to video CRUD/flag routes and maps 404 defaults', async () => {
    const calls: { url: string; init?: RequestInit }[] = [];
    const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      calls.push({ url, init });
      const method = init?.method ?? 'GET';
      if (url.endsWith('/v1/admin/videos') && method === 'GET') {
        return jsonResponse({
          ok: true,
          videos: [{
            ...SAMPLE_VIDEO,
            flags: [{ id: 'flag_1', videoId: VIDEO_ID, accountId: 'acct_1', accountName: 'alice', reason: 'outdated', note: 'Old patch', createdAt: 1767225600000 }],
          }],
        });
      }
      if (url.endsWith('/v1/admin/videos') && method === 'POST') {
        return jsonResponse({ ok: true, video: { ...SAMPLE_VIDEO, title: 'Added' } });
      }
      if (url.endsWith(`/v1/admin/videos/${VIDEO_ID}`) && method === 'PATCH') {
        return jsonResponse({ ok: true, video: { ...SAMPLE_VIDEO, title: 'Updated' } });
      }
      if (url.endsWith(`/v1/admin/videos/${VIDEO_ID}`) && method === 'DELETE') {
        return jsonResponse({ ok: true });
      }
      if (url.endsWith('/v1/admin/video-flags/flag_1') && method === 'DELETE') {
        return jsonResponse({ ok: true });
      }
      if (url.endsWith('/v1/admin/videos/missing0000')) {
        return jsonResponse({ ok: false, error: 'not_found' }, 404);
      }
      if (url.endsWith('/v1/admin/video-flags/flag_missing')) {
        return jsonResponse({ ok: false, error: 'not_found' }, 404);
      }
      return jsonResponse({ ok: false, error: 'unexpected' }, 500);
    }) as unknown as typeof fetch;

    const token = 'admin-video-token';
    const list = await fetchOwnerVideos('https://api.example/', token, { fetchImpl });
    expect(list.ok).toBe(true);
    if (list.ok) {
      expect(list.data.videos).toHaveLength(1);
      expect(list.data.videos[0].flags[0]).toMatchObject({ id: 'flag_1', reason: 'outdated' });
    }
    expect(calls[0].url).toBe('https://api.example/v1/admin/videos');
    expect(calls[0].init?.method).toBe('GET');
    expect((calls[0].init?.headers as Record<string, string>).Authorization).toBe(`Bearer ${token}`);
    expect(calls[0].init?.cache).toBe('no-store');

    const created = await createOwnerVideo(
      'https://api.example',
      token,
      { youtubeUrl: `https://www.youtube.com/watch?v=${VIDEO_ID}`, category: 'guides', title: '', tags: ['beginner'] },
      { fetchImpl },
    );
    expect(created.ok).toBe(true);
    expect(calls[1].url).toBe('https://api.example/v1/admin/videos');
    expect(calls[1].init?.method).toBe('POST');
    expect(JSON.parse(String(calls[1].init?.body))).toEqual({
      youtubeUrl: `https://www.youtube.com/watch?v=${VIDEO_ID}`, category: 'guides', title: '', tags: ['beginner'],
    });

    const updated = await updateOwnerVideo(
      'https://api.example',
      token,
      VIDEO_ID,
      { title: 'Updated', category: 'runs' },
      { fetchImpl },
    );
    expect(updated.ok).toBe(true);
    if (updated.ok) expect(updated.data.video.title).toBe('Updated');
    expect(calls[2].url).toBe(`https://api.example/v1/admin/videos/${VIDEO_ID}`);
    expect(calls[2].init?.method).toBe('PATCH');
    expect(JSON.parse(String(calls[2].init?.body))).toEqual({ title: 'Updated', category: 'runs' });

    expect((await deleteOwnerVideo('https://api.example', token, VIDEO_ID, { fetchImpl })).ok).toBe(true);
    expect(calls[3].url).toBe(`https://api.example/v1/admin/videos/${VIDEO_ID}`);
    expect(calls[3].init?.method).toBe('DELETE');

    expect((await resolveOwnerVideoFlag('https://api.example', token, 'flag_1', { fetchImpl })).ok).toBe(true);
    expect(calls[4].url).toBe('https://api.example/v1/admin/video-flags/flag_1');
    expect(calls[4].init?.method).toBe('DELETE');

    const missingVideo = await updateOwnerVideo('https://api.example', token, 'missing0000', { title: 'X' }, { fetchImpl });
    expect(missingVideo).toMatchObject({ ok: false, status: 404, error: 'not_found' });
    if (!missingVideo.ok) expect(missingVideo.message).toBe('Video not found.');
    const missingFlag = await resolveOwnerVideoFlag('https://api.example', token, 'flag_missing', { fetchImpl });
    expect(missingFlag).toMatchObject({ ok: false, status: 404 });
    if (!missingFlag.ok) expect(missingFlag.message).toBe('Flag not found.');

    const callsBeforeInvalid = calls.length;
    expect(await updateOwnerVideo('https://api.example', token, '../bad', { title: 'X' }, { fetchImpl })).toMatchObject({ ok: false, error: 'invalid_id' });
    expect(await deleteOwnerVideo('https://api.example', token, 'short', { fetchImpl })).toMatchObject({ ok: false, error: 'invalid_id' });
    expect(await resolveOwnerVideoFlag('https://api.example', token, '../bad', { fetchImpl })).toMatchObject({ ok: false, error: 'invalid_id' });
    expect(calls.length).toBe(callsBeforeInvalid);
  });

  it('validates create/edit payloads, duration/date/tags/URLs and edit form prefill', () => {
    const createForm = {
      youtubeUrl: `https://www.youtube.com/watch?v=${VIDEO_ID}`,
      title: '',
      creator: '',
      creatorUrl: '',
      description: '',
      category: 'guides',
      durationMinutes: '10',
      durationSeconds: '5',
      recordedOn: '2026-11-02',
      tags: 'Beginner, endgame, beginner',
    };
    const built = buildOwnerVideoPayload(createForm, { mode: 'create' });
    expect(built.ok).toBe(true);
    if (built.ok) {
      expect(built.payload).toEqual({
        youtubeUrl: createForm.youtubeUrl,
        category: 'guides',
        durationSeconds: 605,
        recordedOn: '2026-11-02',
        tags: ['Beginner', 'endgame'],
      });
      expect('title' in built.payload).toBe(false);
      expect('creator' in built.payload).toBe(false);
      expect('id' in built.payload).toBe(false);
    }

    const emptyCreate = buildOwnerVideoPayload({ ...emptyOwnerVideoForm(), category: 'guides' }, { mode: 'create' });
    expect(emptyCreate.ok).toBe(false);
    if (!emptyCreate.ok) {
      expect(emptyCreate.errors.youtubeUrl).toMatch(/required/i);
      expect(emptyCreate.errors.category).toBeUndefined();
    }

    const invalid = buildOwnerVideoPayload({
      youtubeUrl: 'not a link',
      title: 'Line\nBreak',
      creator: 'x'.repeat(81),
      creatorUrl: 'ftp://example.com',
      description: 'x'.repeat(2001),
      category: 'invalid-category',
      durationMinutes: '',
      durationSeconds: '75',
      recordedOn: '2026-02-30',
      tags: Array.from({ length: 13 }, (_, i) => `tag${i}`).join(','),
    }, { mode: 'create' });
    expect(invalid.ok).toBe(false);
    if (!invalid.ok) {
      for (const key of ['youtubeUrl', 'title', 'creator', 'creatorUrl', 'description', 'category', 'durationSeconds', 'recordedOn', 'tags']) {
        expect(invalid.errors[key], key).toBeTruthy();
      }
    }

    const edit = buildOwnerVideoPayload({
      youtubeUrl: '',
      title: 'Title',
      creator: 'Creator',
      creatorUrl: '',
      description: '',
      category: 'builds',
      durationMinutes: '',
      durationSeconds: '',
      recordedOn: '',
      tags: '',
    }, { mode: 'edit' });
    expect(edit.ok).toBe(true);
    if (edit.ok) {
      expect(edit.payload).toEqual({
        title: 'Title',
        creator: 'Creator',
        creatorUrl: null,
        description: '',
        category: 'builds',
        durationSeconds: null,
        recordedOn: null,
        tags: [],
      });
      expect('youtubeUrl' in edit.payload).toBe(false);
    }

    const editBad = buildOwnerVideoPayload({ title: '', creator: '', category: '' }, { mode: 'edit' });
    expect(editBad.ok).toBe(false);
    if (!editBad.ok) {
      expect(editBad.errors.title).toBeTruthy();
      expect(editBad.errors.creator).toBeTruthy();
      expect(editBad.errors.category).toBeTruthy();
    }

    const editDuration = buildOwnerVideoPayload({
      title: 'T', creator: 'C', category: 'news', durationMinutes: '1', durationSeconds: '2', tags: 'alpha, beta',
    }, { mode: 'edit' });
    expect(editDuration.ok).toBe(true);
    if (editDuration.ok) {
      expect(editDuration.payload.durationSeconds).toBe(62);
      expect(editDuration.payload.tags).toEqual(['alpha', 'beta']);
    }

    const form = ownerVideoFormFromVideo({
      title: 'T', creator: 'C', creatorUrl: null, description: 'D', category: 'runs',
      durationSeconds: 3725, recordedOn: '2026-11-02', tags: ['a', 'b'],
    });
    expect(form).toMatchObject({
      youtubeUrl: '', title: 'T', creator: 'C', creatorUrl: '', description: 'D', category: 'runs',
      durationMinutes: '62', durationSeconds: '5', recordedOn: '2026-11-02', tags: 'a, b',
    });
    const blank = emptyOwnerVideoForm();
    expect(blank).toEqual({
      youtubeUrl: '', title: '', creator: '', creatorUrl: '', description: '', category: '',
      durationMinutes: '', durationSeconds: '', recordedOn: '', tags: '',
    });
    expect(parseOwnerVideoTags(' Beginner, endgame , beginner,, endgame ')).toEqual(['Beginner', 'endgame']);
    expect(parseOwnerVideoTags(null)).toEqual([]);
  });
});

describe('owner video series admin API and validation', () => {
  it('sends admin bearer auth to video-series CRUD routes, normalizes rows and maps errors', async () => {
    const calls: { url: string; init?: RequestInit }[] = [];
    const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      calls.push({ url, init });
      const method = init?.method ?? 'GET';
      if (url.endsWith('/v1/admin/video-series') && method === 'GET') {
        return jsonResponse({
          ok: true,
          series: [SAMPLE_SERIES, { ...SAMPLE_SERIES, id: 'short' }, SAMPLE_SERIES],
        });
      }
      if (url.endsWith('/v1/admin/video-series') && method === 'POST') {
        return jsonResponse({ ok: true, series: { ...SAMPLE_SERIES, title: 'Added' } });
      }
      if (url.endsWith(`/v1/admin/video-series/${SERIES_ID}`) && method === 'PATCH') {
        return jsonResponse({ ok: true, series: { ...SAMPLE_SERIES, title: 'Updated' } });
      }
      if (url.endsWith(`/v1/admin/video-series/${SERIES_ID}`) && method === 'DELETE') {
        return jsonResponse({ ok: true });
      }
      if (url.endsWith('/v1/admin/video-series/PLmissingPlaylistId00000000')) {
        return jsonResponse({ ok: false, error: 'not_found' }, 404);
      }
      return jsonResponse({ ok: false, error: 'unexpected' }, 500);
    }) as unknown as typeof fetch;

    const token = 'admin-series-token';
    const list = await fetchOwnerVideoSeries('https://api.example/', token, { fetchImpl });
    expect(list.ok).toBe(true);
    if (list.ok) {
      expect(list.data.series).toHaveLength(1);
      expect(list.data.series[0]).toMatchObject({ id: SERIES_ID, title: SAMPLE_SERIES.title, videoCount: 663 });
    }
    expect(calls[0].url).toBe('https://api.example/v1/admin/video-series');
    expect(calls[0].init?.method).toBe('GET');
    expect((calls[0].init?.headers as Record<string, string>).Authorization).toBe(`Bearer ${token}`);
    expect(calls[0].init?.cache).toBe('no-store');

    const created = await createOwnerVideoSeries(
      'https://api.example',
      token,
      { youtubeUrl: youtubePlaylistUrl(SERIES_ID), category: 'runs', title: '', videoCount: 663 },
      { fetchImpl },
    );
    expect(created.ok).toBe(true);
    if (created.ok) expect(created.data.series?.title).toBe('Added');
    expect(calls[1].url).toBe('https://api.example/v1/admin/video-series');
    expect(calls[1].init?.method).toBe('POST');
    expect(JSON.parse(String(calls[1].init?.body))).toEqual({
      youtubeUrl: youtubePlaylistUrl(SERIES_ID), category: 'runs', title: '', videoCount: 663,
    });

    const updated = await updateOwnerVideoSeries(
      'https://api.example',
      token,
      SERIES_ID,
      { title: 'Updated', category: 'builds' },
      { fetchImpl },
    );
    expect(updated.ok).toBe(true);
    if (updated.ok) expect(updated.data.series?.title).toBe('Updated');
    expect(calls[2].url).toBe(`https://api.example/v1/admin/video-series/${SERIES_ID}`);
    expect(calls[2].init?.method).toBe('PATCH');
    expect(JSON.parse(String(calls[2].init?.body))).toEqual({ title: 'Updated', category: 'builds' });

    expect((await deleteOwnerVideoSeries('https://api.example', token, SERIES_ID, { fetchImpl })).ok).toBe(true);
    expect(calls[3].url).toBe(`https://api.example/v1/admin/video-series/${SERIES_ID}`);
    expect(calls[3].init?.method).toBe('DELETE');

    const missing = await updateOwnerVideoSeries(
      'https://api.example', token, 'PLmissingPlaylistId00000000', { title: 'X' }, { fetchImpl },
    );
    expect(missing).toMatchObject({ ok: false, status: 404, error: 'not_found' });
    if (!missing.ok) expect(missing.message).toBe('Video series not found.');
    const missingDelete = await deleteOwnerVideoSeries(
      'https://api.example', token, 'PLmissingPlaylistId00000000', { fetchImpl },
    );
    expect(missingDelete).toMatchObject({ ok: false, status: 404 });

    const unauthorizedFetch = vi.fn(async () => jsonResponse({ ok: false, error: 'unauthorized' }, 401)) as unknown as typeof fetch;
    const unauthorized = await fetchOwnerVideoSeries('https://api.example', token, { fetchImpl: unauthorizedFetch });
    expect(unauthorized).toMatchObject({ ok: false, status: 401, message: 'Token not accepted. Try again.' });

    const fieldErrorFetch = vi.fn(async () => jsonResponse({
      ok: false, error: 'validation',
      fieldErrors: { youtubeUrl: 'Bad playlist', video_count: 'Bad count' },
    }, 400)) as unknown as typeof fetch;
    const fieldError = await createOwnerVideoSeries('https://api.example', token, { youtubeUrl: 'bad' }, { fetchImpl: fieldErrorFetch });
    expect(fieldError).toMatchObject({ ok: false, status: 400, error: 'validation' });
    if (!fieldError.ok) {
      expect(fieldError.fieldErrors).toEqual({ youtubeUrl: 'Bad playlist', video_count: 'Bad count' });
    }

    const callsBeforeInvalid = calls.length;
    expect(await updateOwnerVideoSeries('https://api.example', token, '../bad', { title: 'X' }, { fetchImpl })).toMatchObject({ ok: false, error: 'invalid_id' });
    expect(await deleteOwnerVideoSeries('https://api.example', token, 'short', { fetchImpl })).toMatchObject({ ok: false, error: 'invalid_id' });
    expect(calls.length).toBe(callsBeforeInvalid);
  });

  it('validates create/edit series payloads, playlist URLs, counts and thumbnail ids', () => {
    expect(parseYouTubePlaylistId(youtubePlaylistUrl(SERIES_ID))).toBe(SERIES_ID);
    expect(parseYouTubePlaylistId(SERIES_ID)).toBe(SERIES_ID);
    expect(youtubePlaylistEmbedUrl(SERIES_ID))
      .toBe(`https://www.youtube-nocookie.com/embed/videoseries?list=${SERIES_ID}&autoplay=1&rel=0`);

    const create = buildOwnerVideoSeriesPayload({
      youtubeUrl: `https://www.youtube.com/playlist?list=${SERIES_ID}`,
      title: '',
      creator: '',
      creatorUrl: '',
      category: 'runs',
      description: '',
      videoCount: '663',
      thumbnailVideoId: 'zp7FOENlm0g',
    }, { mode: 'create' });
    expect(create.ok).toBe(true);
    if (create.ok) {
      expect(create.payload).toEqual({
        youtubeUrl: `https://www.youtube.com/playlist?list=${SERIES_ID}`,
        category: 'runs',
        videoCount: 663,
        thumbnailVideoId: 'zp7FOENlm0g',
      });
      expect('title' in create.payload).toBe(false);
      expect('creator' in create.payload).toBe(false);
      expect('description' in create.payload).toBe(false);
    }

    const minimalCreate = buildOwnerVideoSeriesPayload({ youtubeUrl: SERIES_ID, category: 'guides' }, { mode: 'create' });
    expect(minimalCreate.ok).toBe(true);
    if (minimalCreate.ok) {
      expect(minimalCreate.payload).toEqual({ youtubeUrl: SERIES_ID, category: 'guides' });
    }

    const emptyCreate = buildOwnerVideoSeriesPayload({ ...emptyOwnerVideoSeriesForm(), category: 'guides' }, { mode: 'create' });
    expect(emptyCreate.ok).toBe(false);
    if (!emptyCreate.ok) {
      expect(emptyCreate.errors.youtubeUrl).toMatch(/required/i);
      expect(emptyCreate.errors.category).toBeUndefined();
    }

    const videoUrlCreate = buildOwnerVideoSeriesPayload({
      youtubeUrl: `https://www.youtube.com/watch?v=${VIDEO_ID}`, category: 'guides',
    }, { mode: 'create' });
    expect(videoUrlCreate.ok).toBe(false);
    if (!videoUrlCreate.ok) expect(videoUrlCreate.errors.youtubeUrl).toMatch(/playlist/i);

    const invalid = buildOwnerVideoSeriesPayload({
      youtubeUrl: 'not a playlist',
      title: 'Line\nBreak',
      creator: 'x'.repeat(101),
      creatorUrl: 'ftp://example.com',
      category: 'invalid-category',
      description: 'x'.repeat(2001),
      videoCount: 'many',
      thumbnailVideoId: 'bad',
    }, { mode: 'create' });
    expect(invalid.ok).toBe(false);
    if (!invalid.ok) {
      for (const key of ['youtubeUrl', 'title', 'creator', 'creatorUrl', 'category', 'description', 'videoCount', 'thumbnailVideoId']) {
        expect(invalid.errors[key], key).toBeTruthy();
      }
    }

    const negativeCount = buildOwnerVideoSeriesPayload({
      youtubeUrl: SERIES_ID, category: 'runs', videoCount: '-1',
    }, { mode: 'create' });
    expect(negativeCount.ok).toBe(false);
    const hugeCount = buildOwnerVideoSeriesPayload({
      youtubeUrl: SERIES_ID, category: 'runs', videoCount: '100001',
    }, { mode: 'create' });
    expect(hugeCount.ok).toBe(false);
    const decimalCount = buildOwnerVideoSeriesPayload({
      youtubeUrl: SERIES_ID, category: 'runs', videoCount: '12.5',
    }, { mode: 'create' });
    expect(decimalCount.ok).toBe(false);

    const edit = buildOwnerVideoSeriesPayload({
      youtubeUrl: '',
      title: 'Title',
      creator: 'Creator',
      creatorUrl: '',
      category: 'builds',
      description: '',
      videoCount: '',
      thumbnailVideoId: '',
    }, { mode: 'edit' });
    expect(edit.ok).toBe(true);
    if (edit.ok) {
      expect(edit.payload).toEqual({
        title: 'Title',
        creator: 'Creator',
        creatorUrl: null,
        description: '',
        category: 'builds',
        videoCount: null,
        thumbnailVideoId: null,
      });
      expect('youtubeUrl' in edit.payload).toBe(false);
    }

    const editBad = buildOwnerVideoSeriesPayload({ title: '', creator: '', category: '' }, { mode: 'edit' });
    expect(editBad.ok).toBe(false);
    if (!editBad.ok) {
      expect(editBad.errors.title).toBeTruthy();
      expect(editBad.errors.creator).toBeTruthy();
      expect(editBad.errors.category).toBeTruthy();
    }

    const editFilled = buildOwnerVideoSeriesPayload({
      title: 'T', creator: 'C', category: 'news', description: 'Desc', videoCount: '0', thumbnailVideoId: 'dQw4w9WgXcQ',
    }, { mode: 'edit' });
    expect(editFilled.ok).toBe(true);
    if (editFilled.ok) {
      expect(editFilled.payload).toMatchObject({
        videoCount: 0, thumbnailVideoId: VIDEO_ID, description: 'Desc',
      });
    }

    const form = ownerVideoSeriesFormFromSeries({
      title: 'T', creator: 'C', creatorUrl: null, category: 'runs',
      description: 'D', videoCount: 12, thumbnailVideoId: null,
    });
    expect(form).toMatchObject({
      youtubeUrl: '', title: 'T', creator: 'C', creatorUrl: '', description: 'D', category: 'runs',
      videoCount: '12', thumbnailVideoId: '',
    });
    expect(emptyOwnerVideoSeriesForm()).toEqual({
      youtubeUrl: '', title: '', creator: '', creatorUrl: '', category: '',
      description: '', videoCount: '', thumbnailVideoId: '',
    });
  });
});

describe('community videos helpers and fetchers', () => {
  it('exposes categories/reasons and strict YouTube parsing, URLs and formatters', () => {
    expect(VIDEO_CATEGORIES.map((entry) => entry.id)).toEqual(['guides', 'builds', 'runs', 'news', 'community']);
    expect(VIDEO_CATEGORIES.map((entry) => entry.label)).toEqual([
      'Guides', 'Builds & Combos', 'Runs & Boss Fights', 'News & Trailers', 'Community',
    ]);
    expect(VIDEO_CATEGORIES.every((entry) => !('description' in entry))).toBe(true);
    expect(VIDEO_CATEGORY_LABEL).toMatchObject({
      guides: 'Guides', builds: 'Builds & Combos', runs: 'Runs & Boss Fights', news: 'News & Trailers', community: 'Community',
    });
    expect(VIDEO_FLAG_REASONS.map((entry) => entry.id)).toEqual(['outdated', 'wrong-metadata', 'broken-link', 'other']);
    expect(VIDEO_FLAG_REASONS.every((entry) => entry.label.trim().length > 0)).toBe(true);
    expect(isVideoCategory('guides')).toBe(true);
    expect(isVideoCategory('news')).toBe(true);
    expect(isVideoCategory('other')).toBe(false);
    expect(isVideoCategory(null)).toBe(false);

    expect(parseYouTubeId(`  ${VIDEO_ID}  `)).toBe(VIDEO_ID);
    expect(parseYouTubeId(`https://www.youtube.com/watch?v=${VIDEO_ID}&t=30s`)).toBe(VIDEO_ID);
    expect(parseYouTubeId(`https://m.youtube.com/watch?v=${VIDEO_ID}`)).toBe(VIDEO_ID);
    expect(parseYouTubeId(`https://youtu.be/${VIDEO_ID}?si=abc`)).toBe(VIDEO_ID);
    expect(parseYouTubeId(`https://www.youtube.com/shorts/${VIDEO_ID}`)).toBe(VIDEO_ID);
    expect(parseYouTubeId(`https://www.youtube.com/embed/${VIDEO_ID}?rel=0`)).toBe(VIDEO_ID);
    expect(parseYouTubeId(`https://www.youtube.com/live/${VIDEO_ID}`)).toBe(VIDEO_ID);
    expect(parseYouTubeId(`youtube.com/watch?v=${VIDEO_ID}`)).toBe(VIDEO_ID);
    expect(parseYouTubeId('')).toBeNull();
    expect(parseYouTubeId('too-short')).toBeNull();
    expect(parseYouTubeId(`${VIDEO_ID}extra`)).toBeNull();
    expect(parseYouTubeId('https://www.youtube.com/watch?v=short')).toBeNull();
    expect(parseYouTubeId('https://www.youtube.com/@channel')).toBeNull();
    expect(parseYouTubeId('https://youtu.be/')).toBeNull();
    expect(parseYouTubeId('https://vimeo.com/123456')).toBeNull();

    expect(youtubeWatchUrl(VIDEO_ID)).toBe(`https://www.youtube.com/watch?v=${VIDEO_ID}`);
    expect(youtubeThumbnailUrl(VIDEO_ID)).toBe(`https://i.ytimg.com/vi/${VIDEO_ID}/hqdefault.jpg`);
    expect(youtubeMaxThumbnailUrl(VIDEO_ID)).toBe(`https://i.ytimg.com/vi/${VIDEO_ID}/maxresdefault.jpg`);
    expect(youtubeEmbedUrl(VIDEO_ID)).toBe(`https://www.youtube-nocookie.com/embed/${VIDEO_ID}?autoplay=1&rel=0`);

    expect(formatVideoDuration(null)).toBe('');
    expect(formatVideoDuration(undefined)).toBe('');
    expect(formatVideoDuration(Number.NaN)).toBe('');
    expect(formatVideoDuration(-5)).toBe('');
    expect(formatVideoDuration(0)).toBe('0:00');
    expect(formatVideoDuration(59.9)).toBe('0:59');
    expect(formatVideoDuration(60)).toBe('1:00');
    expect(formatVideoDuration(605)).toBe('10:05');
    expect(formatVideoDuration(3600)).toBe('1:00:00');
    expect(formatVideoDuration(3725)).toBe('1:02:05');

    expect(formatVideoDate(null)).toBe('');
    expect(formatVideoDate(undefined)).toBe('');
    expect(formatVideoDate('')).toBe('');
    expect(formatVideoDate('2026-11-02')).toBe('Nov 2, 2026');
    expect(formatVideoDate('2026-12-31')).toBe('Dec 31, 2026');
    expect(formatVideoDate('2026-01-15T23:00:00.000Z')).toBe('Jan 15, 2026');
    expect(formatVideoDate('2026-02-30')).toBe('');
    expect(formatVideoDate('not-a-date')).toBe('');
  });

  it('fetches live/fallback catalogs, validates records and picks the right source', async () => {
    const calls: string[] = [];
    const liveFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      calls.push(url);
      if (url === 'https://api.example/v1/videos') {
        return videoJsonResponse({
          ok: true,
          videos: [
            { ...SAMPLE_VIDEO, description: '  Trimmed.  ', creatorUrl: 'ftp://bad-url', durationSeconds: 605.9, tags: ['a', 'a', '', 'b'] },
            { ...SAMPLE_VIDEO, id: VIDEO_ID, title: 'Duplicate id' },
            { ...SAMPLE_VIDEO, id: 'bad-id', title: 'Bad id' },
            { ...SAMPLE_VIDEO, id: 'abcdefghijk', category: 'nope' },
            { ...SAMPLE_VIDEO, id: 'abcdefghijl', title: '' },
          ],
        });
      }
      return videoJsonResponse({ ok: false }, 500);
    }) as unknown as typeof fetch;

    const live = await fetchLiveVideos({ apiBaseUrl: 'https://api.example/', fetchImpl: liveFetch });
    expect(live?.videos).toHaveLength(1);
    expect(live?.series).toEqual([]);
    expect(live!.videos[0]).toMatchObject({
      id: VIDEO_ID,
      title: SAMPLE_VIDEO.title,
      creator: SAMPLE_VIDEO.creator,
      creatorUrl: null,
      description: 'Trimmed.',
      category: 'guides',
      durationSeconds: 605,
      recordedOn: '2026-11-02',
      tags: ['a', 'b'],
      addedAt: 1767225600000,
      updatedAt: 1767225600000,
    });

    expect(await fetchLiveVideos({ apiBaseUrl: '', fetchImpl: liveFetch })).toBeNull();
    expect(await fetchLiveVideos({
      apiBaseUrl: 'https://api.example',
      fetchImpl: (async () => videoJsonResponse({ ok: true, videos: [] })) as unknown as typeof fetch,
    })).toEqual({ videos: [], series: [] });
    expect(await fetchLiveVideos({
      apiBaseUrl: 'https://api.example',
      fetchImpl: (async () => videoJsonResponse({ ok: true, videos: [{ id: 'bad' }] })) as unknown as typeof fetch,
    })).toEqual({ videos: [], series: [] });
    expect(await fetchLiveVideos({
      apiBaseUrl: 'https://api.example',
      fetchImpl: (async () => videoJsonResponse({ ok: true })) as unknown as typeof fetch,
    })).toBeNull();
    expect(await fetchLiveVideos({
      apiBaseUrl: 'https://api.example',
      fetchImpl: (async () => videoJsonResponse({ ok: true, videos: 'nope' })) as unknown as typeof fetch,
    })).toBeNull();
    expect(await fetchLiveVideos({
      apiBaseUrl: 'https://api.example',
      fetchImpl: (async () => videoJsonResponse({ ok: false }, 503)) as unknown as typeof fetch,
    })).toBeNull();
    expect(await fetchLiveVideos({
      apiBaseUrl: 'https://api.example',
      fetchImpl: (async () => { throw new Error('offline'); }) as unknown as typeof fetch,
    })).toBeNull();

    const fallbackCalls: string[] = [];
    const fallbackFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      fallbackCalls.push(url);
      return videoJsonResponse({ version: 1, videos: [SAMPLE_VIDEO] });
    }) as unknown as typeof fetch;
    const fallback = await fetchFallbackVideos({ baseUrl: 'https://site.test/app/', fetchImpl: fallbackFetch });
    expect(fallback.videos).toHaveLength(1);
    expect(fallback.series).toEqual([]);
    expect(fallback.videos[0]).toMatchObject({ id: VIDEO_ID, title: SAMPLE_VIDEO.title, category: 'guides' });
    expect(fallbackCalls[0]).toBe('https://site.test/app/data/videos.json');
    expect(await fetchFallbackVideos({ baseUrl: 'https://site.test/', fetchImpl: (async () => videoJsonResponse({}, 404)) as unknown as typeof fetch })).toEqual({ videos: [], series: [] });
    expect(await fetchFallbackVideos({ baseUrl: 'https://site.test/', fetchImpl: (async () => { throw new Error('offline'); }) as unknown as typeof fetch })).toEqual({ videos: [], series: [] });
    expect(await fetchFallbackVideos({ baseUrl: 'https://site.test/', fetchImpl: (async () => videoJsonResponse({ version: 1, videos: [{ id: 'x' }] })) as unknown as typeof fetch })).toEqual({ videos: [], series: [] });

    const liveFirst = await fetchVideosWithFallback({
      apiBaseUrl: 'https://api.example',
      baseUrl: 'https://site.test/',
      fetchImpl: (async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith('/v1/videos')) return videoJsonResponse({ ok: true, videos: [{ ...SAMPLE_VIDEO, title: 'Live' }] });
        return videoJsonResponse({ version: 1, videos: [{ ...SAMPLE_VIDEO, title: 'Fallback' }] });
      }) as unknown as typeof fetch,
    });
    expect(liveFirst.source).toBe('live');
    expect(liveFirst.videos[0].title).toBe('Live');
    expect(liveFirst.series).toEqual([]);

    // A successful empty live catalog stays live/empty and never resurrects fallback videos.
    const liveEmpty = await fetchVideosWithFallback({
      apiBaseUrl: 'https://api.example',
      baseUrl: 'https://site.test/',
      fetchImpl: (async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith('/v1/videos')) return videoJsonResponse({ ok: true, videos: [] });
        throw new Error('fallback should not be fetched for a live-empty catalog');
      }) as unknown as typeof fetch,
    });
    expect(liveEmpty).toEqual({ videos: [], series: [], source: 'live' });

    const fallbackSecond = await fetchVideosWithFallback({
      apiBaseUrl: 'https://api.example',
      baseUrl: 'https://site.test/',
      fetchImpl: (async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith('/v1/videos')) return videoJsonResponse({ ok: false }, 500);
        return videoJsonResponse({ version: 1, videos: [{ ...SAMPLE_VIDEO, title: 'Fallback' }] });
      }) as unknown as typeof fetch,
    });
    expect(fallbackSecond.source).toBe('fallback');
    expect(fallbackSecond.videos[0].title).toBe('Fallback');
    expect(fallbackSecond.series).toEqual([]);

    const none = await fetchVideosWithFallback({
      apiBaseUrl: 'https://api.example',
      baseUrl: 'https://site.test/',
      fetchImpl: (async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith('/v1/videos')) return videoJsonResponse({ ok: false }, 500);
        return videoJsonResponse({ version: 1, videos: [] });
      }) as unknown as typeof fetch,
    });
    expect(none).toEqual({ videos: [], series: [], source: 'none' });
  });

  it('flags videos only for signed-in accounts with reason validation, bearer auth and safe errors', async () => {
    const signedOutFetch = vi.fn(async () => videoJsonResponse({ ok: true })) as unknown as typeof fetch;
    const signedOut = await flagVideo(VIDEO_ID, 'outdated', undefined, {
      apiBaseUrl: 'https://api.example', fetchImpl: signedOutFetch, storage: makeStorage(),
    });
    expect(signedOut).toEqual({ ok: false, error: 'Sign in to flag a video', status: 401 });
    expect(signedOutFetch).not.toHaveBeenCalled();

    const storage = makeSignedInStorage();
    const now = () => Date.parse('2026-12-31T00:00:00.000Z');
    const calls: { url: string; init?: RequestInit }[] = [];
    const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      calls.push({ url, init });
      if (url.endsWith('/flag')) return videoJsonResponse({ ok: true, flagged: true });
      return videoJsonResponse({ ok: false }, 500);
    }) as unknown as typeof fetch;

    const badId = await flagVideo('bad', 'outdated', undefined, { apiBaseUrl: 'https://api.example', fetchImpl, storage, now });
    expect(badId).toMatchObject({ ok: false, status: 400 });
    const badReason = await flagVideo(VIDEO_ID, 'not-a-reason', undefined, { apiBaseUrl: 'https://api.example', fetchImpl, storage, now });
    expect(badReason).toMatchObject({ ok: false, status: 400 });
    expect(calls).toHaveLength(0);

    const flagged = await flagVideo(VIDEO_ID, 'outdated', '  Before the   patch  ', {
      apiBaseUrl: 'https://api.example', fetchImpl, storage, now,
    });
    expect(flagged).toEqual({ ok: true, status: 200 });
    expect(calls[0].url).toBe(`https://api.example/v1/videos/${VIDEO_ID}/flag`);
    expect(calls[0].init?.method).toBe('POST');
    expect(calls[0].init?.cache).toBe('no-store');
    const headers = calls[0].init?.headers as Record<string, string>;
    expect(headers.Authorization).toBe('Bearer acct-token-123');
    expect(headers['Content-Type']).toBe('application/json');
    expect(JSON.parse(String(calls[0].init?.body))).toEqual({ reason: 'outdated', note: 'Before the patch' });

    const noNote = await flagVideo(VIDEO_ID, 'broken-link', '   ', {
      apiBaseUrl: 'https://api.example', fetchImpl, storage, now,
    });
    expect(noNote.ok).toBe(true);
    expect(JSON.parse(String(calls[1].init?.body))).toEqual({ reason: 'broken-link' });

    const rateLimited = await flagVideo(VIDEO_ID, 'other', undefined, {
      apiBaseUrl: 'https://api.example',
      storage,
      now,
      fetchImpl: (async () => videoJsonResponse({ ok: false, error: 'rate_limited', message: `Too many ${'acct-token-123'}` }, 429)) as unknown as typeof fetch,
    });
    expect(rateLimited).toMatchObject({ ok: false, status: 429 });
    expect(rateLimited.error).toBe('Too many [redacted]');

    const notFound = await flagVideo(VIDEO_ID, 'other', undefined, {
      apiBaseUrl: 'https://api.example',
      storage,
      now,
      fetchImpl: (async () => videoJsonResponse({}, 404)) as unknown as typeof fetch,
    });
    expect(notFound).toMatchObject({ ok: false, status: 404, error: 'Video not found.' });

    const serverError = await flagVideo(VIDEO_ID, 'other', undefined, {
      apiBaseUrl: 'https://api.example',
      storage,
      now,
      fetchImpl: (async () => ({ ok: false, status: 500, json: async () => { throw new Error('bad'); } })) as unknown as typeof fetch,
    });
    expect(serverError).toMatchObject({ ok: false, status: 500, error: 'Service unavailable. Try again shortly.' });

    const network = await flagVideo(VIDEO_ID, 'other', undefined, {
      apiBaseUrl: 'https://api.example',
      storage,
      now,
      fetchImpl: (async () => { throw new Error('offline'); }) as unknown as typeof fetch,
    });
    expect(network).toMatchObject({ ok: false, status: 0 });
    expect(network.error).toMatch(/Could not reach/i);

    const disabled = await flagVideo(VIDEO_ID, 'other', undefined, {
      apiBaseUrl: '', fetchImpl, storage, now,
    });
    expect(disabled).toMatchObject({ ok: false, status: 0 });
  });
});

describe('videos admin UI render', () => {
  it('renders the Community videos and Video series section shells without native title attributes', () => {
    const html = renderToStaticMarkup(createElement(VideosAdmin, {
      apiBase: 'https://api.example',
      token: 'admin-token',
      refreshKey: 0,
      onUnauthorized: () => {},
    }));
    expect(html).toContain('Community videos');
    expect(html).toContain('Add video');
    expect(html).toContain('Loading community videos');
    expect(html).toContain('Video series');
    expect(html).toContain('Add series');
    expect(html).toContain('Loading video series');
    expect(html).toContain('owner-video-series');
    expect(html).not.toMatch(/\stitle="/);
  });
});

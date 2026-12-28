import { describe, expect, it, vi } from 'vitest';
import {
  AUTH_STORAGE_KEY, loadAuthSession, saveAuthSession, type AuthSession,
} from './accountApi';
import {
  SUBMISSION_EDIT_LINKS_KEY, buildRevisionPayload, checkRevisionPayloadSize, createSubmissionRevision,
  describeRevisionError, describeRevisionOpenState, getOwnSubmission, getSubmissionEditLink,
  listOwnSubmissions, loadSubmissionEditLinks, metaStateFromSubmissionSource, pickRevisionBase,
  revisionStatusLabel, revisionStatusTone, saveSubmissionEditLink, submitAtlasSubmissionAuthed,
  type OwnedRevision, type OwnedSubmissionDetail, type OwnedSubmissionDetailResponse, type RevisionApiOptions,
} from './revisionApi';
import type { AtlasSubmitRequest } from './iruApi';
import { makeTestBuild } from '../features/playbook/playbookTestFixtures';
import type { Build } from './types';

function makeStorage() {
  const entries = new Map<string, string>();
  return {
    entries,
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: (key: string, value: string) => { entries.set(key, value); },
    removeItem: (key: string) => { entries.delete(key); },
  };
}

const SESSION: AuthSession = {
  token: 'session-token-abc',
  expiresAt: '2099-01-01T00:00:00.000Z',
  user: { id: 'usr_abc123', username: 'alice_01', displayName: 'Alice', createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z' },
};

function signedInStorage() {
  const storage = makeStorage();
  saveAuthSession(SESSION, storage);
  return storage;
}

function jsonResponse(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: new Headers(),
    json: async () => body,
  } as unknown as Response;
}

interface Call { url: string; init?: RequestInit }

function mockFetch(handler: (url: string, init?: RequestInit) => Response | Promise<Response>) {
  const calls: Call[] = [];
  const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, init });
    return handler(url, init);
  }) as unknown as typeof fetch;
  return { fetchImpl, calls };
}

function headersOf(init?: RequestInit): Record<string, string> {
  return (init?.headers ?? {}) as Record<string, string>;
}

const LIST_BODY = {
  ok: true,
  submissions: [{
    id: 'sub_owned001',
    title: 'Cleric Angel Wall',
    status: 'approved',
    slug: 'cleric-angel-wall',
    reviewerNote: 'Nice build',
    approvedAt: '2026-12-20T00:00:00.000Z',
    createdAt: '2026-12-19T00:00:00.000Z',
    updatedAt: '2026-12-20T00:00:00.000Z',
    revisionNumber: 2,
    openRevision: { id: 'rev_open1', status: 'pending', revisionNumber: 3, createdAt: '2026-12-22T00:00:00.000Z', updatedAt: '2026-12-22T00:00:00.000Z', reviewerNote: null },
    latestRevision: { id: 'rev_open1', status: 'pending', revisionNumber: 3, title: 'Cleric Angel Wall v3', createdAt: '2026-12-22T00:00:00.000Z', updatedAt: '2026-12-22T00:00:00.000Z', reviewerNote: null, reviewedAt: null, approvedAt: null },
  }],
  count: 1,
  hasMore: false,
  limit: 50,
  offset: 0,
};

describe('owned submissions client', () => {
  it('lists owned submissions with the session bearer and paging query', async () => {
    const storage = signedInStorage();
    const { fetchImpl, calls } = mockFetch(() => jsonResponse(LIST_BODY));
    const res = await listOwnSubmissions({ limit: 50, offset: 25 }, { apiBaseUrl: 'https://api.example/', storage, fetchImpl });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(calls[0].url).toBe('https://api.example/v1/me/submissions?limit=50&offset=25');
    expect(headersOf(calls[0].init).Authorization).toBe('Bearer session-token-abc');
    expect(calls[0].init?.cache).toBe('no-store');
    expect(res.data.submissions[0]).toMatchObject({
      id: 'sub_owned001', title: 'Cleric Angel Wall', status: 'approved', slug: 'cleric-angel-wall', revisionNumber: 2,
    });
    expect(res.data.submissions[0].openRevision).toMatchObject({ id: 'rev_open1', status: 'pending', revisionNumber: 3 });
    expect(res.data.submissions[0].latestRevision).toMatchObject({ id: 'rev_open1', title: 'Cleric Angel Wall v3' });
    expect(res.data.hasMore).toBe(false);
  });

  it('requires a signed-in session and clears it on 401', async () => {
    const storage = makeStorage();
    const { fetchImpl, calls } = mockFetch(() => jsonResponse(LIST_BODY));
    const notSignedIn = await listOwnSubmissions({}, { apiBaseUrl: 'https://api.example', storage, fetchImpl });
    expect(notSignedIn).toMatchObject({ ok: false, error: 'not_signed_in', sessionExpired: true });
    expect(calls).toHaveLength(0);

    const expired = signedInStorage();
    const rejected = mockFetch(() => jsonResponse({ ok: false, error: 'invalid_session', message: 'Session expired.' }, 401));
    const res = await listOwnSubmissions({}, { apiBaseUrl: 'https://api.example', storage: expired, fetchImpl: rejected.fetchImpl });
    expect(res).toMatchObject({ ok: false, error: 'invalid_session', status: 401, sessionExpired: true });
    expect(loadAuthSession(expired)).toBeNull();
    expect(expired.entries.has(AUTH_STORAGE_KEY)).toBe(false);
  });

  it('loads one owned submission with live fields and newest-first revisions', async () => {
    const storage = signedInStorage();
    const build = makeTestBuild({ id: 'build_owned', name: 'Cleric Wall' });
    const { fetchImpl, calls } = mockFetch(() => jsonResponse({
      ok: true,
      submission: {
        id: 'sub_owned001', title: 'Cleric Wall', status: 'needs_changes', slug: null, credit: 'Alice', era: 'story',
        summary: 'Old summary', strategy: 'Old strategy', tags: ['tanky'], extras: { realmDepth: 60 }, meta: { title: 'Cleric Wall' },
        build, evidence: null, reviewerNote: 'Fix notes', reviewer: 'Owner', reviewedAt: '2026-12-21T00:00:00.000Z', approvedAt: null,
        createdAt: '2026-12-19T00:00:00.000Z', updatedAt: '2026-12-21T00:00:00.000Z', revisionNumber: 1,
        revisionHistory: [], openRevision: null,
      },
      revisions: [{
        id: 'rev_1', submissionId: 'sub_owned001', revisionNumber: 2, status: 'needs_changes', title: 'Cleric Wall v2',
        credit: 'Alice', era: 'story', summary: 'New summary', strategy: 'New strategy', tags: ['tanky'], extras: { turnOrder: 'Shield first' },
        meta: { title: 'Cleric Wall v2' }, build, evidence: null, reviewerNote: 'Fix notes', reviewer: 'Owner',
        reviewedAt: '2026-12-21T00:00:00.000Z', approvedAt: null, createdAt: '2026-12-20T00:00:00.000Z', updatedAt: '2026-12-21T00:00:00.000Z',
      }],
    }));
    const res = await getOwnSubmission('sub_owned001', { apiBaseUrl: 'https://api.example', storage, fetchImpl });
    expect(calls[0].url).toBe('https://api.example/v1/me/submissions/sub_owned001');
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.data.submission.title).toBe('Cleric Wall');
    expect(res.data.submission.build?.id).toBe('build_owned');
    expect(res.data.revisions[0]).toMatchObject({ id: 'rev_1', revisionNumber: 2, status: 'needs_changes', title: 'Cleric Wall v2' });

    const missing = mockFetch(() => jsonResponse({ ok: false, error: 'submission_not_found', message: 'Submission not found.' }, 404));
    const notFound = await getOwnSubmission('sub_other', { apiBaseUrl: 'https://api.example', storage, fetchImpl: missing.fetchImpl });
    expect(notFound).toMatchObject({ ok: false, status: 404, error: 'submission_not_found' });
  });

  it('creates a revision with the mapped payload and surfaces 409 open_revision_exists + 429 retryAfter', async () => {
    const storage = signedInStorage();
    const build = makeTestBuild();
    const { fetchImpl, calls } = mockFetch((url) => {
      if (url.includes('sub_open')) {
        return jsonResponse({ ok: false, error: 'open_revision_exists', message: 'Open revision exists.', openRevision: { id: 'rev_old', status: 'in_review', revisionNumber: 4, createdAt: '2026-12-22T00:00:00.000Z', updatedAt: '2026-12-22T00:00:00.000Z', reviewerNote: null } }, 409);
      }
      if (url.includes('sub_limited')) {
        return jsonResponse({ ok: false, error: 'rate_limited', message: 'Too many requests.', retryAfter: 45 }, 429);
      }
      return jsonResponse({
        ok: true,
        revision: {
          id: 'rev_new', submissionId: 'sub_owned001', revisionNumber: 3, status: 'pending', title: 'T', credit: 'C', era: 'story',
          summary: 'S', strategy: 'Strat', tags: [], extras: {}, meta: {}, build, evidence: null, reviewerNote: null, reviewer: null,
          reviewedAt: null, approvedAt: null, createdAt: '2026-12-23T00:00:00.000Z', updatedAt: '2026-12-23T00:00:00.000Z',
        },
      }, 201);
    });
    const res = await createSubmissionRevision('sub_owned001', {
      build, title: 'Title', credit: 'Credit', era: 'story', summary: 'Summary', strategy: 'Strategy',
      tags: ['tanky'], extras: { turnOrder: 'First' }, evidence: null, turnstileToken: 'tok-1',
    }, { apiBaseUrl: 'https://api.example', storage, fetchImpl });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.data.revision).toMatchObject({ id: 'rev_new', revisionNumber: 3, status: 'pending' });
    expect(calls[0].url).toBe('https://api.example/v1/me/submissions/sub_owned001/revisions');
    expect(calls[0].init?.method).toBe('POST');
    expect(JSON.parse(String(calls[0].init?.body))).toMatchObject({
      title: 'Title', credit: 'Credit', era: 'story', summary: 'Summary', strategy: 'Strategy',
      tags: ['tanky'], extras: { turnOrder: 'First' }, evidence: null, turnstileToken: 'tok-1',
    });

    const conflict = await createSubmissionRevision('sub_open', { build }, { apiBaseUrl: 'https://api.example', storage, fetchImpl });
    expect(conflict).toMatchObject({ ok: false, status: 409, error: 'open_revision_exists' });
    if (!conflict.ok) {
      expect(conflict.openRevision).toMatchObject({ id: 'rev_old', status: 'in_review', revisionNumber: 4 });
      expect(describeRevisionError(conflict)).toContain('Revision v4 is already awaiting review');
    }

    const limited = await createSubmissionRevision('sub_limited', { build }, { apiBaseUrl: 'https://api.example', storage, fetchImpl });
    expect(limited).toMatchObject({ ok: false, status: 429, error: 'rate_limited', retryAfter: 45 });
    if (!limited.ok) expect(describeRevisionError(limited)).toContain('45s');
  });

  it('returns disabled without a base URL and maps revision error codes to readable copy', async () => {
    const disabled = await listOwnSubmissions({}, { apiBaseUrl: '', fetchImpl: mockFetch(() => jsonResponse(LIST_BODY)).fetchImpl });
    expect(disabled).toMatchObject({ ok: false, disabled: true });

    expect(describeRevisionError({ ok: false, error: 'network_error' })).toContain('Network unavailable');
    expect(describeRevisionError({ ok: false, error: 'turnstile_failed' })).toContain('Verification failed');
    expect(describeRevisionError({ ok: false, error: 'content_rejected' })).toContain('content checks');
    expect(describeRevisionError({ ok: false, error: 'payload_too_large' })).toContain('too large');
    expect(describeRevisionError({ ok: false, error: 'invalid_revision', fieldErrors: { title: 'Is required.' } })).toBe('Is required.');
    expect(describeRevisionError({ ok: false, error: 'invalid_session' })).toContain('session expired');
    expect(describeRevisionError({ ok: false, error: 'submission_not_found' })).toContain('not found');
  });
});

describe('auth-aware public submission', () => {
  const request = (): AtlasSubmitRequest => ({
    build: makeTestBuild({ id: 'build_submit1', name: 'Cleric Wall' }),
    meta: { title: 'Cleric Wall', credit: 'Alice', era: 'story', summary: 'Summary', strategy: 'Strategy' },
    turnstileToken: 'tok',
  });

  it('adds Authorization only when signed in and keeps guest submissions anonymous', async () => {
    const storage = signedInStorage();
    const body = { ok: true, submission: { id: 'sub_new01', status: 'pending', slug: null, meta: { title: 'Cleric Wall' } } };
    const { fetchImpl, calls } = mockFetch(() => jsonResponse(body, 201));
    const authed = await submitAtlasSubmissionAuthed(request(), { apiBaseUrl: 'https://api.example', storage, fetchImpl });
    expect(authed.ok).toBe(true);
    if (authed.ok) expect(authed.submission.id).toBe('sub_new01');
    expect(headersOf(calls[0].init).Authorization).toBe('Bearer session-token-abc');
    expect(calls[0].url).toBe('https://api.example/v1/atlas/submissions');

    const guestStorage = makeStorage();
    const guest = await submitAtlasSubmissionAuthed(request(), { apiBaseUrl: 'https://api.example', storage: guestStorage, fetchImpl });
    expect(guest.ok).toBe(true);
    expect(headersOf(calls[1].init).Authorization).toBeUndefined();
  });

  it('clears the session and returns invalid_session on a rejected bearer (never falls back to guest)', async () => {
    const storage = signedInStorage();
    const { fetchImpl, calls } = mockFetch(() => jsonResponse({ ok: false, error: 'invalid_session', message: 'Session expired.' }, 401));
    const res = await submitAtlasSubmissionAuthed(request(), { apiBaseUrl: 'https://api.example', storage, fetchImpl });
    expect(calls).toHaveLength(1);
    expect(res).toMatchObject({ ok: false, status: 401, error: 'invalid_session', reasonCode: 'invalid_session' });
    expect(loadAuthSession(storage)).toBeNull();
  });
});

describe('revision form mapping + edit state', () => {
  it('builds the revision payload with extras (null clears removed values) and checks size limits', () => {
    const build = makeTestBuild({ id: 'build_payload', name: 'Cleric Wall' });
    const { payload, sizeError } = buildRevisionPayload({
      meta: {
        title: '  Cleric Wall v2  ', credit: 'Alice', stage: 'post-story', rd: '90', tags: ['tanky', 'not-a-tag', 'budget'],
        summary: 'Summary text', strategy: 'Strategy text', turnOrder: 'Shield first', macros: '', statPriorities: 'Defense',
        contentWarnings: ['Flashing lights'], experimental: true, plannerUrl: '', sourceUrl: '',
      },
      build,
      evidence: { kind: 'simulated', score: 80, generatedAt: '2026-12-23T00:00:00.000Z' },
      turnstileToken: 'tok',
    });
    expect(sizeError).toBeNull();
    expect(payload).toMatchObject({
      build, title: 'Cleric Wall v2', credit: 'Alice', era: 'post-story', summary: 'Summary text', strategy: 'Strategy text',
      tags: ['tanky', 'budget'], turnstileToken: 'tok',
    });
    expect(payload.extras).toMatchObject({
      turnOrder: 'Shield first', macros: null, statPriorities: 'Defense', matchups: null,
      contentWarnings: ['Flashing lights'], realmDepth: 90, experimental: true, plannerUrl: null, sourceUrl: null,
    });
    expect(payload.evidence).toMatchObject({ kind: 'simulated', score: 80 });

    const huge: Build = { ...build, notes: 'x'.repeat(140000) };
    const oversized = buildRevisionPayload({ meta: { title: 'T', credit: 'C', stage: 'story', rd: '', tags: [], summary: 'S', strategy: 'S' }, build: huge });
    expect(oversized.sizeError).toContain('too large');
    expect(checkRevisionPayloadSize({ build })).toBeNull();
  });

  it('maps live/revision fields into Submit draft meta state', () => {
    const meta = metaStateFromSubmissionSource({
      title: 'Cleric Wall', credit: 'Alice', era: 'guilds', summary: 'Short summary', strategy: 'Long strategy',
      tags: ['tanky', 'bogus', 'budget'], extras: { turnOrder: 'First', realmDepth: 415, contentWarnings: ['Flashing'], experimental: true },
      meta: { title: 'Cleric Wall' },
    });
    expect(meta).toMatchObject({
      title: 'Cleric Wall', credit: 'Alice', stage: 'guilds', summary: 'Short summary', strategy: 'Long strategy',
      tags: ['tanky', 'budget'], turnOrder: 'First', rd: '415', contentWarnings: ['Flashing'], experimental: true,
    });
  });

  it('picks open revision > needs_changes/declined revision > live content and enforces the one-open-revision lock', () => {
    const build = makeTestBuild({ id: 'build_live', name: 'Live' });
    const revBuild = makeTestBuild({ id: 'build_rev', name: 'Proposed' });
    const submission: OwnedSubmissionDetail = {
      id: 'sub_1', title: 'Live', status: 'approved', slug: 'live', credit: 'Alice', era: 'story', summary: '', strategy: '',
      tags: [], extras: {}, meta: {}, build, evidence: null, reviewerNote: null, reviewer: null, reviewedAt: null, approvedAt: null,
      createdAt: '', updatedAt: '', revisionNumber: 1, revisionHistory: [], openRevision: null,
    };
    const revision = (overrides: Partial<OwnedRevision>): OwnedRevision => ({
      id: 'rev_1', submissionId: 'sub_1', revisionNumber: 2, status: 'needs_changes', title: 'Proposed', credit: 'Alice', era: 'story',
      summary: '', strategy: '', tags: [], extras: {}, meta: {}, build: revBuild, evidence: null, reviewerNote: 'Fix', reviewer: 'Owner',
      reviewedAt: null, approvedAt: null, createdAt: '', updatedAt: '', ...overrides,
    });
    const makeDetail = (overrides: Partial<OwnedSubmissionDetailResponse> = {}): OwnedSubmissionDetailResponse => ({
      submission, revisions: [], ...overrides,
    });

    const live = pickRevisionBase(makeDetail());
    expect(live.kind).toBe('live');
    expect(live.build?.id).toBe('build_live');

    const changes = pickRevisionBase(makeDetail({ revisions: [revision({})] }));
    expect(changes.kind).toBe('needs_changes');
    expect(changes.build?.id).toBe('build_rev');

    const declined = pickRevisionBase(makeDetail({ revisions: [revision({ status: 'declined' })] }));
    expect(declined.kind).toBe('declined');

    const openRev = revision({ id: 'rev_open', revisionNumber: 3, status: 'in_review' });
    const openDetail = makeDetail({
      submission: { ...submission, openRevision: { id: 'rev_open', status: 'in_review', revisionNumber: 3, createdAt: '', updatedAt: '', reviewerNote: null } },
      revisions: [openRev, revision({})],
    });
    const openBase = pickRevisionBase(openDetail);
    expect(openBase.kind).toBe('open');
    expect(openBase.build?.id).toBe('build_rev');

    const openState = describeRevisionOpenState(openDetail);
    expect(openState.canSubmitRevision).toBe(false);
    expect(openState.open).toMatchObject({ id: 'rev_open', revisionNumber: 3 });
    expect(openState.nextRevisionNumber).toBe(4);
    expect(openState.reason).toContain('Revision v3 is awaiting review');

    const freeState = describeRevisionOpenState(makeDetail({ revisions: [revision({})] }));
    expect(freeState.canSubmitRevision).toBe(true);
    expect(freeState.nextRevisionNumber).toBe(3);
  });

  it('stores local build linkage per submission without touching receipts', () => {
    const storage = makeStorage();
    expect(getSubmissionEditLink('sub_1', storage)).toBeNull();
    saveSubmissionEditLink({ submissionId: 'sub_1', buildId: 'build_local1', title: 'Cleric Wall', linkedAt: '2026-12-23T00:00:00.000Z' }, storage);
    expect(getSubmissionEditLink('sub_1', storage)).toEqual({
      submissionId: 'sub_1', buildId: 'build_local1', title: 'Cleric Wall', linkedAt: '2026-12-23T00:00:00.000Z',
    });
    expect(storage.entries.has(SUBMISSION_EDIT_LINKS_KEY)).toBe(true);
    storage.setItem(SUBMISSION_EDIT_LINKS_KEY, '{bad json');
    expect(loadSubmissionEditLinks(storage)).toEqual({});
  });

  it('maps revision status labels and tones', () => {
    expect(revisionStatusLabel('pending')).toBe('Pending');
    expect(revisionStatusLabel('in_review')).toBe('In review');
    expect(revisionStatusLabel('needs_changes')).toBe('Needs changes');
    expect(revisionStatusTone('in_review')).toBe('review');
    expect(revisionStatusTone('approved')).toBe('approved');
    expect(revisionStatusTone('pending', true)).toBe('declined');
  });
});

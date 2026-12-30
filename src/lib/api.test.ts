import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  AUTH_STORAGE_KEY, backupSync, changePassword, clearAuthSession, deleteBuild, describeAccountError, getBackupUsage,
  getBuild, getBuildVersion, getTrashItem, importBuilds, listBuildVersions, listBuilds, listTrash, loadAuthSession, login,
  logout, me, normalizeAccountLimits, pruneAuthSession, purgeTrashItem, putBuild, recover, register, restoreBuild,
  saveAuthSession, subscribeAuthSession, validateDisplayName, validatePassword, validateUsername,
} from './accountApi';
import type { AccountUser, AuthSession } from './accountApi';
import {
  DEFAULT_ATLAS_REPO, IRU_API_CACHE_PREFIX, IRU_API_CACHE_TTL_MS, IRU_PENDING_CACHE_KEY, atlasPendingUrl,
  atlasSubmissionUrl, atlasSubmissionVoteUrl, atlasSubmissionsUrl, atlasVoteUrl, atlasVotesByIdsUrl,
  atlasVotesUrl, castAtlasVote, checkAtlasHealth, clearAtlasBallot, clearIruApiCache,
  fetchAtlasApprovedSubmissions, fetchAtlasPending, fetchAtlasSubmission, fetchAtlasVote, fetchAtlasVotes,
  fetchAtlasVotesByIds, fetchWithTimeout, getIruApiBaseUrl, getIruApiConfig, iruPendingCacheKey,
  iruVoteCacheKey, loadAtlasBallot, netScore, normalizeApiBaseUrl, normalizeBackendSubmission,
  normalizeReactions, normalizeSubmissionVote, normalizeVoteEntry, reactionEntries, reactionTotal,
  readAtlasPendingCache, resetIruApiState, resolveApiConfigUrl, saveAtlasBallot, submitAtlasSubmission,
} from './iruApi';
import type { CacheStorage, PendingPreview, PendingSubmission } from './iruApi';
import { createMemoryKvBackend, type IdbKvBackend } from './idbStore';

function makeCache(): IdbKvBackend {
  return createMemoryKvBackend();
}

async function cacheKeys(cache: IdbKvBackend): Promise<string[]> {
  return (await cache.entries()).map(([key]) => key);
}

async function cacheHas(cache: IdbKvBackend, key: string): Promise<boolean> {
  return (await cache.get(key)) !== null;
}

function makeStorage(): CacheStorage & { entries: Map<string, string> } {
  const entries = new Map<string, string>();
  return {
    entries,
    getItem: (key) => entries.get(key) ?? null,
    setItem: (key, value) => { entries.set(key, value); },
    removeItem: (key) => { entries.delete(key); },
    key: (index) => [...entries.keys()][index] ?? null,
    get length() { return entries.size; },
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => null },
    json: async () => body,
  } as unknown as Response;
}

function badJsonResponse(status = 200): Response {
  return { ok: status >= 200 && status < 300, status, json: async () => { throw new SyntaxError('Unexpected token'); } } as unknown as Response;
}

interface FetchCall {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: unknown;
  init?: RequestInit;
}

function mockFetch(handler: (call: FetchCall) => Response | Promise<Response>): { fetchImpl: typeof fetch; calls: FetchCall[] } {
  const calls: FetchCall[] = [];
  const fetchImpl = ((input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const headers: Record<string, string> = {};
    if (init?.headers && typeof init.headers === 'object' && !Array.isArray(init.headers)) {
      for (const [key, value] of Object.entries(init.headers as Record<string, string>)) headers[key] = value;
    }
    let body: unknown;
    if (typeof init?.body === 'string') {
      try { body = JSON.parse(init.body); } catch { body = init.body; }
    }
    const call: FetchCall = { url, method: init?.method ?? 'GET', headers, body, init };
    calls.push(call);
    return Promise.resolve(handler(call));
  }) as typeof fetch;
  return { fetchImpl, calls };
}

const hangingFetch = ((_input: RequestInfo | URL, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
  init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
})) as typeof fetch;

const ZERO_FIELDS = { heart: 0, laugh: 0, hooray: 0, confused: 0, rocket: 0, eyes: 0 };
const EMPTY_REACTIONS = { up: 0, down: 0, ...ZERO_FIELDS };
function voteRaw(issueNumber: number, overrides: Record<string, unknown> = {}) {
  const up = typeof overrides.up === 'number' ? overrides.up : 3;
  const down = typeof overrides.down === 'number' ? overrides.down : 1;
  return {
    issueNumber, up, down, ...ZERO_FIELDS, total: up + down, net: up - down,
    capturedAt: '2026-12-22T12:00:00.000Z', stale: false, ...overrides,
  };
}

function pendingItemRaw(issueNumber: number, overrides: Record<string, unknown> = {}) {
  return {
    issueNumber,
    title: `Issue title ${issueNumber}`,
    url: `https://github.com/IrulanSB/siralim-atlas/issues/${issueNumber}`,
    htmlUrl: `https://github.com/IrulanSB/siralim-atlas/issues/${issueNumber}`,
    author: 'octocat',
    createdAt: '2026-12-20T10:00:00.000Z',
    updatedAt: '2026-12-21T10:00:00.000Z',
    comments: 2,
    labels: ['submission', 'status:pending'],
    votes: voteRaw(issueNumber),
    preview: {
      formatVersion: 2, submissionId: 'sub_abc123', title: `Pending Title ${issueNumber}`,
      name: `Pending Build ${issueNumber}`, credit: 'Fixture Author', author: 'Fixture Author',
      stage: 'story', specializationId: 'spec:evoker', specName: 'Evoker', rd: 55, testedRd: 55,
      tags: ['beginner-friendly', 'budget'], experimental: false,
      summary: 'A compact preview summary.', description: 'A compact preview summary.',
      strategy: 'Open with shields then burn.',
      commentary: { turnOrder: 'Shield first.', contentWarnings: ['Flashing effects.'] },
      partyCount: 2,
      party: [
        { creatureId: 'creature:fixture-a', fusionId: 'creature:fixture-b' },
        { creatureId: 'creature:fixture-c', fusionId: null },
      ],
    },
    ...overrides,
  };
}

const NATIVE_BASE = 'https://mock-api.test';
function nativeBuild() {
  return {
    id: 'build_1', name: 'Native Build', createdAt: '2026-12-20T00:00:00.000Z', updatedAt: '2026-12-20T00:00:00.000Z',
    dataVersion: '2026-12-19', notes: '', specializationId: 'spec:evoker', party: [], perkRanks: {}, anointments: [],
    ascensionAllSpecs: false, relics: [], cardTargets: {}, guildTargets: {},
  } as unknown as Parameters<typeof submitAtlasSubmission>[0]['build'];
}

const BASE = 'https://mock.iru.test';
const NOW = Date.parse('2026-12-27T12:00:00.000Z');
const FUTURE = '2027-01-26T12:00:00.000Z';
const PAST = '2026-12-26T12:00:00.000Z';
const USER: AccountUser = {
  id: 'usr_0123456789abcdef01234567', username: 'builder_01', displayName: 'Builder',
  createdAt: '2026-12-27T00:00:00.000Z', updatedAt: '2026-12-27T00:00:00.000Z',
};
const BASE_OPTIONS = { apiBaseUrl: BASE, now: () => NOW, timeoutMs: 1000 };

describe('reaction helpers', () => {
  it('normalizes reaction inputs defensively and computes total/net', () => {
    const fromArray = normalizeReactions([
      { content: '+1' }, { content: '+1' }, { content: '-1' }, { content: 'heart' },
      { content: 'rocket' }, { content: 'bogus' }, { content: 'eyes' },
    ]);
    expect(fromArray).toEqual({ up: 2, down: 1, heart: 1, laugh: 0, hooray: 0, confused: 0, rocket: 1, eyes: 1 });
    expect(netScore(fromArray)).toBe(1);
    expect(reactionTotal(fromArray)).toBe(6);
    expect(normalizeReactions(['+1', '-1', '-1', 'laugh'])).toMatchObject({ up: 1, down: 2, laugh: 1 });
    expect(normalizeReactions({ '+1': 5, '-1': 2, heart: 1, eyes: 3 })).toMatchObject({ up: 5, down: 2, eyes: 3 });
    expect(normalizeReactions({ reactions: { up: 4, down: 1, confused: 2 } })).toMatchObject({ up: 4, down: 1, confused: 2 });
    expect(normalizeReactions({ up: -3, down: '2', heart: 1.9, rocket: Number.NaN })).toEqual({ ...EMPTY_REACTIONS, heart: 1 });
    expect(normalizeReactions(null)).toEqual(EMPTY_REACTIONS);
  });

});

describe('api config, URL builders and timeout', () => {
  it('validates base URLs and builds config and endpoint URLs', () => {
    expect(normalizeApiBaseUrl('https://mock-api.test/')).toBe('https://mock-api.test');
    expect(normalizeApiBaseUrl('  https://mock-api.test/v1/  ')).toBe('https://mock-api.test/v1');
    expect(normalizeApiBaseUrl('http://127.0.0.1:8787/')).toBe('http://127.0.0.1:8787');
    for (const bad of ['javascript:alert(1)', 'not a url', '', null, undefined]) {
      expect(normalizeApiBaseUrl(bad)).toBe('');
    }
    expect(resolveApiConfigUrl('/siralim-atlas/')).toBe('/siralim-atlas/api-config.json');
    expect(resolveApiConfigUrl('https://example.test/app')).toBe('https://example.test/app/api-config.json');
    expect(resolveApiConfigUrl('./')).toBe('./api-config.json');
    expect(atlasVotesUrl('https://mock-api.test/', [12, 34])).toBe('https://mock-api.test/v1/atlas/votes?issues=12,34');
    expect(atlasVotesUrl('https://mock-api.test', [12, 34], true)).toBe('https://mock-api.test/v1/atlas/votes?issues=12,34&refresh=1');
    expect(atlasVoteUrl('https://mock-api.test/', 12)).toBe('https://mock-api.test/v1/atlas/votes/12');
    expect(atlasVoteUrl('https://mock-api.test', 12, true)).toBe('https://mock-api.test/v1/atlas/votes/12?refresh=1');
    expect(atlasPendingUrl('https://mock-api.test/')).toBe('https://mock-api.test/v1/atlas/pending');
    expect(atlasPendingUrl('https://mock-api.test', true)).toBe('https://mock-api.test/v1/atlas/pending?refresh=1');
  });

  it('loads api-config.json once in memory with no-store and treats invalid configs as disabled', async () => {
    const ok = mockFetch(() => jsonResponse({ apiBaseUrl: 'https://mock-api.test/' }));
    expect(await getIruApiBaseUrl({ fetchImpl: ok.fetchImpl, configUrl: '/app/api-config.json' })).toBe('https://mock-api.test');
    expect(ok.calls).toHaveLength(1);
    expect(ok.calls[0].url).toBe('/app/api-config.json');
    expect(ok.calls[0].init?.cache).toBe('no-store');
    expect(await getIruApiBaseUrl({ fetchImpl: ok.fetchImpl, configUrl: '/app/api-config.json' })).toBe('https://mock-api.test');
    expect(ok.calls).toHaveLength(1);
    expect(await getIruApiBaseUrl({ fetchImpl: ok.fetchImpl, configUrl: '/app/api-config.json', force: true })).toBe('https://mock-api.test');
    expect(ok.calls).toHaveLength(2);

    const cases: [() => Response | Promise<Response>, string][] = [
      [() => jsonResponse({ apiBaseUrl: '' }), ''],
      [() => jsonResponse({}), ''],
      [() => jsonResponse({ apiBaseUrl: 'javascript:alert(1)' }), ''],
      [() => jsonResponse({}, 404), ''],
      [() => badJsonResponse(), ''],
      [() => Promise.reject(new Error('offline')), ''],
    ];
    for (const [handler, expected] of cases) {
      resetIruApiState();
      const mock = mockFetch(handler);
      expect(await getIruApiBaseUrl({ fetchImpl: mock.fetchImpl, configUrl: 'api-config.json' })).toBe(expected);
    }
  });

});

describe('fetchAtlasVotes', () => {
  it('returns null without fetching when disabled, fetches and caches normalized votes, and survives failures', async () => {
    const disabled = mockFetch(() => jsonResponse({}));
    expect(await fetchAtlasVotes([12, 34], { apiBaseUrl: '', fetchImpl: disabled.fetchImpl, storage: makeStorage() })).toBeNull();
    expect(disabled.calls).toHaveLength(0);

    const mock = mockFetch(() => jsonResponse({
      ok: true, votes: {
        12: voteRaw(12, { up: 5, down: 2, heart: 1 }),
        34: voteRaw(34, { up: 1, down: 0, stale: true, warning: 'GitHub request failed; serving stale cached counts.' }),
      },
    }));
    const storage = makeStorage();
    const cache = makeCache();
    const result = await fetchAtlasVotes([12, 34], { apiBaseUrl: 'https://mock-api.test/', fetchImpl: mock.fetchImpl, storage, cache });
    expect(mock.calls[0].url).toBe('https://mock-api.test/v1/atlas/votes?issues=12,34');
    expect(result!['12']).toMatchObject({ issueNumber: 12, up: 5, down: 2, heart: 1, total: 8, net: 3, stale: false });
    expect(result!['34']).toMatchObject({ up: 1, down: 0, net: 1, stale: true });
    expect(await cacheHas(cache, iruVoteCacheKey(12))).toBe(true);
    expect(await cacheHas(cache, iruVoteCacheKey(34))).toBe(true);
    expect(storage.entries.size).toBe(0);

    for (const handler of [
      () => jsonResponse({ ok: false, message: 'nope' }, 500),
      () => badJsonResponse(200),
      () => jsonResponse({ ok: false, votes: { 12: voteRaw(12) } }, 200),
      () => Promise.reject(new Error('network down')),
    ]) {
      const failCache = makeCache();
      const fail = mockFetch(handler);
      expect(await fetchAtlasVotes([12], { apiBaseUrl: 'https://mock-api.test', fetchImpl: fail.fetchImpl, storage: makeStorage(), cache: failCache })).toBeNull();
      expect(await cacheKeys(failCache)).toHaveLength(0);
    }

    const errorEntry = mockFetch(() => jsonResponse({ ok: true, votes: { 12: voteRaw(12, { up: 0, down: 0, error: 'rate_limited' }) } }));
    const errorCache = makeCache();
    const first = await fetchAtlasVotes([12], { apiBaseUrl: 'https://mock-api.test', fetchImpl: errorEntry.fetchImpl, storage: makeStorage(), cache: errorCache });
    expect(first!['12']).toMatchObject({ error: 'rate_limited', net: 0 });
    expect(await cacheKeys(errorCache)).toHaveLength(0);
    await fetchAtlasVotes([12], { apiBaseUrl: 'https://mock-api.test', fetchImpl: errorEntry.fetchImpl, storage: makeStorage(), cache: errorCache });
    expect(errorEntry.calls).toHaveLength(2);
  });

  it('batches more than 100 issues and returns partial results when one batch fails', async () => {
    const issues = Array.from({ length: 205 }, (_, i) => i + 1);
    const all = mockFetch(({ url }) => {
      const ids = (new URL(url).searchParams.get('issues') ?? '').split(',').filter(Boolean).map(Number);
      const votes: Record<string, unknown> = {};
      for (const id of ids) votes[String(id)] = voteRaw(id, { up: id % 7, down: id % 2 });
      return jsonResponse({ ok: true, votes });
    });
    const result = await fetchAtlasVotes(issues, { apiBaseUrl: 'https://mock-api.test', fetchImpl: all.fetchImpl, storage: makeStorage(), cache: makeCache() });
    expect(all.calls).toHaveLength(3);
    expect(all.calls.map((c) => (new URL(c.url).searchParams.get('issues') ?? '').split(',').length)).toEqual([100, 100, 5]);
    expect(Object.keys(result ?? {})).toHaveLength(205);
    expect(result!['205'].issueNumber).toBe(205);

    let call = 0;
    const partial = mockFetch(({ url }) => {
      call += 1;
      if (call === 2) return jsonResponse({ ok: false, error: 'upstream_unavailable' }, 503);
      const ids = (new URL(url).searchParams.get('issues') ?? '').split(',').filter(Boolean).map(Number);
      const votes: Record<string, unknown> = {};
      for (const id of ids) votes[String(id)] = voteRaw(id);
      return jsonResponse({ ok: true, votes });
    });
    const cache = makeCache();
    const partialResult = await fetchAtlasVotes(Array.from({ length: 150 }, (_, i) => i + 1), {
      apiBaseUrl: 'https://mock-api.test', fetchImpl: partial.fetchImpl, storage: makeStorage(), cache,
    });
    expect(partial.calls).toHaveLength(2);
    expect(Object.keys(partialResult ?? {})).toHaveLength(100);
    expect(partialResult!['101']).toBeUndefined();
    expect(await cacheHas(cache, iruVoteCacheKey(1))).toBe(true);
    expect(await cacheHas(cache, iruVoteCacheKey(101))).toBe(false);
  });

  it('serves the 1-hour cache, refetches after TTL/refresh, and tolerates corrupt cache and timeouts', async () => {
    let now = 1_800_000_000_000;
    let up = 1;
    const mock = mockFetch(() => jsonResponse({ ok: true, votes: { 12: voteRaw(12, { up, down: 0 }) } }));
    const storage = makeStorage();
    const cache = makeCache();
    const opts = { apiBaseUrl: 'https://mock-api.test', fetchImpl: mock.fetchImpl, storage, cache, now: () => now };
    expect((await fetchAtlasVotes([12], opts))!['12'].up).toBe(1);
    up = 2;
    expect((await fetchAtlasVotes([12], opts))!['12'].up).toBe(1);
    expect(mock.calls).toHaveLength(1);
    now += IRU_API_CACHE_TTL_MS + 1;
    expect((await fetchAtlasVotes([12], opts))!['12'].up).toBe(2);
    expect(mock.calls).toHaveLength(2);
    expect(await cacheHas(cache, iruVoteCacheKey(12))).toBe(true);
    up = 9;
    expect((await fetchAtlasVotes([12], { ...opts, refresh: true }))!['12'].up).toBe(9);
    expect(mock.calls[2].url).toContain('refresh=1');
    expect((await fetchAtlasVotes([12], opts))!['12'].up).toBe(9);
    expect(mock.calls).toHaveLength(3);

    await cache.set(iruVoteCacheKey(12), '{not valid json');
    expect((await fetchAtlasVotes([12], { ...opts, now: () => now + IRU_API_CACHE_TTL_MS * 2 }))!['12'].issueNumber).toBe(12);
    expect(await fetchAtlasVotes([99], { apiBaseUrl: 'https://mock-api.test', fetchImpl: hangingFetch, storage, cache, timeoutMs: 10 })).toBeNull();
  });
});

describe('fetchAtlasVote', () => {
  it('fetches, caches and refreshes a single issue and does not cache errors', async () => {
    let now = 1_800_000_000_000;
    let up = 3;
    const mock = mockFetch(() => jsonResponse({ ok: true, votes: { 12: voteRaw(12, { up, down: 1 }) } }));
    const storage = makeStorage();
    const opts = { apiBaseUrl: 'https://mock-api.test', fetchImpl: mock.fetchImpl, storage, cache: makeCache(), now: () => now };
    const first = await fetchAtlasVote(12, opts);
    expect(first).toMatchObject({ issueNumber: 12, up: 3, down: 1, net: 2 });
    expect(mock.calls[0].url).toBe('https://mock-api.test/v1/atlas/votes/12');
    up = 8;
    expect((await fetchAtlasVote(12, opts))?.up).toBe(3);
    expect(mock.calls).toHaveLength(1);
    expect((await fetchAtlasVote(12, { ...opts, refresh: true }))?.up).toBe(8);
    expect(mock.calls[1].url).toBe('https://mock-api.test/v1/atlas/votes/12?refresh=1');
    now += IRU_API_CACHE_TTL_MS + 1;
    up = 10;
    expect((await fetchAtlasVote(12, opts))?.up).toBe(10);
    expect(mock.calls).toHaveLength(3);

    const disabled = mockFetch(() => jsonResponse({}));
    expect(await fetchAtlasVote(12, { apiBaseUrl: '', fetchImpl: disabled.fetchImpl, storage, cache: makeCache() })).toBeNull();
    expect(disabled.calls).toHaveLength(0);
    const http = mockFetch(() => jsonResponse({ ok: false }, 502));
    expect(await fetchAtlasVote(12, { apiBaseUrl: 'https://mock-api.test', fetchImpl: http.fetchImpl, storage, cache: makeCache() })).toBeNull();
    const errCache = makeCache();
    const errEntry = mockFetch(() => jsonResponse({ ok: true, votes: { 12: voteRaw(12, { up: 0, down: 0, error: 'gone' }) } }));
    expect((await fetchAtlasVote(12, { apiBaseUrl: 'https://mock-api.test', fetchImpl: errEntry.fetchImpl, storage, cache: errCache }))?.error).toBe('gone');
    expect(await cacheKeys(errCache)).toHaveLength(0);
    const missing = mockFetch(() => jsonResponse({ ok: true, votes: {} }));
    expect(await fetchAtlasVote(12, { apiBaseUrl: 'https://mock-api.test', fetchImpl: missing.fetchImpl, storage, cache: errCache })).toBeNull();
  });
});

describe('fetchAtlasPending', () => {
  it('normalizes pending rows, previews, sparse defaults and filters invalid/duplicate rows', async () => {
    const disabled = mockFetch(() => jsonResponse({}));
    expect(await fetchAtlasPending({ apiBaseUrl: '', fetchImpl: disabled.fetchImpl, storage: makeStorage() })).toBeNull();
    expect(disabled.calls).toHaveLength(0);

    const preview = pendingItemRaw(41).preview as Record<string, unknown> & { party: unknown[]; tags: string[] };
    const mock = mockFetch(() => jsonResponse({
      ok: true, generatedAt: '2026-12-22T12:00:00.000Z', cached: false, stale: false, repo: 'IrulanSB/siralim-atlas',
      pending: [
        pendingItemRaw(42, { title: 'Newest issue', preview: { ...preview, name: 'Newest Pending Build', tags: ['budget', 'budget', '  '] } }),
        pendingItemRaw(41, { votes: { ...voteRaw(41), up: 4, down: 0, total: 4, net: 4 } }),
        pendingItemRaw(41),
        { title: 'Missing issue number' },
        pendingItemRaw(43, { preview: undefined, parseError: 'No submission packet JSON found.', labels: ['submission', 7, 'status:pending', 'submission'] }),
      ],
    }));
    const storage = makeStorage();
    const cache = makeCache();
    const result = await fetchAtlasPending({ apiBaseUrl: 'https://mock-api.test/', fetchImpl: mock.fetchImpl, storage, cache });
    expect(await cacheHas(cache, IRU_PENDING_CACHE_KEY)).toBe(true);
    expect(mock.calls[0].url).toBe('https://mock-api.test/v1/atlas/pending');
    expect(result).toMatchObject({ generatedAt: '2026-12-22T12:00:00.000Z', stale: false, cached: false, repo: 'IrulanSB/siralim-atlas' });
    expect(result!.pending.map((p) => p.issueNumber)).toEqual([42, 41, 43]);
    const first = result!.pending[0];
    expect(first).toMatchObject({ title: 'Newest issue', htmlUrl: 'https://github.com/IrulanSB/siralim-atlas/issues/42' });
    expect(first.votes).toMatchObject({ issueNumber: 42, up: 3, down: 1, net: 2 });
    expect(first.preview?.name).toBe('Newest Pending Build');
    expect(first.preview?.tags).toEqual(['budget']);
    expect(first.preview?.party).toHaveLength(6);
    expect(first.preview?.party?.[0]).toEqual({ creatureId: 'creature:fixture-a', fusionId: 'creature:fixture-b' });
    expect(first.preview?.party?.[5]).toEqual({ creatureId: null, fusionId: null });
    expect(first.preview?.commentary).toEqual({ turnOrder: 'Shield first.', contentWarnings: ['Flashing effects.'] });
    expect(result!.pending[2].preview).toBeUndefined();
    expect(result!.pending[2].labels).toEqual(['submission', 'status:pending']);
    expect(result!.pending[2].parseError).toContain('No submission packet');

    const sparse = mockFetch(() => jsonResponse({
      ok: true, repo: 'Owner/Repo', pending: [{ issueNumber: 7, title: 'Sparse issue', author: '' }],
    }));
    const sparseResult = await fetchAtlasPending({ apiBaseUrl: 'https://mock-api.test', fetchImpl: sparse.fetchImpl, storage: makeStorage(), cache: makeCache() });
    expect(sparseResult!.repo).toBe('Owner/Repo');
    expect(sparseResult!.pending[0]).toMatchObject({ htmlUrl: 'https://github.com/Owner/Repo/issues/7', author: 'unknown' });
    expect(sparseResult!.pending[0].votes).toMatchObject({ issueNumber: 7, up: 0, down: 0, total: 0, net: 0 });
    const typedPreview: PendingPreview = { title: 'Typed', tags: ['budget'], party: [{ creatureId: null, fusionId: null }] };
    const pending: PendingSubmission = {
      issueNumber: 1, title: 'Typed', url: 'https://github.com/IrulanSB/siralim-atlas/issues/1',
      htmlUrl: 'https://github.com/IrulanSB/siralim-atlas/issues/1', author: 'octocat',
      createdAt: '2026-12-20T00:00:00.000Z', updatedAt: '2026-12-20T00:00:00.000Z',
      labels: [], votes: normalizeVoteEntry(voteRaw(1), 1)!, preview: typedPreview,
    };
    expect(pending.issueNumber).toBe(1);
    expect(iruPendingCacheKey()).toBe(IRU_PENDING_CACHE_KEY);
  });

  it('uses the 1h cache/refresh/TTL and passes stale envelopes without caching failures', async () => {
    let now = 1_800_000_000_000;
    let title = 'First issue';
    const mock = mockFetch(() => jsonResponse({
      ok: true, generatedAt: '2026-12-22T12:00:00.000Z', cached: false, stale: false, repo: DEFAULT_ATLAS_REPO,
      pending: [pendingItemRaw(41, { title })],
    }));
    const storage = makeStorage();
    const cache = makeCache();
    const opts = { apiBaseUrl: 'https://mock-api.test', fetchImpl: mock.fetchImpl, storage, cache, now: () => now };
    expect((await fetchAtlasPending(opts))!.pending[0].title).toBe('First issue');
    title = 'Changed issue';
    const cached = await fetchAtlasPending(opts);
    expect(cached).toMatchObject({ cached: true });
    expect(cached!.pending[0].title).toBe('First issue');
    expect(mock.calls).toHaveLength(1);
    const refreshed = await fetchAtlasPending({ ...opts, refresh: true });
    expect(mock.calls[1].url).toBe('https://mock-api.test/v1/atlas/pending?refresh=1');
    expect(refreshed!.pending[0].title).toBe('Changed issue');
    now += IRU_API_CACHE_TTL_MS + 1;
    title = 'After expiry';
    expect((await fetchAtlasPending(opts))!.pending[0].title).toBe('After expiry');
    expect(mock.calls).toHaveLength(3);

    const staleMock = mockFetch(() => jsonResponse({
      ok: true, cached: true, stale: true, warning: 'GitHub request failed (rate_limited); serving stale cached pending list.',
      repo: DEFAULT_ATLAS_REPO, pending: [pendingItemRaw(41)],
    }));
    const stale = await fetchAtlasPending({ apiBaseUrl: 'https://mock-api.test', fetchImpl: staleMock.fetchImpl, storage: makeStorage(), cache: makeCache() });
    expect(stale).toMatchObject({ stale: true, cached: true });

    const failingCache = makeCache();
    const failing = mockFetch(() => jsonResponse({ ok: false, error: 'upstream_unavailable', pending: [] }, 503));
    expect(await fetchAtlasPending({ apiBaseUrl: 'https://mock-api.test', fetchImpl: failing.fetchImpl, storage: makeStorage(), cache: failingCache })).toBeNull();
    expect(await cacheKeys(failingCache)).toHaveLength(0);
    await fetchAtlasPending({ apiBaseUrl: 'https://mock-api.test', fetchImpl: failing.fetchImpl, storage: makeStorage(), cache: failingCache });
    expect(failing.calls).toHaveLength(2);

    const corrupt = makeCache();
    await corrupt.set(IRU_PENDING_CACHE_KEY, '{bad json');
    const okMock = mockFetch(() => jsonResponse({ ok: true, pending: [pendingItemRaw(5)] }));
    expect((await fetchAtlasPending({ apiBaseUrl: 'https://mock-api.test', fetchImpl: okMock.fetchImpl, storage: makeStorage(), cache: corrupt }))!.pending[0].issueNumber).toBe(5);
    const throwingCache: IdbKvBackend = {
      get: async () => { throw new Error('blocked'); },
      set: async () => { throw new Error('quota'); },
      delete: async () => { throw new Error('blocked'); },
      keys: async () => { throw new Error('blocked'); },
      entries: async () => { throw new Error('blocked'); },
      clear: async () => { throw new Error('blocked'); },
    };
    expect((await fetchAtlasPending({ apiBaseUrl: 'https://mock-api.test', fetchImpl: okMock.fetchImpl, storage: makeStorage(), cache: throwingCache }))!.pending[0].issueNumber).toBe(5);
  });

});

describe('backend submission endpoints', () => {
  it('builds endpoint URLs and normalizes votes and submission details', () => {
    expect(atlasSubmissionsUrl(`${NATIVE_BASE}/`)).toBe(`${NATIVE_BASE}/v1/atlas/submissions`);
    expect(atlasSubmissionsUrl(NATIVE_BASE, 'approved')).toBe(`${NATIVE_BASE}/v1/atlas/submissions?status=approved`);
    expect(atlasSubmissionUrl(NATIVE_BASE, 'sub/1')).toBe(`${NATIVE_BASE}/v1/atlas/submissions/sub%2F1`);
    expect(atlasSubmissionVoteUrl(NATIVE_BASE, 'sub_1')).toBe(`${NATIVE_BASE}/v1/atlas/submissions/sub_1/vote`);
    expect(atlasVotesByIdsUrl(NATIVE_BASE, ['sub_1', 'sub_2'], true)).toBe(`${NATIVE_BASE}/v1/atlas/votes?ids=sub_1,sub_2&refresh=1`);

    const vote = normalizeSubmissionVote({ up: 5, down: 2, net: 999, reactions: { heart: 3, rocket: 1 } }, 'sub_vote1');
    expect(vote).toMatchObject({ id: 'sub_vote1', up: 5, down: 2, net: 3, heart: 3, rocket: 1 });
    expect(vote!.issueNumber).toBeUndefined();
    expect(normalizeSubmissionVote({ votes: { up: 1, down: 4 } }, 'sub_vote2')?.net).toBe(-3);
    expect(normalizeSubmissionVote({ up: 1 }, undefined)).toBeNull();
    expect(normalizeSubmissionVote(null)).toBeNull();

    const detail = normalizeBackendSubmission({
      submission: {
        id: 'sub_detail01', status: 'in-review', slug: 'cleric-wall',
        meta: {
          title: 'Cleric Wall', credit: 'Author', era: 'post-story', summary: 'Summary text.', strategy: 'Strategy text.',
          turnOrder: 'Turn order text', macros: 'Macros text', statPriorities: 'Priorities text', tags: ['tanky', 'endgame'],
          realmDepth: 95, supersedes: 'old-wall',
        },
        build: nativeBuild(),
        votes: { up: 2, down: 1, reactions: { heart: 4 } },
        reviewerNote: 'Needs a relic tier.', createdAt: '2026-12-20T10:00:00.000Z', updatedAt: '2026-12-21T10:00:00.000Z',
        publishedRevision: 2,
      },
    })!;
    expect(detail).toMatchObject({ id: 'sub_detail01', status: 'in_review', slug: 'cleric-wall', reviewerNote: 'Needs a relic tier.', publishedRevision: 2 });
    expect(detail.meta).toMatchObject({ title: 'Cleric Wall', credit: 'Author', era: 'post-story', realmDepth: 95, tags: ['tanky', 'endgame'], supersedes: 'old-wall' });
    expect(detail.build?.name).toBe('Native Build');
    expect(detail.votes).toMatchObject({ up: 2, down: 1, net: 1, heart: 4 });
    expect(detail.preview).toMatchObject({ title: 'Cleric Wall', partyCount: 0 });
    expect(normalizeBackendSubmission({ meta: { title: 'no id' } })).toBeNull();
  });

  it('submits with build, meta and Turnstile, and maps validation/network/disabled errors', async () => {
    const mock = mockFetch(() => jsonResponse({
      submission: {
        id: 'sub_created01', status: 'in_review', slug: 'cleric-wall',
        meta: { title: 'Cleric Wall', credit: 'Author', era: 'guilds', summary: 'Summary', strategy: 'Strategy' },
        createdAt: '2026-12-22T12:00:00.000Z',
      },
    }, 201));
    const result = await submitAtlasSubmission({
      build: nativeBuild(),
      meta: { title: 'Cleric Wall', credit: 'Author', era: 'guilds', summary: 'Summary', strategy: 'Strategy', tags: ['endgame'], realmDepth: 430 },
      turnstileToken: 'tok_123', supersedes: 'old-wall',
    }, { apiBaseUrl: NATIVE_BASE, fetchImpl: mock.fetchImpl, storage: makeStorage() });
    expect(result).toMatchObject({ ok: true, status: 201, submission: { id: 'sub_created01', status: 'in_review', meta: { era: 'guilds' } } });
    expect(mock.calls[0]).toMatchObject({ url: `${NATIVE_BASE}/v1/atlas/submissions`, method: 'POST' });
    expect(mock.calls[0].body).toMatchObject({
      build: { name: 'Native Build' }, turnstileToken: 'tok_123', supersedes: 'old-wall',
      meta: { title: 'Cleric Wall', era: 'guilds', tags: ['endgame'], realmDepth: 430, supersedes: 'old-wall' },
    });

    const noToken = mockFetch(() => jsonResponse({ submission: { id: 'sub_notoken1', status: 'in_review' } }, 201));
    await submitAtlasSubmission({ build: nativeBuild(), meta: { title: 'T', credit: 'C', era: 'story', summary: 'S', strategy: 'G' } },
      { apiBaseUrl: NATIVE_BASE, fetchImpl: noToken.fetchImpl, storage: makeStorage() });
    const body = noToken.calls[0].body as Record<string, unknown> & { meta: Record<string, unknown> };
    expect(body.turnstileToken).toBe('');
    expect('supersedes' in body).toBe(false);
    expect('supersedes' in body.meta).toBe(false);

    const invalid = mockFetch(() => jsonResponse({ error: 'Validation failed', reasonCode: 'validation_failed', fieldErrors: { title: 'Title is too short.' } }, 422));
    expect(await submitAtlasSubmission({ build: nativeBuild(), meta: { title: '', credit: '', era: '', summary: '', strategy: '' } },
      { apiBaseUrl: NATIVE_BASE, fetchImpl: invalid.fetchImpl, storage: makeStorage() })).toMatchObject({
      ok: false, status: 422, error: 'Validation failed', reasonCode: 'validation_failed', fieldErrors: { title: 'Title is too short.' },
    });

    const noBackend = mockFetch(() => jsonResponse({}));
    expect(await submitAtlasSubmission({ build: nativeBuild(), meta: { title: 'T', credit: 'C', era: 'story', summary: 'S', strategy: 'G' } },
      { apiBaseUrl: '', fetchImpl: noBackend.fetchImpl })).toMatchObject({ ok: false, disabled: true });
    expect(noBackend.calls).toHaveLength(0);
    const offline = mockFetch(() => Promise.reject(new Error('offline')));
    expect(await submitAtlasSubmission({ build: nativeBuild(), meta: { title: 'T', credit: 'C', era: 'story', summary: 'S', strategy: 'G' } },
      { apiBaseUrl: NATIVE_BASE, fetchImpl: offline.fetchImpl })).toMatchObject({ ok: false, error: 'network_error' });
  });
});

describe('backend submission detail, votes and pending fallbacks', () => {
  it('caches detail, serves stale cache on failure, and reports 404/disabled/network distinctly', async () => {
    let now = 1_800_000_000_000;
    let fail = false;
    const mock = mockFetch(() => {
      if (fail) return Promise.reject(new Error('offline'));
      return jsonResponse({ submission: { id: 'sub_detail01', status: 'needs_changes', meta: { title: 'Detail Build', credit: 'A', era: 'story', summary: 'S', strategy: 'G' }, reviewerNote: 'Add relic tiers.' } });
    });
    const storage = makeStorage();
    const cache = makeCache();
    const opts = { apiBaseUrl: NATIVE_BASE, fetchImpl: mock.fetchImpl, storage, cache, now: () => now };
    const first = await fetchAtlasSubmission('sub_detail01', opts);
    expect(first).toMatchObject({ ok: true, cached: false, data: { status: 'needs_changes' } });
    expect(await fetchAtlasSubmission('sub_detail01', opts)).toMatchObject({ ok: true, cached: true, stale: false });
    expect(mock.calls).toHaveLength(1);
    expect(await cacheHas(cache, 'siralim-atlas.iru.submission.v1:sub_detail01')).toBe(true);
    expect(storage.entries.size).toBe(0);
    now += IRU_API_CACHE_TTL_MS + 1;
    fail = true;
    const stale = await fetchAtlasSubmission('sub_detail01', { ...opts });
    expect(stale).toMatchObject({ ok: true, cached: true, stale: true });
    if (stale.ok) expect(stale.data.reviewerNote).toBe('Add relic tiers.');
    expect(await fetchAtlasSubmission('sub_detail01', { ...opts, refresh: true })).toMatchObject({ ok: true, cached: true, stale: true });
    expect(mock.calls).toHaveLength(3);

    const notFound = mockFetch(() => jsonResponse({ error: 'not_found' }, 404));
    expect(await fetchAtlasSubmission('missing', { apiBaseUrl: NATIVE_BASE, fetchImpl: notFound.fetchImpl, storage: makeStorage(), cache: makeCache() }))
      .toMatchObject({ ok: false, error: 'not_found', status: 404 });
    expect(await fetchAtlasSubmission('x', { apiBaseUrl: '', fetchImpl: notFound.fetchImpl })).toMatchObject({ ok: false, error: 'disabled', disabled: true });
    const failing = mockFetch(() => Promise.reject(new Error('down')));
    expect(await fetchAtlasSubmission('y', { apiBaseUrl: NATIVE_BASE, fetchImpl: failing.fetchImpl, storage: makeStorage(), cache: makeCache() }))
      .toMatchObject({ ok: false, error: 'network_error' });
  });

  it('normalizes native pending rows, keeps stale cache readable, and fetches id votes/approved fallback', async () => {
    let now = 1_800_000_000_000;
    const mock = mockFetch(() => jsonResponse({
      pending: [{
        id: 'sub_pending01', status: 'in_review', slug: null,
        meta: { title: 'Pending Native', credit: 'Fixture Author', era: 'story', summary: 'Native summary.', strategy: 'Native strategy.', tags: ['budget'], realmDepth: 45 },
        party: [{ creatureId: 'creature:a', fusionId: null }, { creatureId: null, fusionId: null }],
        votes: { up: 3, down: 1, net: 2, reactions: { heart: 2 } },
        createdAt: '2026-12-21T10:00:00.000Z',
      }],
      generatedAt: '2026-12-22T10:00:00.000Z',
    }));
    const storage = makeStorage();
    const cache = makeCache();
    const opts = { apiBaseUrl: NATIVE_BASE, fetchImpl: mock.fetchImpl, storage, cache, now: () => now };
    const result = await fetchAtlasPending(opts);
    const item = result!.pending[0];
    expect(item).toMatchObject({ id: 'sub_pending01', submissionId: 'sub_pending01', status: 'in_review', author: 'Fixture Author' });
    expect(item.issueNumber).toBeUndefined();
    expect(item.preview).toMatchObject({ title: 'Pending Native', stage: 'story', rd: 45 });
    expect(item.preview?.party?.[0]).toEqual({ creatureId: 'creature:a', fusionId: null });
    expect(item.votes).toMatchObject({ up: 3, down: 1, net: 2, heart: 2 });
    expect(storage.entries.size).toBe(0);
    now += IRU_API_CACHE_TTL_MS + 1;
    const failing = mockFetch(() => Promise.reject(new Error('down')));
    expect(await fetchAtlasPending({ ...opts, fetchImpl: failing.fetchImpl })).toBeNull();
    expect(await readAtlasPendingCache({ storage, cache })).toMatchObject({ cached: true, pending: [{ id: 'sub_pending01' }] });

    const votesMock = mockFetch((call) => {
      if (call.url.includes('/v1/atlas/votes?ids=')) {
        return jsonResponse({ votes: { sub_1: { up: 4, down: 1, net: 3, reactions: { rocket: 2 } }, sub_2: { up: 0, down: 2, net: -2 } } });
      }
      return jsonResponse({ submissions: [{ id: 'sub_3', slug: 'three', status: 'approved', votes: { up: 7, down: 0, reactions: { heart: 1 } } }] });
    });
    const voteMap = await fetchAtlasVotesByIds(['sub_1', 'sub_2'], { apiBaseUrl: NATIVE_BASE, fetchImpl: votesMock.fetchImpl, storage: makeStorage(), cache: makeCache() });
    expect(voteMap?.sub_1).toMatchObject({ id: 'sub_1', up: 4, down: 1, net: 3, rocket: 2 });
    expect(voteMap?.sub_2).toMatchObject({ id: 'sub_2', net: -2 });
    expect(votesMock.calls[0].url).toBe(`${NATIVE_BASE}/v1/atlas/votes?ids=sub_1,sub_2`);
    const approved = await fetchAtlasApprovedSubmissions({ apiBaseUrl: NATIVE_BASE, fetchImpl: votesMock.fetchImpl, cache: makeCache() });
    expect(approved?.[0]).toMatchObject({ id: 'sub_3', slug: 'three', status: 'approved', votes: { up: 7, net: 7, heart: 1 } });
  });

  it('casts votes, persists ballots, checks health/config and clears only API cache keys', async () => {
    const mock = mockFetch(() => jsonResponse({
      ballotToken: 'ballot_xyz', votes: { up: 5, down: 1, net: 999, reactions: { heart: 2 } },
    }));
    const storage = makeStorage();
    const cache = makeCache();
    const res = await castAtlasVote('sub_vote01', { vote: 'up', reaction: 'heart', ballotToken: 'ballot_old', turnstileToken: 'ts_1' },
      { apiBaseUrl: NATIVE_BASE, fetchImpl: mock.fetchImpl, storage, cache });
    expect(res).toMatchObject({ ok: true, data: { ballotToken: 'ballot_xyz', votes: { up: 5, down: 1, net: 4, heart: 2 } } });
    expect(mock.calls[0].url).toBe(`${NATIVE_BASE}/v1/atlas/submissions/sub_vote01/vote`);
    expect(mock.calls[0].body).toEqual({ vote: 'up', reaction: 'heart', ballotToken: 'ballot_old', turnstileToken: 'ts_1' });
    saveAtlasBallot('sub_vote01', { token: 'ballot_xyz', vote: 'up', reaction: 'heart' }, storage);
    expect(loadAtlasBallot('sub_vote01', storage)).toEqual({ token: 'ballot_xyz', vote: 'up', reaction: 'heart' });
    clearAtlasBallot('sub_vote01', storage);
    expect(loadAtlasBallot('sub_vote01', storage)).toBeNull();
    const limited = mockFetch(() => jsonResponse({ error: 'Rate limited', reasonCode: 'rate_limited' }, 429));
    expect(await castAtlasVote('sub_vote01', { vote: null, reaction: null }, { apiBaseUrl: NATIVE_BASE, fetchImpl: limited.fetchImpl }))
      .toMatchObject({ ok: false, error: 'Rate limited', status: 429 });

    const configMock = mockFetch((call) => {
      if (call.url.endsWith('/health')) {
        return jsonResponse({ ok: true, service: 'iru-api', turnstileSiteKey: 'site_key_123', turnstileRequired: true });
      }
      return jsonResponse({ apiBaseUrl: `${NATIVE_BASE}/`, turnstileSiteKey: 'cfg_site_key' });
    });
    expect(await getIruApiConfig({ fetchImpl: configMock.fetchImpl, configUrl: 'https://mock.test/api-config.json' }))
      .toEqual({ apiBaseUrl: NATIVE_BASE, turnstileSiteKey: 'cfg_site_key' });
    expect(await getIruApiBaseUrl({ fetchImpl: configMock.fetchImpl, configUrl: 'https://mock.test/api-config.json' })).toBe(NATIVE_BASE);
    expect(await checkAtlasHealth({ apiBaseUrl: NATIVE_BASE, fetchImpl: configMock.fetchImpl })).toMatchObject({
      ok: true, apiBaseUrl: NATIVE_BASE, service: 'iru-api', turnstileSiteKey: 'site_key_123', turnstileRequired: true,
    });
    expect(configMock.calls.some((c) => c.url === `${NATIVE_BASE}/health`)).toBe(true);
    expect(await checkAtlasHealth({ apiBaseUrl: '' })).toMatchObject({ ok: false, disabled: true });

    const cacheBackend = makeCache();
    await cacheBackend.set(`${IRU_API_CACHE_PREFIX}pending.v1`, '{}');
    await cacheBackend.set(`${IRU_API_CACHE_PREFIX}votes.v1:1`, '{}');
    await cacheBackend.set('receipt:sub_1', '{}');
    const cacheStorage = makeStorage();
    for (const key of [
      `${IRU_API_CACHE_PREFIX}pending.v1`, `${IRU_API_CACHE_PREFIX}votes.v1:1`,
      `${IRU_API_CACHE_PREFIX}ballots.v1:sub_1`, 'siralim-atlas.iru.auth.v1', 'siralim-atlas.iru.cloudSync.v1',
      'siralim-atlas.submissions.v1', 'siralim-atlas.builds.v1', 'unrelated',
    ]) {
      cacheStorage.setItem(key, '{}');
    }
    expect(await clearIruApiCache(cacheStorage, { cache: cacheBackend })).toBe(4);
    expect(await cacheBackend.get(`${IRU_API_CACHE_PREFIX}pending.v1`)).toBeNull();
    expect(await cacheBackend.get(`${IRU_API_CACHE_PREFIX}votes.v1:1`)).toBeNull();
    expect(await cacheBackend.get('receipt:sub_1')).toBe('{}');
    expect(cacheStorage.entries.has(`${IRU_API_CACHE_PREFIX}ballots.v1:sub_1`)).toBe(true);
    expect(cacheStorage.entries.has('siralim-atlas.iru.auth.v1')).toBe(true);
    expect(cacheStorage.entries.has('siralim-atlas.iru.cloudSync.v1')).toBe(true);
    expect(cacheStorage.entries.has('siralim-atlas.submissions.v1')).toBe(true);
    expect(cacheStorage.entries.has('siralim-atlas.builds.v1')).toBe(true);
    expect(cacheStorage.entries.has('unrelated')).toBe(true);
    expect(cacheStorage.entries.has(`${IRU_API_CACHE_PREFIX}pending.v1`)).toBe(false);
    expect(cacheStorage.entries.has(`${IRU_API_CACHE_PREFIX}votes.v1:1`)).toBe(false);
    // Cache writes never touch localStorage and drop legacy cache keys for the same key.
    const legacyStorage = makeStorage();
    legacyStorage.setItem(iruPendingCacheKey(), '{"savedAt":1,"data":{"pending":[]}}');
    const okMock = mockFetch(() => jsonResponse({ ok: true, pending: [] }));
    await fetchAtlasPending({ apiBaseUrl: NATIVE_BASE, fetchImpl: okMock.fetchImpl, storage: legacyStorage, cache: makeCache() });
    expect(legacyStorage.entries.has(iruPendingCacheKey())).toBe(false);
  });
});

describe('accountApi auth flows', () => {
  it('registers, recovers, logs in and logs out with proper persistence and requests', async () => {
    const storage = makeStorage();
    const codes = Array.from({ length: 10 }, (_, i) => `ABCD-EFGH-JKLM-NOP${i}`);
    const regMock = mockFetch(() => jsonResponse({ ok: true, token: 'tok_register', expiresAt: FUTURE, user: USER, recoveryCodes: codes }, 201));
    const seen: (AuthSession | null)[] = [];
    const unsubscribe = subscribeAuthSession((session) => seen.push(session));
    const res = await register(
      { username: '  Builder_01 ', password: 'secret-pass', displayName: '  Builder   One ', turnstileToken: 'ts-token' },
      { ...BASE_OPTIONS, storage, fetchImpl: regMock.fetchImpl },
    );
    unsubscribe();
    expect(res).toMatchObject({ ok: true, status: 201, data: { token: 'tok_register', recoveryCodes: codes } });
    expect(regMock.calls[0]).toMatchObject({ url: `${BASE}/v1/auth/register`, method: 'POST' });
    expect(regMock.calls[0].headers.Authorization).toBeUndefined();
    expect(regMock.calls[0].body).toEqual({ username: 'Builder_01', password: 'secret-pass', displayName: 'Builder One', turnstileToken: 'ts-token' });
    expect(loadAuthSession(storage, NOW)).toMatchObject({ token: 'tok_register', expiresAt: FUTURE, user: USER });
    expect(storage.entries.has(AUTH_STORAGE_KEY)).toBe(true);
    expect(seen.at(-1)?.token).toBe('tok_register');

    const tempStorage = makeStorage();
    const tempMock = mockFetch((call) => jsonResponse({
      ok: true, token: call.url.endsWith('/recover') ? 'tok_recover' : 'tok_register', expiresAt: FUTURE, user: USER, recoveryCodes: codes,
    }));
    expect((await register({ username: 'builder_01', password: 'secret-pass' }, { ...BASE_OPTIONS, storage: tempStorage, fetchImpl: tempMock.fetchImpl, persistSession: false })).ok).toBe(true);
    expect(loadAuthSession(tempStorage, NOW)).toBeNull();
    const rec = await recover(
      { username: 'builder_01', recoveryCode: 'AAAA-BBBB-CCCC-DDDD', newPassword: 'new-secret-pass', turnstileToken: 'ts' },
      { ...BASE_OPTIONS, storage: tempStorage, fetchImpl: tempMock.fetchImpl, persistSession: false },
    );
    expect(rec.ok).toBe(true);
    if (rec.ok) expect(rec.data.recoveryCodes).toEqual(codes);
    expect(loadAuthSession(tempStorage, NOW)).toBeNull();

    const loginMock = mockFetch(() => jsonResponse({ ok: true, token: 'tok_login', expiresAt: FUTURE, user: USER }));
    expect((await login({ username: 'Builder_01', password: 'secret-pass', turnstileToken: 'ts' }, { ...BASE_OPTIONS, storage, fetchImpl: loginMock.fetchImpl })).ok).toBe(true);
    expect(loginMock.calls[0]).toMatchObject({ url: `${BASE}/v1/auth/login`, body: { username: 'Builder_01', password: 'secret-pass', turnstileToken: 'ts' } });
    expect(loadAuthSession(storage, NOW)?.token).toBe('tok_login');

    // Account sign-in/register/recover no longer send a verification token when none is provided.
    const noTokenMock = mockFetch(() => jsonResponse({ ok: true, token: 'tok_notoken', expiresAt: FUTURE, user: USER }));
    expect((await login({ username: 'Builder_01', password: 'secret-pass' }, { ...BASE_OPTIONS, storage: makeStorage(), fetchImpl: noTokenMock.fetchImpl })).ok).toBe(true);
    expect(noTokenMock.calls[0].body).toEqual({ username: 'Builder_01', password: 'secret-pass' });

    const logoutMock = mockFetch(() => jsonResponse({ ok: true, revoked: true }));
    expect(await logout({ ...BASE_OPTIONS, storage, fetchImpl: logoutMock.fetchImpl })).toEqual({ ok: true, status: 200, data: { revoked: true } });
    expect(logoutMock.calls[0]).toMatchObject({ url: `${BASE}/v1/auth/logout`, headers: { Authorization: 'Bearer tok_login' } });
    expect(loadAuthSession(storage, NOW)).toBeNull();
    saveAuthSession({ token: 'tok_offline', expiresAt: FUTURE, user: USER }, storage);
    const offline = await logout({ ...BASE_OPTIONS, storage, fetchImpl: mockFetch(() => Promise.reject(new Error('offline'))).fetchImpl });
    expect(offline).toMatchObject({ ok: false, error: 'network_error' });
    expect(loadAuthSession(storage, NOW)).toBeNull();
  });

  it('maps changePassword and account error codes to readable copy', async () => {
    const storage = makeStorage();
    saveAuthSession({ token: 'tok_pw', expiresAt: FUTURE, user: USER }, storage);
    const mock = mockFetch(() => jsonResponse({ ok: true, revokedOtherSessions: 2 }));
    const res = await changePassword({ currentPassword: 'old-pass', newPassword: 'new-pass' }, { ...BASE_OPTIONS, storage, fetchImpl: mock.fetchImpl });
    expect(res).toMatchObject({ ok: true, data: { revokedOtherSessions: 2 } });
    expect(mock.calls[0]).toMatchObject({ url: `${BASE}/v1/auth/password`, headers: { Authorization: 'Bearer tok_pw' }, body: { currentPassword: 'old-pass', newPassword: 'new-pass' } });
    const wrong = mockFetch(() => jsonResponse({ ok: false, error: 'invalid_password', message: 'Current password is incorrect.' }, 403));
    const res2 = await changePassword({ currentPassword: 'bad', newPassword: 'new-pass' }, { ...BASE_OPTIONS, storage, fetchImpl: wrong.fetchImpl });
    expect(res2).toMatchObject({ ok: false, error: 'invalid_password' });
    if (!res2.ok) expect(describeAccountError(res2, 'password')).toBe('Current password is incorrect.');
    expect(loadAuthSession(storage, NOW)?.token).toBe('tok_pw');

    const failure = (error: string, extra = {}) => ({ ok: false as const, error, ...extra });
    expect(describeAccountError(failure('invalid_credentials'), 'login')).toBe('Incorrect username or password.');
    expect(describeAccountError(failure('username_taken'), 'register')).toBe('That username is already taken.');
    expect(describeAccountError(failure('turnstile_failed'), 'register')).toMatch(/Verification failed/);
    expect(describeAccountError(failure('rate_limited', { retryAfter: 12 }), 'login')).toMatch(/12s/);
    expect(describeAccountError(failure('invalid_recovery'), 'recover')).toMatch(/single-use/);
    expect(describeAccountError(failure('disabled', { disabled: true }))).toMatch(/not configured/);
    expect(describeAccountError(failure('build_quota_exceeded'))).toMatch(/150 active builds/);
    expect(describeAccountError(failure('storage_quota_exceeded'))).toMatch(/4\.0 MB|4 MB/);
    expect(describeAccountError(failure('storage_quota_exceeded', { scope: 'history' }))).toMatch(/history/);
    expect(describeAccountError(failure('storage_quota_exceeded', { scope: 'trash' }))).toMatch(/trash/);
    expect(describeAccountError(failure('storage_quota_exceeded', { scope: 'total' }))).toMatch(/16 MB/);
    expect(describeAccountError(failure('build_too_large'))).toMatch(/256 KB/);
    expect(describeAccountError(failure('version_expired'))).toMatch(/expired/);
    expect(describeAccountError(failure('sync_budget_exceeded', { reason: 'credits' }))).toMatch(/200 backup credits/);
    expect(describeAccountError(failure('sync_budget_exceeded', { reason: 'sync_calls' }))).toMatch(/2000 calls/);
    expect(describeAccountError(failure('cloud_backup_paused'))).toMatch(/paused/i);
    expect(describeAccountError(failure('build_not_found'))).toMatch(/not found/i);
  });
});

describe('accountApi profile + cloud builds', () => {
  it('parses me, clears expired sessions, maps network failures and guards disabled/signed-out calls', async () => {
    const storage = makeStorage();
    saveAuthSession({ token: 'tok_me', expiresAt: FUTURE, user: USER }, storage);
    const mock = mockFetch(() => jsonResponse({
      ok: true, user: USER,
      usage: {
        buildsCount: 3, bytesUsed: 4096, versionsCount: 2, versionsBytes: 2048, trashCount: 1, trashBytes: 512,
        tombstoneCount: 1, tombstonedCount: 1, totalBuilds: 4, totalBytes: 6656, rows: 6,
      },
      limits: {
        maxActiveBuilds: 150, maxActiveBytes: 4194304, maxBuildBytes: 262144, maxMetaBytes: 32768,
        maxTitleLength: 120, maxImportItems: 50, maxPageSize: 200, maxVersionsPerBuild: 5,
        versionCoalesceMinutes: 15, trashRetentionDays: 30, maxTotalBytes: 16777216,
        maxHistoryBytes: 8388608, maxTrashBytes: 4194304, maxTombstones: 500, maxMutationsPerSync: 10,
        dailyWriteCredits: 200, dailySyncCalls: 2000,
      },
      global: { ok: true, paused: false, resetsAt: FUTURE },
      daily: { creditsRemaining: 180, creditsUsed: 20, creditsLimit: 200, syncCallsRemaining: 1990, syncCallsUsed: 10, syncCallsLimit: 2000, resetsAt: FUTURE },
    }));
    const res = await me({ ...BASE_OPTIONS, storage, fetchImpl: mock.fetchImpl });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.data.usage).toMatchObject({ buildsCount: 3, bytesUsed: 4096, versionsCount: 2, versionsBytes: 2048, trashCount: 1, trashBytes: 512, totalBytes: 6656, rows: 6 });
      expect(res.data.limits).toMatchObject({
        maxBuilds: 150, maxActiveBuilds: 150, maxActiveBytes: 4194304, maxTotalBytes: 16777216,
        maxBuildBytes: 262144, maxMetaBytes: 32768, maxVersionsPerBuild: 5, dailyWriteCredits: 200,
      });
      expect(res.data.global).toMatchObject({ ok: true, paused: false, resetsAt: FUTURE });
      expect(res.data.daily).toMatchObject({ creditsRemaining: 180, creditsLimit: 200, syncCallsLimit: 2000 });
    }
    expect(mock.calls[0]).toMatchObject({ url: `${BASE}/v1/me`, headers: { Authorization: 'Bearer tok_me' } });
    expect(normalizeAccountLimits({ maxBuilds: 12, maxTotalBytes: 99 }).maxBuilds).toBe(12);
    expect(normalizeAccountLimits({ maxActiveBuilds: 120 }).maxActiveBuilds).toBe(120);
    expect(normalizeAccountLimits({}).maxActiveBytes).toBe(4 * 1024 * 1024);
    expect(normalizeAccountLimits({}).maxTotalBytes).toBe(16 * 1024 * 1024);

    const seen: (AuthSession | null)[] = [];
    const unsubscribe = subscribeAuthSession((session) => seen.push(session));
    const expired = mockFetch(() => jsonResponse({ ok: false, error: 'invalid_session', message: 'Session expired.' }, 401));
    const res2 = await me({ ...BASE_OPTIONS, storage, fetchImpl: expired.fetchImpl });
    unsubscribe();
    expect(res2).toMatchObject({ ok: false, error: 'invalid_session' });
    if (!res2.ok) {
      expect(describeAccountError(res2)).toMatch(/session expired/i);
      expect(JSON.stringify(res2)).not.toContain('tok_me');
    }
    expect(loadAuthSession(storage, NOW)).toBeNull();
    expect(seen.at(-1)).toBeNull();

    saveAuthSession({ token: 'tok_net', expiresAt: FUTURE, user: USER }, storage);
    const offline = await me({ ...BASE_OPTIONS, storage, fetchImpl: mockFetch(() => Promise.reject(new Error('offline'))).fetchImpl });
    expect(offline).toMatchObject({ ok: false, error: 'network_error', network: true });
    if (!offline.ok) expect(describeAccountError(offline)).toMatch(/Network unavailable/);
    expect(loadAuthSession(storage, NOW)?.token).toBe('tok_net');
    const hang: typeof fetch = (() => new Promise<Response>(() => {})) as typeof fetch;
    expect(await me({ ...BASE_OPTIONS, storage, fetchImpl: hang, timeoutMs: 10 })).toMatchObject({ ok: false, error: 'timeout', network: true });
    expect(loadAuthSession(storage, NOW)?.token).toBe('tok_net');
    expect(await me({ apiBaseUrl: '', storage, now: () => NOW })).toMatchObject({ ok: false, error: 'disabled', disabled: true });
    expect(await me({ apiBaseUrl: BASE, storage: makeStorage(), now: () => NOW })).toMatchObject({ ok: false, error: 'not_signed_in', status: 401 });

    // Transient/ambiguous failures keep the stored session; only genuine invalid-session codes clear it.
    for (const [status, body] of [
      [401, { ok: false, error: 'unauthorized', message: 'Authentication required.' }],
      [401, { ok: false, error: 'http_401' }],
      [429, { ok: false, error: 'rate_limited', message: 'Too many requests.' }],
      [500, { ok: false, error: 'internal_error' }],
      [503, { ok: false, error: 'database_unavailable' }],
    ] as const) {
      saveAuthSession({ token: 'tok_keep', expiresAt: FUTURE, user: USER }, storage);
      const failed = await me({ ...BASE_OPTIONS, storage, fetchImpl: mockFetch(() => jsonResponse(body, status)).fetchImpl });
      expect(failed).toMatchObject({ ok: false, status });
      expect(loadAuthSession(storage, NOW)?.token, `${status} ${JSON.stringify(body)}`).toBe('tok_keep');
    }
    saveAuthSession({ token: 'tok_expired_code', expiresAt: FUTURE, user: USER }, storage);
    expect(await me({ ...BASE_OPTIONS, storage, fetchImpl: mockFetch(() => jsonResponse({ ok: false, error: 'token_expired' }, 401)).fetchImpl }))
      .toMatchObject({ ok: false, error: 'token_expired' });
    expect(loadAuthSession(storage, NOW)).toBeNull();
  });

  it('maps list/get/put/delete/import builds, bodies, tombstones and conflicts', async () => {
    const storage = makeStorage();
    saveAuthSession({ token: 'tok_builds', expiresAt: FUTURE, user: USER }, storage);
    const serverItem = {
      id: 'build_0001', title: 'Server copy', build: { id: 'build_0001', party: [] }, meta: {},
      version: 4, createdAt: '2026-12-27T00:00:00.000Z', updatedAt: '2026-12-27T03:00:00.000Z', deletedAt: null,
    };
    const { fetchImpl, calls } = mockFetch((call) => {
      if (call.method === 'GET' && call.url.includes('?')) {
        return jsonResponse({
          ok: true,
          items: [
            { id: 'build_0001', title: 'Active', build: { id: 'build_0001', party: [] }, meta: { source: 'atlas' }, version: 2, createdAt: '2026-12-27T00:00:00.000Z', updatedAt: '2026-12-27T01:00:00.000Z', deletedAt: null },
            { id: 'build_0002', title: 'Gone', build: { stale: true }, meta: { stale: true }, version: 3, createdAt: '2026-12-27T00:00:00.000Z', updatedAt: '2026-12-27T02:00:00.000Z', deletedAt: '2026-12-27T02:00:00.000Z' },
          ],
          latestUpdatedAt: '2026-12-27T02:00:00.000Z', hasMore: true, nextSince: '2026-12-27T02:00:00.000Z',
        });
      }
      if (call.method === 'GET') return jsonResponse({ ok: true, item: serverItem });
      if (call.method === 'PUT') {
        if ((call.body as { title?: string }).title === 'Conflicting') {
          return jsonResponse({ ok: false, error: 'version_conflict', message: 'Conflict', server: serverItem }, 409);
        }
        return jsonResponse({ ok: true, created: false, item: { ...serverItem, version: 5 } });
      }
      if (call.url.endsWith('/import')) {
        return jsonResponse({
          ok: true, created: [serverItem],
          skipped: [{ id: 'build_0002', reason: 'exists', server: { ...serverItem, id: 'build_0002', version: 3 } }],
          counts: { received: 2, created: 1, skipped: 1 },
        });
      }
      return jsonResponse({ ok: true, alreadyDeleted: false, item: { ...serverItem, version: 6, deletedAt: '2026-12-27T04:00:00.000Z', build: null, meta: null } });
    });
    const base = { ...BASE_OPTIONS, storage, fetchImpl };

    const list = await listBuilds({ since: '2026-12-27T00:00:00.000Z' }, base);
    expect(list.ok).toBe(true);
    if (!list.ok) return;
    expect(calls[0]).toMatchObject({ url: `${BASE}/v1/me/builds?since=2026-12-27T00%3A00%3A00.000Z`, headers: { Authorization: 'Bearer tok_builds' } });
    expect(list.data.items[0]).toMatchObject({ id: 'build_0001', version: 2, deletedAt: null, meta: { source: 'atlas' } });
    expect(list.data.items[1]).toMatchObject({ id: 'build_0002', version: 3, deletedAt: '2026-12-27T02:00:00.000Z', build: null, meta: null });
    expect(list.data).toMatchObject({ hasMore: true, nextSince: '2026-12-27T02:00:00.000Z' });

    const got = await getBuild('build_0001', base);
    expect(got.ok).toBe(true);
    expect(calls[1]).toMatchObject({ url: `${BASE}/v1/me/builds/build_0001`, method: 'GET' });

    const put = await putBuild('build_0001', { title: 'Mine', build: { id: 'build_0001', party: [] }, meta: {}, baseVersion: 4 }, base);
    expect(put).toMatchObject({ ok: true, data: { created: false, item: { version: 5 } } });
    expect(calls[2]).toMatchObject({ method: 'PUT', body: { title: 'Mine', build: { id: 'build_0001', party: [] }, meta: {}, baseVersion: 4 } });
    const conflict = await putBuild('build_0001', { title: 'Conflicting', build: {}, baseVersion: 4 }, base);
    expect(conflict).toMatchObject({ ok: false, status: 409, error: 'version_conflict', server: { id: 'build_0001', version: 4, title: 'Server copy' } });

    const imported = await importBuilds([{ id: 'build_0001', title: 'Local', build: { id: 'build_0001', party: [] }, meta: {} }], base);
    expect(imported.ok).toBe(true);
    if (!imported.ok) return;
    const importCall = calls.find((c) => c.url.endsWith('/import'))!;
    expect(importCall).toMatchObject({
      url: `${BASE}/v1/me/builds/import`, method: 'POST', headers: { Authorization: 'Bearer tok_builds' },
      body: { builds: [{ id: 'build_0001', title: 'Local', build: { id: 'build_0001', party: [] }, meta: {} }] },
    });
    expect(imported.data.created[0]).toMatchObject({ id: 'build_0001', version: 4 });
    expect(imported.data.skipped[0]).toMatchObject({ id: 'build_0002', reason: 'exists', server: { version: 3 } });
    expect(imported.data.counts).toEqual({ received: 2, created: 1, skipped: 1 });

    const del = await deleteBuild('build_0001', { baseVersion: 5 }, base);
    expect(del).toMatchObject({ ok: true, data: { alreadyDeleted: false } });
    const deleteCall = calls.find((c) => c.method === 'DELETE')!;
    expect(deleteCall).toMatchObject({ url: `${BASE}/v1/me/builds/build_0001`, body: { baseVersion: 5 } });
  });
});

describe('accountApi v4.8 cloud backup endpoints', () => {
  it('syncs batches, reads usage, versions and trash, restores/purges and parses pause/quota failures', async () => {
    const storage = makeStorage();
    saveAuthSession({ token: 'tok_backup', expiresAt: FUTURE, user: USER }, storage);
    const item = {
      id: 'build_0001', title: 'Mine', build: { id: 'build_0001', party: [] }, meta: {}, version: 3,
      createdAt: '2026-12-27T00:00:00.000Z', updatedAt: '2026-12-27T03:00:00.000Z', deletedAt: null,
    };
    const server = { ...item, title: 'Server copy', version: 4 };
    const limits = {
      maxActiveBuilds: 150, maxActiveBytes: 4194304, maxBuildBytes: 262144, maxMetaBytes: 32768,
      maxTitleLength: 120, maxImportItems: 50, maxPageSize: 200, maxVersionsPerBuild: 5,
      versionCoalesceMinutes: 15, trashRetentionDays: 30, maxTotalBytes: 16777216,
      maxHistoryBytes: 8388608, maxTrashBytes: 4194304, maxTombstones: 500, maxMutationsPerSync: 10,
      dailyWriteCredits: 200, dailySyncCalls: 2000,
    };
    const usage = {
      buildsCount: 1, bytesUsed: 2048, versionsCount: 2, versionsBytes: 1024, trashCount: 1, trashBytes: 512,
      tombstoneCount: 0, tombstonedCount: 0, totalBuilds: 2, totalBytes: 3584, rows: 4,
    };
    const global = { ok: true, paused: false, resetsAt: FUTURE };
    const daily = {
      creditsRemaining: 184, creditsUsed: 16, creditsLimit: 200, syncCallsRemaining: 1999, syncCallsUsed: 1,
      syncCallsLimit: 2000, resetsAt: FUTURE,
    };
    const { fetchImpl, calls } = mockFetch((call) => {
      if (call.url.endsWith('/v1/me/backup/sync')) {
        if ((call.body as { since?: string }).since === 'pause') {
          return jsonResponse({
            ok: false, error: 'sync_budget_exceeded', reason: 'credits', retryAfter: 120, resetsAt: FUTURE,
            usage, limits, global, daily,
          }, 429);
        }
        if ((call.body as { since?: string }).since === 'quota') {
          return jsonResponse({ ok: false, error: 'storage_quota_exceeded', scope: 'history', message: 'History full', limits, usage }, 413);
        }
        if ((call.body as { since?: string }).since === 'paused') {
          return jsonResponse({
            ok: false, error: 'cloud_backup_paused', reason: 'capacity', retryAfter: 60, resetsAt: FUTURE,
            global: { ok: false, paused: true, resetsAt: FUTURE, reason: 'capacity' },
          }, 503);
        }
        if ((call.body as { since?: string }).since === 'expired') {
          return jsonResponse({ ok: false, error: 'version_expired', message: 'Gone' }, 410);
        }
        return jsonResponse({
          ok: true,
          results: [
            { clientMutationId: 'cm_ok', status: 200, ok: true, item, created: false },
            { clientMutationId: 'cm_conflict', status: 409, ok: false, error: 'version_conflict', message: 'Conflict', server },
            { clientMutationId: 'cm_quota', status: 413, ok: false, error: 'storage_quota_exceeded', scope: 'active', message: 'Full', limits, usage },
          ],
          items: [item],
          latestUpdatedAt: item.updatedAt,
          hasMore: false,
          nextSince: null,
          usage, limits, global, daily,
        });
      }
      if (call.url.endsWith('/v1/me/backup/usage')) {
        return jsonResponse({ ok: true, usage, limits, global, daily });
      }
      if (call.url.endsWith('/v1/me/builds/build_0001/versions')) {
        return jsonResponse({
          ok: true, buildId: 'build_0001', currentVersion: 3, deletedAt: null,
          items: [{ buildId: 'build_0001', version: 3, title: 'Mine', sizeBytes: 300, buildBytes: 250, metaBytes: 50, createdAt: item.createdAt, updatedAt: item.updatedAt, current: true }],
          count: 1, limits: { maxVersionsPerBuild: 5, versionCoalesceMinutes: 15, maxHistoryBytes: 8388608 },
        });
      }
      if (call.url.endsWith('/v1/me/builds/build_0001/versions/3')) {
        return jsonResponse({
          ok: true,
          item: { buildId: 'build_0001', version: 3, title: 'Mine', build: { id: 'build_0001', party: [] }, meta: { a: 1 }, sizeBytes: 300, buildBytes: 250, metaBytes: 50, createdAt: item.createdAt, updatedAt: item.updatedAt, current: true },
        });
      }
      if (call.url.endsWith('/v1/me/builds/build_0001/restore')) {
        if ((call.body as { version?: number }).version === 99) {
          return jsonResponse({ ok: false, error: 'version_conflict', message: 'Conflict', server }, 409);
        }
        return jsonResponse({ ok: true, restored: true, restoredFrom: { version: 2 }, item: { ...item, version: 4 } });
      }
      if (call.url.endsWith('/v1/me/trash')) {
        return jsonResponse({
          ok: true, count: 1,
          items: [{ id: 'build_0002', title: 'Gone', version: 3, sizeBytes: 512, buildBytes: 500, metaBytes: 12, createdAt: item.createdAt, updatedAt: item.updatedAt, deletedAt: item.updatedAt, expiresAt: FUTURE }],
        });
      }
      if (call.url.includes('/v1/me/trash/build_0002') && call.method === 'GET') {
        return jsonResponse({
          ok: true,
          item: { id: 'build_0002', title: 'Gone', build: { id: 'build_0002', party: [] }, meta: {}, version: 3, sizeBytes: 512, buildBytes: 500, metaBytes: 12, createdAt: item.createdAt, updatedAt: item.updatedAt, deletedAt: item.updatedAt, expiresAt: FUTURE },
        });
      }
      if (call.url.endsWith('/v1/me/trash/build_0002') && call.method === 'DELETE') {
        return jsonResponse({ ok: true, purged: true, alreadyPurged: false, item: { ...item, id: 'build_0002', verbose: undefined } });
      }
      return jsonResponse({ ok: false, error: 'not_found' }, 404);
    });
    const base = { ...BASE_OPTIONS, storage, fetchImpl };

    const sync = await backupSync({
      since: '2026-12-27T00:00:00.000Z',
      mutations: [
        { clientMutationId: 'cm_ok', op: 'put', buildId: 'build_0001', title: 'Mine', build: { id: 'build_0001', party: [] }, meta: {}, baseVersion: 2 },
        { clientMutationId: 'cm_conflict', op: 'delete', buildId: 'build_0001', baseVersion: 2 },
        { clientMutationId: 'cm_quota', op: 'restore', buildId: 'build_0001', version: 2, baseVersion: 3 },
      ],
    }, base);
    expect(sync.ok).toBe(true);
    if (sync.ok) {
      expect(sync.data.results[0]).toMatchObject({ clientMutationId: 'cm_ok', status: 200, ok: true, item: { version: 3 } });
      expect(sync.data.results[1]).toMatchObject({ status: 409, ok: false, error: 'version_conflict', server: { title: 'Server copy', version: 4 } });
      expect(sync.data.results[2]).toMatchObject({ status: 413, ok: false, error: 'storage_quota_exceeded', scope: 'active' });
      expect(sync.data.items[0]).toMatchObject({ id: 'build_0001', version: 3 });
      expect(sync.data.usage).toMatchObject({ buildsCount: 1, versionsCount: 2, trashCount: 1, totalBytes: 3584, rows: 4 });
      expect(sync.data.limits).toMatchObject({ maxActiveBuilds: 150, maxActiveBytes: 4194304, maxTotalBytes: 16777216, dailyWriteCredits: 200 });
      expect(sync.data.global).toMatchObject({ ok: true, paused: false });
      expect(sync.data.daily).toMatchObject({ creditsRemaining: 184, creditsUsed: 16, creditsLimit: 200 });
    }
    expect(calls[0]).toMatchObject({
      url: `${BASE}/v1/me/backup/sync`, method: 'POST', headers: { Authorization: 'Bearer tok_backup' },
      body: {
        since: '2026-12-27T00:00:00.000Z',
        mutations: [
          { clientMutationId: 'cm_ok', op: 'put', buildId: 'build_0001', title: 'Mine', build: { id: 'build_0001', party: [] }, meta: {}, baseVersion: 2 },
          { clientMutationId: 'cm_conflict', op: 'delete', buildId: 'build_0001', baseVersion: 2 },
          { clientMutationId: 'cm_quota', op: 'restore', buildId: 'build_0001', version: 2, baseVersion: 3 },
        ],
      },
    });

    const budget = await backupSync({ since: 'pause' }, base);
    expect(budget).toMatchObject({ ok: false, status: 429, error: 'sync_budget_exceeded', reason: 'credits', retryAfter: 120, resetsAt: FUTURE });
    if (!budget.ok) {
      expect(budget.usage).toMatchObject({ buildsCount: 1, totalBytes: 3584 });
      expect(budget.limits).toMatchObject({ maxActiveBuilds: 150 });
      expect(budget.daily).toMatchObject({ creditsRemaining: 184 });
      expect(budget.global).toMatchObject({ paused: false });
    }
    const quota = await backupSync({ since: 'quota' }, base);
    expect(quota).toMatchObject({ ok: false, status: 413, error: 'storage_quota_exceeded', scope: 'history' });
    if (!quota.ok) expect(describeAccountError(quota)).toMatch(/history/);
    const paused = await backupSync({ since: 'paused' }, base);
    expect(paused).toMatchObject({ ok: false, status: 503, error: 'cloud_backup_paused', reason: 'capacity', global: { paused: true, reason: 'capacity' } });
    const expired = await backupSync({ since: 'expired' }, base);
    expect(expired).toMatchObject({ ok: false, status: 410, error: 'version_expired' });

    const usageRes = await getBackupUsage(base);
    expect(usageRes.ok).toBe(true);
    if (usageRes.ok) {
      expect(usageRes.data.usage).toMatchObject({ buildsCount: 1, totalBytes: 3584 });
      expect(usageRes.data.limits.maxTotalBytes).toBe(16777216);
      expect(usageRes.data.daily.creditsRemaining).toBe(184);
    }
    expect(calls.some((c) => c.url === `${BASE}/v1/me/backup/usage` && c.method === 'GET')).toBe(true);

    const versions = await listBuildVersions('build_0001', base);
    expect(versions.ok).toBe(true);
    if (versions.ok) {
      expect(versions.data).toMatchObject({ buildId: 'build_0001', currentVersion: 3, count: 1, limits: { maxVersionsPerBuild: 5, versionCoalesceMinutes: 15 } });
      expect(versions.data.items[0]).toMatchObject({ version: 3, sizeBytes: 300, current: true });
    }
    const version = await getBuildVersion('build_0001', 3, base);
    expect(version.ok).toBe(true);
    if (version.ok) expect(version.data.item).toMatchObject({ version: 3, build: { id: 'build_0001' }, meta: { a: 1 } });

    const restore = await restoreBuild('build_0001', { version: 2, baseVersion: 3, clientMutationId: 'cm_restore' }, base);
    expect(restore).toMatchObject({ ok: true, data: { restored: true, restoredFrom: { version: 2 }, item: { version: 4 } } });
    expect(calls.find((c) => c.url.endsWith('/restore') && c.method === 'POST')).toMatchObject({
      body: { clientMutationId: 'cm_restore', baseVersion: 3, version: 2 },
    });
    const restoreConflict = await restoreBuild('build_0001', { version: 99, baseVersion: 3, clientMutationId: 'cm_r2' }, base);
    expect(restoreConflict).toMatchObject({ ok: false, status: 409, error: 'version_conflict', server: { version: 4 } });

    const trash = await listTrash(base);
    expect(trash.ok).toBe(true);
    if (trash.ok) {
      expect(trash.data).toMatchObject({ count: 1 });
      expect(trash.data.items[0]).toMatchObject({ id: 'build_0002', title: 'Gone', version: 3, expiresAt: FUTURE });
    }
    const trashDetail = await getTrashItem('build_0002', base);
    expect(trashDetail.ok).toBe(true);
    if (trashDetail.ok) expect(trashDetail.data.item).toMatchObject({ id: 'build_0002', build: { id: 'build_0002' } });
    const purge = await purgeTrashItem('build_0002', base);
    expect(purge).toMatchObject({ ok: true, data: { purged: true, alreadyPurged: false } });
  });
});

describe('session store + validation helpers', () => {
  it('expires/prunes sessions with notifications and validates account fields', () => {
    const storage = makeStorage();
    saveAuthSession({ token: 'tok_future', expiresAt: FUTURE, user: USER }, storage);
    expect(loadAuthSession(storage, NOW)?.token).toBe('tok_future');
    expect(loadAuthSession(storage, Date.parse(FUTURE) + 1)).toBeNull();
    expect(storage.getItem(AUTH_STORAGE_KEY)).toBeNull();

    storage.setItem(AUTH_STORAGE_KEY, JSON.stringify({ token: 'tok_past', expiresAt: PAST, user: USER }));
    const seen: (AuthSession | null)[] = [];
    const unsubscribe = subscribeAuthSession((session) => seen.push(session));
    expect(pruneAuthSession(storage, NOW)).toBe(true);
    expect(storage.getItem(AUTH_STORAGE_KEY)).toBeNull();
    clearAuthSession(storage);
    unsubscribe();
    expect(seen[0]).toBeNull();
    expect(seen.at(-1)).toBeNull();

    expect(validateUsername('builder_01')).toBeNull();
    expect(validateUsername('ab')).toMatch(/3–24/);
    expect(validateUsername('bad name')).toMatch(/3–24/);
    expect(validateUsername('')).toMatch(/Enter a username/);
    expect(validatePassword('12345678')).toBeNull();
    expect(validatePassword('short')).toMatch(/at least 8/);
    expect(validatePassword('x'.repeat(129))).toMatch(/at most 128/);
    expect(validateDisplayName('  Builder   One ')).toBeNull();
    expect(validateDisplayName('x'.repeat(61))).toMatch(/at most 60/);
  });
});

beforeEach(() => resetIruApiState());
afterEach(() => resetIruApiState());

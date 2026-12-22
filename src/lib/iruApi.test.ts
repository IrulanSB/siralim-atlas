import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_ATLAS_REPO,
  IRU_API_CACHE_TTL_MS,
  IRU_PENDING_CACHE_KEY,
  atlasPendingUrl,
  atlasVoteUrl,
  atlasVotesUrl,
  fetchAtlasPending,
  fetchAtlasVote,
  fetchAtlasVotes,
  fetchWithTimeout,
  getIruApiBaseUrl,
  iruPendingCacheKey,
  iruVoteCacheKey,
  netScore,
  normalizeApiBaseUrl,
  normalizeReactions,
  normalizeVoteEntry,
  reactionEntries,
  reactionTotal,
  resetIruApiState,
  resolveApiConfigUrl,
  type CacheStorage,
  type PendingPreview,
  type PendingSubmission,
} from './iruApi';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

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
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as unknown as Response;
}

function badJsonResponse(status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => { throw new SyntaxError('Unexpected token'); },
  } as unknown as Response;
}

interface FetchCall {
  url: string;
  init?: RequestInit;
}

function mockFetch(handler: (call: FetchCall) => Response | Promise<Response> | Promise<never>): {
  fetchImpl: typeof fetch;
  calls: FetchCall[];
} {
  const calls: FetchCall[] = [];
  const fetchImpl = ((input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const call = { url, init };
    calls.push(call);
    return Promise.resolve(handler(call));
  }) as typeof fetch;
  return { fetchImpl, calls };
}

const ZERO_FIELDS = { heart: 0, laugh: 0, hooray: 0, confused: 0, rocket: 0, eyes: 0 };

function voteRaw(issueNumber: number, overrides: Record<string, unknown> = {}) {
  const up = typeof overrides.up === 'number' ? overrides.up : 3;
  const down = typeof overrides.down === 'number' ? overrides.down : 1;
  return {
    issueNumber,
    up,
    down,
    ...ZERO_FIELDS,
    total: up + down,
    net: up - down,
    capturedAt: '2026-12-22T12:00:00.000Z',
    stale: false,
    ...overrides,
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
      formatVersion: 2,
      submissionId: 'sub_abc123',
      title: `Pending Title ${issueNumber}`,
      name: `Pending Build ${issueNumber}`,
      credit: 'Fixture Author',
      author: 'Fixture Author',
      stage: 'story',
      specializationId: 'spec:evoker',
      specName: 'Evoker',
      rd: 55,
      testedRd: 55,
      tags: ['beginner-friendly', 'budget'],
      experimental: false,
      summary: 'A compact preview summary.',
      description: 'A compact preview summary.',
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

beforeEach(() => {
  resetIruApiState();
});

afterEach(() => {
  resetIruApiState();
});

// ---------------------------------------------------------------------------
// Reaction helpers
// ---------------------------------------------------------------------------

describe('reaction helpers', () => {
  it('normalizes GitHub reaction arrays, string arrays and aggregated objects', () => {
    const fromArray = normalizeReactions([
      { content: '+1' }, { content: '+1' }, { content: '-1' }, { content: 'heart' },
      { content: 'rocket' }, { content: 'bogus' }, { content: 'eyes' },
    ]);
    expect(fromArray).toEqual({ up: 2, down: 1, heart: 1, laugh: 0, hooray: 0, confused: 0, rocket: 1, eyes: 1 });
    expect(netScore(fromArray)).toBe(1);
    expect(reactionTotal(fromArray)).toBe(6);

    const fromStrings = normalizeReactions(['+1', '-1', '-1', 'laugh']);
    expect(fromStrings.up).toBe(1);
    expect(fromStrings.down).toBe(2);
    expect(fromStrings.laugh).toBe(1);

    const fromGithubKeys = normalizeReactions({ '+1': 5, '-1': 2, heart: 1, eyes: 3 });
    expect(fromGithubKeys.up).toBe(5);
    expect(fromGithubKeys.down).toBe(2);
    expect(fromGithubKeys.eyes).toBe(3);
    expect(netScore(fromGithubKeys)).toBe(3);

    const nested = normalizeReactions({ reactions: { up: 4, down: 1, confused: 2 } });
    expect(nested.up).toBe(4);
    expect(nested.down).toBe(1);
    expect(nested.confused).toBe(2);
    expect(netScore(nested)).toBe(3);

    const messy = normalizeReactions({ up: -3, down: '2', heart: 1.9, rocket: Number.NaN });
    expect(messy).toEqual({ up: 0, down: 0, heart: 1, laugh: 0, hooray: 0, confused: 0, rocket: 0, eyes: 0 });
    expect(normalizeReactions(null)).toEqual({ up: 0, down: 0, heart: 0, laugh: 0, hooray: 0, confused: 0, rocket: 0, eyes: 0 });
  });

  it('returns ordered reaction entries with emoji labels for the 8 tracked reactions', () => {
    const entries = reactionEntries({ up: 6, down: 2, heart: 1 });
    expect(entries.map((e) => e.field)).toEqual(['up', 'down', 'heart', 'laugh', 'hooray', 'confused', 'rocket', 'eyes']);
    expect(entries.map((e) => e.label)).toEqual(['Up', 'Down', 'Heart', 'Laugh', 'Hooray', 'Confused', 'Rocket', 'Eyes']);
    expect(entries.map((e) => e.count)).toEqual([6, 2, 1, 0, 0, 0, 0, 0]);
    expect(entries[0].emoji).toBe('👍');
    expect(entries[1].emoji).toBe('👎');
    expect(entries[2].emoji).toBe('❤️');
  });

  it('normalizes vote entries defensively and computes total/net', () => {
    const entry = normalizeVoteEntry({
      issueNumber: 12,
      '+1': 4,
      '-1': 1,
      heart: 2,
      stale: true,
      warning: 'serving stale',
      capturedAt: '2026-12-22T12:00:00.000Z',
    });
    expect(entry).not.toBeNull();
    expect(entry).toMatchObject({
      issueNumber: 12, up: 4, down: 1, heart: 2, total: 7, net: 3,
      stale: true, warning: 'serving stale', capturedAt: '2026-12-22T12:00:00.000Z',
    });
    expect(normalizeVoteEntry(null)).toBeNull();
    expect(normalizeVoteEntry({ up: 1 })).toBeNull();
    expect(normalizeVoteEntry({ votes: voteRaw(9), issueNumber: 9 })?.issueNumber).toBe(9);
  });
});

// ---------------------------------------------------------------------------
// Config + URLs + timeout
// ---------------------------------------------------------------------------

describe('api config, URL builders and timeout', () => {
  it('validates and normalizes api base URLs', () => {
    expect(normalizeApiBaseUrl('https://mock-api.test/')).toBe('https://mock-api.test');
    expect(normalizeApiBaseUrl('  https://mock-api.test/v1/  ')).toBe('https://mock-api.test/v1');
    expect(normalizeApiBaseUrl('http://127.0.0.1:8787/')).toBe('http://127.0.0.1:8787');
    expect(normalizeApiBaseUrl('javascript:alert(1)')).toBe('');
    expect(normalizeApiBaseUrl('not a url')).toBe('');
    expect(normalizeApiBaseUrl('')).toBe('');
    expect(normalizeApiBaseUrl(null)).toBe('');
    expect(normalizeApiBaseUrl(undefined)).toBe('');
  });

  it('builds config and endpoint URLs (BASE_URL-aware config path)', () => {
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

  it('loads api-config.json once in memory with no-store, and treats empty/invalid/absent as disabled', async () => {
    const ok = mockFetch(() => jsonResponse({ apiBaseUrl: 'https://mock-api.test/' }));
    const first = await getIruApiBaseUrl({ fetchImpl: ok.fetchImpl, configUrl: '/app/api-config.json' });
    expect(first).toBe('https://mock-api.test');
    expect(ok.calls).toHaveLength(1);
    expect(ok.calls[0].url).toBe('/app/api-config.json');
    expect(ok.calls[0].init?.cache).toBe('no-store');

    const second = await getIruApiBaseUrl({ fetchImpl: ok.fetchImpl, configUrl: '/app/api-config.json' });
    expect(second).toBe('https://mock-api.test');
    expect(ok.calls).toHaveLength(1);

    // force re-reads
    const forced = await getIruApiBaseUrl({ fetchImpl: ok.fetchImpl, configUrl: '/app/api-config.json', force: true });
    expect(forced).toBe('https://mock-api.test');
    expect(ok.calls).toHaveLength(2);

    resetIruApiState();
    const empty = mockFetch(() => jsonResponse({ apiBaseUrl: '' }));
    expect(await getIruApiBaseUrl({ fetchImpl: empty.fetchImpl, configUrl: 'api-config.json' })).toBe('');

    resetIruApiState();
    const absent = mockFetch(() => jsonResponse({}));
    expect(await getIruApiBaseUrl({ fetchImpl: absent.fetchImpl, configUrl: 'api-config.json' })).toBe('');

    resetIruApiState();
    const invalid = mockFetch(() => jsonResponse({ apiBaseUrl: 'javascript:alert(1)' }));
    expect(await getIruApiBaseUrl({ fetchImpl: invalid.fetchImpl, configUrl: 'api-config.json' })).toBe('');

    resetIruApiState();
    const notFound = mockFetch(() => jsonResponse({}, 404));
    expect(await getIruApiBaseUrl({ fetchImpl: notFound.fetchImpl, configUrl: 'api-config.json' })).toBe('');

    resetIruApiState();
    const broken = mockFetch(() => badJsonResponse());
    expect(await getIruApiBaseUrl({ fetchImpl: broken.fetchImpl, configUrl: 'api-config.json' })).toBe('');

    resetIruApiState();
    const offline = mockFetch(() => Promise.reject(new Error('offline')));
    expect(await getIruApiBaseUrl({ fetchImpl: offline.fetchImpl, configUrl: 'api-config.json' })).toBe('');
  });

  it('aborts requests after the timeout', async () => {
    let aborted = false;
    const hanging = ((_input: RequestInfo | URL, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => {
        aborted = true;
        reject(new Error('aborted'));
      });
    })) as typeof fetch;
    await expect(fetchWithTimeout('https://mock-api.test/slow', {}, 10, hanging)).rejects.toThrow();
    expect(aborted).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// fetchAtlasVotes / fetchAtlasVote
// ---------------------------------------------------------------------------

describe('fetchAtlasVotes', () => {
  it('returns null and never calls fetch when the backend is disabled', async () => {
    const mock = mockFetch(() => jsonResponse({}));
    const result = await fetchAtlasVotes([12, 34], {
      apiBaseUrl: '',
      fetchImpl: mock.fetchImpl,
      storage: makeStorage(),
    });
    expect(result).toBeNull();
    expect(mock.calls).toHaveLength(0);
  });

  it('fetches and normalizes votes, merging live entries over the optional map shape', async () => {
    const mock = mockFetch(() => jsonResponse({
      ok: true,
      generatedAt: '2026-12-22T12:00:00.000Z',
      cached: false,
      stale: false,
      ttlSeconds: 3600,
      repo: 'IrulanSB/siralim-atlas',
      votes: {
        12: voteRaw(12, { up: 5, down: 2, heart: 1 }),
        34: voteRaw(34, { up: 1, down: 0, stale: true, warning: 'GitHub request failed; serving stale cached counts.' }),
      },
    }));
    const storage = makeStorage();
    const result = await fetchAtlasVotes([12, 34], {
      apiBaseUrl: 'https://mock-api.test/',
      fetchImpl: mock.fetchImpl,
      storage,
    });
    expect(mock.calls).toHaveLength(1);
    expect(mock.calls[0].url).toBe('https://mock-api.test/v1/atlas/votes?issues=12,34');
    expect(result).not.toBeNull();
    expect(result!['12']).toMatchObject({ issueNumber: 12, up: 5, down: 2, heart: 1, total: 8, net: 3, stale: false });
    expect(result!['34']).toMatchObject({ issueNumber: 34, up: 1, down: 0, net: 1, stale: true });
    expect(result!['34'].warning).toContain('stale');
    // successful entries cached individually
    expect(storage.entries.has(iruVoteCacheKey(12))).toBe(true);
    expect(storage.entries.has(iruVoteCacheKey(34))).toBe(true);
  });

  it('batches more than 100 issue numbers into multiple <=100 requests', async () => {
    const issues = Array.from({ length: 205 }, (_, i) => i + 1);
    const mock = mockFetch(({ url }) => {
      const parsed = new URL(url);
      const ids = (parsed.searchParams.get('issues') ?? '').split(',').filter(Boolean).map(Number);
      const votes: Record<string, unknown> = {};
      for (const id of ids) votes[String(id)] = voteRaw(id, { up: id % 7, down: id % 2 });
      return jsonResponse({ ok: true, votes });
    });
    const result = await fetchAtlasVotes(issues, {
      apiBaseUrl: 'https://mock-api.test',
      fetchImpl: mock.fetchImpl,
      storage: makeStorage(),
    });
    expect(mock.calls).toHaveLength(3);
    const batchSizes = mock.calls.map((c) => (new URL(c.url).searchParams.get('issues') ?? '').split(',').length);
    expect(batchSizes).toEqual([100, 100, 5]);
    expect(Object.keys(result ?? {})).toHaveLength(205);
    expect(result!['205'].issueNumber).toBe(205);
  });

  it('returns partial results when one batch fails and caches only successful entries', async () => {
    const issues = Array.from({ length: 150 }, (_, i) => i + 1);
    let call = 0;
    const mock = mockFetch(({ url }) => {
      call += 1;
      if (call === 2) return jsonResponse({ ok: false, error: 'upstream_unavailable' }, 503);
      const parsed = new URL(url);
      const ids = (parsed.searchParams.get('issues') ?? '').split(',').filter(Boolean).map(Number);
      const votes: Record<string, unknown> = {};
      for (const id of ids) votes[String(id)] = voteRaw(id);
      return jsonResponse({ ok: true, votes });
    });
    const storage = makeStorage();
    const result = await fetchAtlasVotes(issues, {
      apiBaseUrl: 'https://mock-api.test',
      fetchImpl: mock.fetchImpl,
      storage,
    });
    expect(mock.calls).toHaveLength(2);
    expect(Object.keys(result ?? {})).toHaveLength(100);
    expect(result!['1'].issueNumber).toBe(1);
    expect(result!['101']).toBeUndefined();
    expect(storage.entries.has(iruVoteCacheKey(1))).toBe(true);
    expect(storage.entries.has(iruVoteCacheKey(101))).toBe(false);
  });

  it('handles HTTP errors, non-JSON bodies and non-ok envelopes as null without caching', async () => {
    const storage = makeStorage();
    const httpError = mockFetch(() => jsonResponse({ ok: false, message: 'nope' }, 500));
    expect(await fetchAtlasVotes([12], { apiBaseUrl: 'https://mock-api.test', fetchImpl: httpError.fetchImpl, storage })).toBeNull();

    const broken = mockFetch(() => badJsonResponse(200));
    expect(await fetchAtlasVotes([12], { apiBaseUrl: 'https://mock-api.test', fetchImpl: broken.fetchImpl, storage })).toBeNull();

    const notOk = mockFetch(() => jsonResponse({ ok: false, votes: { 12: voteRaw(12) } }, 200));
    expect(await fetchAtlasVotes([12], { apiBaseUrl: 'https://mock-api.test', fetchImpl: notOk.fetchImpl, storage })).toBeNull();

    const network = mockFetch(() => Promise.reject(new Error('network down')));
    expect(await fetchAtlasVotes([12], { apiBaseUrl: 'https://mock-api.test', fetchImpl: network.fetchImpl, storage })).toBeNull();
    expect(storage.entries.size).toBe(0);
  });

  it('does not cache per-issue error entries', async () => {
    const mock = mockFetch(() => jsonResponse({
      ok: true,
      votes: {
        12: voteRaw(12, { up: 0, down: 0, error: 'rate_limited' }),
      },
    }));
    const storage = makeStorage();
    const first = await fetchAtlasVotes([12], { apiBaseUrl: 'https://mock-api.test', fetchImpl: mock.fetchImpl, storage });
    expect(first!['12'].error).toBe('rate_limited');
    expect(first!['12'].net).toBe(0);
    expect(storage.entries.size).toBe(0);
    await fetchAtlasVotes([12], { apiBaseUrl: 'https://mock-api.test', fetchImpl: mock.fetchImpl, storage });
    expect(mock.calls).toHaveLength(2);
  });

  it('serves the 1-hour local cache, refetches after TTL, and bypasses cache with refresh=1', async () => {
    let now = 1_800_000_000_000;
    let up = 1;
    const mock = mockFetch(() => jsonResponse({
      ok: true,
      votes: { 12: voteRaw(12, { up, down: 0 }) },
    }));
    const storage = makeStorage();
    const opts = { apiBaseUrl: 'https://mock-api.test', fetchImpl: mock.fetchImpl, storage, now: () => now };

    const first = await fetchAtlasVotes([12], opts);
    expect(first!['12'].up).toBe(1);
    expect(mock.calls).toHaveLength(1);

    up = 2;
    const cached = await fetchAtlasVotes([12], opts);
    expect(cached!['12'].up).toBe(1);
    expect(mock.calls).toHaveLength(1);

    now += IRU_API_CACHE_TTL_MS + 1;
    const expired = await fetchAtlasVotes([12], opts);
    expect(expired!['12'].up).toBe(2);
    expect(mock.calls).toHaveLength(2);

    up = 9;
    const refreshed = await fetchAtlasVotes([12], { ...opts, refresh: true });
    expect(mock.calls).toHaveLength(3);
    expect(mock.calls[2].url).toContain('refresh=1');
    expect(refreshed!['12'].up).toBe(9);
    const afterRefresh = await fetchAtlasVotes([12], opts);
    expect(afterRefresh!['12'].up).toBe(9);
    expect(mock.calls).toHaveLength(3);
  });

  it('returns null on timeout and handles corrupt cache entries safely', async () => {
    const storage = makeStorage();
    storage.setItem(iruVoteCacheKey(12), '{not valid json');
    const mock = mockFetch(() => jsonResponse({ ok: true, votes: { 12: voteRaw(12) } }));
    const result = await fetchAtlasVotes([12], {
      apiBaseUrl: 'https://mock-api.test', fetchImpl: mock.fetchImpl, storage, timeoutMs: 500,
    });
    expect(result!['12'].issueNumber).toBe(12);

    const hanging = ((_input: RequestInfo | URL, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
    })) as typeof fetch;
    const timedOut = await fetchAtlasVotes([99], {
      apiBaseUrl: 'https://mock-api.test', fetchImpl: hanging, storage, timeoutMs: 10,
    });
    expect(timedOut).toBeNull();
  });
});

describe('fetchAtlasVote', () => {
  it('fetches a single issue, caches it and supports refresh=1', async () => {
    let now = 1_800_000_000_000;
    let up = 3;
    const mock = mockFetch(({ url }) => jsonResponse({
      ok: true,
      votes: { 12: voteRaw(12, { up, down: 1 }) },
    }));
    const storage = makeStorage();
    const opts = { apiBaseUrl: 'https://mock-api.test', fetchImpl: mock.fetchImpl, storage, now: () => now };

    const first = await fetchAtlasVote(12, opts);
    expect(first).toMatchObject({ issueNumber: 12, up: 3, down: 1, net: 2 });
    expect(mock.calls[0].url).toBe('https://mock-api.test/v1/atlas/votes/12');

    up = 8;
    const cached = await fetchAtlasVote(12, opts);
    expect(cached?.up).toBe(3);
    expect(mock.calls).toHaveLength(1);

    const refreshed = await fetchAtlasVote(12, { ...opts, refresh: true });
    expect(refreshed?.up).toBe(8);
    expect(mock.calls[1].url).toBe('https://mock-api.test/v1/atlas/votes/12?refresh=1');

    now += IRU_API_CACHE_TTL_MS + 1;
    up = 10;
    const afterTtl = await fetchAtlasVote(12, opts);
    expect(afterTtl?.up).toBe(10);
    expect(mock.calls).toHaveLength(3);
  });

  it('returns null when disabled/failed and does not cache error entries', async () => {
    const storage = makeStorage();
    const disabled = mockFetch(() => jsonResponse({}));
    expect(await fetchAtlasVote(12, { apiBaseUrl: '', fetchImpl: disabled.fetchImpl, storage })).toBeNull();
    expect(disabled.calls).toHaveLength(0);

    const http = mockFetch(() => jsonResponse({ ok: false }, 502));
    expect(await fetchAtlasVote(12, { apiBaseUrl: 'https://mock-api.test', fetchImpl: http.fetchImpl, storage })).toBeNull();

    const errEntry = mockFetch(() => jsonResponse({ ok: true, votes: { 12: voteRaw(12, { up: 0, down: 0, error: 'gone' }) } }));
    const entry = await fetchAtlasVote(12, { apiBaseUrl: 'https://mock-api.test', fetchImpl: errEntry.fetchImpl, storage });
    expect(entry?.error).toBe('gone');
    expect(storage.entries.size).toBe(0);

    const missing = mockFetch(() => jsonResponse({ ok: true, votes: {} }));
    expect(await fetchAtlasVote(12, { apiBaseUrl: 'https://mock-api.test', fetchImpl: missing.fetchImpl, storage })).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// fetchAtlasPending
// ---------------------------------------------------------------------------

describe('fetchAtlasPending', () => {
  it('returns null and never calls fetch when disabled', async () => {
    const mock = mockFetch(() => jsonResponse({}));
    const result = await fetchAtlasPending({ apiBaseUrl: '', fetchImpl: mock.fetchImpl, storage: makeStorage() });
    expect(result).toBeNull();
    expect(mock.calls).toHaveLength(0);
  });

  it('normalizes pending rows, previews and votes, filtering invalid/duplicate rows', async () => {
    const preview = pendingItemRaw(41).preview as Record<string, unknown> & { party: unknown[]; tags: string[] };
    const mock = mockFetch(() => jsonResponse({
      ok: true,
      generatedAt: '2026-12-22T12:00:00.000Z',
      cached: false,
      stale: false,
      ttlSeconds: 3600,
      repo: 'IrulanSB/siralim-atlas',
      pending: [
        pendingItemRaw(42, { title: 'Newest issue', preview: { ...preview, name: 'Newest Pending Build', tags: ['budget', 'budget', '  '] } }),
        pendingItemRaw(41, { votes: { ...voteRaw(41), up: 4, down: 0, total: 4, net: 4 } }),
        pendingItemRaw(41),
        { title: 'Missing issue number' },
        pendingItemRaw(43, { preview: undefined, parseError: 'No submission packet JSON found.', labels: ['submission', 7, 'status:pending', 'submission'] }),
      ],
    }));
    const storage = makeStorage();
    const result = await fetchAtlasPending({
      apiBaseUrl: 'https://mock-api.test/',
      fetchImpl: mock.fetchImpl,
      storage,
    });
    expect(mock.calls).toHaveLength(1);
    expect(mock.calls[0].url).toBe('https://mock-api.test/v1/atlas/pending');
    expect(result).not.toBeNull();
    expect(result!.generatedAt).toBe('2026-12-22T12:00:00.000Z');
    expect(result!.stale).toBe(false);
    expect(result!.cached).toBe(false);
    expect(result!.repo).toBe('IrulanSB/siralim-atlas');
    expect(result!.pending.map((p) => p.issueNumber)).toEqual([42, 41, 43]);

    const first = result!.pending[0];
    expect(first.title).toBe('Newest issue');
    expect(first.htmlUrl).toBe('https://github.com/IrulanSB/siralim-atlas/issues/42');
    expect(first.votes).toMatchObject({ issueNumber: 42, up: 3, down: 1, net: 2 });
    expect(first.preview?.name).toBe('Newest Pending Build');
    expect(first.preview?.specializationId).toBe('spec:evoker');
    expect(first.preview?.tags).toEqual(['budget']);
    expect(first.preview?.party).toHaveLength(6);
    expect(first.preview?.party?.[0]).toEqual({ creatureId: 'creature:fixture-a', fusionId: 'creature:fixture-b' });
    expect(first.preview?.party?.[5]).toEqual({ creatureId: null, fusionId: null });
    expect(first.preview?.commentary).toEqual({ turnOrder: 'Shield first.', contentWarnings: ['Flashing effects.'] });

    const third = result!.pending[2];
    expect(third.preview).toBeUndefined();
    expect(third.parseError).toContain('No submission packet');
    expect(third.labels).toEqual(['submission', 'status:pending']);
  });

  it('fills URL and vote defaults for sparse rows', async () => {
    const mock = mockFetch(() => jsonResponse({
      ok: true,
      repo: 'Owner/Repo',
      pending: [{ issueNumber: 7, title: 'Sparse issue', author: '' }],
    }));
    const result = await fetchAtlasPending({ apiBaseUrl: 'https://mock-api.test', fetchImpl: mock.fetchImpl, storage: makeStorage() });
    expect(result!.pending).toHaveLength(1);
    expect(result!.pending[0].htmlUrl).toBe('https://github.com/Owner/Repo/issues/7');
    expect(result!.pending[0].author).toBe('unknown');
    expect(result!.pending[0].votes).toMatchObject({ issueNumber: 7, up: 0, down: 0, total: 0, net: 0 });
    expect(result!.repo).toBe('Owner/Repo');
  });

  it('uses the 1h local cache, bypasses it with refresh=1 and expires after the TTL', async () => {
    let now = 1_800_000_000_000;
    let title = 'First issue';
    const mock = mockFetch(() => jsonResponse({
      ok: true,
      generatedAt: '2026-12-22T12:00:00.000Z',
      cached: false,
      stale: false,
      ttlSeconds: 3600,
      repo: DEFAULT_ATLAS_REPO,
      pending: [pendingItemRaw(41, { title })],
    }));
    const storage = makeStorage();
    const opts = { apiBaseUrl: 'https://mock-api.test', fetchImpl: mock.fetchImpl, storage, now: () => now };

    const first = await fetchAtlasPending(opts);
    expect(first!.pending[0].title).toBe('First issue');
    expect(first!.cached).toBe(false);
    expect(mock.calls).toHaveLength(1);

    title = 'Changed issue';
    const fromCache = await fetchAtlasPending(opts);
    expect(fromCache!.pending[0].title).toBe('First issue');
    expect(fromCache!.cached).toBe(true);
    expect(fromCache!.generatedAt).toBe('2026-12-22T12:00:00.000Z');
    expect(mock.calls).toHaveLength(1);

    const refreshed = await fetchAtlasPending({ ...opts, refresh: true });
    expect(mock.calls).toHaveLength(2);
    expect(mock.calls[1].url).toBe('https://mock-api.test/v1/atlas/pending?refresh=1');
    expect(refreshed!.pending[0].title).toBe('Changed issue');
    expect(refreshed!.cached).toBe(false);

    now += IRU_API_CACHE_TTL_MS + 1;
    title = 'After expiry';
    const afterExpiry = await fetchAtlasPending(opts);
    expect(mock.calls).toHaveLength(3);
    expect(afterExpiry!.pending[0].title).toBe('After expiry');
    expect(afterExpiry!.cached).toBe(false);
  });

  it('passes through stale envelopes and never caches failures', async () => {
    const mock = mockFetch(() => jsonResponse({
      ok: true,
      generatedAt: '2026-12-22T12:00:00.000Z',
      cached: true,
      stale: true,
      warning: 'GitHub request failed (rate_limited); serving stale cached pending list.',
      repo: DEFAULT_ATLAS_REPO,
      pending: [pendingItemRaw(41)],
    }));
    const storage = makeStorage();
    const result = await fetchAtlasPending({ apiBaseUrl: 'https://mock-api.test', fetchImpl: mock.fetchImpl, storage });
    expect(result!.stale).toBe(true);
    expect(result!.cached).toBe(true);
    expect(result!.pending).toHaveLength(1);

    const storage2 = makeStorage();
    const failing = mockFetch(() => jsonResponse({ ok: false, error: 'upstream_unavailable', pending: [] }, 503));
    expect(await fetchAtlasPending({ apiBaseUrl: 'https://mock-api.test', fetchImpl: failing.fetchImpl, storage: storage2 })).toBeNull();
    expect(storage2.entries.size).toBe(0);
    await fetchAtlasPending({ apiBaseUrl: 'https://mock-api.test', fetchImpl: failing.fetchImpl, storage: storage2 });
    expect(failing.calls).toHaveLength(2);

    // corrupt cache + safe storage failures
    const corrupt = makeStorage();
    corrupt.setItem(IRU_PENDING_CACHE_KEY, '{bad json');
    const okMock = mockFetch(() => jsonResponse({ ok: true, pending: [pendingItemRaw(5)] }));
    const recovered = await fetchAtlasPending({ apiBaseUrl: 'https://mock-api.test', fetchImpl: okMock.fetchImpl, storage: corrupt });
    expect(recovered!.pending[0].issueNumber).toBe(5);

    const throwingStorage: CacheStorage = {
      getItem: () => { throw new Error('blocked'); },
      setItem: () => { throw new Error('quota'); },
    };
    const stillWorks = await fetchAtlasPending({ apiBaseUrl: 'https://mock-api.test', fetchImpl: okMock.fetchImpl, storage: throwingStorage });
    expect(stillWorks!.pending[0].issueNumber).toBe(5);
  });

  it('returns null on timeout and non-ok JSON', async () => {
    const storage = makeStorage();
    const broken = mockFetch(() => badJsonResponse());
    expect(await fetchAtlasPending({ apiBaseUrl: 'https://mock-api.test', fetchImpl: broken.fetchImpl, storage })).toBeNull();

    const hanging = ((_input: RequestInfo | URL, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
    })) as typeof fetch;
    expect(await fetchAtlasPending({ apiBaseUrl: 'https://mock-api.test', fetchImpl: hanging, storage, timeoutMs: 10 })).toBeNull();
  });

  it('exports typed preview/submission shapes that remain structurally compatible', () => {
    const preview: PendingPreview = { title: 'Typed', tags: ['budget'], party: [{ creatureId: null, fusionId: null }] };
    const pending: PendingSubmission = {
      issueNumber: 1,
      title: 'Typed',
      url: 'https://github.com/IrulanSB/siralim-atlas/issues/1',
      htmlUrl: 'https://github.com/IrulanSB/siralim-atlas/issues/1',
      author: 'octocat',
      createdAt: '2026-12-20T00:00:00.000Z',
      updatedAt: '2026-12-20T00:00:00.000Z',
      labels: [],
      votes: normalizeVoteEntry(voteRaw(1), 1)!,
      preview,
    };
    expect(pending.issueNumber).toBe(1);
    expect(iruPendingCacheKey()).toBe(IRU_PENDING_CACHE_KEY);
  });
});

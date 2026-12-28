import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  AUTH_STORAGE_KEY,
  changePassword,
  clearAuthSession,
  deleteBuild,
  describeAccountError,
  getBuild,
  importBuilds,
  listBuilds,
  loadAuthSession,
  login,
  logout,
  me,
  normalizeAccountLimits,
  pruneAuthSession,
  putBuild,
  recover,
  register,
  saveAuthSession,
  subscribeAuthSession,
  validateDisplayName,
  validatePassword,
  validateUsername,
  type AccountUser,
  type AuthSession,
} from './accountApi';
import type { CacheStorage } from './iruApi';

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
    headers: { get: () => null },
    json: async () => body,
  } as unknown as Response;
}

interface FetchCall {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: unknown;
}

function mockFetch(handler: (call: FetchCall) => Response | Promise<Response>): {
  fetchImpl: typeof fetch;
  calls: FetchCall[];
} {
  const calls: FetchCall[] = [];
  const fetchImpl = ((input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const headers: Record<string, string> = {};
    if (init?.headers && typeof init.headers === 'object' && !Array.isArray(init.headers)) {
      for (const [key, value] of Object.entries(init.headers as Record<string, string>)) headers[key] = value;
    }
    let body: unknown = undefined;
    if (typeof init?.body === 'string') {
      try { body = JSON.parse(init.body); } catch { body = init.body; }
    }
    const call: FetchCall = { url, method: init?.method ?? 'GET', headers, body };
    calls.push(call);
    return Promise.resolve(handler(call));
  }) as typeof fetch;
  return { fetchImpl, calls };
}

const NOW = Date.parse('2026-12-27T12:00:00.000Z');
const FUTURE = '2027-01-26T12:00:00.000Z';
const PAST = '2026-12-26T12:00:00.000Z';
const BASE = 'https://mock.iru.test';

const USER: AccountUser = {
  id: 'usr_0123456789abcdef01234567',
  username: 'builder_01',
  displayName: 'Builder',
  createdAt: '2026-12-27T00:00:00.000Z',
  updatedAt: '2026-12-27T00:00:00.000Z',
};

const BASE_OPTIONS = { apiBaseUrl: BASE, now: () => NOW, timeoutMs: 1000 };

describe('accountApi auth flows', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('register posts credentials + Turnstile, stores the session and returns recovery codes', async () => {
    const storage = makeStorage();
    const codes = Array.from({ length: 10 }, (_, i) => `ABCD-EFGH-JKLM-NOP${i}`);
    const { fetchImpl, calls } = mockFetch(() => jsonResponse({
      ok: true, token: 'tok_register', expiresAt: FUTURE, user: USER, recoveryCodes: codes,
    }, 201));
    const seen: (AuthSession | null)[] = [];
    const unsubscribe = subscribeAuthSession((session) => seen.push(session));
    const res = await register(
      { username: '  Builder_01 ', password: 'secret-pass', displayName: '  Builder   One ', turnstileToken: 'ts-token' },
      { ...BASE_OPTIONS, storage, fetchImpl },
    );
    unsubscribe();
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.status).toBe(201);
    expect(res.data.token).toBe('tok_register');
    expect(res.data.recoveryCodes).toEqual(codes);
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe(`${BASE}/v1/auth/register`);
    expect(calls[0].method).toBe('POST');
    expect(calls[0].headers.Authorization).toBeUndefined();
    expect(calls[0].body).toEqual({
      username: 'Builder_01',
      password: 'secret-pass',
      displayName: 'Builder One',
      turnstileToken: 'ts-token',
    });
    const stored = loadAuthSession(storage, NOW);
    expect(stored).toMatchObject({ token: 'tok_register', expiresAt: FUTURE, user: USER });
    expect(storage.entries.has(AUTH_STORAGE_KEY)).toBe(true);
    expect(seen.at(-1)?.token).toBe('tok_register');
  });

  it('register/recover with persistSession:false returns the session without saving it yet', async () => {
    const storage = makeStorage();
    const codes = ['AAAA-BBBB-CCCC-DDDD'];
    const { fetchImpl } = mockFetch((call) => jsonResponse({
      ok: true,
      token: call.url.endsWith('/recover') ? 'tok_recover' : 'tok_register',
      expiresAt: FUTURE,
      user: USER,
      recoveryCodes: codes,
    }));
    const reg = await register({ username: 'builder_01', password: 'secret-pass' }, { ...BASE_OPTIONS, storage, fetchImpl, persistSession: false });
    expect(reg.ok).toBe(true);
    expect(loadAuthSession(storage, NOW)).toBeNull();
    const rec = await recover(
      { username: 'builder_01', recoveryCode: 'AAAA-BBBB-CCCC-DDDD', newPassword: 'new-secret-pass', turnstileToken: 'ts' },
      { ...BASE_OPTIONS, storage, fetchImpl, persistSession: false },
    );
    expect(rec.ok).toBe(true);
    if (rec.ok) expect(rec.data.recoveryCodes).toEqual(codes);
    expect(loadAuthSession(storage, NOW)).toBeNull();
  });

  it('login posts username/password/Turnstile and saves the session', async () => {
    const storage = makeStorage();
    const { fetchImpl, calls } = mockFetch(() => jsonResponse({
      ok: true, token: 'tok_login', expiresAt: FUTURE, user: USER,
    }));
    const res = await login({ username: 'Builder_01', password: 'secret-pass', turnstileToken: 'ts' }, { ...BASE_OPTIONS, storage, fetchImpl });
    expect(res.ok).toBe(true);
    expect(calls[0].url).toBe(`${BASE}/v1/auth/login`);
    expect(calls[0].body).toEqual({ username: 'Builder_01', password: 'secret-pass', turnstileToken: 'ts' });
    expect(loadAuthSession(storage, NOW)?.token).toBe('tok_login');
  });

  it('logout sends the bearer token and always clears the local session', async () => {
    const storage = makeStorage();
    saveAuthSession({ token: 'tok_logout', expiresAt: FUTURE, user: USER }, storage);
    const { fetchImpl, calls } = mockFetch(() => jsonResponse({ ok: true, revoked: true }));
    const res = await logout({ ...BASE_OPTIONS, storage, fetchImpl });
    expect(res).toEqual({ ok: true, status: 200, data: { revoked: true } });
    expect(calls[0].url).toBe(`${BASE}/v1/auth/logout`);
    expect(calls[0].headers.Authorization).toBe('Bearer tok_logout');
    expect(loadAuthSession(storage, NOW)).toBeNull();

    saveAuthSession({ token: 'tok_offline', expiresAt: FUTURE, user: USER }, storage);
    const offline = mockFetch(() => Promise.reject(new Error('offline')));
    const res2 = await logout({ ...BASE_OPTIONS, storage, fetchImpl: offline.fetchImpl });
    expect(res2.ok).toBe(false);
    if (!res2.ok) expect(res2.error).toBe('network_error');
    expect(loadAuthSession(storage, NOW)).toBeNull();
  });

  it('changePassword maps request/response and keeps the session on 403 invalid_password', async () => {
    const storage = makeStorage();
    saveAuthSession({ token: 'tok_pw', expiresAt: FUTURE, user: USER }, storage);
    const { fetchImpl, calls } = mockFetch(() => jsonResponse({ ok: true, revokedOtherSessions: 2 }));
    const res = await changePassword({ currentPassword: 'old-pass', newPassword: 'new-pass' }, { ...BASE_OPTIONS, storage, fetchImpl });
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.data.revokedOtherSessions).toBe(2);
    expect(calls[0].url).toBe(`${BASE}/v1/auth/password`);
    expect(calls[0].headers.Authorization).toBe('Bearer tok_pw');
    expect(calls[0].body).toEqual({ currentPassword: 'old-pass', newPassword: 'new-pass' });

    const wrong = mockFetch(() => jsonResponse({ ok: false, error: 'invalid_password', message: 'Current password is incorrect.' }, 403));
    const res2 = await changePassword({ currentPassword: 'bad', newPassword: 'new-pass' }, { ...BASE_OPTIONS, storage, fetchImpl: wrong.fetchImpl });
    expect(res2.ok).toBe(false);
    if (!res2.ok) {
      expect(res2.error).toBe('invalid_password');
      expect(describeAccountError(res2, 'password')).toBe('Current password is incorrect.');
    }
    expect(loadAuthSession(storage, NOW)?.token).toBe('tok_pw');
  });

  it('maps the terser account error codes to readable copy', () => {
    const failure = (error: string, extra = {}) => ({ ok: false as const, error, ...extra });
    expect(describeAccountError(failure('invalid_credentials'), 'login')).toBe('Incorrect username or password.');
    expect(describeAccountError(failure('username_taken'), 'register')).toBe('That username is already taken.');
    expect(describeAccountError(failure('turnstile_failed'), 'register')).toMatch(/Verification failed/);
    expect(describeAccountError(failure('rate_limited', { retryAfter: 12 }), 'login')).toMatch(/12s/);
    expect(describeAccountError(failure('invalid_recovery'), 'recover')).toMatch(/single-use/);
    expect(describeAccountError(failure('disabled', { disabled: true }))).toMatch(/not configured/);
    expect(describeAccountError(failure('build_quota_exceeded'))).toMatch(/50 active builds/);
  });
});

describe('accountApi profile + cloud builds', () => {
  it('me parses usage/limits from both contract naming variants and clears the session on 401', async () => {
    const storage = makeStorage();
    saveAuthSession({ token: 'tok_me', expiresAt: FUTURE, user: USER }, storage);
    const { fetchImpl, calls } = mockFetch(() => jsonResponse({
      ok: true,
      user: USER,
      usage: { buildsCount: 3, bytesUsed: 4096, tombstonedCount: 1, totalBuilds: 4 },
      limits: { maxActiveBuilds: 50, maxActiveBytes: 2097152, maxBuildBytes: 131072, maxMetaBytes: 16384, maxTitleLength: 120, maxImportItems: 50, maxPageSize: 200 },
    }));
    const res = await me({ ...BASE_OPTIONS, storage, fetchImpl });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.data.usage).toEqual({ buildsCount: 3, bytesUsed: 4096, tombstonedCount: 1, totalBuilds: 4 });
      expect(res.data.limits.maxBuilds).toBe(50);
      expect(res.data.limits.maxTotalBytes).toBe(2097152);
      expect(res.data.limits.maxBuildBytes).toBe(131072);
    }
    expect(calls[0].url).toBe(`${BASE}/v1/me`);
    expect(calls[0].headers.Authorization).toBe('Bearer tok_me');
    expect(normalizeAccountLimits({ maxBuilds: 12, maxTotalBytes: 99 }).maxBuilds).toBe(12);

    const seen: (AuthSession | null)[] = [];
    const unsubscribe = subscribeAuthSession((session) => seen.push(session));
    const expired = mockFetch(() => jsonResponse({ ok: false, error: 'invalid_session', message: 'Session expired.' }, 401));
    const res2 = await me({ ...BASE_OPTIONS, storage, fetchImpl: expired.fetchImpl });
    unsubscribe();
    expect(res2.ok).toBe(false);
    if (!res2.ok) {
      expect(res2.error).toBe('invalid_session');
      expect(describeAccountError(res2)).toMatch(/session expired/i);
      expect(JSON.stringify(res2)).not.toContain('tok_me');
    }
    expect(loadAuthSession(storage, NOW)).toBeNull();
    expect(seen.at(-1)).toBeNull();
  });

  it('reports network and timeout failures without throwing', async () => {
    const storage = makeStorage();
    saveAuthSession({ token: 'tok_net', expiresAt: FUTURE, user: USER }, storage);
    const offline = mockFetch(() => Promise.reject(new Error('offline')));
    const res = await me({ ...BASE_OPTIONS, storage, fetchImpl: offline.fetchImpl });
    expect(res).toMatchObject({ ok: false, error: 'network_error', network: true });
    if (!res.ok) expect(describeAccountError(res)).toMatch(/Network unavailable/);

    const hang: typeof fetch = (() => new Promise<Response>(() => {})) as typeof fetch;
    const timed = await me({ ...BASE_OPTIONS, storage, fetchImpl: hang, timeoutMs: 10 });
    expect(timed).toMatchObject({ ok: false, error: 'timeout', network: true });
  });

  it('listBuilds encodes since and normalizes active + tombstone items', async () => {
    const storage = makeStorage();
    saveAuthSession({ token: 'tok_list', expiresAt: FUTURE, user: USER }, storage);
    const { fetchImpl, calls } = mockFetch(() => jsonResponse({
      ok: true,
      items: [
        {
          id: 'build_0001', title: 'Active', build: { id: 'build_0001', party: [] }, meta: { source: 'atlas' },
          version: 2, createdAt: '2026-12-27T00:00:00.000Z', updatedAt: '2026-12-27T01:00:00.000Z', deletedAt: null,
        },
        {
          id: 'build_0002', title: 'Gone', build: { stale: true }, meta: { stale: true },
          version: 3, createdAt: '2026-12-27T00:00:00.000Z', updatedAt: '2026-12-27T02:00:00.000Z', deletedAt: '2026-12-27T02:00:00.000Z',
        },
      ],
      latestUpdatedAt: '2026-12-27T02:00:00.000Z',
      hasMore: true,
      nextSince: '2026-12-27T02:00:00.000Z',
    }));
    const res = await listBuilds({ since: '2026-12-27T00:00:00.000Z' }, { ...BASE_OPTIONS, storage, fetchImpl });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(calls[0].url).toBe(`${BASE}/v1/me/builds?since=2026-12-27T00%3A00%3A00.000Z`);
    expect(calls[0].headers.Authorization).toBe('Bearer tok_list');
    expect(res.data.items).toHaveLength(2);
    expect(res.data.items[0]).toMatchObject({ id: 'build_0001', version: 2, deletedAt: null, meta: { source: 'atlas' } });
    expect(res.data.items[1]).toMatchObject({ id: 'build_0002', version: 3, deletedAt: '2026-12-27T02:00:00.000Z', build: null, meta: null });
    expect(res.data.hasMore).toBe(true);
    expect(res.data.nextSince).toBe('2026-12-27T02:00:00.000Z');
  });

  it('getBuild / putBuild / deleteBuild map methods, bodies and conflict server copies', async () => {
    const storage = makeStorage();
    saveAuthSession({ token: 'tok_builds', expiresAt: FUTURE, user: USER }, storage);
    const serverItem = {
      id: 'build_0001', title: 'Server copy', build: { id: 'build_0001', party: [] }, meta: {},
      version: 4, createdAt: '2026-12-27T00:00:00.000Z', updatedAt: '2026-12-27T03:00:00.000Z', deletedAt: null,
    };
    const { fetchImpl, calls } = mockFetch((call) => {
      if (call.method === 'GET') return jsonResponse({ ok: true, item: serverItem });
      if (call.method === 'PUT') {
        if ((call.body as { title?: string }).title === 'Conflicting') {
          return jsonResponse({ ok: false, error: 'version_conflict', message: 'Conflict', server: serverItem }, 409);
        }
        return jsonResponse({ ok: true, created: false, item: { ...serverItem, version: 5 } });
      }
      return jsonResponse({ ok: true, alreadyDeleted: false, item: { ...serverItem, version: 6, deletedAt: '2026-12-27T04:00:00.000Z', build: null, meta: null } });
    });
    const base = { ...BASE_OPTIONS, storage, fetchImpl };

    const got = await getBuild('build_0001', base);
    expect(got.ok).toBe(true);
    expect(calls[0].url).toBe(`${BASE}/v1/me/builds/build_0001`);

    const put = await putBuild('build_0001', { title: 'Mine', build: { id: 'build_0001', party: [] }, meta: {}, baseVersion: 4 }, base);
    expect(put.ok).toBe(true);
    if (put.ok) expect(put.data).toMatchObject({ created: false, item: { version: 5 } });
    expect(calls[1].method).toBe('PUT');
    expect(calls[1].body).toEqual({ title: 'Mine', build: { id: 'build_0001', party: [] }, meta: {}, baseVersion: 4 });

    const conflict = await putBuild('build_0001', { title: 'Conflicting', build: {}, baseVersion: 4 }, base);
    expect(conflict.ok).toBe(false);
    if (!conflict.ok) {
      expect(conflict.status).toBe(409);
      expect(conflict.error).toBe('version_conflict');
      expect(conflict.server).toMatchObject({ id: 'build_0001', version: 4, title: 'Server copy' });
    }

    const del = await deleteBuild('build_0001', { baseVersion: 5 }, base);
    expect(del.ok).toBe(true);
    if (del.ok) expect(del.data.alreadyDeleted).toBe(false);
    expect(calls[3].method).toBe('DELETE');
    expect(calls[3].body).toEqual({ baseVersion: 5 });
  });

  it('importBuilds posts the batch and normalizes created/skipped/counts', async () => {
    const storage = makeStorage();
    saveAuthSession({ token: 'tok_import', expiresAt: FUTURE, user: USER }, storage);
    const item = {
      id: 'build_0001', title: 'Local', build: { id: 'build_0001', party: [] }, meta: {},
      version: 1, createdAt: '2026-12-27T00:00:00.000Z', updatedAt: '2026-12-27T00:00:00.000Z', deletedAt: null,
    };
    const { fetchImpl, calls } = mockFetch(() => jsonResponse({
      ok: true,
      created: [item],
      skipped: [{ id: 'build_0002', reason: 'exists', server: { ...item, id: 'build_0002', version: 3 } }],
      counts: { received: 2, created: 1, skipped: 1 },
    }));
    const res = await importBuilds(
      [{ id: 'build_0001', title: 'Local', build: { id: 'build_0001', party: [] }, meta: {} }],
      { ...BASE_OPTIONS, storage, fetchImpl },
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(calls[0].url).toBe(`${BASE}/v1/me/builds/import`);
    expect(calls[0].method).toBe('POST');
    expect(calls[0].headers.Authorization).toBe('Bearer tok_import');
    expect(calls[0].body).toEqual({ builds: [{ id: 'build_0001', title: 'Local', build: { id: 'build_0001', party: [] }, meta: {} }] });
    expect(res.data.created[0]).toMatchObject({ id: 'build_0001', version: 1 });
    expect(res.data.skipped[0]).toMatchObject({ id: 'build_0002', reason: 'exists', server: { version: 3 } });
    expect(res.data.counts).toEqual({ received: 2, created: 1, skipped: 1 });
  });

  it('returns disabled when no api base URL is configured and requires a session for authed calls', async () => {
    const storage = makeStorage();
    const disabled = await me({ apiBaseUrl: '', storage, now: () => NOW });
    expect(disabled).toMatchObject({ ok: false, error: 'disabled', disabled: true });
    const noSession = await me({ apiBaseUrl: BASE, storage, now: () => NOW });
    expect(noSession).toMatchObject({ ok: false, error: 'not_signed_in', status: 401 });
  });
});

describe('session store + validation helpers', () => {
  it('expires sessions on load / prune and notifies listeners on clear', () => {
    const storage = makeStorage();
    saveAuthSession({ token: 'tok_future', expiresAt: FUTURE, user: USER }, storage);
    expect(loadAuthSession(storage, NOW)?.token).toBe('tok_future');
    expect(loadAuthSession(storage, Date.parse(FUTURE) + 1)).toBeNull();
    expect(storage.getItem(AUTH_STORAGE_KEY)).toBeNull();

    saveAuthSession({ token: 'tok_past', expiresAt: PAST, user: USER }, storage);
    // Manually written expired entry (bypassing save): prune removes it and notifies.
    storage.setItem(AUTH_STORAGE_KEY, JSON.stringify({ token: 'tok_past', expiresAt: PAST, user: USER }));
    const seen: (AuthSession | null)[] = [];
    const unsubscribe = subscribeAuthSession((session) => seen.push(session));
    expect(pruneAuthSession(storage, NOW)).toBe(true);
    expect(storage.getItem(AUTH_STORAGE_KEY)).toBeNull();
    clearAuthSession(storage);
    unsubscribe();
    expect(seen[0]).toBeNull();
    expect(seen.at(-1)).toBeNull();
  });

  it('validates username, password and display name rules', () => {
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

import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { createOwnerConsole, parseCliArgs, DEFAULT_REPO_ROOT, USAGE } from './server.mjs';
import { ConfigError, MAX_BODY_BYTES, resolvePythonInterpreter } from './lib.mjs';

const SECRET = 'sentinel_admin_token_7d3e9b_DO_NOT_LEAK';
const SCRIPT_PATH = path.join(DEFAULT_REPO_ROOT, 'pipeline', 'submission_queue.py');
const QUEUE_COUNTS = {
  pending: 1,
  in_review: 1,
  approved: 0,
  needs_changes: 0,
  declined: 0,
  held: 1,
  all: 2,
};

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function assertNoSecret(text, label = 'response') {
  assert.ok(!String(text).includes(SECRET), `${label} leaked ADMIN_TOKEN`);
}

function queueSummary(id, status, held) {
  return {
    id,
    status,
    held,
    filterReasonCodes: held ? ['excessive_emoji', 'contact_spam'] : [],
    title: id === 'sub_held1' ? 'Held Sample Build <img src=x onerror=alert(1)>' : 'Pending Sample Build',
    credit: 'Tester',
    era: 'guilds',
    summary: 'Summary text',
    strategy: 'Strategy text',
    tags: ['speed'],
    meta: { title: 'Meta title', rd: 90, credit: 'Tester' },
    reviewerNote: held ? 'Check the emoji count' : null,
    reviewer: null,
    slug: null,
    revisionNumber: 1,
    votes: { up: 3, down: 1, total: 4, net: 2 },
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-02T00:00:00.000Z',
  };
}

function submissionDetail(id) {
  return {
    id,
    buildHash: 'abcdef0123456789abcdef0123456789',
    status: 'in_review',
    held: true,
    filterReasonCodes: ['excessive_emoji'],
    title: 'Held Sample Build <img src=x onerror=alert(1)>',
    credit: 'Tester',
    era: 'guilds',
    summary: 'Summary text',
    strategy: 'Strategy text',
    tags: ['speed'],
    meta: { title: 'Held Sample Build', credit: 'Tester', era: 'guilds', summary: 'Summary text', strategy: 'Strategy text', rd: 90 },
    reviewerNote: 'Check the emoji count',
    reviewer: 'IrulanSB',
    slug: null,
    supersedes: null,
    revisionNumber: 1,
    revisionHistory: [],
    evidence: null,
    votes: { up: 3, down: 1, total: 4, net: 2 },
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-02T00:00:00.000Z',
    reviewedAt: '2026-01-02T00:00:00.000Z',
    approvedAt: null,
    build: {
      id: 'build_1',
      name: 'Held Sample Build',
      specializationId: 'spec:animator',
      notes: 'Build notes',
      party: [
        {
          creatureId: 'creature:alpha',
          fusionId: 'creature:beta',
          artifactTraitId: 'trait:overpowered',
          gems: [{ spellId: 'spell:zap', tier: 15 }],
          notes: 'Slot note',
        },
      ],
    },
    extras: {},
    preview: {},
  };
}

async function startMockUpstream(t) {
  const requests = [];
  const state = { handler: null };

  function send(res, status, body) {
    const payload = typeof body === 'string' ? body : JSON.stringify(body);
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(payload);
  }

  function handleDefault(record, res) {
    const url = new URL(record.url, 'http://mock.local');
    if (record.method === 'GET' && url.pathname === '/health') {
      send(res, 200, { ok: true, service: 'iru-api', version: '4.0.0', time: '2026-01-01T00:00:00.000Z' });
      return;
    }
    if (record.method === 'GET' && url.pathname === '/v1/admin/stats') {
      send(res, 200, {
        ok: true,
        generatedAt: '2026-01-01T00:00:00.000Z',
        counts: QUEUE_COUNTS,
        votes: 5,
        reactions: 2,
        cacheMeta: [],
        kvAvailable: true,
      });
      return;
    }
    if (record.method === 'GET' && url.pathname === '/v1/admin/queue') {
      const status = url.searchParams.get('status') || 'all';
      send(res, 200, {
        ok: true,
        status,
        generatedAt: '2026-01-01T00:00:00.000Z',
        counts: QUEUE_COUNTS,
        submissions: [queueSummary('sub_held1', 'in_review', true), queueSummary('sub_pend1', 'pending', false)],
      });
      return;
    }
    const detailMatch = /^\/v1\/admin\/submissions\/([^/]+)$/.exec(url.pathname);
    if (record.method === 'GET' && detailMatch) {
      const id = decodeURIComponent(detailMatch[1]);
      if (id === 'sub_missing') {
        send(res, 404, { ok: false, error: 'submission_not_found', message: 'Submission not found.' });
        return;
      }
      if (id === 'sub_fail') {
        send(res, 503, { ok: false, error: 'database_unavailable', message: 'Submission storage is temporarily unavailable.' });
        return;
      }
      send(res, 200, { ok: true, generatedAt: '2026-01-01T00:00:00.000Z', submission: submissionDetail(id) });
      return;
    }
    if (record.method === 'POST' && url.pathname === '/v1/admin/rebuild-cache') {
      send(res, 200, {
        ok: true,
        generatedAt: '2026-01-01T00:00:00.000Z',
        rebuilt: ['pending', 'approved'],
        kvWrites: 2,
        kvAvailable: true,
        counts: QUEUE_COUNTS,
        sizes: { pending: 1, approved: 0 },
      });
      return;
    }
    send(res, 404, { ok: false, error: 'not_found', message: 'Unknown mock endpoint.' });
  }

  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => {
      const record = {
        method: req.method,
        url: req.url,
        headers: req.headers,
        body: Buffer.concat(chunks).toString('utf8'),
      };
      requests.push(record);
      if (state.handler) {
        state.handler(record, res, send);
        return;
      }
      handleDefault(record, res);
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  t.after(async () => {
    await new Promise((resolve) => {
      server.close(() => resolve());
      server.closeAllConnections?.();
    });
  });
  return { url: `http://127.0.0.1:${port}`, port, requests, state, send };
}

function fakeRunner(result = null) {
  const calls = [];
  const fn = async (invocation) => {
    calls.push(invocation);
    if (typeof result === 'function') return result(invocation);
    return {
      exitCode: 0,
      stdout: 'pipeline stdout\n',
      stderr: 'pipeline stderr\n',
      output: 'pipeline stdout\npipeline stderr\n',
      durationMs: 42,
      timedOut: false,
      spawnError: null,
      ...(result || {}),
    };
  };
  fn.calls = calls;
  return fn;
}

const LOOKUPS = {
  creatures: new Map([
    ['creature:alpha', { name: 'Alpha Beast', klass: 'Chaos', spriteUrl: '/sprites/spr_crits_battle_123.png' }],
    ['creature:beta', { name: 'Beta Beast', klass: 'Life', spriteUrl: null }],
  ]),
  specs: new Map([['spec:animator', { name: 'Animator' }]]),
  spells: new Map([['spell:zap', { name: 'Zap' }]]),
};

async function startConsole(t, options = {}) {
  const logs = [];
  const logger = {
    info: (...args) => logs.push(['info', ...args].join(' ')),
    warn: (...args) => logs.push(['warn', ...args].join(' ')),
    error: (...args) => logs.push(['error', ...args].join(' ')),
    log: (...args) => logs.push(['log', ...args].join(' ')),
  };
  const app = createOwnerConsole({
    repoRoot: DEFAULT_REPO_ROOT,
    env: {},
    getToken: () => ({ token: SECRET, source: 'env' }),
    pythonCommand: 'python-test',
    logger,
    lookups: LOOKUPS,
    runPipeline: fakeRunner(),
    ...options,
  });
  const listening = await app.listen(0);
  t.after(async () => {
    await app.close();
  });
  return { app, port: listening.port, url: listening.url, logs };
}

async function setup(t, options = {}) {
  const mock = await startMockUpstream(t);
  const runner = options.runPipeline ?? fakeRunner();
  const ctx = await startConsole(t, { apiUrl: mock.url, runPipeline: runner, ...options });
  return { mock, runner, ...ctx };
}

function request(port, { method = 'GET', path: reqPath = '/', headers = {}, body, chunks = null } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, method, path: reqPath, headers }, (res) => {
      const parts = [];
      res.on('data', (chunk) => parts.push(chunk));
      res.on('end', () => {
        const buffer = Buffer.concat(parts);
        const text = buffer.toString('utf8');
        resolve({
          status: res.statusCode,
          headers: res.headers,
          buffer,
          text,
          json() {
            try {
              return JSON.parse(text);
            } catch {
              return null;
            }
          },
        });
      });
    });
    req.on('error', reject);
    if (Array.isArray(chunks)) {
      for (const chunk of chunks) req.write(chunk);
      req.end();
    } else if (body !== undefined) {
      req.end(body);
    } else {
      req.end();
    }
  });
}

function postHeaders(port, overrides = {}) {
  const merged = {
    'Content-Type': 'application/json',
    'X-Owner-Console': '1',
    Origin: `http://127.0.0.1:${port}`,
    ...overrides,
  };
  for (const [key, value] of Object.entries(merged)) {
    if (value === undefined) delete merged[key];
  }
  return merged;
}

function postJson(port, action, body, headers = {}) {
  return request(port, {
    method: 'POST',
    path: `/api/actions/${action}`,
    headers: postHeaders(port, headers),
    body: JSON.stringify(body),
  });
}

// ---------------------------------------------------------------------------
// Static UI, headers, binding
// ---------------------------------------------------------------------------

test('binds to 127.0.0.1 and serves static UI with strict headers and no embedded secrets', async (t) => {
  const { port, app } = await setup(t);
  assert.equal(app.listenHost, '127.0.0.1');
  assert.equal(app.server.address().address, '127.0.0.1');
  assert.deepEqual(app.config.localOnly, true);
  assert.equal(app.config.bindHost, '127.0.0.1');

  const index = await request(port, { path: '/' });
  assert.equal(index.status, 200);
  assert.equal(index.headers['content-type'], 'text/html; charset=utf-8');
  assert.match(index.text, /Siralim Atlas/);
  assert.match(index.text, /owner console/);
  assert.match(index.text, /LOCAL/);
  assert.match(index.text, /src="\/app\.js"/);
  assert.match(index.text, /href="\/style\.css"/);
  assert.ok(!/<script(?![^>]*\bsrc=)[^>]*>/i.test(index.text), 'index.html must not have inline script bodies');
  assert.ok(!/\son[a-z]+\s*=/i.test(index.text), 'index.html must not have inline event handlers');
  const csp = String(index.headers['content-security-policy'] || '');
  assert.match(csp, /default-src 'self'/);
  assert.match(csp, /script-src 'self'/);
  assert.match(csp, /style-src 'self'/);
  assert.ok(!csp.includes('unsafe-inline'));
  assert.equal(index.headers['x-content-type-options'], 'nosniff');
  assert.equal(index.headers['x-frame-options'], 'DENY');
  assert.equal(index.headers['referrer-policy'], 'no-referrer');
  assert.equal(index.headers['cache-control'], 'no-store');
  assertNoSecret(index.text, 'index.html');

  const js = await request(port, { path: '/app.js' });
  assert.equal(js.status, 200);
  assert.equal(js.headers['content-type'], 'text/javascript; charset=utf-8');
  assert.match(js.text, /textContent/);
  for (const banned of ['innerHTML', 'outerHTML', 'insertAdjacentHTML', 'document.write', 'eval(', 'new Function', 'onclick=']) {
    assert.ok(!js.text.includes(banned), `app.js must not use ${banned}`);
  }
  assert.ok(!/\son[a-z]+\s*=/i.test(js.text), 'app.js must not use inline event handler attributes');
  assertNoSecret(js.text, 'app.js');

  const css = await request(port, { path: '/style.css' });
  assert.equal(css.status, 200);
  assert.equal(css.headers['content-type'], 'text/css; charset=utf-8');
  assert.match(css.text, /#0d100d/);
  assert.match(css.text, /#c0a25c/);
  assert.ok(!/gradient\(/i.test(css.text), 'style.css must not use gradients');
  assertNoSecret(css.text, 'style.css');

  assert.equal((await request(port, { path: '/index.html' })).status, 200);

  for (const p of ['/nope', '/package.json', '/../package.json', '/%2e%2e/package.json', '/api/unknown', '/sprites/', '/sprites/manifest.json', '/favicon.ico']) {
    const res = await request(port, { path: p });
    assert.equal(res.status, 404, p);
    assert.equal(res.json()?.ok, false, p);
    assertNoSecret(res.text, p);
  }

  for (const method of ['DELETE', 'PUT', 'OPTIONS', 'PATCH', 'HEAD']) {
    const res = await request(port, { method, path: '/api/stats' });
    assert.equal(res.status, 405, method);
    assert.equal(res.headers.allow, 'GET, POST');
  }
  assert.equal((await request(port, { method: 'POST', path: '/api/stats', headers: { 'Content-Type': 'application/json' }, body: '{}' })).status, 405);
  assert.equal((await request(port, { method: 'POST', path: '/', headers: { 'Content-Type': 'application/json' }, body: '{}' })).status, 405);
  const getAction = await request(port, { method: 'GET', path: '/api/actions/approve' });
  assert.equal(getAction.status, 405);
  assert.equal(getAction.headers.allow, 'POST');
});

test('serves only whitelisted local sprite PNG files read-only', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'owner-sprites-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x01]);
  fs.writeFileSync(path.join(dir, 'spr_crits_battle_123.png'), png);
  fs.writeFileSync(path.join(dir, 'manifest.json'), '{"secret":"no"}');
  const { port } = await setup(t, { spritesDir: dir });

  const ok = await request(port, { path: '/sprites/spr_crits_battle_123.png' });
  assert.equal(ok.status, 200);
  assert.equal(ok.headers['content-type'], 'image/png');
  assert.match(String(ok.headers['cache-control']), /private/);
  assert.ok(ok.buffer.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47])));
  assertNoSecret(ok.buffer.toString('latin1'), 'sprite');

  for (const bad of [
    '/sprites/../package.json',
    '/sprites/%2e%2e%2fpackage.json',
    '/sprites/manifest.json',
    '/sprites/spr_crits_battle_9999.png',
    '/sprites/spr_crits_battle_123.png%00.txt',
    '/sprites/spr_other_123.png',
    '/sprites/spr_crits_battle_1234.png',
  ]) {
    const res = await request(port, { path: bad });
    assert.equal(res.status, 404, bad);
    assert.ok(!res.text.includes('"secret"'), `${bad} must not expose files`);
  }
});

// ---------------------------------------------------------------------------
// Host / Origin / CSRF enforcement
// ---------------------------------------------------------------------------

test('rejects non-loopback Host headers (DNS rebinding guard) and accepts localhost on the console port', async (t) => {
  const { port, mock } = await setup(t);
  const badHosts = [
    'evil.example',
    `evil.example:${port}`,
    `127.0.0.2:${port}`,
    '127.0.0.1:1',
    `localhost:${port === 65535 ? port - 1 : port + 1}`,
    `[::1]:${port}`,
    '127.0.0.1',
    'localhost',
  ];
  for (const host of badHosts) {
    const res = await request(port, { path: '/api/health', headers: { Host: host } });
    assert.equal(res.status, 403, host);
    assert.equal(res.json()?.error, 'invalid_host', host);
    assertNoSecret(res.text, `host ${host}`);
  }
  assert.equal(mock.requests.length, 0);

  const okLocal = await request(port, { path: '/api/health', headers: { Host: `localhost:${port}` } });
  assert.equal(okLocal.status, 200);
  assert.equal(okLocal.json().ok, true);
  const okStats = await request(port, { path: '/api/stats', headers: { Host: `localhost:${port}` } });
  assert.equal(okStats.status, 200);
  assert.equal(okStats.json().ok, true);
  assert.equal(mock.requests.at(-1).headers.authorization, `Bearer ${SECRET}`);
});

test('POST actions require same-origin Origin, custom header, JSON content type and non-cross-site fetch metadata', async (t) => {
  const { port, runner } = await setup(t);
  const body = JSON.stringify({ id: 'sub_abc' });

  const noOrigin = postJson(port, 'approve', { id: 'sub_abc' }, { Origin: undefined });
  assert.equal((await noOrigin).status, 403);
  assert.equal((await noOrigin).json().error, 'invalid_origin');

  for (const origin of [
    'http://evil.example',
    `http://127.0.0.1:${port + 1}`,
    `http://localhost:${port}`,
    `https://127.0.0.1:${port}`,
    'null',
    `http://127.0.0.1:${port}/extra`,
  ]) {
    const res = await postJson(port, 'approve', { id: 'sub_abc' }, { Origin: origin });
    assert.equal(res.status, 403, origin);
    assert.equal(res.json().error, 'invalid_origin', origin);
  }

  const noHeader = await postJson(port, 'approve', { id: 'sub_abc' }, { 'X-Owner-Console': undefined });
  assert.equal(noHeader.status, 403);
  assert.equal(noHeader.json().error, 'missing_custom_header');
  const wrongHeader = await postJson(port, 'approve', { id: 'sub_abc' }, { 'X-Owner-Console': '0' });
  assert.equal(wrongHeader.status, 403);
  assert.equal(wrongHeader.json().error, 'missing_custom_header');

  const crossSite = await postJson(port, 'approve', { id: 'sub_abc' }, { 'Sec-Fetch-Site': 'cross-site' });
  assert.equal(crossSite.status, 403);
  assert.equal(crossSite.json().error, 'invalid_origin');
  const sameOriginFetch = await postJson(port, 'approve', { id: 'sub_abc' }, { 'Sec-Fetch-Site': 'same-origin' });
  assert.equal(sameOriginFetch.status, 200);

  const plain = await request(port, {
    method: 'POST',
    path: '/api/actions/approve',
    headers: postHeaders(port, { 'Content-Type': 'text/plain' }),
    body,
  });
  assert.equal(plain.status, 415);
  assert.equal(plain.json().error, 'unsupported_media_type');
  const noType = await request(port, {
    method: 'POST',
    path: '/api/actions/approve',
    headers: postHeaders(port, { 'Content-Type': undefined }),
    body,
  });
  assert.equal(noType.status, 415);
  assert.equal(noType.json().error, 'unsupported_media_type');
  const charsetType = await request(port, {
    method: 'POST',
    path: '/api/actions/approve',
    headers: postHeaders(port, { 'Content-Type': 'application/json; charset=utf-8' }),
    body,
  });
  assert.equal(charsetType.status, 200);

  // localhost Host + matching localhost Origin is accepted (same-origin on localhost).
  const localhostOk = await request(port, {
    method: 'POST',
    path: '/api/actions/approve',
    headers: {
      Host: `localhost:${port}`,
      Origin: `http://localhost:${port}`,
      'X-Owner-Console': '1',
      'Content-Type': 'application/json',
    },
    body,
  });
  assert.equal(localhostOk.status, 200);
  assert.equal(localhostOk.json().ok, true);

  // No rejected request reached the pipeline.
  assert.equal(runner.calls.length, 3);
});

// ---------------------------------------------------------------------------
// Body limits, JSON validation, unknown actions, validation errors
// ---------------------------------------------------------------------------

test('enforces body limit, JSON object shape, unknown actions and strict action fields', async (t) => {
  const { port, runner, mock } = await setup(t, { maxBodyBytes: 200 });
  const small = await setup(t, { maxBodyBytes: 200 });

  const big = JSON.stringify({ id: 'sub_abc', note: 'x'.repeat(400) });
  const tooBigHeader = await request(small.port, {
    method: 'POST',
    path: '/api/actions/approve',
    headers: postHeaders(small.port, { 'Content-Length': String(Buffer.byteLength(big)) }),
    body: big,
  });
  assert.equal(tooBigHeader.status, 413);
  assert.equal(tooBigHeader.json().error, 'payload_too_large');

  const tooBigChunked = await request(small.port, {
    method: 'POST',
    path: '/api/actions/approve',
    headers: postHeaders(small.port),
    chunks: [big],
  });
  assert.equal(tooBigChunked.status, 413);
  assert.equal(tooBigChunked.json().error, 'payload_too_large');
  assert.equal(small.runner.calls.length, 0);

  for (const body of ['{', '[]', 'null', '"str"', '42', '']) {
    const res = await request(port, {
      method: 'POST',
      path: '/api/actions/delete',
      headers: postHeaders(port, { 'Content-Length': String(Buffer.byteLength(body)) }),
      body,
    });
    assert.equal(res.status, 400, JSON.stringify(body));
    assert.equal(res.json().error, 'invalid_json', JSON.stringify(body));
  }

  for (const action of ['explode', 'status', 'approve-all']) {
    const res = await postJson(port, action, {});
    assert.equal(res.status, 400, action);
    assert.equal(res.json().error, 'unknown_action', action);
  }
  const noActionName = await postJson(port, '', {});
  assert.equal(noActionName.status, 405);
  assert.equal(noActionName.headers.allow, 'POST');

  const cases = [
    ['approve', { id: '-bad' }, 'id'],
    ['approve', { id: 'sub_abc;rm' }, 'id'],
    ['approve', { id: 'sub_abc', force: true }, 'force'],
    ['approve', { id: 'sub_abc', slug: '--force' }, 'slug'],
    ['approve', { id: 'sub_abc', slug: 'Bad Slug' }, 'slug'],
    ['approve', { id: 'sub_abc', reviewer: '<b>x</b>' }, 'reviewer'],
    ['approve', { id: 'sub_abc', note: 42 }, 'note'],
    ['needs-changes', { id: 'sub_abc' }, 'note'],
    ['needs-changes', { id: 'sub_abc', note: '   ' }, 'note'],
    ['reject', { id: 'sub_abc', note: '' }, 'note'],
    ['delete', { id: 'sub_abc', note: 'extra' }, 'note'],
    ['merge', { id: 'sub_abc' }, 'target'],
    ['merge', { id: 'sub_abc', target: 'sub_abc' }, 'target'],
    ['merge', { id: 'sub_abc', target: '--target' }, 'target'],
    ['rebuild-cache', { id: 'sub_abc' }, 'id'],
  ];
  for (const [action, body, field] of cases) {
    const res = await postJson(port, action, body);
    assert.equal(res.status, 400, `${action} ${JSON.stringify(body)}`);
    const json = res.json();
    assert.equal(json.error, 'invalid_request', `${action} ${JSON.stringify(body)}`);
    assert.ok(json.fields && field in json.fields, `${action} should flag ${field}: ${res.text}`);
    assertNoSecret(res.text, `${action} validation`);
  }
  assert.equal(runner.calls.length, 0);
  assert.equal(mock.requests.length, 0);
  assert.equal(small.mock.requests.length, 0);
});

// ---------------------------------------------------------------------------
// Health
// ---------------------------------------------------------------------------

test('GET /api/health checks Worker /health without auth and reports token status', async (t) => {
  const { port, mock } = await setup(t);
  const res = await request(port, { path: '/api/health' });
  assert.equal(res.status, 200);
  const data = res.json();
  assert.equal(data.ok, true);
  assert.equal(data.localOnly, true);
  assert.equal(data.apiUrl, mock.url);
  assert.equal(data.tokenConfigured, true);
  assert.equal(data.tokenSource, 'env');
  assert.equal(data.worker.version, '4.0.0');
  assert.equal(mock.requests.length, 1);
  assert.equal(mock.requests[0].url, '/health');
  assert.equal(mock.requests[0].headers.authorization, undefined);
  assertNoSecret(res.text, 'health');
});

test('GET /api/health returns 502 when Worker /health is unreachable, without leaking the token', async (t) => {
  const { port, logs } = await startConsole(t, {
    apiUrl: 'http://127.0.0.1:1',
    fetchTimeoutMs: 700,
    healthTimeoutMs: 500,
  });
  const res = await request(port, { path: '/api/health' });
  assert.equal(res.status, 502);
  const data = res.json();
  assert.equal(data.ok, false);
  assert.equal(data.error, 'upstream_unreachable');
  assert.equal(data.localOnly, true);
  assert.equal(data.tokenConfigured, true);
  assert.match(data.message, /iru-api \/health failed/);
  assertNoSecret(res.text, 'health offline');
  assert.ok(logs.every((line) => !line.includes(SECRET)));
});

test('missing ADMIN_TOKEN: health still works, admin routes return 503 and nothing reaches the pipeline', async (t) => {
  const { port, runner, mock } = await setup(t, {
    getToken: () => ({ token: null, source: 'missing', error: 'ADMIN_TOKEN is not configured and no admin token file was found at C:\\fake\\.admin-token.txt.' }),
  });

  const health = await request(port, { path: '/api/health' });
  assert.equal(health.status, 200);
  const healthData = health.json();
  assert.equal(healthData.ok, true);
  assert.equal(healthData.tokenConfigured, false);
  assert.equal(healthData.tokenSource, 'missing');
  assert.equal(mock.requests.length, 1);
  assert.equal(mock.requests[0].headers.authorization, undefined);

  for (const [method, p, body] of [
    ['GET', '/api/stats'],
    ['GET', '/api/queue?status=all'],
    ['GET', '/api/submission/sub_held1'],
    ['POST', '/api/actions/approve', { id: 'sub_held1' }],
    ['POST', '/api/actions/rebuild-cache', {}],
  ]) {
    const res = method === 'GET'
      ? await request(port, { path: p })
      : await postJson(port, p.split('/').pop(), body);
    assert.equal(res.status, 503, p);
    assert.equal(res.json().error, 'admin_token_missing', p);
    assert.match(res.json().message, /ADMIN_TOKEN is not configured/);
    assertNoSecret(res.text, p);
  }
  assert.equal(runner.calls.length, 0);
  assert.equal(mock.requests.length, 1);
});

test('default token resolution reads IRU_API_TOKEN_FILE when ADMIN_TOKEN env is unset', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'owner-token-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const tokenFile = path.join(dir, '.admin-token.txt');
  fs.writeFileSync(tokenFile, `  ${SECRET}  \n`, 'utf8');
  const mock = await startMockUpstream(t);
  const logs = [];
  const logger = { info: (...a) => logs.push(a.join(' ')), warn: (...a) => logs.push(a.join(' ')), error: (...a) => logs.push(a.join(' ')) };
  const app = createOwnerConsole({
    repoRoot: DEFAULT_REPO_ROOT,
    env: { IRU_API_TOKEN_FILE: tokenFile },
    apiUrl: mock.url,
    logger,
    lookups: LOOKUPS,
    runPipeline: fakeRunner(),
  });
  const { port } = await app.listen(0);
  t.after(() => app.close());

  const health = await request(port, { path: '/api/health' });
  assert.equal(health.json().tokenConfigured, true);
  assert.equal(health.json().tokenSource, 'file');
  assertNoSecret(health.text, 'health (file token)');

  const stats = await request(port, { path: '/api/stats' });
  assert.equal(stats.status, 200);
  assert.equal(stats.json().ok, true);
  assertNoSecret(stats.text, 'stats (file token)');
  assert.equal(mock.requests.at(-1).headers.authorization, `Bearer ${SECRET}`);

  const queue = await request(port, { path: '/api/queue?status=all' });
  assert.equal(queue.status, 200);
  assertNoSecret(queue.text, 'queue (file token)');
  assert.ok(logs.every((line) => !line.includes(SECRET)));
});

// ---------------------------------------------------------------------------
// Read-only admin proxies
// ---------------------------------------------------------------------------

test('GET /api/stats proxies admin stats with Bearer auth and never exposes the token', async (t) => {
  const { port, mock } = await setup(t);
  const res = await request(port, { path: '/api/stats' });
  assert.equal(res.status, 200);
  assert.equal(res.headers['cache-control'], 'no-store');
  const data = res.json();
  assert.equal(data.ok, true);
  assert.deepEqual(data.counts, QUEUE_COUNTS);
  assert.equal(data.votes, 5);
  assert.equal(data.reactions, 2);
  assert.equal(data.kvAvailable, true);
  assert.equal(mock.requests.length, 1);
  assert.equal(mock.requests[0].method, 'GET');
  assert.equal(mock.requests[0].url, '/v1/admin/stats');
  assert.equal(mock.requests[0].headers.authorization, `Bearer ${SECRET}`);
  assertNoSecret(res.text, 'stats');
});

test('GET /api/queue validates filters and forwards normalized status/limit/offset', async (t) => {
  const { port, mock } = await setup(t);

  const held = await request(port, { path: '/api/queue?status=held&limit=10' });
  assert.equal(held.status, 200);
  const heldData = held.json();
  assert.equal(heldData.status, 'held');
  assert.equal(heldData.counts.held, 1);
  assert.equal(heldData.submissions.length, 2);
  assert.equal(heldData.submissions[0].held, true);
  assert.deepEqual(heldData.submissions[0].filterReasonCodes, ['excessive_emoji', 'contact_spam']);
  assert.equal(mock.requests.at(-1).url, '/v1/admin/queue?status=held&limit=10');
  assert.equal(mock.requests.at(-1).headers.authorization, `Bearer ${SECRET}`);
  assertNoSecret(held.text, 'queue held');

  const dashed = await request(port, { path: '/api/queue?status=needs-changes' });
  assert.equal(dashed.status, 200);
  assert.equal(mock.requests.at(-1).url, '/v1/admin/queue?status=needs_changes');

  const def = await request(port, { path: '/api/queue' });
  assert.equal(def.status, 200);
  assert.equal(mock.requests.at(-1).url, '/v1/admin/queue?status=all');

  const offset = await request(port, { path: '/api/queue?status=approved&limit=100&offset=20' });
  assert.equal(offset.status, 200);
  assert.equal(mock.requests.at(-1).url, '/v1/admin/queue?status=approved&limit=100&offset=20');
  assertNoSecret(def.text, 'queue default');
  assertNoSecret(offset.text, 'queue offset');

  const before = mock.requests.length;
  const invalid = [
    ['/api/queue?status=bogus', 'invalid_status'],
    ['/api/queue?status=pending&status=held', 'invalid_query'],
    ['/api/queue?limit=0', 'invalid_limit'],
    ['/api/queue?limit=201', 'invalid_limit'],
    ['/api/queue?limit=abc', 'invalid_limit'],
    ['/api/queue?limit=%205', 'invalid_limit'],
    ['/api/queue?offset=-1', 'invalid_offset'],
    ['/api/queue?offset=100001', 'invalid_offset'],
    ['/api/queue?offset=abc', 'invalid_offset'],
    ['/api/queue?foo=1', 'invalid_query'],
    ['/api/queue?status=all&extra=1', 'invalid_query'],
  ];
  for (const [p, code] of invalid) {
    const res = await request(port, { path: p });
    assert.equal(res.status, 400, p);
    assert.equal(res.json().error, code, p);
    assertNoSecret(res.text, p);
  }
  assert.equal(mock.requests.length, before);
});

test('GET /api/submission/:id validates ids, proxies admin detail and enriches party lookups', async (t) => {
  const { port, mock } = await setup(t);

  const res = await request(port, { path: '/api/submission/sub_held1' });
  assert.equal(res.status, 200);
  const data = res.json();
  assert.equal(data.ok, true);
  assert.equal(data.submission.id, 'sub_held1');
  assert.equal(data.submission.held, true);
  assert.deepEqual(data.submission.filterReasonCodes, ['excessive_emoji']);
  assert.equal(data.submission.reviewerNote, 'Check the emoji count');
  assert.equal(data.submission.build.party.length, 1);
  assert.deepEqual(data.enriched.specialization, { id: 'spec:animator', name: 'Animator' });
  assert.equal(data.enriched.party.length, 1);
  assert.equal(data.enriched.party[0].name, 'Alpha Beast');
  assert.equal(data.enriched.party[0].klass, 'Chaos');
  assert.equal(data.enriched.party[0].spriteUrl, '/sprites/spr_crits_battle_123.png');
  assert.equal(data.enriched.party[0].fusionName, 'Beta Beast');
  assert.deepEqual(data.enriched.party[0].gems, [{ spellId: 'spell:zap', name: 'Zap', tier: 15 }]);
  assert.equal(mock.requests.at(-1).url, '/v1/admin/submissions/sub_held1');
  assert.equal(mock.requests.at(-1).headers.authorization, `Bearer ${SECRET}`);
  assertNoSecret(res.text, 'submission detail');

  const missing = await request(port, { path: '/api/submission/sub_missing' });
  assert.equal(missing.status, 404);
  assert.equal(missing.json().error, 'submission_not_found');
  assert.equal(missing.json().message, 'Submission not found.');
  assertNoSecret(missing.text, 'submission 404');

  const unavailable = await request(port, { path: '/api/submission/sub_fail' });
  assert.equal(unavailable.status, 503);
  assert.equal(unavailable.json().error, 'database_unavailable');
  assertNoSecret(unavailable.text, 'submission 503');

  const before = mock.requests.length;
  for (const bad of [
    '/api/submission/-bad',
    '/api/submission/_bad',
    '/api/submission/sub.abc',
    '/api/submission/sub%20abc',
    '/api/submission/sub%3Brm',
    '/api/submission/..%2Fpackage.json',
    '/api/submission/%00',
    `/api/submission/${'a'.repeat(121)}`,
  ]) {
    const badRes = await request(port, { path: bad });
    assert.equal(badRes.status, 400, bad);
    assert.equal(badRes.json().error, 'invalid_id', bad);
    assertNoSecret(badRes.text, bad);
  }
  const withQuery = await request(port, { path: '/api/submission/sub_held1?x=1' });
  assert.equal(withQuery.status, 400);
  assert.equal(withQuery.json().error, 'invalid_query');
  assert.equal(mock.requests.length, before);
});

test('maps and sanitizes upstream admin errors (401/503/500/bad JSON) without leaking tokens', async (t) => {
  const { port, mock } = await setup(t);

  mock.state.handler = (record, res, send) => {
    send(res, 401, { ok: false, error: 'unauthorized', message: 'Admin authorization is required.' });
  };
  const unauth = await request(port, { path: '/api/stats' });
  assert.equal(unauth.status, 401);
  assert.equal(unauth.json().ok, false);
  assert.equal(unauth.json().error, 'unauthorized');
  assert.match(unauth.json().message, /ADMIN_TOKEN/);
  assert.match(unauth.json().message, /rejected/);
  assertNoSecret(unauth.text, 'upstream 401');

  mock.state.handler = (record, res, send) => {
    send(res, 503, { ok: false, error: 'admin_unavailable', message: 'Admin API is not configured.' });
  };
  const adminUnavailable = await request(port, { path: '/api/queue?status=all' });
  assert.equal(adminUnavailable.status, 503);
  assert.equal(adminUnavailable.json().error, 'admin_unavailable');
  assert.match(adminUnavailable.json().message, /ADMIN_TOKEN secret/);
  assertNoSecret(adminUnavailable.text, 'upstream 503');

  mock.state.handler = (record, res, send) => {
    send(res, 500, { ok: false, error: 'internal_error', message: `boom ${SECRET}` });
  };
  const serverErr = await request(port, { path: '/api/stats' });
  assert.equal(serverErr.status, 502);
  assert.equal(serverErr.json().error, 'internal_error');
  assert.ok(!serverErr.text.includes(SECRET), 'upstream 500 message leaked token');
  assert.match(serverErr.json().message, /\[redacted\]/);

  mock.state.handler = (record, res, send) => {
    send(res, 400, { ok: false, error: 'bad_request', message: `echo ${SECRET}`, fieldErrors: { x: `bad ${SECRET}` } });
  };
  const badRequest = await request(port, { path: '/api/stats' });
  assert.equal(badRequest.status, 400);
  assert.equal(badRequest.json().error, 'bad_request');
  assert.ok(!badRequest.text.includes(SECRET), 'upstream 400 leaked token');
  assert.match(badRequest.json().fields.x, /\[redacted\]/);

  mock.state.handler = (record, res, send) => {
    send(res, 401, { ok: false, error: 'unauthorized', message: `token was ${SECRET}` });
  };
  const echoUnauth = await request(port, { path: '/api/submission/sub_held1' });
  assert.equal(echoUnauth.status, 401);
  assertNoSecret(echoUnauth.text, 'upstream 401 echo');

  mock.state.handler = (record, res, send) => {
    send(res, 200, '<html>not json</html>');
  };
  const badJson = await request(port, { path: '/api/stats' });
  assert.equal(badJson.status, 502);
  assert.equal(badJson.json().error, 'invalid_upstream_response');
  assertNoSecret(badJson.text, 'upstream bad json');

  mock.state.handler = (record, res, send) => {
    send(res, 200, { ok: true, submissions: 'not-an-array' });
  };
  const badQueue = await request(port, { path: '/api/queue?status=all' });
  assert.equal(badQueue.status, 502);
  assert.equal(badQueue.json().error, 'invalid_upstream_response');
});

// ---------------------------------------------------------------------------
// Mutating actions via pipeline
// ---------------------------------------------------------------------------

test('POST approve runs pipeline/submission_queue.py with validated argv, env token and shell:false', async (t) => {
  const runner = fakeRunner();
  const { port, mock, logs } = await setup(t, { runPipeline: runner });

  const res = await postJson(port, 'approve', {
    id: 'sub_abc123',
    note: '  Tested at RD 90; rm -rf / $(whoami) `id` "dq"  ',
    slug: 'my-build',
    reviewer: 'IrulanSB',
  });
  assert.equal(res.status, 200);
  const data = res.json();
  assert.equal(data.ok, true);
  assert.equal(data.action, 'approve');
  assert.equal(data.exitCode, 0);
  assert.equal(data.durationMs, 42);
  assert.match(data.output, /pipeline stdout/);
  assert.match(data.stdout, /pipeline stdout/);
  assert.match(data.stderr, /pipeline stderr/);
  assert.match(data.summary, /npm run deploy/);
  assert.match(data.summary, /Nothing was pushed or deployed/i);
  assertNoSecret(res.text, 'approve response');

  assert.equal(runner.calls.length, 1);
  const invocation = runner.calls[0];
  assert.equal(invocation.command, 'python-test');
  assert.equal(invocation.options.shell, false);
  assert.equal(invocation.options.cwd, DEFAULT_REPO_ROOT);
  assert.equal(invocation.options.env.ADMIN_TOKEN, SECRET);
  assert.equal(invocation.options.env.IRU_API_URL, mock.url);
  assert.deepEqual(invocation.args, [
    SCRIPT_PATH,
    'approve',
    'sub_abc123',
    '--note',
    'Tested at RD 90; rm -rf / $(whoami) `id` "dq"',
    '--slug',
    'my-build',
    '--reviewer',
    'IrulanSB',
  ]);
  assert.ok(invocation.args.every((arg) => !arg.includes(SECRET)), 'token must not appear in argv');
  assert.equal(mock.requests.length, 0, 'approve is executed by the pipeline, not directly by the server');
  assert.ok(logs.every((line) => !line.includes(SECRET)));
  assert.ok(logs.some((line) => line.includes('action=approve ok=true')));
});

test('POST needs-changes, reject, delete and merge map to the pipeline subcommands', async (t) => {
  const runner = fakeRunner();
  const { port, mock } = await setup(t, { runPipeline: runner });

  const changesNote = 'Add the artifact tier;\n$(touch /tmp/pwned)';
  const changes = await postJson(port, 'needs-changes', { id: 'sub_abc123', note: `  ${changesNote}  ` });
  assert.equal(changes.status, 200);
  assert.equal(changes.json().ok, true);
  assert.match(changes.json().summary, /needs_changes/);
  assert.deepEqual(runner.calls.at(-1).args, [SCRIPT_PATH, 'needs-changes', 'sub_abc123', '--note', changesNote]);

  const rejected = await postJson(port, 'reject', { id: 'sub_abc123', note: 'Not a legal build' });
  assert.equal(rejected.status, 200);
  assert.equal(rejected.json().ok, true);
  assert.match(rejected.json().summary, /declined/);
  assert.deepEqual(runner.calls.at(-1).args, [SCRIPT_PATH, 'reject', 'sub_abc123', '--note', 'Not a legal build']);

  const deleted = await postJson(port, 'delete', { id: 'sub_abc123' });
  assert.equal(deleted.status, 200);
  assert.equal(deleted.json().ok, true);
  assert.deepEqual(runner.calls.at(-1).args, [SCRIPT_PATH, 'delete', 'sub_abc123']);

  const merged = await postJson(port, 'merge', { id: 'sub_dup', target: 'sub_keep' });
  assert.equal(merged.status, 200);
  assert.equal(merged.json().ok, true);
  assert.deepEqual(runner.calls.at(-1).args, [SCRIPT_PATH, 'merge', 'sub_dup', '--target', 'sub_keep']);

  for (const call of runner.calls) {
    assert.equal(call.options.shell, false);
    assert.equal(call.options.cwd, DEFAULT_REPO_ROOT);
    assert.equal(call.options.env.ADMIN_TOKEN, SECRET);
    assert.equal(call.options.env.IRU_API_URL, mock.url);
    assert.ok(call.args.every((arg) => !arg.includes(SECRET)));
  }
  assert.equal(runner.calls.length, 4);
  assert.equal(mock.requests.length, 0);
});

test('POST rebuild-cache calls the admin endpoint directly and never runs the pipeline', async (t) => {
  const runner = fakeRunner();
  const { port, mock } = await setup(t, { runPipeline: runner });

  const res = await postJson(port, 'rebuild-cache', {});
  assert.equal(res.status, 200);
  const data = res.json();
  assert.equal(data.ok, true);
  assert.equal(data.action, 'rebuild-cache');
  assert.match(data.summary, /pending \+ approved/);
  assert.match(data.summary, /pending 1, approved 0/);
  assert.deepEqual(data.upstream.rebuilt, ['pending', 'approved']);
  assert.equal(runner.calls.length, 0);
  assert.equal(mock.requests.length, 1);
  assert.equal(mock.requests[0].method, 'POST');
  assert.equal(mock.requests[0].url, '/v1/admin/rebuild-cache');
  assert.equal(mock.requests[0].headers.authorization, `Bearer ${SECRET}`);
  assertNoSecret(res.text, 'rebuild-cache');

  mock.state.handler = (record, res2, send) => send(res2, 401, { ok: false, error: 'unauthorized', message: 'Admin authorization is required.' });
  const failed = await postJson(port, 'rebuild-cache', {});
  assert.equal(failed.status, 401);
  assert.equal(failed.json().error, 'unauthorized');
  assertNoSecret(failed.text, 'rebuild-cache 401');
});

test('pipeline failures map to 422/504/500 and redact the token from captured output', async (t) => {
  let mode = 'fail';
  const runner = fakeRunner(() => {
    if (mode === 'fail') {
      return { exitCode: 2, stdout: `stdout has ${SECRET}\n`, stderr: `stderr has ${SECRET}\n`, output: `combined ${SECRET} end\n`, durationMs: 7 };
    }
    if (mode === 'timeout') return { exitCode: -1, stdout: '', stderr: '', output: '', durationMs: 500, timedOut: true };
    if (mode === 'spawn') return { exitCode: -1, stdout: '', stderr: '', output: '', durationMs: 1, spawnError: 'spawn python ENOENT' };
    if (mode === 'huge') {
      return {
        exitCode: 0,
        stdout: `${SECRET}${'S'.repeat(9000)}STDOUT-END`,
        stderr: `${'E'.repeat(9000)}STDERR-END`,
        output: `${'O'.repeat(14000)}OUTPUT-TAIL-END`,
        durationMs: 5,
      };
    }
    return { exitCode: 0, stdout: 'ok', stderr: '', output: 'ok', durationMs: 1 };
  });
  const { port, logs } = await setup(t, { runPipeline: runner });

  const failed = await postJson(port, 'reject', { id: 'sub_abc', note: 'Not legal' });
  assert.equal(failed.status, 422);
  const fdata = failed.json();
  assert.equal(fdata.ok, false);
  assert.equal(fdata.error, 'pipeline_failed');
  assert.equal(fdata.exitCode, 2);
  assert.equal(fdata.summary, 'Pipeline failed (exit 2).');
  assert.match(fdata.output, /\[redacted\] end/);
  assert.match(fdata.stdout, /\[redacted\]/);
  assert.match(fdata.stderr, /\[redacted\]/);
  assertNoSecret(failed.text, 'pipeline failed response');

  mode = 'huge';
  const huge = await postJson(port, 'approve', { id: 'sub_abc' });
  assert.equal(huge.status, 200);
  const hdata = huge.json();
  assert.equal(hdata.ok, true);
  assert.ok(hdata.stdout.length <= 8000, `stdout tail length ${hdata.stdout.length}`);
  assert.ok(hdata.stdout.endsWith('STDOUT-END'));
  assert.equal(hdata.stdout.length, 8000);
  assert.ok(hdata.stderr.length <= 8000);
  assert.equal(hdata.stderr.length, 8000);
  assert.ok(hdata.stderr.endsWith('STDERR-END'));
  assert.ok(hdata.output.length <= 12000);
  assert.equal(hdata.output.length, 12000);
  assert.ok(hdata.output.endsWith('OUTPUT-TAIL-END'));
  assertNoSecret(huge.text, 'huge output');

  mode = 'timeout';
  const timed = await postJson(port, 'delete', { id: 'sub_abc' });
  assert.equal(timed.status, 504);
  assert.equal(timed.json().error, 'pipeline_timeout');
  assert.equal(timed.json().timedOut, true);

  mode = 'spawn';
  const spawn = await postJson(port, 'delete', { id: 'sub_abc' });
  assert.equal(spawn.status, 500);
  assert.equal(spawn.json().error, 'pipeline_unavailable');
  assert.match(spawn.json().message, /PYTHON/);
  assert.match(spawn.json().message, /OWNER_CONSOLE_PYTHON/);
  assertNoSecret(spawn.text, 'spawn failure');

  assert.ok(logs.every((line) => !line.includes(SECRET)), 'logs must never contain the token');
});

test('pipeline actions return 500 pipeline_unavailable with diagnostics when Python resolution fails', async (t) => {
  const failure = new ConfigError(
    'OWNER_CONSOLE_PYTHON is not a working Python 3 interpreter (OWNER_CONSOLE_PYTHON: exit 9009: Windows Store alias or Python is not installed (Python was not found; run without arguments to install from the Microsoft Store)). '
    + 'Set OWNER_CONSOLE_PYTHON (or PYTHON) to a working Python 3 executable or launcher (for example the path printed by `uv python find`, or `py -3`), or install Python, then restart the owner console.',
    'python_unavailable',
  );
  failure.reason = 'Python was not found; run without arguments to install from the Microsoft Store';
  failure.attempts = [
    {
      source: 'OWNER_CONSOLE_PYTHON',
      command: 'python',
      outcome: 'failed',
      exitCode: 9009,
      reason: 'exit 9009: Windows Store alias or Python is not installed',
    },
  ];
  failure.stderr = `Python was not found; run without arguments to install from the Microsoft Store ${SECRET}\n`;
  failure.stdout = '';
  failure.output = `[OWNER_CONSOLE_PYTHON] python — failed: exit 9009\n${failure.stderr}`;
  const runner = fakeRunner();
  const { port, logs } = await setup(t, {
    pythonCommand: undefined,
    resolvePython: async () => { throw failure; },
    runPipeline: runner,
  });

  const res = await postJson(port, 'reject', { id: 'sub_abc', note: 'Loser do better.' });
  assert.equal(res.status, 500);
  const data = res.json();
  assert.equal(data.ok, false);
  assert.equal(data.error, 'pipeline_unavailable');
  assert.equal(data.exitCode, -1);
  assert.equal(data.summary, 'Python interpreter not found.');
  assert.match(data.message, /Could not start the Python pipeline/);
  assert.match(data.message, /OWNER_CONSOLE_PYTHON/);
  assert.match(data.message, /Python 3 executable/);
  assert.match(data.output, /Python was not found/);
  assert.match(data.stderr, /Python was not found/);
  assert.match(data.stderr, /\[redacted\]/);
  assert.equal(data.attempts.length, 1);
  assert.equal(data.attempts[0].source, 'OWNER_CONSOLE_PYTHON');
  assert.equal(data.attempts[0].exitCode, 9009);
  assert.equal(runner.calls.length, 0);
  assertNoSecret(res.text, 'python resolution failure');
  assert.ok(logs.every((line) => !line.includes(SECRET)));
  assert.ok(logs.some((line) => line.includes('action=reject ok=false exit=-1')));
});

test('pipeline launch failures (exit 9009 Windows Store alias) explain the cause and surface the stderr tail', async (t) => {
  const runner = fakeRunner({
    exitCode: 9009,
    stdout: '',
    stderr: `Python was not found; run without arguments to install from the Microsoft Store, or disable this shortcut from Settings > Manage App Execution Aliases. ${SECRET}\r\n`,
    output: `Python was not found; run without arguments to install from the Microsoft Store, or disable this shortcut from Settings > Manage App Execution Aliases. ${SECRET}\r\n`,
    durationMs: 60,
    timedOut: false,
    spawnError: null,
  });
  const { port } = await setup(t, { runPipeline: runner });

  const res = await postJson(port, 'reject', { id: 'sub_abc', note: 'Loser do better.' });
  assert.equal(res.status, 500);
  const data = res.json();
  assert.equal(data.ok, false);
  assert.equal(data.error, 'pipeline_unavailable');
  assert.equal(data.failureKind, 'python_not_found');
  assert.equal(data.exitCode, 9009);
  assert.equal(data.summary, 'Python could not be started.');
  assert.match(data.message, /Python could not be started \(exit 9009\)/);
  assert.match(data.message, /Microsoft Store/);
  assert.match(data.message, /OWNER_CONSOLE_PYTHON/);
  assert.doesNotMatch(data.message, /Review the captured output/);
  assert.match(data.output, /Python was not found/);
  assert.match(data.stderr, /Python was not found/);
  assert.match(data.stderr, /\[redacted\]/);
  assertNoSecret(res.text, 'launch failure');
});

test('POST reject runs the real pipeline with an auto-detected Python against a local mock admin API', async (t) => {
  let interpreter;
  try {
    interpreter = await resolvePythonInterpreter({
      env: process.env,
      platform: process.platform,
      repoRoot: DEFAULT_REPO_ROOT,
    });
  } catch (err) {
    t.skip(`No working Python 3 interpreter on this machine: ${err.message}`);
    return;
  }
  const mock = await startMockUpstream(t);
  mock.state.handler = (record, res, send) => {
    const url = new URL(record.url, 'http://mock.local');
    if (record.method === 'GET' && url.pathname === '/v1/admin/submissions/sub_e2e') {
      send(res, 200, {
        ok: true,
        submission: { id: 'sub_e2e', status: 'in_review', held: true, credit: 'Tester', title: 'E2E mock', build: { party: [] } },
      });
      return;
    }
    if (record.method === 'PATCH' && url.pathname === '/v1/admin/submissions/sub_e2e') {
      const patch = JSON.parse(record.body || '{}');
      send(res, 200, { ok: true, submission: { id: 'sub_e2e', status: patch.status || 'declined' } });
      return;
    }
    send(res, 404, { ok: false, error: 'not_found', message: 'Unexpected mock endpoint.' });
  };
  const logs = [];
  const logger = {
    info: (...args) => logs.push(args.join(' ')),
    warn: (...args) => logs.push(args.join(' ')),
    error: (...args) => logs.push(args.join(' ')),
    log: (...args) => logs.push(args.join(' ')),
  };
  const app = createOwnerConsole({
    repoRoot: DEFAULT_REPO_ROOT,
    env: process.env,
    baseEnv: process.env,
    apiUrl: mock.url,
    getToken: () => ({ token: SECRET, source: 'env' }),
    logger,
    lookups: LOOKUPS,
  });
  const { port } = await app.listen(0);
  t.after(() => app.close());

  const info = await app.getPythonInfo();
  assert.equal(info.ok, true);
  assert.equal(info.interpreter.command, interpreter.command);

  const res = await postJson(port, 'reject', { id: 'sub_e2e', note: 'Loser do better.' });
  assert.equal(res.status, 200, res.text);
  const data = res.json();
  assert.equal(data.ok, true);
  assert.equal(data.exitCode, 0);
  assert.match(data.output, /Updated submission sub_e2e: status=declined; reviewer_note saved\./);
  assert.match(data.summary, /declined/);
  assertNoSecret(res.text, 'e2e reject');

  const getReq = mock.requests.find((record) => record.method === 'GET' && record.url === '/v1/admin/submissions/sub_e2e');
  assert.ok(getReq, 'pipeline should GET the mock submission');
  assert.equal(getReq.headers.authorization, `Bearer ${SECRET}`);
  const patchReq = mock.requests.find((record) => record.method === 'PATCH' && record.url === '/v1/admin/submissions/sub_e2e');
  assert.ok(patchReq, 'pipeline should PATCH the mock submission');
  assert.equal(patchReq.headers.authorization, `Bearer ${SECRET}`);
  const patch = JSON.parse(patchReq.body);
  assert.equal(patch.status, 'declined');
  assert.equal(patch.reviewer_note, 'Loser do better.');
  assert.equal(patch.reviewer, 'IrulanSB');
  assert.equal(mock.requests.length, 2, 'only the local mock admin API should be contacted');
  assert.ok(logs.every((line) => !line.includes(SECRET)));
  assert.ok(logs.some((line) => line.includes('action=reject ok=true exit=0')));
});

test('pipeline actions are serialized: a concurrent action gets 409 action_in_progress', async (t) => {
  let releaseFirst;
  const gate = new Promise((resolve) => { releaseFirst = resolve; });
  let startedResolve;
  const started = new Promise((resolve) => { startedResolve = resolve; });
  const calls = [];
  const runner = async (invocation) => {
    calls.push(invocation);
    if (calls.length === 1) {
      startedResolve();
      await gate;
      return { exitCode: 0, stdout: 'first done\n', stderr: '', output: 'first done\n', durationMs: 20, timedOut: false, spawnError: null };
    }
    return { exitCode: 0, stdout: 'later done\n', stderr: '', output: 'later done\n', durationMs: 5, timedOut: false, spawnError: null };
  };
  const { port } = await setup(t, { runPipeline: runner });

  const firstPromise = postJson(port, 'approve', { id: 'sub_first' });
  await started;

  const second = await postJson(port, 'delete', { id: 'sub_second' });
  assert.equal(second.status, 409);
  assert.equal(second.json().error, 'action_in_progress');
  assert.equal(calls.length, 1);

  // Read-only routes still work while a pipeline action is running.
  const stats = await request(port, { path: '/api/stats' });
  assert.equal(stats.status, 200);

  releaseFirst();
  const first = await firstPromise;
  assert.equal(first.status, 200);
  assert.equal(first.json().ok, true);
  assert.match(first.json().output, /first done/);

  const third = await postJson(port, 'delete', { id: 'sub_second' });
  assert.equal(third.status, 200);
  assert.equal(third.json().ok, true);
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[0].args, [SCRIPT_PATH, 'approve', 'sub_first']);
  assert.deepEqual(calls[1].args, [SCRIPT_PATH, 'delete', 'sub_second']);
});

test('default max body limit constant is 64 KiB', () => {
  assert.equal(MAX_BODY_BYTES, 65536);
});

// ---------------------------------------------------------------------------
// CLI parsing
// ---------------------------------------------------------------------------

test('parseCliArgs accepts --port / --api-url / --help and rejects unknown or incomplete options', () => {
  assert.deepEqual(parseCliArgs([]), { port: undefined, apiUrl: undefined, help: false });
  assert.deepEqual(parseCliArgs(['--port', '8790', '--api-url', 'https://api.example']), {
    port: '8790',
    apiUrl: 'https://api.example',
    help: false,
  });
  assert.deepEqual(parseCliArgs(['--port=8791', '--api-url=http://127.0.0.1:8787/']), {
    port: '8791',
    apiUrl: 'http://127.0.0.1:8787/',
    help: false,
  });
  assert.equal(parseCliArgs(['--help']).help, true);
  assert.equal(parseCliArgs(['-h']).help, true);

  assert.throws(() => parseCliArgs(['--port']), (err) => err instanceof ConfigError && err.code === 'invalid_args');
  assert.throws(() => parseCliArgs(['--api-url']), (err) => err instanceof ConfigError && err.code === 'invalid_args');
  assert.throws(
    () => parseCliArgs(['--evil\u0007option']),
    (err) => err instanceof ConfigError && err.code === 'invalid_args' && !err.message.includes('\u0007'),
  );
  assert.match(USAGE, /--port/);
  assert.match(USAGE, /--api-url/);
  assert.match(USAGE, /127\.0\.0\.1/);
  assert.match(USAGE, /npm run owner-console/);
});

#!/usr/bin/env node
// Siralim Atlas — LOCAL owner console server.
//
// A PC-only (127.0.0.1) wrapper around the iru-api admin API and the existing
// publish pipeline. ADMIN_TOKEN is resolved server-side (same rules as
// pipeline/iru_api.py) and is never sent to the browser, logged, or put on a
// command line. Pipeline actions spawn pipeline/submission_queue.py with an
// argument array and shell:false. Nothing here pushes commits or deploys.

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  ACTION_NAMES,
  AdminApiError,
  CUSTOM_HEADER,
  CUSTOM_HEADER_VALUE,
  ConfigError,
  DEFAULT_FETCH_TIMEOUT_MS,
  DEFAULT_PIPELINE_TIMEOUT_MS,
  DEFAULT_PORT,
  MAX_BODY_BYTES,
  PROCESS_OUTPUT_TAIL_LIMIT,
  PROCESS_STDERR_TAIL_LIMIT,
  PROCESS_STDOUT_TAIL_LIMIT,
  PYTHON_SETUP_HINT,
  QUEUE_STATUSES,
  ValidationError,
  buildPipelineInvocation,
  classifyPythonLaunchFailure,
  createAdminClient,
  enrichSubmission,
  loadAtlasLookups,
  redactSecrets,
  resolveAdminTokenInfo,
  resolveCliApiUrl,
  resolvePort,
  resolvePythonInterpreter,
  runProcess,
  sanitizeUpstreamText,
  validateActionInput,
  validateId,
} from './lib.mjs';

const MODULE_DIR = path.dirname(fileURLToPath(import.meta.url));
export const DEFAULT_REPO_ROOT = path.resolve(MODULE_DIR, '..', '..');
const REPO_ROOT = DEFAULT_REPO_ROOT;

const STATIC_FILES = new Map([
  ['/', { file: 'index.html', type: 'text/html; charset=utf-8' }],
  ['/index.html', { file: 'index.html', type: 'text/html; charset=utf-8' }],
  ['/app.js', { file: 'app.js', type: 'text/javascript; charset=utf-8' }],
  ['/style.css', { file: 'style.css', type: 'text/css; charset=utf-8' }],
]);

const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "img-src 'self' data:",
  "style-src 'self'",
  "script-src 'self'",
  "connect-src 'self'",
  "base-uri 'none'",
  "frame-ancestors 'none'",
  "form-action 'none'",
].join('; ');

const SPRITE_PATH_PATTERN = /^\/sprites\/(spr_crits_battle_\d{1,4}\.png)$/;

const ACTION_SUMMARIES = Object.freeze({
  approve: 'Approval pipeline finished: the approved record, shared shard and Simulated evidence were written/validated, a local git commit was created, and the backend status was updated. Nothing was pushed or deployed — review the commit, then run "npm run deploy" separately.',
  'needs-changes': 'Needs-changes recorded: backend status set to needs_changes with the reviewer note (pipeline/submission_queue.py needs-changes).',
  reject: 'Submission declined: backend status set to declined with the reviewer note (pipeline/submission_queue.py reject).',
  delete: 'Submission deleted from the iru-api backend (submission, votes and reactions removed).',
  merge: 'Duplicate merged: votes and reactions were moved to the target and the source submission was deleted.',
});

export const USAGE = `Siralim Atlas — owner console (LOCAL ONLY, binds 127.0.0.1)

Usage:
  npm run owner-console -- [options]
  node tools/owner-console/server.mjs [options]

Options:
  --port <n>        Port on 127.0.0.1 (default: PORT env or ${DEFAULT_PORT}; 0 picks a free port)
  --api-url <url>   iru-api base URL (default: IRU_API_URL env or https://iru-api.iru-api.workers.dev)
  --help            Show this help

Environment:
  ADMIN_TOKEN              Admin bearer token (preferred; kept server-side, never sent to the browser)
  IRU_API_TOKEN_FILE       Path to a local admin token file (overrides the default)
  IRU_API_ADMIN_TOKEN_FILE Legacy fallback for IRU_API_TOKEN_FILE
  IRU_API_URL              iru-api base URL (https only, except localhost)
  OWNER_CONSOLE_PYTHON     Preferred Python 3 executable or launcher + args (e.g. "py -3") for pipeline actions
  PYTHON                   Legacy fallback for the Python executable (OWNER_CONSOLE_PYTHON wins)
  PORT                     Default port when --port is not passed

When OWNER_CONSOLE_PYTHON / PYTHON are unset, the console auto-detects a working Python 3:
project .venv/venv, py -3, python3/python on PATH (skipping Windows Store alias stubs and
.cmd/.bat shims that shell-free spawn cannot run), then "uv python find". The resolved
interpreter is probed at startup and shown in the startup banner.

The console is never deployed. Approvals run pipeline/submission_queue.py locally and commit
locally only; pushing and "npm run deploy" remain separate manual steps.`;

function baseHeaders() {
  return {
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'X-Frame-Options': 'DENY',
  };
}

function sendJson(res, status, payload, extraHeaders = {}) {
  if (res.writableEnded) return;
  const body = Buffer.from(JSON.stringify(payload), 'utf8');
  res.writeHead(status, {
    ...baseHeaders(),
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': body.length,
    ...extraHeaders,
  });
  res.end(body);
}

function methodNotAllowed(res, allow) {
  sendJson(
    res,
    405,
    { ok: false, error: 'method_not_allowed', message: `Only ${allow} is supported for this endpoint.` },
    { Allow: allow },
  );
}

function checkHostHeader(rawHost, listeningPort) {
  if (typeof rawHost !== 'string') return null;
  const match = /^(127\.0\.0\.1|localhost)(?::(\d{1,5}))?$/i.exec(rawHost.trim());
  if (!match) return null;
  const port = match[2] !== undefined ? Number(match[2]) : 80;
  if (!Number.isInteger(port) || port < 0 || port > 65535) return null;
  if (listeningPort !== null && port !== listeningPort) return null;
  return { hostname: match[1].toLowerCase(), host: rawHost.trim().toLowerCase(), port };
}

function checkCsrf(req, hostInfo) {
  const origin = req.headers.origin;
  if (typeof origin !== 'string' || !origin) {
    return { ok: false, status: 403, error: 'invalid_origin', message: 'POST requests require an Origin header from this console.' };
  }
  let parsed;
  try {
    parsed = new URL(origin);
  } catch {
    return { ok: false, status: 403, error: 'invalid_origin', message: 'POST requests require a same-origin Origin header.' };
  }
  const originPort = parsed.port ? Number(parsed.port) : 80;
  const expectedOrigin = `http://${hostInfo.host}`;
  if (
    parsed.protocol !== 'http:'
    || parsed.username
    || parsed.password
    || parsed.search
    || parsed.hash
    || origin.toLowerCase() !== expectedOrigin
    || parsed.hostname.toLowerCase() !== hostInfo.hostname
    || originPort !== hostInfo.port
  ) {
    return { ok: false, status: 403, error: 'invalid_origin', message: 'POST requests must come from the console page on this exact origin.' };
  }
  const site = req.headers['sec-fetch-site'];
  if (typeof site === 'string' && site && !['same-origin', 'none'].includes(site.toLowerCase())) {
    return { ok: false, status: 403, error: 'invalid_origin', message: 'Cross-site POST requests are not allowed.' };
  }
  if (req.headers[CUSTOM_HEADER] !== CUSTOM_HEADER_VALUE) {
    return {
      ok: false,
      status: 403,
      error: 'missing_custom_header',
      message: `POST requests require the ${CUSTOM_HEADER}: ${CUSTOM_HEADER_VALUE} header.`,
    };
  }
  const contentType = req.headers['content-type'];
  if (typeof contentType !== 'string' || !/^application\/json(?:\s*;|$)/i.test(contentType.trim())) {
    return { ok: false, status: 415, error: 'unsupported_media_type', message: 'Content-Type must be application/json.' };
  }
  return { ok: true };
}

function readJsonBody(req, maxBytes) {
  return new Promise((resolve) => {
    const rawLength = req.headers['content-length'];
    if (rawLength !== undefined) {
      const value = String(rawLength).trim();
      if (!/^\d+$/.test(value)) {
        req.resume();
        resolve({ ok: false, status: 400, error: 'invalid_request', message: 'Invalid Content-Length header.' });
        return;
      }
      if (Number(value) > maxBytes) {
        req.resume();
        resolve({ ok: false, status: 413, error: 'payload_too_large', message: `Request body must be at most ${maxBytes} bytes.` });
        return;
      }
    }
    const chunks = [];
    let total = 0;
    let done = false;
    const finish = (result) => {
      if (done) return;
      done = true;
      resolve(result);
    };
    req.on('data', (chunk) => {
      if (done) return;
      total += chunk.length;
      if (total > maxBytes) {
        finish({ ok: false, status: 413, error: 'payload_too_large', message: `Request body must be at most ${maxBytes} bytes.` });
        req.resume();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (done) return;
      const text = Buffer.concat(chunks).toString('utf8');
      if (!text.trim()) {
        finish({ ok: false, status: 400, error: 'invalid_json', message: 'Request body must be a JSON object.' });
        return;
      }
      let value;
      try {
        value = JSON.parse(text);
      } catch {
        finish({ ok: false, status: 400, error: 'invalid_json', message: 'Request body must be valid JSON.' });
        return;
      }
      if (value === null || typeof value !== 'object' || Array.isArray(value)) {
        finish({ ok: false, status: 400, error: 'invalid_json', message: 'Request body must be a JSON object.' });
        return;
      }
      finish({ ok: true, value });
    });
    req.on('error', () => finish({ ok: false, status: 400, error: 'invalid_request', message: 'Request body could not be read.' }));
    req.on('aborted', () => finish({ ok: false, status: 400, error: 'invalid_request', message: 'Request body was aborted.' }));
  });
}

function tailText(text, limit) {
  return text.length > limit ? text.slice(-limit) : text;
}

function safePathForLog(rawUrl) {
  const raw = typeof rawUrl === 'string' ? rawUrl.split('?')[0] : '/';
  return raw.replace(/[^\x20-\x7e]/g, '?').slice(0, 100);
}

/**
 * Create the local owner console (does not listen until listen() is called).
 * Every side-effecting dependency is injectable for tests.
 */
export function createOwnerConsole(options = {}) {
  const repoRoot = options.repoRoot ?? REPO_ROOT;
  const staticDir = options.staticDir ?? MODULE_DIR;
  const spritesDir = options.spritesDir ?? path.join(repoRoot, 'public', 'sprites');
  const env = options.env ?? process.env;
  const apiUrl = options.apiUrl ?? resolveCliApiUrl({ env });
  const fetchImpl = options.fetchImpl ?? ((...args) => globalThis.fetch(...args));
  const logger = options.logger ?? console;
  const baseEnv = options.baseEnv ?? env;
  const platform = options.platform ?? process.platform;
  const pythonCommandOverride = typeof options.pythonCommand === 'string' && options.pythonCommand.trim()
    ? options.pythonCommand.trim()
    : null;
  const pythonInterpreterOverride = options.pythonInterpreter
    && typeof options.pythonInterpreter === 'object'
    && typeof options.pythonInterpreter.command === 'string'
    && options.pythonInterpreter.command.trim()
    ? options.pythonInterpreter
    : null;
  const pipelineTimeoutMs = options.pipelineTimeoutMs ?? DEFAULT_PIPELINE_TIMEOUT_MS;
  const fetchTimeoutMs = options.fetchTimeoutMs ?? DEFAULT_FETCH_TIMEOUT_MS;
  const healthTimeoutMs = options.healthTimeoutMs ?? Math.min(fetchTimeoutMs, 8000);
  const maxBodyBytes = options.maxBodyBytes ?? MAX_BODY_BYTES;
  const runPipeline = options.runPipeline
    ?? ((invocation) => runProcess(invocation.command, invocation.args, { ...invocation.options, timeoutMs: pipelineTimeoutMs }));
  const getTokenInfo = options.getTokenInfo ?? options.getToken ?? (() => {
    try {
      return resolveAdminTokenInfo({ env, defaultTokenFile: options.defaultTokenFile });
    } catch (err) {
      return { token: null, source: 'missing', error: err instanceof Error ? err.message : 'ADMIN_TOKEN is not configured.' };
    }
  });

  // Python resolution is async (it probes candidates) and memoized. Injected
  // pythonCommand / pythonInterpreter options bypass discovery for tests.
  let pythonResolutionPromise = null;
  function resolvePythonInfo() {
    if (!pythonResolutionPromise) {
      if (pythonInterpreterOverride) {
        const args = Array.isArray(pythonInterpreterOverride.args)
          ? pythonInterpreterOverride.args.filter((arg) => typeof arg === 'string')
          : [];
        const command = pythonInterpreterOverride.command.trim();
        pythonResolutionPromise = Promise.resolve({
          ok: true,
          interpreter: {
            command,
            args,
            source: pythonInterpreterOverride.source || 'options',
            version: typeof pythonInterpreterOverride.version === 'string' ? pythonInterpreterOverride.version : null,
            executable: typeof pythonInterpreterOverride.executable === 'string' ? pythonInterpreterOverride.executable : command,
            label: `${command}${args.length ? ` ${args.join(' ')}` : ''}`,
            skipped: [],
          },
        });
      } else if (pythonCommandOverride) {
        pythonResolutionPromise = Promise.resolve({
          ok: true,
          interpreter: {
            command: pythonCommandOverride,
            args: [],
            source: 'options',
            version: null,
            executable: pythonCommandOverride,
            label: pythonCommandOverride,
            skipped: [],
          },
        });
      } else {
        const resolver = typeof options.resolvePython === 'function' ? options.resolvePython : resolvePythonInterpreter;
        pythonResolutionPromise = Promise.resolve()
          .then(() => resolver({ env, platform, repoRoot, cwd: repoRoot, probeEnv: baseEnv }))
          .then((interpreter) => ({ ok: true, interpreter }))
          .catch((error) => ({ ok: false, error }));
      }
    }
    return pythonResolutionPromise;
  }

  let lookups = options.lookups ?? null;
  const ensureLookups = () => {
    if (!lookups) lookups = loadAtlasLookups(repoRoot, { spritesDir });
    return lookups;
  };

  let busy = false;
  let listeningPort = null;
  let listenHost = '127.0.0.1';

  const log = (level, ...args) => {
    try {
      const fn = logger?.[level] ?? logger?.log;
      if (typeof fn === 'function') fn.call(logger, ...args);
    } catch {
      // Logging must never break a request.
    }
  };

  function tokenInfo() {
    let raw;
    try {
      raw = getTokenInfo();
    } catch (err) {
      return { token: null, source: 'missing', error: err instanceof Error ? err.message : 'ADMIN_TOKEN is not configured.' };
    }
    if (typeof raw === 'string') {
      return raw ? { token: raw, source: 'explicit' } : { token: null, source: 'missing', error: 'ADMIN_TOKEN is not configured.' };
    }
    if (raw && typeof raw === 'object') {
      const token = typeof raw.token === 'string' && raw.token ? raw.token : null;
      return {
        token,
        source: token ? (raw.source || 'env') : 'missing',
        tokenFile: raw.tokenFile,
        error: raw.error,
      };
    }
    return { token: null, source: 'missing', error: 'ADMIN_TOKEN is not configured.' };
  }

  function tokenStatus() {
    const info = tokenInfo();
    return {
      tokenConfigured: Boolean(info.token),
      tokenSource: info.token ? info.source : 'missing',
      ...(info.token && info.source === 'file' && info.tokenFile ? { tokenFile: info.tokenFile } : {}),
    };
  }

  function makeClient(token) {
    return createAdminClient({ apiUrl, token, fetchImpl, timeoutMs: fetchTimeoutMs });
  }

  function sendAdminError(res, err, token) {
    const secrets = token ? [token] : [];
    if (err instanceof ConfigError) {
      sendJson(res, err.code === 'admin_token_missing' ? 503 : 500, {
        ok: false,
        error: err.code,
        message: redactSecrets(err.message, secrets),
      });
      return;
    }
    if (err instanceof AdminApiError) {
      let message = err.message;
      let code = err.code;
      if (err.status === 401) {
        code = 'unauthorized';
        message = 'iru-api rejected ADMIN_TOKEN (401 unauthorized). Check ADMIN_TOKEN or the local admin token file.';
      } else if (err.code === 'admin_unavailable') {
        message = 'iru-api admin API is not configured (503 admin_unavailable). Set the ADMIN_TOKEN secret on the Worker.';
      } else if (err.status === 503) {
        message = `iru-api is unavailable (503 ${err.code}): ${err.message}`;
      }
      const payload = {
        ok: false,
        error: code,
        message: redactSecrets(sanitizeUpstreamText(message, 400), secrets),
      };
      if (err.fields) {
        payload.fields = {};
        for (const [key, value] of Object.entries(err.fields)) {
          payload.fields[key] = redactSecrets(String(value), secrets);
        }
      }
      sendJson(res, err.status, payload);
      return;
    }
    throw err;
  }

  function sendPythonResolutionFailure(res, action, startedAt, token, err) {
    const secrets = token ? [token] : [];
    const durationMs = Math.max(0, Date.now() - startedAt);
    const rawStdout = typeof err?.stdout === 'string' ? err.stdout : '';
    const rawStderr = typeof err?.stderr === 'string' ? err.stderr : '';
    const rawOutput = typeof err?.output === 'string' && err.output
      ? err.output
      : [rawStdout, rawStderr].filter(Boolean).join('\n');
    const stdout = tailText(redactSecrets(rawStdout, secrets), PROCESS_STDOUT_TAIL_LIMIT);
    const stderr = tailText(redactSecrets(rawStderr, secrets), PROCESS_STDERR_TAIL_LIMIT);
    const output = tailText(redactSecrets(rawOutput, secrets), PROCESS_OUTPUT_TAIL_LIMIT);
    const detail = redactSecrets(sanitizeUpstreamText(
      err instanceof Error && err.message ? err.message : 'No working Python 3 interpreter was found.',
      700,
    ), secrets);
    const spawnError = redactSecrets(sanitizeUpstreamText(
      String(err?.reason || 'Python interpreter not found'),
      300,
    ), secrets);
    const attempts = Array.isArray(err?.attempts)
      ? err.attempts.slice(0, 12).map((attempt) => ({
        source: sanitizeUpstreamText(String(attempt?.source ?? ''), 60),
        command: redactSecrets(sanitizeUpstreamText(String(attempt?.command ?? ''), 160), secrets),
        outcome: sanitizeUpstreamText(String(attempt?.outcome ?? ''), 20),
        ...(Number.isInteger(attempt?.exitCode) ? { exitCode: attempt.exitCode } : {}),
        ...(attempt?.reason
          ? { reason: redactSecrets(sanitizeUpstreamText(String(attempt.reason), 300), secrets) }
          : {}),
      }))
      : [];
    log('info', `[owner-console] action=${action} ok=false exit=-1 durationMs=${durationMs}`);
    sendJson(res, 500, {
      ok: false,
      error: 'pipeline_unavailable',
      message: `Could not start the Python pipeline: ${detail}`,
      action,
      exitCode: -1,
      timedOut: false,
      durationMs,
      stdout,
      stderr,
      output,
      spawnError,
      ...(attempts.length ? { attempts } : {}),
      summary: 'Python interpreter not found.',
    });
  }

  function requireToken(res) {
    const info = tokenInfo();
    if (!info.token) {
      sendJson(res, 503, {
        ok: false,
        error: 'admin_token_missing',
        message: info.error || 'ADMIN_TOKEN is not configured. Export ADMIN_TOKEN or create the local admin token file.',
      });
      return null;
    }
    return info;
  }

  async function serveStatic(req, res, entry) {
    let data;
    try {
      data = await fs.promises.readFile(path.join(staticDir, entry.file));
    } catch {
      sendJson(res, 500, { ok: false, error: 'static_missing', message: `Console asset is missing: ${entry.file}` });
      return;
    }
    const headers = {
      ...baseHeaders(),
      'Content-Type': entry.type,
      'Content-Length': data.length,
    };
    if (entry.type.startsWith('text/html')) headers['Content-Security-Policy'] = CONTENT_SECURITY_POLICY;
    res.writeHead(200, headers);
    res.end(data);
  }

  async function serveSprite(req, res, pathname) {
    const match = SPRITE_PATH_PATTERN.exec(pathname);
    if (!match) {
      sendJson(res, 404, { ok: false, error: 'not_found', message: 'Sprite not found.' });
      return;
    }
    let data;
    try {
      data = await fs.promises.readFile(path.join(spritesDir, match[1]));
    } catch {
      sendJson(res, 404, { ok: false, error: 'not_found', message: 'Sprite not found.' });
      return;
    }
    res.writeHead(200, {
      ...baseHeaders(),
      'Cache-Control': 'private, max-age=3600',
      'Content-Type': 'image/png',
      'Content-Length': data.length,
    });
    res.end(data);
  }

  async function handleHealth(req, res) {
    const status = tokenStatus();
    const base = { apiUrl, localOnly: true, ...status };
    try {
      const client = createAdminClient({ apiUrl, token: null, fetchImpl, timeoutMs: healthTimeoutMs });
      const worker = await client.health();
      sendJson(res, 200, { ok: true, ...base, worker });
    } catch (err) {
      if (err instanceof AdminApiError) {
        const info = tokenInfo();
        const message = redactSecrets(`iru-api /health failed: ${err.message}`, info.token ? [info.token] : []);
        sendJson(res, err.status, { ok: false, error: err.code, message, ...base });
        return;
      }
      throw err;
    }
  }

  async function handleStats(req, res) {
    const info = requireToken(res);
    if (!info) return;
    try {
      const data = await makeClient(info.token).stats();
      sendJson(res, 200, data);
    } catch (err) {
      if (err instanceof AdminApiError || err instanceof ConfigError) {
        sendAdminError(res, err, info.token);
        return;
      }
      throw err;
    }
  }

  async function handleQueue(req, res, url) {
    const allowed = new Set(['status', 'limit', 'offset']);
    for (const key of url.searchParams.keys()) {
      if (!allowed.has(key)) {
        const safeKey = /^[A-Za-z0-9_-]{1,32}$/.test(key) ? key : 'parameter';
        sendJson(res, 400, { ok: false, error: 'invalid_query', message: `Unknown query parameter: ${safeKey}.` });
        return;
      }
      if (url.searchParams.getAll(key).length > 1) {
        sendJson(res, 400, { ok: false, error: 'invalid_query', message: `Duplicate query parameter: ${key}.` });
        return;
      }
    }
    const status = (url.searchParams.get('status') ?? 'all').trim().toLowerCase().replace(/-/g, '_');
    if (!QUEUE_STATUSES.includes(status)) {
      sendJson(res, 400, { ok: false, error: 'invalid_status', message: `status must be one of: ${QUEUE_STATUSES.join(', ')}.` });
      return;
    }
    let limit;
    const rawLimit = url.searchParams.get('limit');
    if (rawLimit !== null && rawLimit !== '') {
      if (!/^\d+$/.test(rawLimit) || Number(rawLimit) < 1 || Number(rawLimit) > 200) {
        sendJson(res, 400, { ok: false, error: 'invalid_limit', message: 'limit must be an integer between 1 and 200.' });
        return;
      }
      limit = Number(rawLimit);
    }
    let offset;
    const rawOffset = url.searchParams.get('offset');
    if (rawOffset !== null && rawOffset !== '') {
      if (!/^\d+$/.test(rawOffset) || Number(rawOffset) > 100000) {
        sendJson(res, 400, { ok: false, error: 'invalid_offset', message: 'offset must be an integer between 0 and 100000.' });
        return;
      }
      offset = Number(rawOffset);
    }

    const info = requireToken(res);
    if (!info) return;
    try {
      const data = await makeClient(info.token).queue({ status, limit, offset });
      if (!Array.isArray(data.submissions)) {
        sendJson(res, 502, { ok: false, error: 'invalid_upstream_response', message: 'iru-api queue response did not include a submissions list.' });
        return;
      }
      sendJson(res, 200, data);
    } catch (err) {
      if (err instanceof AdminApiError || err instanceof ConfigError) {
        sendAdminError(res, err, info.token);
        return;
      }
      throw err;
    }
  }

  async function handleSubmissionDetail(req, res, rawSegment, url) {
    if (url.search) {
      sendJson(res, 400, { ok: false, error: 'invalid_query', message: 'Query parameters are not supported here.' });
      return;
    }
    let id;
    try {
      id = decodeURIComponent(rawSegment);
      validateId(id, 'id');
    } catch {
      sendJson(res, 400, { ok: false, error: 'invalid_id', message: 'Invalid submission id.' });
      return;
    }
    const info = requireToken(res);
    if (!info) return;
    try {
      const submission = await makeClient(info.token).submission(id);
      const enriched = enrichSubmission(submission, ensureLookups());
      sendJson(res, 200, { ok: true, generatedAt: new Date().toISOString(), submission, enriched });
    } catch (err) {
      if (err instanceof AdminApiError || err instanceof ConfigError) {
        sendAdminError(res, err, info.token);
        return;
      }
      throw err;
    }
  }

  async function handleAction(req, res, action, hostInfo) {
    const csrf = checkCsrf(req, hostInfo);
    if (!csrf.ok) {
      sendJson(res, csrf.status, { ok: false, error: csrf.error, message: csrf.message });
      return;
    }
    const info = requireToken(res);
    if (!info) return;
    if (busy) {
      sendJson(res, 409, { ok: false, error: 'action_in_progress', message: 'Another owner action is still running. Wait for it to finish and try again.' });
      return;
    }

    const bodyResult = await readJsonBody(req, maxBodyBytes);
    if (!bodyResult.ok) {
      sendJson(res, bodyResult.status, { ok: false, error: bodyResult.error, message: bodyResult.message });
      return;
    }
    let input;
    try {
      input = validateActionInput(action, bodyResult.value);
    } catch (err) {
      if (err instanceof ValidationError) {
        sendJson(res, 400, {
          ok: false,
          error: 'invalid_request',
          message: err.message || 'Invalid request.',
          ...(err.fields ? { fields: err.fields } : {}),
        });
        return;
      }
      throw err;
    }

    // Re-check and claim synchronously after all awaits so only one mutation runs.
    if (busy) {
      sendJson(res, 409, { ok: false, error: 'action_in_progress', message: 'Another owner action is still running. Wait for it to finish and try again.' });
      return;
    }
    busy = true;
    const startedAt = Date.now();
    try {
      if (action === 'rebuild-cache') {
        let data;
        try {
          data = await makeClient(info.token).rebuildCache();
        } catch (err) {
          if (err instanceof AdminApiError || err instanceof ConfigError) {
            log('info', `[owner-console] action=rebuild-cache ok=false code=${err.code || 'error'} durationMs=${Date.now() - startedAt}`);
            sendAdminError(res, err, info.token);
            return;
          }
          throw err;
        }
        const durationMs = Date.now() - startedAt;
        const rebuilt = Array.isArray(data.rebuilt) ? data.rebuilt.join(' + ') : 'caches';
        const sizes = data.sizes && typeof data.sizes === 'object'
          ? ` (pending ${Number(data.sizes.pending) || 0}, approved ${Number(data.sizes.approved) || 0})`
          : '';
        const summary = `Cache rebuilt: ${rebuilt}${sizes}. No submissions were modified.`;
        log('info', `[owner-console] action=rebuild-cache ok=true durationMs=${durationMs}`);
        sendJson(res, 200, { ok: true, action, durationMs, summary, upstream: data });
        return;
      }

      let invocation;
      try {
        const pythonInfo = await resolvePythonInfo();
        if (!pythonInfo.ok) {
          sendPythonResolutionFailure(res, action, startedAt, info.token, pythonInfo.error);
          return;
        }
        invocation = buildPipelineInvocation(action, input, {
          pythonCommand: pythonInfo.interpreter.command,
          pythonArgs: pythonInfo.interpreter.args ?? [],
          repoRoot,
          apiUrl,
          token: info.token,
          baseEnv,
        });
      } catch (err) {
        if (err instanceof ValidationError) {
          sendJson(res, 400, { ok: false, error: 'invalid_request', message: err.message || 'Invalid request.', ...(err.fields ? { fields: err.fields } : {}) });
          return;
        }
        if (err instanceof ConfigError) {
          sendAdminError(res, err, info.token);
          return;
        }
        throw err;
      }

      let raw;
      try {
        raw = await runPipeline(invocation);
      } catch (err) {
        raw = {
          exitCode: -1,
          stdout: '',
          stderr: '',
          output: '',
          durationMs: Date.now() - startedAt,
          timedOut: false,
          spawnError: err instanceof Error ? err.message : 'pipeline runner failed',
        };
      }

      const secrets = [info.token];
      const stdout = tailText(redactSecrets(String(raw?.stdout ?? ''), secrets), PROCESS_STDOUT_TAIL_LIMIT);
      const stderr = tailText(redactSecrets(String(raw?.stderr ?? ''), secrets), PROCESS_STDERR_TAIL_LIMIT);
      const rawCombined = raw?.output !== undefined && raw?.output !== null
        ? String(raw.output)
        : [raw?.stdout, raw?.stderr].filter((part) => typeof part === 'string' && part).join('\n');
      const output = tailText(redactSecrets(rawCombined, secrets), PROCESS_OUTPUT_TAIL_LIMIT);
      const exitCode = Number.isInteger(raw?.exitCode) ? raw.exitCode : -1;
      const timedOut = Boolean(raw?.timedOut);
      const spawnError = raw?.spawnError
        ? redactSecrets(sanitizeUpstreamText(String(raw.spawnError), 300), secrets)
        : null;
      const durationMs = Number.isFinite(raw?.durationMs)
        ? Math.max(0, Math.round(raw.durationMs))
        : Date.now() - startedAt;
      const ok = exitCode === 0 && !timedOut && !spawnError;
      const launchFailure = !ok && !timedOut && !spawnError
        ? classifyPythonLaunchFailure({ exitCode, stdout: raw?.stdout, stderr: raw?.stderr })
        : null;
      const details = {
        action,
        exitCode,
        timedOut,
        durationMs,
        stdout,
        stderr,
        output,
        ...(spawnError ? { spawnError } : {}),
      };

      let status = 200;
      let payload;
      if (ok) {
        payload = { ok: true, ...details, summary: ACTION_SUMMARIES[action] };
      } else if (spawnError) {
        status = 500;
        payload = {
          ok: false,
          error: 'pipeline_unavailable',
          message: `Could not start the Python pipeline (${spawnError}). ${PYTHON_SETUP_HINT}`,
          ...details,
          summary: 'Pipeline could not start.',
        };
      } else if (timedOut) {
        status = 504;
        payload = {
          ok: false,
          error: 'pipeline_timeout',
          message: `The pipeline did not finish within ${pipelineTimeoutMs} ms and was stopped.`,
          ...details,
          summary: 'Pipeline timed out.',
        };
      } else if (launchFailure) {
        status = 500;
        const launchDetail = redactSecrets(
          sanitizeUpstreamText(String(launchFailure.detail || ''), 200),
          secrets,
        );
        payload = {
          ok: false,
          error: 'pipeline_unavailable',
          message: `Python could not be started (exit ${exitCode}): ${launchFailure.reason}${launchDetail ? ` — ${launchDetail}` : ''}. ${PYTHON_SETUP_HINT}`,
          ...details,
          failureKind: launchFailure.code,
          summary: 'Python could not be started.',
        };
      } else {
        status = 422;
        payload = {
          ok: false,
          error: 'pipeline_failed',
          message: `The pipeline exited with code ${exitCode}. Review the captured output.`,
          ...details,
          summary: `Pipeline failed (exit ${exitCode}).`,
        };
      }
      log('info', `[owner-console] action=${action} ok=${ok} exit=${exitCode} durationMs=${durationMs}`);
      sendJson(res, status, payload);
    } finally {
      busy = false;
    }
  }

  async function handleRequest(req, res) {
    const method = String(req.method || 'GET').toUpperCase();
    const hostInfo = checkHostHeader(req.headers.host, listeningPort);
    if (!hostInfo) {
      sendJson(res, 403, { ok: false, error: 'invalid_host', message: 'Host header must be 127.0.0.1 or localhost on this console port.' });
      return;
    }
    let url;
    try {
      url = new URL(req.url || '/', 'http://127.0.0.1');
    } catch {
      sendJson(res, 400, { ok: false, error: 'invalid_request', message: 'Invalid request URL.' });
      return;
    }
    const pathname = url.pathname;

    if (method !== 'GET' && method !== 'POST') {
      methodNotAllowed(res, 'GET, POST');
      return;
    }

    if (STATIC_FILES.has(pathname)) {
      if (method !== 'GET') {
        methodNotAllowed(res, 'GET');
        return;
      }
      await serveStatic(req, res, STATIC_FILES.get(pathname));
      return;
    }
    if (pathname.startsWith('/sprites/')) {
      if (method !== 'GET') {
        methodNotAllowed(res, 'GET');
        return;
      }
      await serveSprite(req, res, pathname);
      return;
    }
    if (!pathname.startsWith('/api/')) {
      sendJson(res, 404, { ok: false, error: 'not_found', message: 'Not found.' });
      return;
    }

    if (pathname === '/api/health') {
      if (method !== 'GET') {
        methodNotAllowed(res, 'GET');
        return;
      }
      await handleHealth(req, res);
      return;
    }
    if (pathname === '/api/stats') {
      if (method !== 'GET') {
        methodNotAllowed(res, 'GET');
        return;
      }
      await handleStats(req, res);
      return;
    }
    if (pathname === '/api/queue') {
      if (method !== 'GET') {
        methodNotAllowed(res, 'GET');
        return;
      }
      await handleQueue(req, res, url);
      return;
    }
    const submissionMatch = /^\/api\/submission\/([^/]+)$/.exec(pathname);
    if (submissionMatch) {
      if (method !== 'GET') {
        methodNotAllowed(res, 'GET');
        return;
      }
      await handleSubmissionDetail(req, res, submissionMatch[1], url);
      return;
    }
    const actionMatch = /^\/api\/actions\/([^/]+)$/.exec(pathname);
    if (actionMatch) {
      if (method !== 'POST') {
        methodNotAllowed(res, 'POST');
        return;
      }
      const action = actionMatch[1];
      if (!ACTION_NAMES.includes(action)) {
        sendJson(res, 400, { ok: false, error: 'unknown_action', message: `Unknown action. Supported actions: ${ACTION_NAMES.join(', ')}.` });
        return;
      }
      await handleAction(req, res, action, hostInfo);
      return;
    }
    if (pathname === '/api/actions' || pathname === '/api/actions/') {
      methodNotAllowed(res, 'POST');
      return;
    }
    sendJson(res, 404, { ok: false, error: 'not_found', message: 'Unknown API endpoint.' });
  }

  const server = http.createServer((req, res) => {
    const startedAt = Date.now();
    handleRequest(req, res)
      .catch((err) => {
        const name = err && err.name ? String(err.name).slice(0, 40) : 'Error';
        log('error', `[owner-console] internal error (${name}) handling ${String(req.method || '').toUpperCase()} ${safePathForLog(req.url)}`);
        if (!res.headersSent) {
          sendJson(res, 500, { ok: false, error: 'internal_error', message: 'Unexpected server error. See the terminal running the owner console.' });
        } else if (!res.writableEnded) {
          res.end();
        }
      })
      .finally(() => {
        if (res.writableEnded && res.statusCode >= 400) {
          log('info', `[owner-console] ${String(req.method || '').toUpperCase()} ${safePathForLog(req.url)} -> ${res.statusCode} (${Date.now() - startedAt} ms)`);
        }
      });
  });

  function listen(port = DEFAULT_PORT) {
    return new Promise((resolve, reject) => {
      const onError = (err) => {
        server.removeListener('listening', onListening);
        reject(err);
      };
      const onListening = () => {
        server.removeListener('error', onError);
        const address = server.address();
        listeningPort = address && typeof address === 'object' ? address.port : null;
        listenHost = '127.0.0.1';
        server.on('error', (err) => {
          const code = err && err.code ? String(err.code).slice(0, 40) : 'error';
          log('error', `[owner-console] server error (${code})`);
        });
        resolve({ port: listeningPort, host: '127.0.0.1', url: `http://127.0.0.1:${listeningPort}/` });
      };
      server.once('error', onError);
      server.once('listening', onListening);
      // Bound ONLY to loopback IPv4; never 0.0.0.0.
      server.listen({ port, host: '127.0.0.1', exclusive: true });
    });
  }

  function close() {
    return new Promise((resolve) => {
      if (!server.listening) {
        resolve();
        return;
      }
      server.close(() => resolve());
      if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
    });
  }

  return {
    server,
    config: { repoRoot, staticDir, spritesDir, apiUrl, localOnly: true, bindHost: '127.0.0.1' },
    listen,
    close,
    tokenStatus,
    getPythonInfo: resolvePythonInfo,
    get listeningPort() { return listeningPort; },
    get listenHost() { return listenHost; },
  };
}

export function parseCliArgs(argv = []) {
  const out = { port: undefined, apiUrl: undefined, help: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = String(argv[i]);
    if (arg === '--help' || arg === '-h') {
      out.help = true;
    } else if (arg === '--port') {
      const value = argv[i + 1];
      if (value === undefined) throw new ConfigError('--port requires a value.', 'invalid_args');
      out.port = String(value);
      i += 1;
    } else if (arg.startsWith('--port=')) {
      out.port = arg.slice('--port='.length);
    } else if (arg === '--api-url') {
      const value = argv[i + 1];
      if (value === undefined) throw new ConfigError('--api-url requires a value.', 'invalid_args');
      out.apiUrl = String(value);
      i += 1;
    } else if (arg.startsWith('--api-url=')) {
      out.apiUrl = arg.slice('--api-url='.length);
    } else {
      const safe = arg.replace(/[^\x20-\x7e]/g, '?').slice(0, 40);
      throw new ConfigError(`Unknown option: ${safe}. Use --port, --api-url or --help.`, 'invalid_args');
    }
  }
  return out;
}

function describePythonStartupLine(info) {
  if (info?.ok && info.interpreter) {
    const py = info.interpreter;
    const label = py.label || `${py.command}${py.args?.length ? ` ${py.args.join(' ')}` : ''}`;
    const version = py.version ? `Python ${py.version}` : 'Python 3';
    return `${label} (${version}; ${py.source || 'resolved'})`;
  }
  const detail = sanitizeUpstreamText(
    String(info?.error?.message || 'No working Python 3 interpreter was found.'),
    260,
  );
  return `NOT FOUND — pipeline actions will fail until this is fixed. ${detail}`;
}

async function printStartup(app, listening, env) {
  const status = app.tokenStatus();
  const tokenLine = status.tokenConfigured
    ? (status.tokenSource === 'file' ? `file ${status.tokenFile} (kept server-side)` : `${status.tokenSource} ADMIN_TOKEN (kept server-side)`)
    : 'NOT CONFIGURED — admin routes return 503 until ADMIN_TOKEN or a token file exists';
  const port = listening.port;
  let pythonLine = 'resolving…';
  try {
    if (typeof app.getPythonInfo === 'function') {
      pythonLine = describePythonStartupLine(await app.getPythonInfo());
    } else {
      pythonLine = 'unknown';
    }
  } catch (err) {
    pythonLine = `unknown (${sanitizeUpstreamText(err instanceof Error ? err.message : String(err), 200)})`;
  }
  console.log('Siralim Atlas — owner console · LOCAL (not deployed)');
  console.log(`  URL:      http://127.0.0.1:${port}/  (bound to 127.0.0.1 only)`);
  console.log(`  iru-api:  ${app.config.apiUrl}`);
  console.log(`  token:    ${tokenLine}`);
  console.log(`  python:   ${pythonLine}`);
  console.log('  Stop with Ctrl+C. Pipeline actions run locally; approvals commit locally only — pushing and "npm run deploy" are separate.');
}

export async function main(argv = process.argv.slice(2), env = process.env) {
  let parsed;
  try {
    parsed = parseCliArgs(argv);
  } catch (err) {
    console.error(`ERROR: ${err.message}`);
    return 2;
  }
  if (parsed.help) {
    console.log(USAGE);
    return 0;
  }
  let port;
  let apiUrl;
  try {
    port = resolvePort({ explicitPort: parsed.port, env });
    apiUrl = resolveCliApiUrl({ explicitUrl: parsed.apiUrl, env });
  } catch (err) {
    console.error(`ERROR: ${err.message}`);
    return 2;
  }
  let app;
  try {
    app = createOwnerConsole({ env, apiUrl, repoRoot: REPO_ROOT });
    const listening = await app.listen(port);
    await printStartup(app, listening, env);
  } catch (err) {
    const code = err && err.code ? ` (${String(err.code).slice(0, 40)})` : '';
    const detail = err instanceof Error ? sanitizeUpstreamText(err.message, 200) : 'unknown error';
    console.error(`ERROR: could not start owner console on 127.0.0.1:${port}${code}: ${detail}`);
    return 1;
  }
  return await new Promise((resolve) => {
    let stopping = false;
    const stop = () => {
      if (stopping) return;
      stopping = true;
      app.close().then(() => resolve(0), () => resolve(0));
    };
    process.once('SIGINT', stop);
    process.once('SIGTERM', stop);
  });
}

const modulePath = fileURLToPath(import.meta.url);
const invokedPath = process.argv[1] ? path.resolve(process.argv[1]) : '';
const normalizeForCompare = (value) => (process.platform === 'win32' ? value.toLowerCase() : value);
if (invokedPath && normalizeForCompare(invokedPath) === normalizeForCompare(modulePath)) {
  main().then((code) => {
    process.exitCode = code;
  });
}

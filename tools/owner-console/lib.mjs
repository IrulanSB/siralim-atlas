// Siralim Atlas — LOCAL owner console helpers (no dependencies, Node 18+).
//
// This module is pure/server-side: config + token resolution (mirrors
// pipeline/iru_api.py), strict input validation, argv builders for
// pipeline/submission_queue.py (never a shell), the iru-api admin client,
// and process/tail helpers shared by server.mjs and the tests.

import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

export const DEFAULT_PORT = 8788;
export const DEFAULT_API_URL = 'https://iru-api.iru-api.workers.dev';
export const DEFAULT_ADMIN_TOKEN_FILE = 'C:\\Windows\\Temp\\opencode\\iru-api\\.admin-token.txt';
export const DEFAULT_PIPELINE_TIMEOUT_MS = 10 * 60 * 1000;
export const DEFAULT_FETCH_TIMEOUT_MS = 30_000;
export const MAX_BODY_BYTES = 64 * 1024;

export const MAX_ID_LENGTH = 120;
export const MAX_SLUG_LENGTH = 80;
export const MAX_NOTE_LENGTH = 1000;
export const MAX_REVIEWER_LENGTH = 60;

export const PROCESS_STDOUT_TAIL_LIMIT = 8000;
export const PROCESS_STDERR_TAIL_LIMIT = 8000;
export const PROCESS_OUTPUT_TAIL_LIMIT = 12000;

// Mirrors ADMIN_QUEUE_FILTERS in iru-api/src/atlas.ts.
export const QUEUE_STATUSES = Object.freeze([
  'all', 'pending', 'in_review', 'held', 'needs_changes', 'declined', 'approved',
]);

// Actions that run through pipeline/submission_queue.py; rebuild-cache is a direct admin POST.
export const PIPELINE_ACTIONS = Object.freeze([
  'approve', 'needs-changes', 'reject', 'delete', 'merge',
]);
export const ACTION_NAMES = Object.freeze([...PIPELINE_ACTIONS, 'rebuild-cache']);

export const CUSTOM_HEADER = 'x-owner-console';
export const CUSTOM_HEADER_VALUE = '1';

export class ConfigError extends Error {
  constructor(message, code = 'config_error') {
    super(message);
    this.name = 'ConfigError';
    this.code = code;
  }
}

export class ValidationError extends Error {
  constructor(message, fields = undefined) {
    super(message);
    this.name = 'ValidationError';
    this.code = 'invalid_request';
    this.fields = fields && typeof fields === 'object' ? fields : undefined;
  }
}

export class AdminApiError extends Error {
  constructor(status, code, message, options = {}) {
    super(message);
    this.name = 'AdminApiError';
    this.status = Number.isInteger(status) ? status : 502;
    this.code = typeof code === 'string' && code ? code : 'upstream_error';
    this.transport = Boolean(options.transport);
    this.upstreamStatus = options.upstreamStatus ?? null;
    this.fields = options.fields;
  }
}

// ---------------------------------------------------------------------------
// Config / token resolution (mirrors pipeline/iru_api.py)
// ---------------------------------------------------------------------------

export function normalizeApiUrl(raw) {
  if (typeof raw !== 'string' || !raw.trim()) {
    throw new ConfigError(
      'iru-api base URL is not configured. Set IRU_API_URL (for example https://iru-api.iru-api.workers.dev) or pass --api-url.',
      'invalid_api_url',
    );
  }
  const trimmed = raw.trim().replace(/\/+$/, '');
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new ConfigError('IRU_API_URL must be an http(s) URL.', 'invalid_api_url');
  }
  if ((parsed.protocol !== 'https:' && parsed.protocol !== 'http:') || !parsed.hostname) {
    throw new ConfigError('IRU_API_URL must be an http(s) URL.', 'invalid_api_url');
  }
  if (parsed.username || parsed.password) {
    throw new ConfigError('IRU_API_URL must not include credentials.', 'invalid_api_url');
  }
  if (parsed.search || parsed.hash) {
    throw new ConfigError('IRU_API_URL must be a base URL without query or fragment.', 'invalid_api_url');
  }
  if (parsed.protocol !== 'https:' && !['localhost', '127.0.0.1', '::1', '[::1]'].includes(parsed.hostname)) {
    throw new ConfigError('IRU_API_URL must use https (plain http is only allowed for localhost).', 'invalid_api_url');
  }
  if (parsed.pathname && parsed.pathname !== '/') {
    throw new ConfigError('IRU_API_URL must not include a path.', 'invalid_api_url');
  }
  return trimmed;
}

export function resolveCliApiUrl({ explicitUrl, env = process.env } = {}) {
  let raw;
  if (explicitUrl !== undefined && explicitUrl !== null) raw = explicitUrl;
  else if (typeof env.IRU_API_URL === 'string' && env.IRU_API_URL.trim()) raw = env.IRU_API_URL;
  else raw = DEFAULT_API_URL;
  return normalizeApiUrl(raw);
}

export function resolvePort({ explicitPort, env = process.env } = {}) {
  let raw;
  if (explicitPort !== undefined && explicitPort !== null) raw = String(explicitPort).trim();
  else if (typeof env.PORT === 'string' && env.PORT.trim()) raw = env.PORT.trim();
  else raw = String(DEFAULT_PORT);
  if (!/^\d{1,5}$/.test(raw)) {
    throw new ConfigError('Port must be an integer between 0 and 65535.', 'invalid_port');
  }
  const port = Number(raw);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new ConfigError('Port must be an integer between 0 and 65535.', 'invalid_port');
  }
  return port;
}

/**
 * Resolve ADMIN_TOKEN like pipeline/iru_api.py:
 *   explicit token -> ADMIN_TOKEN env -> IRU_API_TOKEN_FILE -> IRU_API_ADMIN_TOKEN_FILE
 *   -> default local dev token file.
 * Returns { token, source, tokenFile? }. Never logs or embeds the token in errors.
 */
export function resolveAdminTokenInfo(options = {}) {
  const env = options.env ?? process.env;
  const explicit = options.explicitToken;
  if (typeof explicit === 'string' && explicit.trim()) {
    return { token: explicit.trim(), source: 'explicit' };
  }
  const envToken = env.ADMIN_TOKEN;
  if (typeof envToken === 'string' && envToken.trim()) {
    return { token: envToken.trim(), source: 'env' };
  }
  const fileOverride = (typeof env.IRU_API_TOKEN_FILE === 'string' && env.IRU_API_TOKEN_FILE.trim())
    || (typeof env.IRU_API_ADMIN_TOKEN_FILE === 'string' && env.IRU_API_ADMIN_TOKEN_FILE.trim())
    || '';
  const tokenFile = fileOverride || options.defaultTokenFile || DEFAULT_ADMIN_TOKEN_FILE;
  let token = '';
  try {
    token = fs.readFileSync(tokenFile, 'utf8').trim();
  } catch {
    token = '';
  }
  if (token) return { token, source: 'file', tokenFile };
  throw new ConfigError(
    'ADMIN_TOKEN is not configured and no admin token file was found at '
    + `${tokenFile}. Export ADMIN_TOKEN or create that file for local development.`,
    'admin_token_missing',
  );
}

export function resolveAdminToken(options = {}) {
  return resolveAdminTokenInfo(options).token;
}

export function resolvePythonCommand(env = process.env, platform = process.platform) {
  const owner = env.OWNER_CONSOLE_PYTHON;
  if (typeof owner === 'string' && owner.trim()) return owner.trim();
  const configured = env.PYTHON;
  if (typeof configured === 'string' && configured.trim()) return configured.trim();
  return platform === 'win32' ? 'python' : 'python3';
}

// ---------------------------------------------------------------------------
// Python interpreter discovery (shell-free spawn on Windows cannot run
// python.cmd shims and can fall into the Microsoft Store alias stub).
// ---------------------------------------------------------------------------

export const PYTHON_ENV_OVERRIDE = 'OWNER_CONSOLE_PYTHON';
export const PYTHON_ENV_LEGACY = 'PYTHON';
export const PYTHON_PROBE_TIMEOUT_MS = 10_000;
export const UV_FIND_TIMEOUT_MS = 10_000;
export const PYTHON_PROBE_PREFIX = 'OWNER_CONSOLE_PYTHON_PROBE';
export const PYTHON_PROBE_CODE = `import sys; print("${PYTHON_PROBE_PREFIX}", sys.version_info[0], sys.version_info[1], sys.version_info[2], sys.executable)`;
export const PYTHON_SETUP_HINT = 'Set OWNER_CONSOLE_PYTHON (or PYTHON) to a working Python 3 executable or launcher (for example the path printed by `uv python find`, or `py -3`), or install Python, then restart the owner console.';

function clipTail(text, limit) {
  const value = typeof text === 'string' ? text : String(text ?? '');
  return value.length > limit ? value.slice(-limit) : value;
}

function firstNonEmptyLine(text, limit = 220) {
  const line = String(text ?? '')
    .split(/\r?\n/)
    .map((part) => part.trim())
    .find(Boolean) || '';
  return line.length > limit ? `${line.slice(0, limit - 1)}…` : line;
}

function isBatchShimPath(file) {
  return /\.(?:cmd|bat)$/i.test(String(file ?? ''));
}

export function isWindowsStoreAliasPath(file) {
  const normalized = String(file ?? '').replace(/\//g, '\\').toLowerCase();
  return normalized.includes('\\microsoft\\windowsapps\\');
}

/**
 * Split a configured interpreter string such as `py -3` or
 * `"C:\Program Files\Python313\python.exe" -X utf8` into { command, args }.
 * Never involves a shell; backslashes outside \" stay literal for Windows paths.
 */
export function parsePythonSpec(raw, label = 'Python command') {
  const text = typeof raw === 'string' ? raw.trim() : '';
  if (!text) throw new ConfigError(`${label} is empty.`, 'invalid_python_command');
  const tokens = [];
  let current = '';
  let hasToken = false;
  let quote = null;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quote) {
      if (ch === quote) {
        quote = null;
        continue;
      }
      if (quote === '"' && ch === '\\' && text[i + 1] === '"') {
        current += '"';
        i += 1;
        continue;
      }
      current += ch;
      continue;
    }
    if (ch === '"' || (ch === "'" && !hasToken)) {
      quote = ch;
      hasToken = true;
      continue;
    }
    if (/\s/.test(ch)) {
      if (hasToken) {
        tokens.push(current);
        current = '';
        hasToken = false;
      }
      continue;
    }
    current += ch;
    hasToken = true;
  }
  if (quote) throw new ConfigError(`${label} has an unterminated quote.`, 'invalid_python_command');
  if (hasToken) tokens.push(current);
  const [command, ...args] = tokens;
  if (!command) throw new ConfigError(`${label} is empty.`, 'invalid_python_command');
  if (command.includes('\0') || args.some((arg) => arg.includes('\0'))) {
    throw new ConfigError(`${label} contains a NUL byte.`, 'invalid_python_command');
  }
  return { command, args };
}

export function getPathEnv(env = {}) {
  if (!env || typeof env !== 'object') return '';
  if (typeof env.PATH === 'string' && env.PATH.trim()) return env.PATH;
  if (typeof env.Path === 'string' && env.Path.trim()) return env.Path;
  for (const [key, value] of Object.entries(env)) {
    if (key.toLowerCase() === 'path' && typeof value === 'string' && value.trim()) return value;
  }
  return '';
}

function isExecutableFile(file, platform) {
  try {
    const stat = fs.statSync(file);
    if (!stat.isFile()) return false;
    if (platform !== 'win32' && typeof fs.accessSync === 'function') {
      try {
        fs.accessSync(file, fs.constants.X_OK);
      } catch {
        return false;
      }
    }
    return true;
  } catch {
    return false;
  }
}

function pathEntryExists(file) {
  try {
    fs.lstatSync(file);
    return true;
  } catch {
    return false;
  }
}

function describeSkippedExecutables(skipped) {
  return (skipped ?? []).map((entry) => {
    if (entry.reason === 'windows_store_alias') return `Microsoft Store alias ${entry.path}`;
    if (entry.reason === 'batch_shim') return `.cmd/.bat shim ${entry.path} (Node cannot spawn it without a shell)`;
    return `${entry.path} (${entry.reason})`;
  }).join('; ');
}

/**
 * Find a real executable for a command on PATH without a shell. On Windows,
 * .cmd/.bat shims (not spawnable with shell:false) and Microsoft Store app
 * execution alias stubs are skipped and reported in `skipped`.
 * Returns { path: string|null, skipped: [{ path, reason }] }.
 */
export function findExecutableOnPath(name, options = {}) {
  const { env = process.env, platform = process.platform } = options;
  const raw = typeof name === 'string' ? name.trim().replace(/^"(.*)"$/, '$1') : '';
  const skipped = [];
  if (!raw) return { path: null, skipped };
  const pushSkipped = (file, reason) => {
    if (!skipped.some((entry) => entry.path === file && entry.reason === reason)) skipped.push({ path: file, reason });
  };
  const hasSeparator = raw.includes('/') || raw.includes('\\') || /^[A-Za-z]:/.test(raw);
  if (hasSeparator) {
    const base = path.isAbsolute(raw) ? raw : path.resolve(options.cwd ?? process.cwd(), raw);
    const candidates = [];
    if (platform === 'win32' && isBatchShimPath(base)) {
      if (pathEntryExists(base)) pushSkipped(base, 'batch_shim');
      return { path: null, skipped };
    }
    candidates.push(base);
    if (platform === 'win32' && !/\.[A-Za-z0-9]+$/.test(base)) candidates.push(`${base}.exe`);
    for (const file of candidates) {
      if (!isExecutableFile(file, platform)) {
        if (platform === 'win32' && isWindowsStoreAliasPath(file) && pathEntryExists(file)) {
          pushSkipped(file, 'windows_store_alias');
        }
        continue;
      }
      if (platform === 'win32' && isWindowsStoreAliasPath(file)) {
        pushSkipped(file, 'windows_store_alias');
        continue;
      }
      return { path: file, skipped };
    }
    return { path: null, skipped };
  }

  const dirs = getPathEnv(env)
    .split(platform === 'win32' ? ';' : ':')
    .map((entry) => entry.trim().replace(/^"(.*)"$/, '$1'))
    .filter(Boolean);

  if (platform === 'win32') {
    const hasExt = /\.[A-Za-z0-9]+$/.test(raw);
    if (hasExt && isBatchShimPath(raw)) {
      for (const dir of dirs) {
        const file = path.join(dir, raw);
        if (isExecutableFile(file, platform)) pushSkipped(file, 'batch_shim');
      }
      return { path: null, skipped };
    }
    const names = hasExt ? [raw] : [`${raw}.exe`, `${raw}.com`];
    for (const dir of dirs) {
      for (const candidateName of names) {
        const file = path.join(dir, candidateName);
        if (!isExecutableFile(file, platform)) {
          if (isWindowsStoreAliasPath(file) && pathEntryExists(file)) {
            pushSkipped(file, 'windows_store_alias');
          }
          continue;
        }
        if (isWindowsStoreAliasPath(file)) {
          pushSkipped(file, 'windows_store_alias');
          continue;
        }
        return { path: file, skipped };
      }
      if (!hasExt) {
        for (const shimName of [`${raw}.cmd`, `${raw}.bat`]) {
          const file = path.join(dir, shimName);
          if (isExecutableFile(file, platform)) pushSkipped(file, 'batch_shim');
        }
      }
    }
    return { path: null, skipped };
  }

  for (const dir of dirs) {
    const candidateDir = path.isAbsolute(dir) ? dir : path.resolve(options.cwd ?? process.cwd(), dir);
    const file = path.join(candidateDir, raw);
    if (isExecutableFile(file, platform)) return { path: file, skipped };
  }
  return { path: null, skipped };
}

function parseProbeOutput(text) {
  const match = new RegExp(`^${PYTHON_PROBE_PREFIX} (\\d+) (\\d+) (\\d+)(?: (.*))?$`, 'm').exec(String(text ?? ''));
  if (!match) return null;
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    micro: Number(match[3]),
    version: `${match[1]}.${match[2]}.${match[3]}`,
    executable: (match[4] ?? '').trim(),
  };
}

function evaluatePythonProbe(result) {
  if (!result || typeof result !== 'object') {
    return { ok: false, reason: 'interpreter probe returned no result', exitCode: -1, stdoutTail: '', stderrTail: '' };
  }
  const stdout = typeof result.stdout === 'string' ? result.stdout : '';
  const stderr = typeof result.stderr === 'string' ? result.stderr : '';
  const stdoutTail = clipTail(stdout.trim(), 400);
  const stderrTail = clipTail(stderr.trim(), 1200);
  if (result.spawnError) {
    const detail = firstNonEmptyLine(result.spawnError);
    return {
      ok: false,
      reason: `could not start: ${detail || 'spawn failed'}`,
      exitCode: -1,
      spawnError: detail || 'spawn failed',
      stdoutTail,
      stderrTail,
    };
  }
  if (result.timedOut) {
    return { ok: false, reason: 'interpreter probe timed out', exitCode: -1, stdoutTail, stderrTail };
  }
  const exitCode = Number.isInteger(result.exitCode) ? result.exitCode : -1;
  if (exitCode !== 0) {
    const combined = `${stderr}\n${stdout}`;
    const detail = firstNonEmptyLine(stderr) || firstNonEmptyLine(stdout);
    let reason;
    if (exitCode === 9009 || /Python was not found/i.test(combined) || /Microsoft Store/i.test(combined)) {
      reason = `exit 9009: Windows Store alias or Python is not installed${detail ? ` (${detail})` : ''}`;
    } else {
      reason = `exit ${exitCode}${detail ? `: ${detail}` : ''}`;
    }
    return { ok: false, reason, exitCode, stdoutTail, stderrTail };
  }
  const info = parseProbeOutput(stdout);
  if (!info) {
    return { ok: false, reason: 'unexpected interpreter probe output', exitCode, stdoutTail, stderrTail };
  }
  if (info.major !== 3) {
    return {
      ok: false,
      reason: `Python ${info.version} is not supported (Python 3 is required)`,
      exitCode,
      stdoutTail,
      stderrTail,
    };
  }
  return { ok: true, ...info, exitCode: 0, stdoutTail, stderrTail };
}

async function defaultPythonProbe(command, args, context) {
  return runProcess(command, [...args, '-c', PYTHON_PROBE_CODE], {
    cwd: context.cwd,
    env: context.env,
    timeoutMs: context.timeoutMs ?? PYTHON_PROBE_TIMEOUT_MS,
  });
}

async function defaultFindUvPython(context) {
  const { env, platform, cwd } = context;
  const found = findExecutableOnPath('uv', { env, platform, cwd });
  if (!found.path) {
    const skippedText = describeSkippedExecutables(found.skipped);
    return {
      ok: false,
      reason: skippedText ? `uv not found on PATH (skipped ${skippedText})` : 'uv not found on PATH',
    };
  }
  const result = await runProcess(found.path, ['python', 'find'], {
    cwd,
    env: context.env,
    timeoutMs: context.timeoutMs ?? UV_FIND_TIMEOUT_MS,
  });
  if (result.spawnError) {
    return { ok: false, reason: `uv python find could not start: ${firstNonEmptyLine(result.spawnError)}`, stderr: result.stderr };
  }
  if (result.timedOut) return { ok: false, reason: 'uv python find timed out' };
  if (result.exitCode !== 0) {
    const detail = firstNonEmptyLine(result.stderr) || firstNonEmptyLine(result.stdout);
    return {
      ok: false,
      exitCode: result.exitCode,
      reason: `uv python find exited with code ${result.exitCode}${detail ? `: ${detail}` : ''}`,
      stdout: result.stdout,
      stderr: result.stderr,
    };
  }
  const line = String(result.stdout ?? '').split(/\r?\n/).map((part) => part.trim()).find(Boolean) || '';
  if (!line || !fs.existsSync(line)) {
    return { ok: false, reason: line ? `uv python find returned missing path ${line}` : 'uv python find returned no path', stdout: result.stdout };
  }
  return { ok: true, path: line };
}

function defaultPythonCandidates({ platform, repoRoot }) {
  const candidates = [];
  if (typeof repoRoot === 'string' && repoRoot) {
    const windowsRels = [['Scripts', 'python.exe']];
    const posixRels = [['bin', 'python3'], ['bin', 'python']];
    const rels = platform === 'win32' ? windowsRels : posixRels;
    for (const venvName of ['.venv', 'venv']) {
      for (const rel of rels) {
        const file = path.join(repoRoot, venvName, ...rel);
        if (isExecutableFile(file, platform)) {
          candidates.push({ command: file, args: [], source: `project venv (${venvName})` });
        }
      }
    }
  }
  if (platform === 'win32') {
    candidates.push({ command: 'py', args: ['-3'], source: 'py -3' });
    candidates.push({ command: 'python3', args: [], source: 'python3 on PATH' });
    candidates.push({ command: 'python', args: [], source: 'python on PATH' });
  } else {
    candidates.push({ command: 'python3', args: [], source: 'python3 on PATH' });
    candidates.push({ command: 'python', args: [], source: 'python on PATH' });
  }
  candidates.push({ uvFind: true, source: 'uv python find' });
  return candidates;
}

function attachPythonDiagnostics(error, attempts) {
  const outLines = [];
  const errLines = [];
  const stdoutParts = [];
  const stderrParts = [];
  for (const attempt of attempts) {
    const label = `[${attempt.source}] ${attempt.command}${attempt.args?.length ? ` ${attempt.args.join(' ')}` : ''} — ${attempt.outcome}${attempt.reason ? `: ${attempt.reason}` : ''}`;
    outLines.push(label);
    if (attempt.stderrTail) {
      outLines.push(attempt.stderrTail);
      errLines.push(attempt.stderrTail);
      stderrParts.push(attempt.stderrTail);
    }
    if (attempt.stdoutTail) {
      outLines.push(attempt.stdoutTail);
      stdoutParts.push(attempt.stdoutTail);
    }
  }
  if (typeof error.stdout !== 'string') error.stdout = clipTail(stdoutParts.join('\n'), PROCESS_STDOUT_TAIL_LIMIT);
  if (typeof error.stderr !== 'string') error.stderr = clipTail(stderrParts.join('\n'), PROCESS_STDERR_TAIL_LIMIT);
  if (typeof error.output !== 'string') error.output = clipTail(outLines.join('\n'), PROCESS_OUTPUT_TAIL_LIMIT);
  if (!error.attempts) error.attempts = attempts;
  return error;
}

/**
 * Resolve a working Python 3 interpreter for pipeline actions.
 * Precedence: OWNER_CONSOLE_PYTHON > PYTHON > project .venv/venv >
 * platform launchers/search (Windows: py -3, python3, python skipping Store
 * alias stubs and .cmd/.bat shims; POSIX: python3, python) > `uv python find`.
 * Returns { command, args, source, version, executable, label, skipped }.
 * Throws ConfigError(code='python_unavailable'|'invalid_python_command') with
 * `.attempts`, `.stdout`, `.stderr` and `.output` diagnostics.
 */
export async function resolvePythonInterpreter(options = {}) {
  const env = options.env ?? process.env;
  const platform = options.platform ?? process.platform;
  const repoRoot = options.repoRoot;
  const cwd = options.cwd ?? repoRoot ?? process.cwd();
  const probeContext = {
    env: options.probeEnv ?? env,
    platform,
    cwd,
    timeoutMs: options.probeTimeoutMs ?? PYTHON_PROBE_TIMEOUT_MS,
  };
  const probe = typeof options.probe === 'function' ? options.probe : defaultPythonProbe;
  const findUvPython = typeof options.findUvPython === 'function' ? options.findUvPython : defaultFindUvPython;
  const attempts = [];
  const skippedAll = [];

  const addSkipped = (entries) => {
    for (const entry of entries ?? []) {
      if (!skippedAll.some((existing) => existing.path === entry.path && existing.reason === entry.reason)) {
        skippedAll.push(entry);
      }
    }
  };

  let explicitLabel = null;
  let candidates;
  try {
    const ownerRaw = typeof env?.[PYTHON_ENV_OVERRIDE] === 'string' ? env[PYTHON_ENV_OVERRIDE].trim() : '';
    const legacyRaw = typeof env?.[PYTHON_ENV_LEGACY] === 'string' ? env[PYTHON_ENV_LEGACY].trim() : '';
    if (ownerRaw || legacyRaw) {
      explicitLabel = ownerRaw ? PYTHON_ENV_OVERRIDE : PYTHON_ENV_LEGACY;
      const spec = parsePythonSpec(ownerRaw || legacyRaw, explicitLabel);
      candidates = [{ ...spec, source: explicitLabel }];
    } else {
      candidates = defaultPythonCandidates({ platform, repoRoot });
    }
  } catch (err) {
    if (err instanceof ConfigError) {
      err.attempts = attempts;
      err.reason = err.message;
      err.stdout = '';
      err.stderr = '';
      err.output = '';
      if (!err.message.includes(PYTHON_SETUP_HINT)) err.message = `${err.message} ${PYTHON_SETUP_HINT}`;
    }
    throw err;
  }

  for (const candidate of candidates) {
    const args = Array.isArray(candidate.args) ? candidate.args.slice() : [];
    let execPath = null;
    if (candidate.uvFind) {
      const uv = await findUvPython({
        env,
        platform,
        cwd,
        timeoutMs: options.uvFindTimeoutMs ?? UV_FIND_TIMEOUT_MS,
      });
      if (!uv || !uv.ok) {
        attempts.push({
          source: candidate.source,
          command: 'uv',
          args: ['python', 'find'],
          outcome: 'skipped',
          reason: firstNonEmptyLine(uv?.reason || 'uv python find unavailable', 300),
          ...(uv?.stderr ? { stderrTail: clipTail(String(uv.stderr).trim(), 1200) } : {}),
          ...(uv?.stdout ? { stdoutTail: clipTail(String(uv.stdout).trim(), 400) } : {}),
        });
        continue;
      }
      execPath = uv.path;
    } else {
      const found = findExecutableOnPath(candidate.command, { env, platform, cwd });
      addSkipped(found.skipped);
      if (!found.path) {
        const skippedText = describeSkippedExecutables(found.skipped);
        attempts.push({
          source: candidate.source,
          command: candidate.command,
          args,
          outcome: 'skipped',
          reason: firstNonEmptyLine(skippedText ? `not usable; skipped ${skippedText}` : 'not found', 350),
          ...(found.skipped.length ? { skipped: found.skipped } : {}),
        });
        continue;
      }
      execPath = found.path;
    }

    let probeResult;
    try {
      probeResult = await probe(execPath, args, { ...probeContext });
    } catch (err) {
      probeResult = {
        exitCode: -1,
        stdout: '',
        stderr: '',
        spawnError: err instanceof Error ? err.message : 'interpreter probe failed',
        timedOut: false,
      };
    }
    const evaluated = evaluatePythonProbe(probeResult);
    if (evaluated.ok) {
      attempts.push({
        source: candidate.source,
        command: execPath,
        args,
        outcome: 'ok',
        exitCode: 0,
        reason: `Python ${evaluated.version}`,
      });
      return {
        command: execPath,
        args,
        source: candidate.source,
        version: evaluated.version,
        executable: evaluated.executable || execPath,
        label: `${execPath}${args.length ? ` ${args.join(' ')}` : ''}`,
        skipped: skippedAll.slice(),
      };
    }
    attempts.push({
      source: candidate.source,
      command: execPath,
      args,
      ...(candidate.command !== execPath ? { configuredCommand: candidate.command } : {}),
      outcome: 'failed',
      ...(Number.isInteger(evaluated.exitCode) ? { exitCode: evaluated.exitCode } : {}),
      ...(evaluated.spawnError ? { spawnError: evaluated.spawnError } : {}),
      reason: firstNonEmptyLine(evaluated.reason || 'interpreter probe failed', 350),
      ...(evaluated.stdoutTail ? { stdoutTail: evaluated.stdoutTail } : {}),
      ...(evaluated.stderrTail ? { stderrTail: evaluated.stderrTail } : {}),
    });
  }

  const summary = attempts
    .map((attempt) => `${attempt.source}: ${attempt.reason || attempt.outcome}`)
    .join(' | ');
  const clippedSummary = summary.length > 420 ? `${summary.slice(0, 419)}…` : summary;
  const prefix = explicitLabel
    ? `${explicitLabel} is not a working Python 3 interpreter (${clippedSummary || 'no usable executable'}).`
    : `No working Python 3 interpreter was found (${clippedSummary || 'no usable executable'}).`;
  const error = new ConfigError(`${prefix} ${PYTHON_SETUP_HINT}`, 'python_unavailable');
  error.attempts = attempts;
  error.skipped = skippedAll;
  error.reason = attempts.find((attempt) => attempt.outcome === 'failed')?.spawnError
    || attempts.find((attempt) => attempt.outcome === 'failed')?.reason
    || attempts[0]?.reason
    || 'Python interpreter not found';
  throw attachPythonDiagnostics(error, attempts);
}

/**
 * Detect child-exited-during-launch failures (for example the Windows Store
 * `python.exe` alias stub exiting 9009) so the server can return a clear error
 * with the captured stderr tail instead of only "exited with code 9009".
 */
export function classifyPythonLaunchFailure(result) {
  if (!result || typeof result !== 'object') return null;
  const exitCode = Number.isInteger(result.exitCode) ? result.exitCode : null;
  const stderr = typeof result.stderr === 'string' ? result.stderr : '';
  const stdout = typeof result.stdout === 'string' ? result.stdout : '';
  const text = `${stderr}\n${stdout}`;
  const storeAlias = /python was not found/i.test(text)
    || /disable this shortcut/i.test(text)
    || (/microsoft store/i.test(text) && /(app execution alias|install from the microsoft store)/i.test(text));
  const launcherBroken = /\bno python at\b/i.test(text)
    || /no suitable python runtime found/i.test(text)
    || /unable to create process using/i.test(text);
  if (exitCode !== 9009 && !storeAlias && !launcherBroken) return null;
  let reason;
  if (launcherBroken && !storeAlias) reason = 'Python launcher could not find a Python runtime';
  else reason = 'Windows Microsoft Store Python alias or Python is not installed';
  return {
    code: 'python_not_found',
    reason,
    detail: firstNonEmptyLine(stderr) || firstNonEmptyLine(stdout),
  };
}

// ---------------------------------------------------------------------------
// Strict validation
// ---------------------------------------------------------------------------

const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;
const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const REVIEWER_PATTERN = /^[\p{L}\p{N}][\p{L}\p{N} ._-]*$/u;
// Notes may contain newlines and tabs; all other C0 controls (including \r) plus DEL are rejected.
const NOTE_FORBIDDEN_CONTROLS = /[\u0000-\u0008\u000b-\u001f\u007f]/;

export function isValidId(value) {
  return typeof value === 'string'
    && value.length >= 1
    && value.length <= MAX_ID_LENGTH
    && ID_PATTERN.test(value);
}

export function isValidSlug(value) {
  return typeof value === 'string'
    && value.length >= 1
    && value.length <= MAX_SLUG_LENGTH
    && SLUG_PATTERN.test(value);
}

export function validateId(value, field = 'id') {
  if (typeof value !== 'string' || value === '') {
    throw new ValidationError(`${field} is required.`, { [field]: 'Is required.' });
  }
  if (value.length > MAX_ID_LENGTH) {
    throw new ValidationError(`${field} must be at most ${MAX_ID_LENGTH} characters.`, {
      [field]: `Must be at most ${MAX_ID_LENGTH} characters.`,
    });
  }
  if (!ID_PATTERN.test(value)) {
    throw new ValidationError(
      `${field} must start with a letter or digit and contain only letters, digits, "_" or "-" (no whitespace, path characters or leading dashes).`,
      { [field]: 'Use letters, digits, "_" or "-", starting with a letter or digit (max 120).' },
    );
  }
  return value;
}

export function validateSlug(value, field = 'slug') {
  if (!isValidSlug(value)) {
    throw new ValidationError(
      `${field} must be lowercase kebab-case (a-z, 0-9, single hyphens), at most ${MAX_SLUG_LENGTH} characters.`,
      { [field]: 'Must be lowercase kebab-case (a-z, 0-9, single hyphens), max 80 characters.' },
    );
  }
  return value;
}

export function validateReviewer(value, field = 'reviewer') {
  if (typeof value !== 'string') {
    throw new ValidationError(`${field} must be a string.`, { [field]: 'Must be a string.' });
  }
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > MAX_REVIEWER_LENGTH) {
    throw new ValidationError(`${field} must be 1-${MAX_REVIEWER_LENGTH} characters.`, {
      [field]: `Must be 1-${MAX_REVIEWER_LENGTH} characters.`,
    });
  }
  if (!REVIEWER_PATTERN.test(trimmed)) {
    throw new ValidationError(
      `${field} may only contain letters, digits, spaces, ".", "_" or "-" and must start with a letter or digit.`,
      { [field]: 'Use letters/digits/spaces/._- only, starting with a letter or digit.' },
    );
  }
  return trimmed;
}

export function validateNote(value, { field = 'note', required = false } = {}) {
  if (value === undefined || value === null) {
    if (required) throw new ValidationError(`${field} is required.`, { [field]: 'Is required.' });
    return undefined;
  }
  if (typeof value !== 'string') {
    throw new ValidationError(`${field} must be a string.`, { [field]: 'Must be a string.' });
  }
  const trimmed = value.trim();
  if (!trimmed) {
    if (required) throw new ValidationError(`${field} is required.`, { [field]: 'Is required.' });
    return undefined;
  }
  if (trimmed.length > MAX_NOTE_LENGTH) {
    throw new ValidationError(`${field} must be at most ${MAX_NOTE_LENGTH} characters.`, {
      [field]: `Must be at most ${MAX_NOTE_LENGTH} characters.`,
    });
  }
  if (NOTE_FORBIDDEN_CONTROLS.test(trimmed)) {
    throw new ValidationError(`${field} contains unsupported control characters.`, {
      [field]: 'Contains unsupported control characters.',
    });
  }
  return trimmed;
}

const ACTION_FIELDS = Object.freeze({
  approve: Object.freeze(['id', 'note', 'slug', 'reviewer']),
  'needs-changes': Object.freeze(['id', 'note']),
  reject: Object.freeze(['id', 'note']),
  delete: Object.freeze(['id']),
  merge: Object.freeze(['id', 'target']),
  'rebuild-cache': Object.freeze([]),
});

export function allowedFieldsForAction(action) {
  return ACTION_FIELDS[action] ?? null;
}

/**
 * Validate and normalize a JSON action body. Throws ValidationError with a
 * `fields` map. Unknown fields and wrong types are rejected.
 */
export function validateActionInput(action, body) {
  const allowed = allowedFieldsForAction(action);
  if (!allowed) throw new ValidationError('Unknown action.', { action: 'Unknown action.' });
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    throw new ValidationError('Request body must be a JSON object.', { body: 'Must be a JSON object.' });
  }
  const fields = {};
  for (const key of Object.keys(body)) {
    if (!allowed.includes(key)) fields[key] = 'Unknown field.';
  }
  if (action === 'rebuild-cache') {
    if (Object.keys(fields).length) throw new ValidationError('Invalid request.', fields);
    return {};
  }

  const input = {};
  const run = (key, fn) => {
    try {
      const value = fn();
      if (value !== undefined) input[key] = value;
    } catch (err) {
      if (err instanceof ValidationError) Object.assign(fields, err.fields ?? { [key]: err.message });
      else throw err;
    }
  };

  if (!('id' in body)) fields.id = 'Is required.';
  else run('id', () => validateId(body.id, 'id'));

  if (action === 'approve') {
    if ('note' in body) run('note', () => validateNote(body.note, { field: 'note', required: false }));
    if ('slug' in body && body.slug !== undefined && body.slug !== null && body.slug !== '') {
      run('slug', () => validateSlug(body.slug, 'slug'));
    }
    if ('reviewer' in body && body.reviewer !== undefined && body.reviewer !== null && body.reviewer !== '') {
      run('reviewer', () => validateReviewer(body.reviewer, 'reviewer'));
    }
  } else if (action === 'needs-changes' || action === 'reject') {
    if (!('note' in body)) fields.note = 'Is required.';
    else run('note', () => validateNote(body.note, { field: 'note', required: true }));
  } else if (action === 'merge') {
    if (!('target' in body)) fields.target = 'Is required.';
    else run('target', () => validateId(body.target, 'target'));
  }

  if (Object.keys(fields).length > 0) throw new ValidationError('Invalid request.', fields);
  if (action === 'merge' && input.target === input.id) {
    throw new ValidationError('Invalid request.', { target: 'Target must be a different submission than id.' });
  }
  return input;
}

// ---------------------------------------------------------------------------
// Pipeline argv builder (spawn with shell:false; notes stay a single argv element)
// ---------------------------------------------------------------------------

/**
 * Build the invocation for pipeline/submission_queue.py. Re-validates input so
 * direct callers cannot smuggle flags, shell metacharacters or extra args.
 * Returns { action, command, args, options, label } where options is ready for
 * child_process.spawn/execFile with shell:false.
 */
export function buildPipelineInvocation(action, input, context) {
  if (!PIPELINE_ACTIONS.includes(action)) {
    throw new ValidationError('Unknown pipeline action.', { action: 'Unknown action.' });
  }
  const clean = validateActionInput(action, input);
  if (!context || typeof context !== 'object') throw new ConfigError('Pipeline context is required.');
  const { pythonCommand, pythonArgs = [], repoRoot, apiUrl, token, baseEnv = process.env } = context;
  if (typeof pythonCommand !== 'string' || !pythonCommand.trim()) {
    throw new ConfigError('Python executable is not configured.', 'python_missing');
  }
  if (!Array.isArray(pythonArgs) || pythonArgs.some((arg) => typeof arg !== 'string' || arg.includes('\0'))) {
    throw new ConfigError('Python launcher arguments are invalid.', 'invalid_python_command');
  }
  if (typeof repoRoot !== 'string' || !repoRoot.trim()) {
    throw new ConfigError('Repository root is required.', 'repo_root_missing');
  }
  if (typeof token !== 'string' || !token) {
    throw new ConfigError('ADMIN_TOKEN is not configured.', 'admin_token_missing');
  }
  const scriptPath = path.join(repoRoot, 'pipeline', 'submission_queue.py');
  const args = [...pythonArgs, scriptPath];

  switch (action) {
    case 'approve':
      args.push('approve', clean.id);
      if (clean.note !== undefined) args.push('--note', clean.note);
      if (clean.slug !== undefined) args.push('--slug', clean.slug);
      if (clean.reviewer !== undefined) args.push('--reviewer', clean.reviewer);
      break;
    case 'needs-changes':
      args.push('needs-changes', clean.id, '--note', clean.note);
      break;
    case 'reject':
      args.push('reject', clean.id, '--note', clean.note);
      break;
    case 'delete':
      args.push('delete', clean.id);
      break;
    case 'merge':
      args.push('merge', clean.id, '--target', clean.target);
      break;
    default:
      throw new ValidationError('Unknown pipeline action.', { action: 'Unknown action.' });
  }

  const env = {
    ...baseEnv,
    IRU_API_URL: apiUrl,
    ADMIN_TOKEN: token,
    // Keep Python output UTF-8 and unbuffered so captured logs are readable on Windows.
    PYTHONIOENCODING: 'utf-8',
    PYTHONUTF8: '1',
    PYTHONUNBUFFERED: '1',
  };

  return {
    action,
    command: pythonCommand,
    args,
    options: { cwd: repoRoot, env, shell: false, windowsHide: true },
    label: `python pipeline/submission_queue.py ${action}`,
  };
}

// ---------------------------------------------------------------------------
// Admin API client
// ---------------------------------------------------------------------------

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function sanitizeCode(value) {
  return typeof value === 'string' && /^[a-z0-9_.-]{1,64}$/i.test(value) ? value : null;
}

export function sanitizeUpstreamText(value, maxLength = 300) {
  if (typeof value !== 'string') return '';
  const cleaned = value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  return cleaned.length > maxLength ? `${cleaned.slice(0, maxLength - 1)}…` : cleaned;
}

export function redactSecrets(text, secrets) {
  let out = typeof text === 'string' ? text : String(text ?? '');
  for (const secret of secrets ?? []) {
    if (typeof secret !== 'string' || !secret) continue;
    const variants = new Set([secret, encodeURIComponent(secret), JSON.stringify(secret).slice(1, -1)]);
    for (const variant of variants) {
      if (!variant) continue;
      out = out.split(variant).join('[redacted]');
    }
  }
  return out;
}

const PASSTHROUGH_UPSTREAM_STATUSES = new Set([400, 401, 403, 404, 405, 409, 413, 422, 429, 503]);

function mapUpstreamStatus(status) {
  return PASSTHROUGH_UPSTREAM_STATUSES.has(status) ? status : 502;
}

export function createAdminClient(options = {}) {
  const {
    apiUrl,
    token = null,
    fetchImpl = globalThis.fetch,
    timeoutMs = DEFAULT_FETCH_TIMEOUT_MS,
  } = options;
  if (typeof apiUrl !== 'string' || !apiUrl) {
    throw new ConfigError('iru-api base URL is not configured.', 'invalid_api_url');
  }
  if (typeof fetchImpl !== 'function') {
    throw new ConfigError('A fetch implementation is required.', 'fetch_missing');
  }

  async function requestJson(method, apiPath, opts = {}) {
    const { query, body, auth = true, timeout = timeoutMs } = opts;
    if (auth && (typeof token !== 'string' || !token)) {
      throw new ConfigError('ADMIN_TOKEN is not configured.', 'admin_token_missing');
    }
    const upperMethod = String(method).toUpperCase();
    let url = apiUrl + apiPath;
    if (query) {
      const pairs = [];
      for (const [key, value] of Object.entries(query)) {
        if (value !== undefined && value !== null) pairs.push([key, String(value)]);
      }
      if (pairs.length) url += `?${new URLSearchParams(pairs).toString()}`;
    }

    const headers = {
      Accept: 'application/json',
      'User-Agent': 'siralim-atlas-owner-console/1.0',
    };
    if (auth) headers.Authorization = `Bearer ${token}`;
    const init = { method: upperMethod, headers };
    if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(body);
    }

    const label = `${upperMethod} ${apiPath}`;
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeout);
    if (typeof timer.unref === 'function') timer.unref();
    init.signal = controller.signal;

    let response;
    try {
      response = await fetchImpl(url, init);
    } catch (err) {
      if (timedOut || (err && (err.name === 'AbortError' || err.name === 'TimeoutError'))) {
        throw new AdminApiError(504, 'upstream_timeout', `iru-api ${label} timed out after ${timeout} ms.`, { transport: true });
      }
      throw new AdminApiError(
        502,
        'upstream_unreachable',
        `Could not reach iru-api (${label}). Check IRU_API_URL and that the Worker is online.`,
        { transport: true },
      );
    } finally {
      clearTimeout(timer);
    }

    let raw = '';
    try {
      raw = await response.text();
    } catch {
      if (response.ok) {
        throw new AdminApiError(502, 'invalid_upstream_response', `iru-api ${label} returned an unreadable response.`);
      }
      raw = '';
    }

    let parsed = null;
    let parseOk = false;
    if (raw.trim()) {
      try {
        parsed = JSON.parse(raw);
        parseOk = true;
      } catch {
        parseOk = false;
      }
    }

    if (!response.ok) {
      const data = parseOk && isPlainObject(parsed) ? parsed : null;
      const upstreamCode = data ? sanitizeCode(data.error) : null;
      const secrets = typeof token === 'string' && token ? [token] : [];
      const upstreamMessage = data && typeof data.message === 'string'
        ? sanitizeUpstreamText(redactSecrets(data.message, secrets))
        : '';
      const status = mapUpstreamStatus(response.status);
      let fields;
      if (data && isPlainObject(data.fieldErrors)) {
        fields = {};
        for (const [key, value] of Object.entries(data.fieldErrors).slice(0, 20)) {
          if (typeof value === 'string') fields[key] = sanitizeUpstreamText(redactSecrets(value, secrets), 200);
        }
      }
      throw new AdminApiError(
        status,
        upstreamCode || `http_${response.status}`,
        upstreamMessage || `iru-api ${label} failed (HTTP ${response.status}).`,
        { upstreamStatus: response.status, fields },
      );
    }

    if (!raw.trim()) return {};
    if (!parseOk || !isPlainObject(parsed)) {
      throw new AdminApiError(502, 'invalid_upstream_response', `iru-api ${label} returned an unexpected response.`);
    }
    if (parsed.ok === false) {
      const code = sanitizeCode(parsed.error) || 'upstream_error';
      const secrets = typeof token === 'string' && token ? [token] : [];
      const message = typeof parsed.message === 'string'
        ? sanitizeUpstreamText(redactSecrets(parsed.message, secrets))
        : 'iru-api reported an error.';
      throw new AdminApiError(mapUpstreamStatus(response.status), code, message);
    }
    return parsed;
  }

  return {
    requestJson,
    health() {
      return requestJson('GET', '/health', { auth: false });
    },
    stats() {
      return requestJson('GET', '/v1/admin/stats');
    },
    queue({ status = 'all', limit, offset } = {}) {
      return requestJson('GET', '/v1/admin/queue', { query: { status, limit, offset } });
    },
    async submission(id) {
      const data = await requestJson('GET', `/v1/admin/submissions/${encodeURIComponent(id)}`);
      if (!isPlainObject(data.submission)) {
        throw new AdminApiError(502, 'invalid_upstream_response', 'iru-api detail response did not include a submission object.');
      }
      return data.submission;
    },
    rebuildCache() {
      return requestJson('POST', '/v1/admin/rebuild-cache');
    },
  };
}

// ---------------------------------------------------------------------------
// Local atlas lookups for the detail pane (read-only public data)
// ---------------------------------------------------------------------------

const SPRITE_FILE_PATTERN = /^spr_crits_battle_\d{1,4}\.png$/;

export function loadAtlasLookups(repoRoot, options = {}) {
  const dataDir = options.dataDir ?? path.join(repoRoot, 'public', 'data');
  const spritesDir = options.spritesDir ?? path.join(repoRoot, 'public', 'sprites');
  const readArray = (name) => {
    try {
      const parsed = JSON.parse(fs.readFileSync(path.join(dataDir, name), 'utf8'));
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  };
  const spriteUrlFor = (spritePath) => {
    if (typeof spritePath !== 'string') return null;
    const file = path.basename(spritePath);
    if (!SPRITE_FILE_PATTERN.test(file)) return null;
    try {
      if (fs.existsSync(path.join(spritesDir, file))) return `/sprites/${file}`;
    } catch {
      // ignore missing sprites dir
    }
    return null;
  };

  const creatures = new Map();
  for (const creature of readArray('creatures.json')) {
    if (!isPlainObject(creature) || typeof creature.id !== 'string') continue;
    creatures.set(creature.id, {
      name: typeof creature.name === 'string' && creature.name ? creature.name : creature.id,
      klass: typeof creature.klass === 'string' ? creature.klass : null,
      spriteUrl: spriteUrlFor(creature.sprite),
    });
  }
  const specs = new Map();
  for (const spec of readArray('specs.json')) {
    if (!isPlainObject(spec) || typeof spec.id !== 'string') continue;
    specs.set(spec.id, { name: typeof spec.name === 'string' && spec.name ? spec.name : spec.id });
  }
  const spells = new Map();
  for (const spell of readArray('spells.json')) {
    if (!isPlainObject(spell) || typeof spell.id !== 'string') continue;
    spells.set(spell.id, { name: typeof spell.name === 'string' && spell.name ? spell.name : spell.id });
  }
  return { creatures, specs, spells };
}

export function enrichSubmission(detail, lookups) {
  const lookup = lookups && typeof lookups === 'object' ? lookups : {};
  const creatureMap = lookup.creatures instanceof Map ? lookup.creatures : new Map();
  const specMap = lookup.specs instanceof Map ? lookup.specs : new Map();
  const spellMap = lookup.spells instanceof Map ? lookup.spells : new Map();
  const build = isPlainObject(detail) && isPlainObject(detail.build) ? detail.build : {};

  const specId = typeof build.specializationId === 'string' && build.specializationId ? build.specializationId : null;
  const spec = specId ? specMap.get(specId) : null;

  const rawParty = Array.isArray(build.party) ? build.party.slice(0, 6) : [];
  const party = rawParty.map((slot, index) => {
    const source = isPlainObject(slot) ? slot : {};
    const creatureId = typeof source.creatureId === 'string' && source.creatureId ? source.creatureId : null;
    const creature = creatureId ? creatureMap.get(creatureId) : null;
    const fusionId = typeof source.fusionId === 'string' && source.fusionId ? source.fusionId : null;
    const fusion = fusionId ? creatureMap.get(fusionId) : null;
    const gems = Array.isArray(source.gems)
      ? source.gems.slice(0, 6).filter(isPlainObject).map((gem) => {
        const spellId = typeof gem.spellId === 'string' ? gem.spellId : null;
        const spell = spellId ? spellMap.get(spellId) : null;
        return {
          spellId,
          name: spell?.name ?? spellId ?? 'Unknown spell',
          tier: typeof gem.tier === 'number' && Number.isFinite(gem.tier) ? gem.tier : null,
        };
      })
      : [];
    return {
      slot: index + 1,
      creatureId,
      name: creature?.name ?? creatureId ?? 'Empty slot',
      klass: creature?.klass ?? null,
      spriteUrl: creature?.spriteUrl ?? null,
      fusionId,
      fusionName: fusion?.name ?? fusionId ?? null,
      fusionSpriteUrl: fusion?.spriteUrl ?? null,
      artifactTraitId: typeof source.artifactTraitId === 'string' && source.artifactTraitId ? source.artifactTraitId : null,
      gems,
      notes: typeof source.notes === 'string' ? source.notes : '',
    };
  });

  return {
    specialization: specId ? { id: specId, name: spec?.name ?? specId } : null,
    party,
  };
}

// ---------------------------------------------------------------------------
// Process runner with bounded output tails
// ---------------------------------------------------------------------------

export class TailBuffer {
  constructor(limit) {
    this.limit = Math.max(1, Number(limit) || 1);
    this.value = '';
    this.truncated = false;
  }
  push(chunk) {
    this.value += chunk;
    if (this.value.length > this.limit) {
      this.truncated = true;
      this.value = this.value.slice(-this.limit);
    }
    return this;
  }
  toString() {
    return this.value;
  }
}

/**
 * Spawn a command with an argument array (never a shell) and capture bounded
 * stdout/stderr tails plus a combined output tail. Never rejects.
 */
export function runProcess(command, args, options = {}) {
  const { cwd, env, timeoutMs = DEFAULT_PIPELINE_TIMEOUT_MS } = options;
  return new Promise((resolve) => {
    const startedAt = Date.now();
    const stdout = new TailBuffer(PROCESS_STDOUT_TAIL_LIMIT);
    const stderr = new TailBuffer(PROCESS_STDERR_TAIL_LIMIT);
    const output = new TailBuffer(PROCESS_OUTPUT_TAIL_LIMIT);
    let settled = false;
    let timedOut = false;
    let timer = null;
    let child;

    const finish = (result) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      resolve({
        exitCode: result.exitCode ?? -1,
        signal: result.signal ?? null,
        stdout: stdout.toString(),
        stderr: stderr.toString(),
        output: output.toString(),
        stdoutTruncated: stdout.truncated,
        stderrTruncated: stderr.truncated,
        outputTruncated: output.truncated,
        durationMs: Date.now() - startedAt,
        timedOut,
        spawnError: result.spawnError ?? null,
      });
    };

    try {
      child = spawn(command, args, {
        cwd,
        env,
        shell: false,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch (err) {
      finish({ exitCode: -1, spawnError: err?.message ? String(err.message) : 'spawn failed' });
      return;
    }

    timer = setTimeout(() => {
      timedOut = true;
      try { child.kill('SIGKILL'); } catch { /* already exited */ }
    }, timeoutMs);
    if (typeof timer.unref === 'function') timer.unref();

    child.stdout?.setEncoding('utf8');
    child.stderr?.setEncoding('utf8');
    child.stdout?.on('data', (chunk) => {
      stdout.push(chunk);
      output.push(chunk);
    });
    child.stderr?.on('data', (chunk) => {
      stderr.push(chunk);
      output.push(chunk);
    });
    child.on('error', (err) => {
      finish({ exitCode: -1, spawnError: err?.message ? String(err.message) : 'spawn failed' });
    });
    child.on('close', (code, signal) => {
      finish({ exitCode: Number.isInteger(code) ? code : -1, signal: signal ?? null });
    });
  });
}

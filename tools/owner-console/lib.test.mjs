import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  AdminApiError,
  ConfigError,
  DEFAULT_ADMIN_TOKEN_FILE,
  DEFAULT_API_URL,
  DEFAULT_FETCH_TIMEOUT_MS,
  DEFAULT_PORT,
  PROCESS_OUTPUT_TAIL_LIMIT,
  PROCESS_STDOUT_TAIL_LIMIT,
  TailBuffer,
  ValidationError,
  buildPipelineInvocation,
  classifyPythonLaunchFailure,
  createAdminClient,
  enrichSubmission,
  findExecutableOnPath,
  isValidId,
  isValidSlug,
  loadAtlasLookups,
  normalizeApiUrl,
  parsePythonSpec,
  redactSecrets,
  resolveAdminToken,
  resolveAdminTokenInfo,
  resolveCliApiUrl,
  resolvePort,
  resolvePythonCommand,
  resolvePythonInterpreter,
  runProcess,
  sanitizeUpstreamText,
  validateActionInput,
  validateId,
  validateNote,
  validateReviewer,
  validateSlug,
} from './lib.mjs';

const SECRET = 'sentinel_unit_token_5c1f9a_DO_NOT_LEAK';

function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'owner-console-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function writeToken(dir, name, content) {
  const file = path.join(dir, name);
  fs.writeFileSync(file, content, 'utf8');
  return file;
}

function touch(file) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, '', 'utf8');
  return file;
}

function probeOk(command = 'C:\\Py\\python.exe', version = '3.13.17') {
  return {
    exitCode: 0,
    stdout: `OWNER_CONSOLE_PYTHON_PROBE ${version.split('.').join(' ')} ${command}\n`,
    stderr: '',
    output: '',
    spawnError: null,
    timedOut: false,
  };
}

// ---------------------------------------------------------------------------
// Token resolution
// ---------------------------------------------------------------------------

test('token resolution: explicit token wins over env and file', (t) => {
  const dir = tempDir(t);
  const file = writeToken(dir, 'token.txt', 'file-token\n');
  const info = resolveAdminTokenInfo({
    explicitToken: '  explicit-token  ',
    env: { ADMIN_TOKEN: 'env-token', IRU_API_TOKEN_FILE: file },
  });
  assert.deepEqual(info, { token: 'explicit-token', source: 'explicit' });
});

test('token resolution: ADMIN_TOKEN env wins over token files', (t) => {
  const dir = tempDir(t);
  const file = writeToken(dir, 'token.txt', 'file-token\n');
  const info = resolveAdminTokenInfo({ env: { ADMIN_TOKEN: '  env-token  ', IRU_API_TOKEN_FILE: file } });
  assert.equal(info.token, 'env-token');
  assert.equal(info.source, 'env');
  assert.equal(resolveAdminToken({ env: { ADMIN_TOKEN: 'env-token' } }), 'env-token');
});

test('token resolution: IRU_API_TOKEN_FILE override, then legacy IRU_API_ADMIN_TOKEN_FILE, then default file', (t) => {
  const dir = tempDir(t);
  const primary = writeToken(dir, 'primary.txt', '  primary-token \n');
  const legacy = writeToken(dir, 'legacy.txt', 'legacy-token\n');
  const fallback = writeToken(dir, 'fallback.txt', 'fallback-token\n');

  const fromPrimary = resolveAdminTokenInfo({
    env: { IRU_API_TOKEN_FILE: primary, IRU_API_ADMIN_TOKEN_FILE: legacy },
    defaultTokenFile: fallback,
  });
  assert.equal(fromPrimary.token, 'primary-token');
  assert.equal(fromPrimary.source, 'file');
  assert.equal(fromPrimary.tokenFile, primary);

  const fromLegacy = resolveAdminTokenInfo({
    env: { IRU_API_ADMIN_TOKEN_FILE: legacy },
    defaultTokenFile: fallback,
  });
  assert.equal(fromLegacy.token, 'legacy-token');
  assert.equal(fromLegacy.tokenFile, legacy);

  const fromDefault = resolveAdminTokenInfo({ env: {}, defaultTokenFile: fallback });
  assert.equal(fromDefault.token, 'fallback-token');
  assert.equal(fromDefault.tokenFile, fallback);

  // Blank env values fall through to the file.
  const blankEnv = resolveAdminTokenInfo({
    env: { ADMIN_TOKEN: '   ', IRU_API_TOKEN_FILE: '  ', IRU_API_ADMIN_TOKEN_FILE: legacy },
    defaultTokenFile: fallback,
  });
  assert.equal(blankEnv.token, 'legacy-token');
});

test('token resolution: missing/empty files raise a helpful ConfigError without leaking anything', (t) => {
  const dir = tempDir(t);
  const missing = path.join(dir, 'does-not-exist.txt');
  assert.throws(
    () => resolveAdminTokenInfo({ env: {}, defaultTokenFile: missing }),
    (err) => {
      assert.ok(err instanceof ConfigError);
      assert.equal(err.code, 'admin_token_missing');
      assert.match(err.message, /ADMIN_TOKEN is not configured/);
      assert.ok(err.message.includes(missing));
      return true;
    },
  );
  const blank = writeToken(dir, 'blank.txt', '\n   \n');
  assert.throws(
    () => resolveAdminTokenInfo({ env: { IRU_API_TOKEN_FILE: blank } }),
    (err) => err instanceof ConfigError && err.code === 'admin_token_missing',
  );
  assert.equal(DEFAULT_ADMIN_TOKEN_FILE, 'C:\\Windows\\Temp\\opencode\\iru-api\\.admin-token.txt');
});

// ---------------------------------------------------------------------------
// API URL / port / python config
// ---------------------------------------------------------------------------

test('normalizeApiUrl accepts https and loopback http, strips trailing slashes, rejects unsafe forms', () => {
  assert.equal(normalizeApiUrl('https://iru-api.iru-api.workers.dev/'), 'https://iru-api.iru-api.workers.dev');
  assert.equal(normalizeApiUrl('  https://example.com/// '), 'https://example.com');
  assert.equal(normalizeApiUrl('http://127.0.0.1:8787/'), 'http://127.0.0.1:8787');
  assert.equal(normalizeApiUrl('http://localhost:8787'), 'http://localhost:8787');
  assert.equal(normalizeApiUrl('http://[::1]:8787'), 'http://[::1]:8787');

  for (const bad of [
    '',
    '   ',
    'ftp://example.com',
    'http://example.com',
    'http://192.168.1.5:8787',
    'https://user:pass@example.com',
    'https://example.com/base',
    'https://example.com?x=1',
    'https://example.com#frag',
    'not a url',
  ]) {
    assert.throws(() => normalizeApiUrl(bad), (err) => err instanceof ConfigError && err.code === 'invalid_api_url', bad);
  }
});

test('resolveCliApiUrl precedence: explicit > env > default', () => {
  assert.equal(resolveCliApiUrl({ env: {} }), DEFAULT_API_URL);
  assert.equal(resolveCliApiUrl({ env: { IRU_API_URL: '   ' } }), DEFAULT_API_URL);
  assert.equal(resolveCliApiUrl({ env: { IRU_API_URL: 'https://env.example/' } }), 'https://env.example');
  assert.equal(
    resolveCliApiUrl({ explicitUrl: 'https://explicit.example/', env: { IRU_API_URL: 'https://env.example' } }),
    'https://explicit.example',
  );
  assert.throws(() => resolveCliApiUrl({ env: { IRU_API_URL: 'http://insecure.example' } }), ConfigError);
});

test('resolvePort: default, PORT env, explicit override, validation', () => {
  assert.equal(resolvePort({ env: {} }), DEFAULT_PORT);
  assert.equal(DEFAULT_PORT, 8788);
  assert.equal(resolvePort({ env: { PORT: '9000' } }), 9000);
  assert.equal(resolvePort({ explicitPort: '9001', env: { PORT: '9000' } }), 9001);
  assert.equal(resolvePort({ explicitPort: 0, env: {} }), 0);
  for (const bad of ['abc', '-1', '65536', '80.5', '', '12 34']) {
    assert.throws(() => resolvePort({ explicitPort: bad, env: {} }), (err) => err instanceof ConfigError && err.code === 'invalid_port', String(bad));
  }
});

test('resolvePythonCommand uses PYTHON env, else platform default', () => {
  assert.equal(resolvePythonCommand({ PYTHON: ' C:\\Py\\python.exe ' }, 'win32'), 'C:\\Py\\python.exe');
  assert.equal(resolvePythonCommand({}, 'win32'), 'python');
  assert.equal(resolvePythonCommand({}, 'linux'), 'python3');
  assert.equal(resolvePythonCommand({ PYTHON: '   ' }, 'linux'), 'python3');
});

test('resolvePythonCommand prefers OWNER_CONSOLE_PYTHON over PYTHON', () => {
  assert.equal(
    resolvePythonCommand({ OWNER_CONSOLE_PYTHON: ' C:\\A\\python.exe ', PYTHON: 'C:\\B\\python.exe' }, 'win32'),
    'C:\\A\\python.exe',
  );
  assert.equal(
    resolvePythonCommand({ OWNER_CONSOLE_PYTHON: '   ', PYTHON: 'C:\\B\\python.exe' }, 'win32'),
    'C:\\B\\python.exe',
  );
  assert.equal(resolvePythonCommand({ OWNER_CONSOLE_PYTHON: 'py -3' }, 'win32'), 'py -3');
});

test('parsePythonSpec splits launcher args and keeps Windows paths without a shell', () => {
  assert.deepEqual(parsePythonSpec(' py -3 ', 'OWNER_CONSOLE_PYTHON'), { command: 'py', args: ['-3'] });
  assert.deepEqual(parsePythonSpec('py -3.13 -X utf8'), { command: 'py', args: ['-3.13', '-X', 'utf8'] });
  assert.deepEqual(
    parsePythonSpec('C:\\Users\\iru\\AppData\\Roaming\\uv\\python\\cpython-3.13\\python.exe'),
    { command: 'C:\\Users\\iru\\AppData\\Roaming\\uv\\python\\cpython-3.13\\python.exe', args: [] },
  );
  assert.deepEqual(
    parsePythonSpec('"C:\\Program Files\\Python 3.13\\python.exe" -X utf8'),
    { command: 'C:\\Program Files\\Python 3.13\\python.exe', args: ['-X', 'utf8'] },
  );
  assert.deepEqual(
    parsePythonSpec("'C:\\Py\\python.exe' -3"),
    { command: 'C:\\Py\\python.exe', args: ['-3'] },
  );
  assert.deepEqual(
    parsePythonSpec('"C:\\Users\\O\'Brien\\python.exe"'),
    { command: "C:\\Users\\O'Brien\\python.exe", args: [] },
  );
  assert.throws(
    () => parsePythonSpec('"C:\\Py\\python.exe'),
    (err) => err instanceof ConfigError && err.code === 'invalid_python_command',
  );
  assert.throws(
    () => parsePythonSpec('python\0.exe'),
    (err) => err instanceof ConfigError && err.code === 'invalid_python_command',
  );
  assert.throws(() => parsePythonSpec('   '), (err) => err instanceof ConfigError && err.code === 'invalid_python_command');
});

test('findExecutableOnPath resolves real executables and skips Windows Store aliases and .cmd shims', (t) => {
  const root = tempDir(t);
  const shimDir = path.join(root, 'local-bin');
  const storeDir = path.join(root, 'Microsoft', 'WindowsApps');
  const realDir = path.join(root, 'python');
  touch(path.join(shimDir, 'python.cmd'));
  touch(path.join(shimDir, 'python.bat'));
  touch(path.join(storeDir, 'python.exe'));

  const onlyBad = findExecutableOnPath('python', {
    env: { PATH: [shimDir, storeDir, realDir].join(';') },
    platform: 'win32',
  });
  assert.equal(onlyBad.path, null);
  assert.deepEqual(onlyBad.skipped.map((entry) => entry.reason).sort(), ['batch_shim', 'batch_shim', 'windows_store_alias']);

  const realExe = touch(path.join(realDir, 'python.exe'));
  const found = findExecutableOnPath('python', {
    env: { PATH: [shimDir, storeDir, realDir].join(';') },
    platform: 'win32',
  });
  assert.equal(found.path, realExe);
  assert.ok(found.skipped.some((entry) => entry.reason === 'batch_shim'));
  assert.ok(found.skipped.some((entry) => entry.reason === 'windows_store_alias'));

  const explicitShim = findExecutableOnPath(path.join(shimDir, 'python.cmd'), {
    env: { PATH: '' },
    platform: 'win32',
  });
  assert.equal(explicitShim.path, null);
  assert.equal(explicitShim.skipped[0]?.reason, 'batch_shim');

  const posixExe = touch(path.join(root, 'usr', 'bin', 'python3'));
  fs.chmodSync(posixExe, 0o755);
  const posix = findExecutableOnPath('python3', {
    env: { PATH: ['missing', path.join('usr', 'bin')].join(':') },
    platform: 'linux',
    cwd: root,
  });
  assert.equal(posix.path, posixExe);
});

test('resolvePythonInterpreter honors OWNER_CONSOLE_PYTHON with args and never silently falls back', async (t) => {
  const dir = tempDir(t);
  const exe = touch(path.join(dir, 'Python 3.13', 'python.exe'));
  const calls = [];
  const interpreter = await resolvePythonInterpreter({
    env: { OWNER_CONSOLE_PYTHON: `"${exe}" -3 -X utf8`, PYTHON: 'ignored-python' },
    platform: 'win32',
    repoRoot: dir,
    probe: async (command, args) => {
      calls.push({ command, args });
      return probeOk(exe);
    },
  });
  assert.equal(interpreter.command, exe);
  assert.deepEqual(interpreter.args, ['-3', '-X', 'utf8']);
  assert.equal(interpreter.source, 'OWNER_CONSOLE_PYTHON');
  assert.equal(interpreter.version, '3.13.17');
  assert.deepEqual(calls, [{ command: exe, args: ['-3', '-X', 'utf8'] }]);
  assert.match(interpreter.label, /python\.exe -3 -X utf8/);

  let probeCalls = 0;
  await assert.rejects(
    () => resolvePythonInterpreter({
      env: { OWNER_CONSOLE_PYTHON: `"${exe}"`, PYTHON: 'ignored-python' },
      platform: 'win32',
      repoRoot: dir,
      probe: async () => {
        probeCalls += 1;
        return {
          exitCode: 9009,
          stdout: '',
          stderr: 'Python was not found; run without arguments to install from the Microsoft Store, or disable this shortcut from Settings > Manage App Execution Aliases.\n',
          output: '',
          spawnError: null,
          timedOut: false,
        };
      },
    }),
    (err) => {
      assert.ok(err instanceof ConfigError);
      assert.equal(err.code, 'python_unavailable');
      assert.match(err.message, /OWNER_CONSOLE_PYTHON is not a working Python 3 interpreter/);
      assert.match(err.message, /exit 9009/);
      assert.match(err.message, /Set OWNER_CONSOLE_PYTHON \(or PYTHON\) to a working Python 3 executable/);
      assert.equal(err.attempts.length, 1);
      assert.equal(err.attempts[0].exitCode, 9009);
      assert.match(err.stderr, /Microsoft Store/);
      assert.match(err.output, /\[OWNER_CONSOLE_PYTHON\]/);
      return true;
    },
  );
  assert.equal(probeCalls, 1, 'explicit interpreter failure must not probe fallback candidates');
});

test('resolvePythonInterpreter prefers project venv and supports Windows py -3 launcher args', async (t) => {
  const repo = tempDir(t);
  const venvWindows = touch(path.join(repo, '.venv', 'Scripts', 'python.exe'));
  const venvCalls = [];
  const fromVenv = await resolvePythonInterpreter({
    env: { PATH: '' },
    platform: 'win32',
    repoRoot: repo,
    findUvPython: async () => ({ ok: false, reason: 'should not be needed' }),
    probe: async (command, args) => {
      venvCalls.push({ command, args });
      return probeOk(command);
    },
  });
  assert.equal(fromVenv.command, venvWindows);
  assert.equal(fromVenv.source, 'project venv (.venv)');
  assert.deepEqual(venvCalls, [{ command: venvWindows, args: [] }]);

  const posixRepo = tempDir(t);
  const venvPosix = touch(path.join(posixRepo, '.venv', 'bin', 'python3'));
  fs.chmodSync(venvPosix, 0o755);
  const fromPosixVenv = await resolvePythonInterpreter({
    env: { PATH: '' },
    platform: 'linux',
    repoRoot: posixRepo,
    findUvPython: async () => ({ ok: false, reason: 'should not be needed' }),
    probe: async (command) => probeOk(command),
  });
  assert.equal(fromPosixVenv.command, venvPosix);
  assert.equal(fromPosixVenv.source, 'project venv (.venv)');

  const binDir = path.join(repo, 'bin');
  const pyExe = touch(path.join(binDir, 'py.exe'));
  const launcherCalls = [];
  const fromLauncher = await resolvePythonInterpreter({
    env: { PATH: binDir },
    platform: 'win32',
    repoRoot: path.join(repo, 'empty-repo'),
    probe: async (command, args) => {
      launcherCalls.push({ command, args });
      return probeOk(command);
    },
  });
  assert.equal(fromLauncher.command, pyExe);
  assert.deepEqual(fromLauncher.args, ['-3']);
  assert.equal(fromLauncher.source, 'py -3');
  assert.deepEqual(launcherCalls, [{ command: pyExe, args: ['-3'] }]);
});

test('resolvePythonInterpreter discovers uv python find after skipping PATH shims and Store aliases', async (t) => {
  const root = tempDir(t);
  const shimDir = path.join(root, 'local-bin');
  const storeDir = path.join(root, 'Microsoft', 'WindowsApps');
  const realPy = touch(path.join(root, 'uv-python', 'python.exe'));
  touch(path.join(shimDir, 'python.cmd'));
  touch(path.join(shimDir, 'python3.cmd'));
  touch(path.join(storeDir, 'python.exe'));
  touch(path.join(storeDir, 'python3.exe'));
  const probed = [];
  const interpreter = await resolvePythonInterpreter({
    env: { PATH: [shimDir, storeDir].join(';') },
    platform: 'win32',
    repoRoot: path.join(root, 'repo-no-venv'),
    findUvPython: async (ctx) => {
      assert.equal(ctx.platform, 'win32');
      return { ok: true, path: realPy };
    },
    probe: async (command, args) => {
      probed.push({ command, args });
      assert.equal(command, realPy);
      return probeOk(realPy);
    },
  });
  assert.equal(interpreter.command, realPy);
  assert.deepEqual(interpreter.args, []);
  assert.equal(interpreter.source, 'uv python find');
  assert.equal(interpreter.version, '3.13.17');
  assert.deepEqual(probed, [{ command: realPy, args: [] }]);
  assert.ok(interpreter.skipped.some((entry) => entry.reason === 'batch_shim'));
  assert.ok(interpreter.skipped.some((entry) => entry.reason === 'windows_store_alias'));
});

test('resolvePythonInterpreter reports skipped shims/Store aliases and explicit .cmd failures clearly', async (t) => {
  const root = tempDir(t);
  const shimDir = path.join(root, 'local-bin');
  const storeDir = path.join(root, 'Microsoft', 'WindowsApps');
  touch(path.join(shimDir, 'python.cmd'));
  touch(path.join(storeDir, 'python.exe'));
  touch(path.join(storeDir, 'python3.exe'));
  let probed = 0;

  await assert.rejects(
    () => resolvePythonInterpreter({
      env: { PATH: [shimDir, storeDir].join(';') },
      platform: 'win32',
      repoRoot: path.join(root, 'repo-no-venv'),
      findUvPython: async () => ({ ok: false, reason: 'uv not found on PATH' }),
      probe: async () => {
        probed += 1;
        throw new Error('probe must not run for skipped shims/aliases');
      },
    }),
    (err) => {
      assert.ok(err instanceof ConfigError && err.code === 'python_unavailable');
      assert.match(err.message, /No working Python 3 interpreter was found/);
      assert.match(err.message, /Set OWNER_CONSOLE_PYTHON \(or PYTHON\)/);
      assert.ok(err.attempts.some((attempt) => /Microsoft Store alias/.test(attempt.reason)));
      assert.ok(err.attempts.some((attempt) => /\.cmd\/\.bat shim/.test(attempt.reason)));
      assert.ok(err.attempts.some((attempt) => attempt.source === 'uv python find' && attempt.outcome === 'skipped'));
      return true;
    },
  );
  assert.equal(probed, 0);

  const shimPath = path.join(shimDir, 'python.cmd');
  await assert.rejects(
    () => resolvePythonInterpreter({
      env: { OWNER_CONSOLE_PYTHON: shimPath },
      platform: 'win32',
      repoRoot: path.join(root, 'repo-no-venv'),
      probe: async () => {
        probed += 1;
        throw new Error('probe must not run for .cmd shims');
      },
    }),
    (err) => {
      assert.ok(err instanceof ConfigError && err.code === 'python_unavailable');
      assert.match(err.message, /OWNER_CONSOLE_PYTHON is not a working Python 3 interpreter/);
      assert.match(err.message, /Node cannot spawn it without a shell/);
      return true;
    },
  );
  assert.equal(probed, 0);
});

test('resolvePythonInterpreter finds a working Python on this machine and it spawns successfully', async (t) => {
  let interpreter;
  try {
    interpreter = await resolvePythonInterpreter({
      env: process.env,
      platform: process.platform,
      repoRoot: REPO_ROOT,
    });
  } catch (err) {
    t.skip(`No working Python 3 interpreter on this machine: ${err.message}`);
    return;
  }
  assert.equal(typeof interpreter.command, 'string');
  assert.ok(Array.isArray(interpreter.args));
  assert.ok(interpreter.source);
  const version = await runProcess(interpreter.command, [...interpreter.args, '--version'], {
    env: process.env,
    timeoutMs: 15000,
  });
  assert.equal(version.spawnError, null);
  assert.equal(version.exitCode, 0);
  assert.match(`${version.stdout}\n${version.stderr}`, /Python 3\./);
  const major = await runProcess(interpreter.command, [...interpreter.args, '-c', 'import sys; print(sys.version_info[0])'], {
    env: process.env,
    timeoutMs: 15000,
  });
  assert.equal(major.exitCode, 0);
  assert.equal(major.stdout.trim(), '3');
});

test('classifyPythonLaunchFailure flags Windows Store alias and broken launcher exits but not normal failures', () => {
  const store = classifyPythonLaunchFailure({
    exitCode: 9009,
    stdout: '',
    stderr: 'Python was not found; run without arguments to install from the Microsoft Store, or disable this shortcut from Settings > Manage App Execution Aliases.',
  });
  assert.equal(store?.code, 'python_not_found');
  assert.match(store.reason, /Microsoft Store/);
  assert.match(store.detail, /Python was not found/);

  const storeNoCode = classifyPythonLaunchFailure({
    exitCode: 1,
    stderr: 'Python was not found; run without arguments to install from the Microsoft Store',
  });
  assert.equal(storeNoCode?.code, 'python_not_found');

  const pyLaunch = classifyPythonLaunchFailure({
    exitCode: 101,
    stderr: "Unable to create process using 'C:\\Python315\\python.exe --version': The system cannot find the file specified.",
  });
  assert.equal(pyLaunch?.code, 'python_not_found');
  assert.match(pyLaunch.reason, /launcher/);

  assert.equal(classifyPythonLaunchFailure({ exitCode: 2, stdout: 'ERROR: bad note', stderr: 'ERROR: reviewer note contains a link' }), null);
  assert.equal(classifyPythonLaunchFailure({ exitCode: 0, stdout: 'ok', stderr: '' }), null);
  assert.equal(classifyPythonLaunchFailure({ exitCode: -1, stdout: '', stderr: '' }), null);
});

// ---------------------------------------------------------------------------
// Validators
// ---------------------------------------------------------------------------

test('validateId whitelist rejects dashes at start, whitespace, path chars and shell metacharacters', () => {
  for (const good of ['sub_abc123', 'A1-b_2', 'a', 'a'.repeat(120)]) {
    assert.equal(validateId(good), good);
    assert.equal(isValidId(good), true);
  }
  const badIds = [
    '', ' sub_abc', 'sub_abc ', '-sub', '_sub', '--help', 'sub/abc', '../x', 'sub\\abc',
    'sub.abc', 'sub abc', 'sub;rm -rf /', 'sub`id`', 'sub$(whoami)', 'sub|x', 'sub&x',
    'sub\nx', 'sub\rx', 'sub\0x', '<script>', 'a'.repeat(121), 'sub:abc', 'sub#x',
  ];
  for (const bad of badIds) {
    assert.throws(() => validateId(bad), ValidationError, JSON.stringify(bad));
    assert.equal(isValidId(bad), false, JSON.stringify(bad));
  }
  for (const bad of [null, undefined, 42, {}, ['sub_abc']]) {
    assert.throws(() => validateId(bad), ValidationError);
    assert.equal(isValidId(bad), false);
  }
});

test('validateSlug enforces lowercase kebab-case and max 80 characters', () => {
  for (const good of ['my-build', 'a', 'a1-b2-c3', 'x'.repeat(80)]) {
    assert.equal(validateSlug(good), good);
    assert.equal(isValidSlug(good), true);
  }
  const badSlugs = [
    '', 'My-build', '-abc', 'abc-', 'a--b', 'a b', 'a_b', 'a/b', 'a.b', '--force',
    'abc\n', 'abc\r', 'abc\t', 'x'.repeat(81), 'sub_abc', 'a;b', 'café',
  ];
  for (const bad of badSlugs) {
    assert.throws(() => validateSlug(bad), ValidationError, JSON.stringify(bad));
    assert.equal(isValidSlug(bad), false, JSON.stringify(bad));
  }
});

test('validateNote: required/optional, trimming, length and control-character rules', () => {
  assert.equal(validateNote('  hello  '), 'hello');
  assert.equal(validateNote(''), undefined);
  assert.equal(validateNote('   '), undefined);
  assert.equal(validateNote(null), undefined);
  assert.equal(validateNote(undefined), undefined);
  assert.throws(() => validateNote('', { required: true }), ValidationError);
  assert.throws(() => validateNote('   ', { required: true }), ValidationError);
  assert.throws(() => validateNote(undefined, { required: true }), ValidationError);
  assert.equal(validateNote('line one\nline two\tindented'), 'line one\nline two\tindented');
  assert.equal(validateNote('x'.repeat(1000)), 'x'.repeat(1000));
  assert.throws(() => validateNote('x'.repeat(1001)), ValidationError);
  for (const bad of ['bad\rreturn', 'null\0byte', 'esc\x1b[31m', 'bell\x07']) {
    assert.throws(() => validateNote(bad), ValidationError, JSON.stringify(bad));
  }
  assert.throws(() => validateNote(123), ValidationError);
  // Notes are plain text data: shell-looking content is allowed as one argv element later.
  const shellish = 'ok; rm -rf / && echo $(whoami) `id` "quotes" \'single\' --force';
  assert.equal(validateNote(shellish), shellish);
});

test('validateReviewer allows display names and rejects markup/emails/controls', () => {
  assert.equal(validateReviewer('IrulanSB'), 'IrulanSB');
  assert.equal(validateReviewer('  Sir Test  '), 'Sir Test');
  assert.equal(validateReviewer('Renée O._-1'), 'Renée O._-1');
  assert.equal(validateReviewer('x'.repeat(60)), 'x'.repeat(60));
  for (const bad of ['', '   ', '-dash', '<b>x</b>', 'a@b.com', 'a;b', 'a\nb', 'a\tb', 'x'.repeat(61), 'a/b', 'a\\b', 'a"b']) {
    assert.throws(() => validateReviewer(bad), ValidationError, JSON.stringify(bad));
  }
  assert.throws(() => validateReviewer(42), ValidationError);
});

test('validateActionInput normalizes approve input and rejects unknown fields', () => {
  assert.deepEqual(
    validateActionInput('approve', { id: 'sub_abc123', note: '  tested  ', slug: 'my-build', reviewer: ' IrulanSB ' }),
    { id: 'sub_abc123', note: 'tested', slug: 'my-build', reviewer: 'IrulanSB' },
  );
  assert.deepEqual(validateActionInput('approve', { id: 'sub_abc', note: '', slug: '', reviewer: '' }), { id: 'sub_abc' });
  assert.deepEqual(validateActionInput('approve', { id: 'sub_abc' }), { id: 'sub_abc' });

  assert.throws(
    () => validateActionInput('approve', { id: 'sub_abc', force: true }),
    (err) => err instanceof ValidationError && err.fields.force === 'Unknown field.',
  );
  assert.throws(
    () => validateActionInput('approve', { id: '-bad' }),
    (err) => err instanceof ValidationError && 'id' in err.fields,
  );
  assert.throws(
    () => validateActionInput('approve', { id: 'sub_abc', slug: '--force' }),
    (err) => err instanceof ValidationError && 'slug' in err.fields,
  );
  assert.throws(
    () => validateActionInput('approve', { id: 'sub_abc', note: 42 }),
    (err) => err instanceof ValidationError && 'note' in err.fields,
  );
  assert.throws(
    () => validateActionInput('approve', {}),
    (err) => err instanceof ValidationError && 'id' in err.fields,
  );
});

test('validateActionInput enforces notes for needs-changes/reject and required target for merge/delete', () => {
  assert.deepEqual(validateActionInput('needs-changes', { id: 'sub_abc', note: ' add tier ' }), { id: 'sub_abc', note: 'add tier' });
  assert.deepEqual(validateActionInput('reject', { id: 'sub_abc', note: 'not legal' }), { id: 'sub_abc', note: 'not legal' });
  assert.throws(
    () => validateActionInput('needs-changes', { id: 'sub_abc' }),
    (err) => err instanceof ValidationError && 'note' in err.fields,
  );
  assert.throws(
    () => validateActionInput('needs-changes', { id: 'sub_abc', note: '   ' }),
    (err) => err instanceof ValidationError && 'note' in err.fields,
  );
  assert.throws(
    () => validateActionInput('reject', { id: 'sub_abc', note: '' }),
    (err) => err instanceof ValidationError && 'note' in err.fields,
  );
  assert.deepEqual(validateActionInput('delete', { id: 'sub_abc' }), { id: 'sub_abc' });
  assert.throws(
    () => validateActionInput('delete', { id: 'sub_abc', note: 'nope' }),
    (err) => err instanceof ValidationError && 'note' in err.fields,
  );
  assert.deepEqual(validateActionInput('merge', { id: 'sub_dup', target: 'sub_keep' }), { id: 'sub_dup', target: 'sub_keep' });
  assert.throws(
    () => validateActionInput('merge', { id: 'sub_dup', target: 'sub_dup' }),
    (err) => err instanceof ValidationError && 'target' in err.fields,
  );
  assert.throws(
    () => validateActionInput('merge', { id: 'sub_dup', target: '--force' }),
    (err) => err instanceof ValidationError && 'target' in err.fields,
  );
  assert.throws(
    () => validateActionInput('merge', { id: 'sub_dup' }),
    (err) => err instanceof ValidationError && 'target' in err.fields,
  );
  assert.deepEqual(validateActionInput('rebuild-cache', {}), {});
  assert.throws(
    () => validateActionInput('rebuild-cache', { id: 'sub_abc' }),
    (err) => err instanceof ValidationError && 'id' in err.fields,
  );
  for (const body of [null, [], 'text', 5]) {
    assert.throws(() => validateActionInput('approve', body), ValidationError);
  }
  assert.throws(() => validateActionInput('explode', { id: 'sub_abc' }), ValidationError);
});

// ---------------------------------------------------------------------------
// Pipeline argv builder
// ---------------------------------------------------------------------------

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SCRIPT = path.join(REPO_ROOT, 'pipeline', 'submission_queue.py');

function ctx(overrides = {}) {
  return {
    pythonCommand: 'python',
    repoRoot: REPO_ROOT,
    apiUrl: 'https://iru-api.iru-api.workers.dev',
    token: SECRET,
    baseEnv: { PATH: 'C:\\Windows', EXISTING: '1' },
    ...overrides,
  };
}

test('buildPipelineInvocation approve builds a shell-free argv array and keeps notes as one element', () => {
  const note = 'Tested; rm -rf / && echo $(whoami) `id` "dq" \'sq\' --force\nsecond line';
  const inv = buildPipelineInvocation('approve', {
    id: 'sub_abc123',
    note: `  ${note}  `,
    slug: 'my-build',
    reviewer: 'IrulanSB',
  }, ctx());

  assert.equal(inv.command, 'python');
  assert.deepEqual(inv.args, [
    SCRIPT, 'approve', 'sub_abc123',
    '--note', note,
    '--slug', 'my-build',
    '--reviewer', 'IrulanSB',
  ]);
  assert.equal(inv.options.shell, false);
  assert.equal(inv.options.cwd, REPO_ROOT);
  assert.equal(inv.options.env.ADMIN_TOKEN, SECRET);
  assert.equal(inv.options.env.IRU_API_URL, 'https://iru-api.iru-api.workers.dev');
  assert.equal(inv.options.env.PYTHONIOENCODING, 'utf-8');
  assert.equal(inv.options.env.PYTHONUNBUFFERED, '1');
  assert.equal(inv.options.env.EXISTING, '1');
  // Token is passed via env only, never argv.
  assert.ok(inv.args.every((arg) => !arg.includes(SECRET)));
  assert.equal(inv.options.env.PATH, 'C:\\Windows');
});

test('buildPipelineInvocation omits optional approve flags and does not mutate baseEnv', () => {
  const baseEnv = { PATH: '/usr/bin' };
  const inv = buildPipelineInvocation('approve', { id: 'sub_plain' }, ctx({ baseEnv }));
  assert.deepEqual(inv.args, [SCRIPT, 'approve', 'sub_plain']);
  assert.equal('ADMIN_TOKEN' in baseEnv, false);
  assert.equal('IRU_API_URL' in baseEnv, false);
  assert.equal(inv.options.env.ADMIN_TOKEN, SECRET);
});

test('buildPipelineInvocation maps needs-changes, reject, delete and merge to the pipeline subcommands', () => {
  const changesNote = 'Add the artifact tier;\n$(touch /tmp/x)';
  assert.deepEqual(
    buildPipelineInvocation('needs-changes', { id: 'sub_a', note: changesNote }, ctx()).args,
    [SCRIPT, 'needs-changes', 'sub_a', '--note', changesNote],
  );
  assert.deepEqual(
    buildPipelineInvocation('reject', { id: 'sub_a', note: 'Not a legal build' }, ctx()).args,
    [SCRIPT, 'reject', 'sub_a', '--note', 'Not a legal build'],
  );
  assert.deepEqual(
    buildPipelineInvocation('delete', { id: 'sub_a' }, ctx()).args,
    [SCRIPT, 'delete', 'sub_a'],
  );
  assert.deepEqual(
    buildPipelineInvocation('merge', { id: 'sub_dup', target: 'sub_keep' }, ctx()).args,
    [SCRIPT, 'merge', 'sub_dup', '--target', 'sub_keep'],
  );
});

test('buildPipelineInvocation re-validates input and rejects flag injection / missing config', () => {
  assert.throws(
    () => buildPipelineInvocation('delete', { id: '--force' }, ctx()),
    (err) => err instanceof ValidationError && 'id' in err.fields,
  );
  assert.throws(
    () => buildPipelineInvocation('merge', { id: 'sub_a', target: 'sub_a' }, ctx()),
    (err) => err instanceof ValidationError && 'target' in err.fields,
  );
  assert.throws(
    () => buildPipelineInvocation('approve', { id: 'sub_a', force: true }, ctx()),
    (err) => err instanceof ValidationError && 'force' in err.fields,
  );
  assert.throws(
    () => buildPipelineInvocation('approve', { id: 'sub_a' }, ctx({ token: '' })),
    (err) => err instanceof ConfigError && err.code === 'admin_token_missing',
  );
  assert.throws(() => buildPipelineInvocation('rebuild-cache', {}, ctx()), ValidationError);
  assert.throws(() => buildPipelineInvocation('explode', { id: 'sub_a' }, ctx()), ValidationError);
});

test('buildPipelineInvocation prepends launcher args and rejects invalid pythonArgs', () => {
  const inv = buildPipelineInvocation(
    'reject',
    { id: 'sub_a', note: 'Loser do better.' },
    ctx({ pythonCommand: 'C:\\Windows\\py.exe', pythonArgs: ['-3', '-X', 'utf8'] }),
  );
  assert.equal(inv.command, 'C:\\Windows\\py.exe');
  assert.deepEqual(inv.args, ['-3', '-X', 'utf8', SCRIPT, 'reject', 'sub_a', '--note', 'Loser do better.']);
  assert.equal(inv.options.shell, false);
  assert.throws(
    () => buildPipelineInvocation('delete', { id: 'sub_a' }, ctx({ pythonArgs: '-3' })),
    (err) => err instanceof ConfigError && err.code === 'invalid_python_command',
  );
  assert.throws(
    () => buildPipelineInvocation('delete', { id: 'sub_a' }, ctx({ pythonArgs: [42] })),
    (err) => err instanceof ConfigError && err.code === 'invalid_python_command',
  );
  assert.throws(
    () => buildPipelineInvocation('delete', { id: 'sub_a' }, ctx({ pythonArgs: ['-3\0'] })),
    (err) => err instanceof ConfigError && err.code === 'invalid_python_command',
  );
});

// ---------------------------------------------------------------------------
// Admin API client
// ---------------------------------------------------------------------------

function jsonResponse(status, body) {
  return {
    ok: status >= 200 && status < 300,
    status,
    async text() {
      return typeof body === 'string' ? body : JSON.stringify(body);
    },
  };
}

test('createAdminClient sends Bearer auth to admin endpoints, encodes ids, and skips auth on /health', async () => {
  const calls = [];
  const client = createAdminClient({
    apiUrl: 'https://api.example',
    token: SECRET,
    fetchImpl: async (url, init) => {
      calls.push({ url, init });
      if (url.endsWith('/health')) return jsonResponse(200, { ok: true, version: '4.0.0' });
      if (url.includes('/v1/admin/submissions/')) {
        return jsonResponse(200, { ok: true, submission: { id: 'sub_abc', build: {} } });
      }
      if (url.endsWith('/v1/admin/rebuild-cache')) return jsonResponse(200, { ok: true, rebuilt: ['pending', 'approved'] });
      if (url.includes('/v1/admin/queue')) return jsonResponse(200, { ok: true, submissions: [], counts: {} });
      return jsonResponse(200, { ok: true, counts: {} });
    },
  });

  await client.health();
  await client.stats();
  await client.queue({ status: 'held', limit: 10, offset: 5 });
  await client.submission('sub_abc/../x');
  await client.rebuildCache();

  assert.equal(calls.length, 5);
  assert.equal(calls[0].url, 'https://api.example/health');
  assert.equal(calls[0].init.headers.Authorization, undefined);

  assert.equal(calls[1].url, 'https://api.example/v1/admin/stats');
  assert.equal(calls[1].init.method, 'GET');
  assert.equal(calls[1].init.headers.Authorization, `Bearer ${SECRET}`);
  assert.equal(calls[1].init.headers.Accept, 'application/json');
  assert.equal(calls[1].init.body, undefined);

  assert.equal(calls[2].url, 'https://api.example/v1/admin/queue?status=held&limit=10&offset=5');
  assert.equal(calls[2].init.headers.Authorization, `Bearer ${SECRET}`);

  assert.equal(calls[3].url, 'https://api.example/v1/admin/submissions/sub_abc%2F..%2Fx');
  assert.equal(calls[3].init.headers.Authorization, `Bearer ${SECRET}`);

  assert.equal(calls[4].url, 'https://api.example/v1/admin/rebuild-cache');
  assert.equal(calls[4].init.method, 'POST');
  assert.equal(calls[4].init.headers.Authorization, `Bearer ${SECRET}`);
});

test('createAdminClient maps upstream HTTP errors without leaking the token', async () => {
  const mk = (status, body) => createAdminClient({
    apiUrl: 'https://api.example',
    token: SECRET,
    fetchImpl: async () => jsonResponse(status, body),
  });

  await assert.rejects(
    () => mk(401, { ok: false, error: 'unauthorized', message: 'Admin authorization is required.' }).stats(),
    (err) => {
      assert.ok(err instanceof AdminApiError);
      assert.equal(err.status, 401);
      assert.equal(err.code, 'unauthorized');
      assert.equal(err.transport, false);
      assert.ok(!err.message.includes(SECRET));
      return true;
    },
  );
  await assert.rejects(
    () => mk(404, { ok: false, error: 'submission_not_found', message: 'Submission not found.' }).submission('sub_missing'),
    (err) => err instanceof AdminApiError && err.status === 404 && err.code === 'submission_not_found' && err.message === 'Submission not found.',
  );
  await assert.rejects(
    () => mk(503, { ok: false, error: 'admin_unavailable', message: 'Admin API is not configured.' }).stats(),
    (err) => err instanceof AdminApiError && err.status === 503 && err.code === 'admin_unavailable',
  );
  await assert.rejects(
    () => mk(500, { ok: false, error: 'internal_error', message: 'boom' }).stats(),
    (err) => err instanceof AdminApiError && err.status === 502 && err.code === 'internal_error',
  );
  await assert.rejects(
    () => mk(400, { ok: false, error: 'invalid_patch', message: 'Bad', fieldErrors: { status: 'Must be one of' } }).stats(),
    (err) => err instanceof AdminApiError && err.status === 400 && err.fields.status === 'Must be one of',
  );
  await assert.rejects(
    () => mk(200, '<html>not json</html>').stats(),
    (err) => err instanceof AdminApiError && err.status === 502 && err.code === 'invalid_upstream_response',
  );
  await assert.rejects(
    () => mk(200, { ok: false, error: 'weird', message: 'nope' }).stats(),
    (err) => err instanceof AdminApiError && err.status === 502 && err.code === 'weird',
  );
  const missingSubmission = mk(200, { ok: true });
  await assert.rejects(
    () => missingSubmission.submission('sub_x'),
    (err) => err instanceof AdminApiError && err.status === 502 && err.code === 'invalid_upstream_response',
  );
});

test('createAdminClient maps transport failures and timeouts', async () => {
  const offline = createAdminClient({
    apiUrl: 'https://api.example',
    token: SECRET,
    fetchImpl: async () => { throw new TypeError(`fetch failed for ${SECRET}`); },
  });
  await assert.rejects(
    () => offline.stats(),
    (err) => {
      assert.ok(err instanceof AdminApiError);
      assert.equal(err.status, 502);
      assert.equal(err.code, 'upstream_unreachable');
      assert.equal(err.transport, true);
      assert.ok(!err.message.includes(SECRET));
      return true;
    },
  );

  const slow = createAdminClient({
    apiUrl: 'https://api.example',
    token: SECRET,
    timeoutMs: 20,
    fetchImpl: (url, init) => new Promise((resolve, reject) => {
      init.signal.addEventListener('abort', () => {
        const err = new Error('aborted');
        err.name = 'AbortError';
        reject(err);
      });
    }),
  });
  await assert.rejects(
    () => slow.stats(),
    (err) => err instanceof AdminApiError && err.status === 504 && err.code === 'upstream_timeout' && err.transport === true,
  );
});

test('createAdminClient redacts the token before truncating upstream error messages', async () => {
  const echo = createAdminClient({
    apiUrl: 'https://api.example',
    token: SECRET,
    fetchImpl: async () => jsonResponse(400, {
      ok: false,
      error: 'bad_request',
      message: `${'x'.repeat(250)}${SECRET}`,
      fieldErrors: { note: `y${SECRET}` },
    }),
  });
  await assert.rejects(
    () => echo.stats(),
    (err) => {
      assert.ok(err instanceof AdminApiError);
      assert.equal(err.status, 400);
      assert.ok(!err.message.includes(SECRET.slice(0, 16)), 'partial token must not leak via truncation');
      assert.match(err.message, /\[redacted\]/);
      assert.equal(err.fields.note, 'y[redacted]');
      return true;
    },
  );
});

test('createAdminClient requires a token for admin requests but not for /health', async () => {
  const client = createAdminClient({
    apiUrl: 'https://api.example',
    token: '',
    fetchImpl: async () => jsonResponse(200, { ok: true, version: '4.0.0' }),
  });
  const health = await client.health();
  assert.equal(health.ok, true);
  await assert.rejects(() => client.stats(), (err) => err instanceof ConfigError && err.code === 'admin_token_missing');
});

// ---------------------------------------------------------------------------
// Local lookups + enrichment
// ---------------------------------------------------------------------------

test('loadAtlasLookups + enrichSubmission resolve creature/fusion/spell/spec names and local sprites', (t) => {
  const repo = tempDir(t);
  const dataDir = path.join(repo, 'public', 'data');
  const spritesDir = path.join(repo, 'public', 'sprites');
  fs.mkdirSync(dataDir, { recursive: true });
  fs.mkdirSync(spritesDir, { recursive: true });
  fs.writeFileSync(path.join(spritesDir, 'spr_crits_battle_123.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  fs.writeFileSync(path.join(dataDir, 'creatures.json'), JSON.stringify([
    { id: 'creature:alpha', name: 'Alpha Beast', klass: 'Chaos', sprite: 'sprites/spr_crits_battle_123.png' },
    { id: 'creature:beta', name: 'Beta Beast', klass: 'Life', sprite: 'sprites/spr_crits_battle_999.png' },
    { id: 'creature:evil', name: 'Evil', klass: 'Death', sprite: '../../package.json' },
  ]));
  fs.writeFileSync(path.join(dataDir, 'specs.json'), JSON.stringify([{ id: 'spec:animator', name: 'Animator' }]));
  fs.writeFileSync(path.join(dataDir, 'spells.json'), JSON.stringify([{ id: 'spell:zap', name: 'Zap' }]));

  const lookups = loadAtlasLookups(repo);
  const enriched = enrichSubmission({
    build: {
      specializationId: 'spec:animator',
      party: [
        {
          creatureId: 'creature:alpha',
          fusionId: 'creature:beta',
          artifactTraitId: 'trait:overpowered',
          gems: [{ spellId: 'spell:zap', tier: 15 }, { spellId: 'spell:missing', tier: 3 }],
          notes: 'slot note',
        },
        { creatureId: 'creature:beta' },
        { creatureId: 'creature:evil' },
        { creatureId: 'creature:unknown' },
        {},
        { creatureId: 'creature:alpha' },
        { creatureId: 'creature:alpha' },
      ],
    },
  }, lookups);

  assert.deepEqual(enriched.specialization, { id: 'spec:animator', name: 'Animator' });
  assert.equal(enriched.party.length, 6);
  assert.equal(enriched.party[0].name, 'Alpha Beast');
  assert.equal(enriched.party[0].klass, 'Chaos');
  assert.equal(enriched.party[0].spriteUrl, '/sprites/spr_crits_battle_123.png');
  assert.equal(enriched.party[0].fusionName, 'Beta Beast');
  assert.equal(enriched.party[0].artifactTraitId, 'trait:overpowered');
  assert.deepEqual(enriched.party[0].gems, [
    { spellId: 'spell:zap', name: 'Zap', tier: 15 },
    { spellId: 'spell:missing', name: 'spell:missing', tier: 3 },
  ]);
  assert.equal(enriched.party[1].name, 'Beta Beast');
  assert.equal(enriched.party[1].spriteUrl, null);
  assert.equal(enriched.party[1].fusionName, null);
  assert.equal(enriched.party[2].spriteUrl, null);
  assert.equal(enriched.party[3].name, 'creature:unknown');
  assert.equal(enriched.party[4].name, 'Empty slot');
  assert.equal(enriched.party[5].slot, 6);

  const empty = enrichSubmission({}, lookups);
  assert.deepEqual(empty, { specialization: null, party: [] });
  const missingData = loadAtlasLookups(path.join(repo, 'nope'));
  assert.equal(missingData.creatures.size, 0);
});

// ---------------------------------------------------------------------------
// Redaction / sanitization / tails / process runner
// ---------------------------------------------------------------------------

test('redactSecrets removes raw and URL-encoded secrets; sanitizeUpstreamText strips controls and truncates', () => {
  const encoded = encodeURIComponent(SECRET);
  const text = `before ${SECRET} middle ${encoded} after`;
  const redacted = redactSecrets(text, [SECRET]);
  assert.equal(redacted, 'before [redacted] middle [redacted] after');
  assert.ok(!redacted.includes(SECRET));
  assert.equal(redactSecrets('plain', [undefined, '']), 'plain');

  const dirty = `bad\u0000\u001b[31m  ${'y'.repeat(500)}`;
  const clean = sanitizeUpstreamText(dirty, 40);
  assert.equal(clean.length, 40);
  assert.ok(!/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(clean));
  assert.ok(clean.endsWith('…'));
});

test('TailBuffer keeps only the newest characters and flags truncation', () => {
  const tail = new TailBuffer(5);
  tail.push('abc').push('defg').push('h');
  assert.equal(tail.toString(), 'defgh');
  assert.equal(tail.truncated, true);
  const short = new TailBuffer(10).push('ok');
  assert.equal(short.toString(), 'ok');
  assert.equal(short.truncated, false);
});

test('runProcess captures stdout/stderr, exit codes, bounded tails, spawn errors and timeouts', async () => {
  const ok = await runProcess(process.execPath, ['-e', 'process.stdout.write("out-line\\n"); process.stderr.write("err-line\\n");'], {});
  assert.equal(ok.exitCode, 0);
  assert.match(ok.stdout, /out-line/);
  assert.match(ok.stderr, /err-line/);
  assert.match(ok.output, /out-line/);
  assert.match(ok.output, /err-line/);
  assert.equal(ok.spawnError, null);
  assert.equal(ok.timedOut, false);

  const failed = await runProcess(process.execPath, ['-e', 'process.stderr.write("bad\\n"); process.exit(7);'], {});
  assert.equal(failed.exitCode, 7);
  assert.match(failed.stderr, /bad/);

  const big = await runProcess(process.execPath, ['-e', `process.stdout.write("A".repeat(15000) + "END");`], {});
  assert.equal(big.exitCode, 0);
  assert.equal(big.stdout.length, PROCESS_STDOUT_TAIL_LIMIT);
  assert.ok(big.stdout.endsWith('END'));
  assert.equal(big.stdoutTruncated, true);
  assert.equal(big.output.length, PROCESS_OUTPUT_TAIL_LIMIT);
  assert.ok(big.output.endsWith('END'));
  assert.equal(big.outputTruncated, true);

  const missing = await runProcess('definitely-not-a-real-binary-owner-console-test', [], {});
  assert.equal(missing.exitCode, -1);
  assert.ok(missing.spawnError);

  const started = Date.now();
  const timed = await runProcess(process.execPath, ['-e', 'setTimeout(() => {}, 10000);'], { timeoutMs: 120 });
  assert.equal(timed.timedOut, true);
  assert.equal(timed.exitCode, -1);
  assert.ok(Date.now() - started < 5000);
});

test('default fetch timeout constant is 30 seconds', () => {
  assert.equal(DEFAULT_FETCH_TIMEOUT_MS, 30000);
});

#!/usr/bin/env node
// Cross-platform Python pipeline test runner.
// Default: fast suite (slow subprocess-heavy tests skip unless SIRALUM_SLOW=1).
// --slow: sets SIRALUM_SLOW=1 and runs the full release-gate suite.
import { spawnSync } from 'node:child_process';

const slow = process.argv.includes('--slow');
const env = { ...process.env };
if (slow) env.SIRALUM_SLOW = '1';
else delete env.SIRALUM_SLOW;

const python = process.env.PYTHON || 'python';
const args = ['-m', 'unittest', 'discover', '-s', 'pipeline', '-p', 'test_*.py'];
// Windows shims can be .cmd wrappers (e.g. a pyenv/py launcher), which need a shell.
const result = spawnSync(python, args, { stdio: 'inherit', env, shell: process.platform === 'win32' });
if (result.error) {
  console.error(`py-tests: failed to launch ${python}: ${result.error.message}`);
  process.exit(1);
}
process.exit(result.status ?? 1);

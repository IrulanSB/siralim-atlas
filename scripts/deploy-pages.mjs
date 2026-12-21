#!/usr/bin/env node
/**
 * Deploy the static site to the `gh-pages` branch (no GitHub Actions / CI).
 *
 * Usage:
 *   npm run deploy                 # build + push dist/ to gh-pages
 *   npm run deploy -- --skip-build # push the existing dist/ folder
 *   npm run deploy -- --dry-run    # build/prepare, print what would be pushed
 *
 * GitHub Pages must be configured to serve from the `gh-pages` branch (root),
 * either once in repository Settings -> Pages or with:
 *   gh api -X PUT repos/<owner>/<repo>/pages \
 *     -f build_type=legacy -f "source[branch]=gh-pages" -f "source[path]=/"
 *
 * The script publishes a fresh single-commit `gh-pages` branch from dist/ so
 * the main branch history stays clean and separate.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = new Set(process.argv.slice(2));
const skipBuild = args.has('--skip-build');
const dryRun = args.has('--dry-run');

function run(cmd, cmdArgs, opts = {}) {
  return (execFileSync(cmd, cmdArgs, { cwd: root, encoding: 'utf8', stdio: opts.stdio ?? 'pipe', ...opts }) ?? '').trim();
}

function runIn(cwd, cmd, cmdArgs, opts = {}) {
  return (execFileSync(cmd, cmdArgs, { cwd, encoding: 'utf8', stdio: opts.stdio ?? 'pipe', ...opts }) ?? '').trim();
}

if (!skipBuild) {
  console.log('Building production bundle...');
  const result = spawnSync('npm', ['run', 'build'], { cwd: root, stdio: 'inherit', shell: process.platform === 'win32' });
  if (result.status !== 0) process.exit(result.status ?? 1);
}

const distDir = path.join(root, 'dist');
if (!fs.existsSync(path.join(distDir, 'index.html'))) {
  console.error('dist/index.html not found. Run the build first (or omit --skip-build).');
  process.exit(1);
}
if (!fs.existsSync(path.join(distDir, '.nojekyll'))) {
  fs.writeFileSync(path.join(distDir, '.nojekyll'), '');
}

const remote = run('git', ['remote', 'get-url', 'origin']);
const gitUserName = (() => { try { return run('git', ['config', 'user.name']) || 'Siralim Atlas Deploy'; } catch { return 'Siralim Atlas Deploy'; } })();
const gitUserEmail = (() => { try { return run('git', ['config', 'user.email']) || 'deploy@localhost'; } catch { return 'deploy@localhost'; } })();

function toPosix(p) { return p.replace(/\\/g, '/'); }

function copyDir(src, dest) {
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const from = path.join(src, entry.name);
    const to = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      fs.mkdirSync(to, { recursive: true });
      copyDir(from, to);
    } else if (entry.isFile()) {
      fs.copyFileSync(from, to);
    }
  }
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'siralim-atlas-pages-'));
try {
  copyDir(distDir, tmp);
  runIn(tmp, 'git', ['init', '-q']);
  runIn(tmp, 'git', ['checkout', '-q', '-b', 'gh-pages']);
  runIn(tmp, 'git', ['config', 'user.name', gitUserName]);
  runIn(tmp, 'git', ['config', 'user.email', gitUserEmail]);
  runIn(tmp, 'git', ['add', '-A']);
  runIn(tmp, 'git', ['commit', '-q', '-m', `Deploy Siralim Atlas site (${new Date().toISOString()})`]);
  const files = runIn(tmp, 'git', ['ls-files']).split(/\r?\n/).filter(Boolean);
  console.log(`Prepared gh-pages commit with ${files.length} files (${(fs.statSync(path.join(tmp, 'index.html')).size / 1024).toFixed(1)} KB index).`);
  if (dryRun) {
    console.log(`Dry run: would force-push gh-pages to ${remote}`);
  } else {
    runIn(tmp, 'git', ['remote', 'add', 'origin', remote]);
    console.log(`Pushing gh-pages to ${remote} ...`);
    runIn(tmp, 'git', ['push', '--force', 'origin', 'gh-pages'], { stdio: 'inherit' });
    console.log('Deployed. If this is the first branch deploy, set GitHub Pages source to gh-pages (see script header).');
  }
} finally {
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* ignore */ }
}

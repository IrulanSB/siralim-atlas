#!/usr/bin/env node
// Zero-dependency release version check.
// Asserts package.json, package-lock.json (top-level + packages[""]),
// APP_VERSION in src/lib/backup.ts and public/data/meta.json all agree.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function readJson(rel) {
  const file = path.join(root, rel);
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (err) {
    throw new Error(`${rel}: cannot read/parse JSON (${err.message})`);
  }
}

function readAppVersion() {
  const rel = 'src/lib/backup.ts';
  const file = path.join(root, rel);
  let source;
  try {
    source = fs.readFileSync(file, 'utf8');
  } catch (err) {
    throw new Error(`${rel}: cannot read file (${err.message})`);
  }
  const match = /export\s+const\s+APP_VERSION\s*=\s*['"]([^'"]+)['"]/.exec(source);
  if (!match) throw new Error(`${rel}: export const APP_VERSION = '...' not found`);
  return match[1];
}

let sources;
try {
  const pkg = readJson('package.json');
  const lock = readJson('package-lock.json');
  const meta = readJson('public/data/meta.json');
  sources = [
    ['package.json version', pkg.version],
    ['package-lock.json version (top-level)', lock.version],
    ['package-lock.json packages[""].version', lock.packages?.['']?.version],
    ['src/lib/backup.ts APP_VERSION', readAppVersion()],
    ['public/data/meta.json version', meta.version],
  ];
} catch (err) {
  console.error(`check-version: ${err.message}`);
  process.exit(1);
}

const missing = sources.filter(([, value]) => typeof value !== 'string' || !value.trim());
if (missing.length) {
  console.error('check-version: missing or invalid version values:');
  for (const [label] of missing) console.error(`  - ${label}`);
  process.exit(1);
}

const expected = sources[0][1];
const mismatched = sources.filter(([, value]) => value !== expected);
if (mismatched.length) {
  console.error(`check-version: version mismatch (package.json is ${expected}):`);
  for (const [label, value] of sources) {
    console.error(`  ${label}: ${value}${value === expected ? '' : '  <-- mismatch'}`);
  }
  process.exit(1);
}

console.log(`check-version: OK (${expected} in ${sources.length} places)`);
for (const [label, value] of sources) console.log(`  ${label}: ${value}`);

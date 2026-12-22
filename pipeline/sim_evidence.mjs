#!/usr/bin/env node
/**
 * Compute deterministic Simulated evidence for a Shared build.
 *
 * Usage:
 *   node pipeline/sim_evidence.mjs --build path/to/build.json
 *   node pipeline/sim_evidence.mjs --build - --data-dir public/data --generated-at 2026-12-22T00:00:00Z
 *
 * Output (stdout): one JSON object (the `evidence` field stored on approved/shard records):
 *   {
 *     "kind": "simulated", "generatedAt": ISO, "dataVersion": snapshot,
 *     "coverage": { exact, approx, unmodeled, exactPct, approxPct, modeledPct, unmodeledPct },
 *     "dummy": { expectedDamage, ttkTurns, speed, consistencyPct },
 *     "enemy": { survivabilityPct, control, reliabilityPct, ttkTurns, enemyHpRemainingPct? },
 *     "score": 0..100, "assumptionsCount": N
 *   }
 *
 * The TS entry (pipeline/sim_evidence_entry.ts) is bundled in memory with esbuild from
 * node_modules and imported; it imports the same simulator/benchmark code as the web app.
 * Works offline against public/data; exits non-zero with a clear error if bundling or the
 * simulation fails.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');

function parseArgs(argv) {
  const out = {
    build: null,
    dataDir: path.join(ROOT, 'public', 'data'),
    generatedAt: null,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      out.help = true;
    } else if (arg === '--build') {
      out.build = argv[++i] ?? null;
    } else if (arg.startsWith('--build=')) {
      out.build = arg.slice('--build='.length);
    } else if (arg === '--data-dir') {
      out.dataDir = argv[++i] ?? null;
    } else if (arg.startsWith('--data-dir=')) {
      out.dataDir = arg.slice('--data-dir='.length);
    } else if (arg === '--generated-at') {
      out.generatedAt = argv[++i] ?? null;
    } else if (arg.startsWith('--generated-at=')) {
      out.generatedAt = arg.slice('--generated-at='.length);
    } else if (arg === '--pretty') {
      out.pretty = true;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return out;
}

const SHARDS = [
  'meta', 'creatures', 'traits', 'materials', 'spells', 'specs', 'perks', 'relics',
  'cards', 'artifactMods', 'gemProps', 'reference', 'rules', 'sharedBuilds', 'scenarios',
];

function loadShards(dataDir) {
  const data = {};
  for (const name of SHARDS) {
    const file = path.join(dataDir, `${name}.json`);
    let raw;
    try {
      raw = fs.readFileSync(file, 'utf8');
    } catch (err) {
      throw new Error(`Could not read ${name}.json from ${dataDir}: ${err.message}`);
    }
    try {
      data[name] = JSON.parse(raw);
    } catch (err) {
      throw new Error(`Could not parse ${name}.json: ${err.message}`);
    }
  }
  return data;
}

function readBuild(fileOrDash) {
  if (!fileOrDash) throw new Error('Missing --build <path|->');
  let raw;
  try {
    raw = fileOrDash === '-' ? fs.readFileSync(0, 'utf8') : fs.readFileSync(fileOrDash, 'utf8');
  } catch (err) {
    throw new Error(`Could not read build JSON (${fileOrDash}): ${err.message}`);
  }
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    throw new Error(`Build JSON is not valid JSON: ${err.message}`);
  }
  // Accept a raw Build, a saved-build wrapper, or a full submission packet.
  const build = parsed && typeof parsed === 'object'
    ? (parsed.content?.build ?? parsed.build ?? parsed)
    : parsed;
  if (!build || typeof build !== 'object' || !Array.isArray(build.party)) {
    throw new Error('Build JSON must be a canonical Build object with a party array.');
  }
  return build;
}

async function loadSimModule() {
  let esbuild;
  try {
    esbuild = await import('esbuild');
  } catch (err) {
    throw new Error(
      `esbuild is unavailable (${err.message}). Install project dependencies (npm install) so node_modules/esbuild exists.`,
    );
  }
  const entry = path.join(HERE, 'sim_evidence_entry.ts');
  let result;
  try {
    result = await esbuild.build({
      entryPoints: [entry],
      bundle: true,
      platform: 'node',
      format: 'esm',
      target: 'node20',
      write: false,
      logLevel: 'silent',
      sourcemap: false,
    });
  } catch (err) {
    throw new Error(`Failed to bundle simulator entry with esbuild: ${err.message}`);
  }
  const code = result.outputFiles?.[0]?.text;
  if (!code) throw new Error('esbuild produced no output for sim_evidence_entry.ts');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'siralim-sim-evidence-'));
  const bundlePath = path.join(tmpDir, 'bundle.mjs');
  try {
    fs.writeFileSync(bundlePath, code, 'utf8');
    const mod = await import(pathToFileURL(bundlePath).href);
    if (typeof mod.computeSimEvidence !== 'function') {
      throw new Error('Bundled simulator entry does not export computeSimEvidence().');
    }
    return { mod, tmpDir };
  } catch (err) {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    throw err;
  }
}

export async function runSimEvidence({ build, dataDir, generatedAt } = {}) {
  const data = loadShards(dataDir ?? path.join(ROOT, 'public', 'data'));
  const { mod, tmpDir } = await loadSimModule();
  try {
    return mod.computeSimEvidence(data, build, {
      ...(generatedAt ? { generatedAt } : {}),
    });
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

async function main() {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(`sim_evidence: ${err.message}`);
    return 2;
  }
  if (args.help) {
    console.log('Usage: node pipeline/sim_evidence.mjs --build <path|-> [--data-dir DIR] [--generated-at ISO] [--pretty]');
    return 0;
  }
  try {
    const build = readBuild(args.build);
    const evidence = await runSimEvidence({
      build,
      dataDir: args.dataDir,
      generatedAt: args.generatedAt ?? undefined,
    });
    process.stdout.write(JSON.stringify(evidence, null, args.pretty ? 2 : 0) + '\n');
    return 0;
  } catch (err) {
    console.error(`sim_evidence: ${err?.message ?? err}`);
    return 1;
  }
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  main().then((code) => {
    process.exitCode = code;
  });
}

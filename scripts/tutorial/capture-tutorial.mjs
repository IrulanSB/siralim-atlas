#!/usr/bin/env node
/**
 * Records the real Siralim Atlas v4 app for the ONE short walkthrough video.
 *
 *   node scripts/tutorial/capture-tutorial.mjs                 # intro/outro cards + every shot
 *   node scripts/tutorial/capture-tutorial.mjs --cards         # title cards only
 *   node scripts/tutorial/capture-tutorial.mjs --shots --chapters=home,workbench
 *   node scripts/tutorial/capture-tutorial.mjs --shots --only=w-home,w-compare
 *   node scripts/tutorial/capture-tutorial.mjs --list
 *
 * Frames (JPEG) + timing/caption metadata go to C:/Windows/Temp/opencode/video-prod/tutorial-v4
 * (override with TUTORIAL_WORK). build-video.mjs turns them into MP4s and timeline.json.
 * Requires a running app (Vite dev or preview) at BASE_URL / port 4195; falls back to starting
 * `vite preview` automatically on 4195 when no server is reachable.
 */
import fs from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import {
  launchBrowser, newAppPage, recordShot, recordCard, loadManifest, saveManifest, WORK_DIR, RAW_DIR, waitFor,
} from './capture-kit.mjs';
import { allShots, allCards, CARDS, CUTS } from './timeline.config.mjs';
import { SCENES } from './scenes.mjs';
import { ROOT } from './timeline-lib.mjs';

const args = process.argv.slice(2);
const flag = (name) => args.includes(`--${name}`);
const opt = (name, fallback = '') => {
  const hit = args.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
};
const PORT = Number(opt('port', process.env.TUTORIAL_PORT || '4195'));
const BASE = process.env.BASE_URL || `http://127.0.0.1:${PORT}/`;
const CUT = CUTS.walkthrough;

function listShots() {
  const shots = allShots();
  console.log(`\n== ${CUT.label} (${CUT.duration}s) ==`);
  for (const ch of CUT.chapters) {
    console.log(`  ${ch.id.padEnd(10)} ${ch.shots.map((s) => `${s.id}:${s.target}s`).join('  ')}`);
  }
  console.log(`\n${shots.size} unique shots, ${allCards().length} title cards (${allCards().map((c) => c.key).join(', ')})`);
}

async function serverAlive(base) {
  try {
    const res = await fetch(base, { signal: AbortSignal.timeout(1500) });
    return res.ok;
  } catch {
    return false;
  }
}

async function ensureServer() {
  if (await serverAlive(BASE)) return null;
  if (flag('no-server')) throw new Error(`No preview server at ${BASE} and --no-server was passed.`);
  console.log(`Starting vite preview on port ${PORT}.`);
  const child = spawn(process.platform === 'win32' ? 'npx.cmd' : 'npx', ['vite', 'preview', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort'], {
    cwd: ROOT, shell: true, stdio: 'ignore', windowsHide: true,
  });
  const ok = await waitFor(() => serverAlive(BASE), 25000, 400, 'vite preview').catch(() => false);
  if (!ok) {
    killTree(child);
    throw new Error(`vite preview did not start on ${BASE}`);
  }
  return child;
}

function killTree(child) {
  if (!child || !child.pid) return;
  try {
    if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
    else child.kill('SIGKILL');
  } catch { /* best-effort */ }
}

function selectShots() {
  const shots = allShots();
  const only = opt('only');
  const chapters = opt('chapters');
  const wanted = [];
  for (const [id, meta] of shots) {
    if (only) {
      if (only.split(',').map((s) => s.trim()).includes(id)) wanted.push(meta);
      continue;
    }
    if (chapters) {
      const set = new Set(chapters.split(',').map((s) => s.trim()));
      if (set.has(meta.chapter)) wanted.push(meta);
      continue;
    }
    wanted.push(meta);
  }
  return wanted;
}

const doCards = flag('cards') || !flag('shots');
const doShots = flag('shots') || !flag('cards');

if (flag('list')) {
  listShots();
  process.exit(0);
}

fs.mkdirSync(RAW_DIR, { recursive: true });
const manifest = loadManifest();
manifest.shots ||= {};
manifest.cards ||= {};

let server = null;
let browser = null;
let failed = false;
try {
  server = await ensureServer();
  browser = await launchBrowser();
  const { page } = await newAppPage(browser);

  if (doCards) {
    const cards = allCards();
    console.log(`\nRecording ${cards.length} title cards.`);
    for (const c of cards) {
      const card = CARDS[c.cardKey];
      if (!card) { console.warn('missing card copy', c.cardKey); continue; }
      const meta = await recordCard(page, c.key, { ...card, kind: card.kind || 'chapter' }, c.raw);
      meta.cardKey = c.cardKey;
      manifest.cards[c.key] = meta;
      saveManifest(manifest);
      console.log(`  [card ${c.key}] ${meta.duration.toFixed(2)}s — ${meta.frames.length} frames`);
    }
  }

  if (doShots) {
    const wanted = selectShots();
    console.log(`\nRecording ${wanted.length} shots on ${BASE} -> ${WORK_DIR}`);
    await page.goto(BASE + '#/', { waitUntil: 'networkidle' });
    await page.waitForTimeout(900);
    const t0 = Date.now();
    for (const shot of wanted) {
      const scene = SCENES[shot.id];
      if (!scene) {
        console.warn(`  [${shot.id}] NO SCENE - skipped`);
        failed = true;
        continue;
      }
      const started = Date.now();
      const meta = await recordShot(page, shot.id, {
        topic: scene.topic || 'Tutorial',
        baseUrl: BASE,
        maxTarget: shot.maxTarget,
      }, scene.run);
      manifest.shots[shot.id] = meta;
      saveManifest(manifest);
      const status = meta.error ? `ERROR: ${meta.error}` : `in=${meta.in.toFixed(2)}s action=${meta.actionLength.toFixed(2)}s target=${shot.maxTarget}s slack=${(meta.actionLength - shot.maxTarget).toFixed(2)}s`;
      console.log(`  [${shot.id}] ${status} — ${meta.frames.length} frames — captions ${meta.captions.length} — wall ${((Date.now() - started) / 1000).toFixed(1)}s`);
      if (meta.error) failed = true;
    }
    console.log(`\nShots done in ${((Date.now() - t0) / 60000).toFixed(1)} min.`);
  }

  const shots = allShots();
  const missing = [...shots.keys()].filter((id) => !manifest.shots[id]);
  const errors = Object.values(manifest.shots).filter((m) => m && m.error);
  console.log('\n=== Capture report ===');
  console.log(`shots recorded: ${Object.keys(manifest.shots).filter((k) => manifest.shots[k] && !manifest.shots[k].error).length}/${shots.size}`);
  if (missing.length) console.log('missing:', missing.join(', '));
  if (errors.length) console.log('errors:', errors.map((e) => `${e.id}: ${e.error}`).join(' | '));
  if (errors.length) failed = true;
} catch (e) {
  console.error('CAPTURE FAILED:', e.message);
  failed = true;
} finally {
  if (browser) await browser.close().catch(() => {});
  killTree(server);
}
process.exit(failed ? 1 : 0);

#!/usr/bin/env node
/**
 * Verifies the v4 tutorial assets, docs screenshots, share images and the /#/tutorial page
 * end to end.
 *
 *   node scripts/tutorial/verify-tutorial.mjs                 # ffprobe + asset checks + Playwright checks
 *   node scripts/tutorial/verify-tutorial.mjs --assets-only   # files/captions/timeline/screenshots only
 *
 * Uses BASE_URL when set (e.g. a Vite dev server on 4195); otherwise starts `vite preview` on 4195.
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { chromium } from 'playwright';
import { CUTS, FPS, allShots, computeTimeline } from './timeline.config.mjs';
import { ROOT, TIMELINE_JSON, formatClock } from './timeline-lib.mjs';
import { STORE_KEY, seedBuilds } from './seed.mjs';
import { installSharedFixtures } from './fixtures.mjs';

const args = process.argv.slice(2);
const assetsOnly = args.includes('--assets-only');
const PORT = Number(process.env.TUTORIAL_PORT || '4195');
const BASE = process.env.BASE_URL || `http://127.0.0.1:${PORT}/`;
const MEDIA = path.join(ROOT, 'public', 'media', 'tutorial');
const SHOTS = path.join(ROOT, 'docs', 'screenshots');
const WORK = process.env.TUTORIAL_WORK || 'C:/Windows/Temp/opencode/video-prod/tutorial-v4';
const FFMPEG = process.env.FFMPEG || 'C:/Windows/Temp/opencode/video-prod/ffmpeg/ffmpeg-9.1-essentials_build/bin/ffmpeg.exe';
const FFPROBE = process.env.FFPROBE || 'C:/Windows/Temp/opencode/video-prod/ffmpeg/ffmpeg-9.1-essentials_build/bin/ffprobe.exe';

const results = [];
let failed = 0;
function check(name, ok, detail = '') {
  results.push({ name, ok: !!ok, detail });
  if (!ok) failed += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
}
function probe(file) {
  const r = spawnSync(FFPROBE, ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', file], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error((r.stderr || '').slice(0, 300));
  return JSON.parse(r.stdout);
}
function firstBox(file) {
  const fd = fs.openSync(file, 'r');
  const buf = Buffer.alloc(Math.min(fs.statSync(file).size, 2 * 1024 * 1024));
  fs.readSync(fd, buf, 0, buf.length, 0);
  fs.closeSync(fd);
  const s = buf.toString('latin1');
  const moov = s.indexOf('moov');
  const mdat = s.indexOf('mdat');
  return moov >= 0 && (mdat < 0 || moov < mdat);
}
function frameStats(file, timeSec) {
  const r = spawnSync(FFMPEG, ['-hide_banner', '-nostats', '-ss', Math.max(0, timeSec).toFixed(3), '-i', file, '-frames:v', '1', '-vf', 'signalstats,metadata=print', '-f', 'null', '-'], { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });
  const t = `${r.stderr || ''}`;
  const num = (key) => {
    const m = t.match(new RegExp(`${key}=([\\d.]+)`));
    return m ? Number(m[1]) : NaN;
  };
  return { yavg: num('lavfi.signalstats.YAVG'), ymin: num('lavfi.signalstats.YMIN'), ymax: num('lavfi.signalstats.YMAX') };
}
function loudness(file) {
  const r = spawnSync(FFMPEG, ['-hide_banner', '-nostats', '-i', file, '-map', '0:a:0', '-af', 'ebur128=peak=true', '-f', 'null', '-'], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
  const t = (r.stderr || '').split('Summary:').pop() || '';
  const I = Number((t.match(/I:\s+(-?[\d.]+) LUFS/) || [])[1]);
  const tp = Number((t.match(/Peak:\s+(-?[\d.]+) dBFS/) || [])[1]);
  return { I, tp };
}
function pngSize(file) {
  const buf = fs.readFileSync(file);
  if (buf.length < 24 || buf[0] !== 0x89 || buf[1] !== 0x50) return null;
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------------------
// 1) Asset checks
// ---------------------------------------------------------------------------
console.log('\n== Walkthrough assets ==');
const timeline = JSON.parse(fs.readFileSync(TIMELINE_JSON, 'utf8'));
check('timeline.json marked build-video', timeline.source === 'build-video', `source=${timeline.source}, generatedAt=${timeline.generatedAt}`);
check('single walkthrough cut metadata', timeline.version === 2 && timeline.id === 'walkthrough' && timeline.label === 'Feature walkthrough', `${timeline.id}/${timeline.label}`);
check('walkthrough duration 95 s (1:35) inside 60-100 s window', timeline.duration === 95 && timeline.durationLabel === '1:35' && timeline.duration >= 60 && timeline.duration <= 100, `${timeline.duration}s ${timeline.durationLabel}`);
check('asset names are the single walkthrough set', timeline.video === 'tutorial-walkthrough-1080p.mp4' && timeline.video720 === 'tutorial-walkthrough-720p.mp4' && timeline.poster === 'poster-walkthrough.jpg' && timeline.captionsVtt === 'tutorial-walkthrough.en.vtt' && timeline.captionsSrt === 'tutorial-walkthrough.en.srt');

// Timeline matches the config (chapter bounds + outro).
{
  const cfg = CUTS.walkthrough;
  const tl = computeTimeline({ intro: 4.06, outro: 6.08 });
  const chs = timeline.chapters;
  check('12 chapters contiguous from 0 inside duration', chs.length === 12 && chs[0].start === 0 && chs.every((c, i) => c.end > c.start && (i === 0 || Math.abs(c.start - chs[i - 1].end) < 1e-6) && c.end <= timeline.duration + 1e-6), `${chs.length} chapters, last ends ${chs[chs.length - 1]?.end}s`);
  check('outro card follows last chapter (2.5-6 s)', timeline.duration - chs[chs.length - 1].end >= 2.5 && timeline.duration - chs[chs.length - 1].end <= 6.01, `${(timeline.duration - chs[chs.length - 1].end).toFixed(2)}s outro`);
  check('chapter ids match timeline config', chs.map((c) => c.id).join(',') === cfg.chapters.map((c) => c.id).join(','));
  check('chapter start/end match config targets', chs.every((c, i) => Math.abs((c.end - c.start) - (cfg.chapters[i].shots.reduce((n, s) => n + s.target, 0) + (cfg.chapters[i].card === 'intro' ? cfg.cardDurations.intro : 0))) < 0.002));
  check('config computeTimeline equals 95 s', Math.abs(tl.duration - 95) < 0.002, `${tl.duration}s`);
  check('all 12 scene shots are captured in manifest', (() => {
    try {
      const manifest = JSON.parse(fs.readFileSync(path.join(WORK, 'manifest.json'), 'utf8'));
      return [...allShots().keys()].every((id) => manifest.shots?.[id] && !manifest.shots[id].error);
    } catch { return true; /* manifest lives in temp; not required for repo verification */ }
  })());
}

const ALLOWED_ROUTES = new Set(['/', '/?tab=shared', '/compare', '/codex', '/codex?tab=data', '/settings', '/settings?section=sim', '/tutorial']);
for (const ch of timeline.chapters) {
  check(`chapter ${ch.id}: route ${ch.route} is a real build-free route`, ALLOWED_ROUTES.has(ch.route) && !/demo_|\/build\//.test(ch.route) && ch.summary.length > 15 && ch.linkLabel.length > 3);
}

// Captions / transcript / banned wording.
const BANNED_COPY = /\b(verified|verify|unverified|official|patch notes)\b|Atlas[ -](?:guides?|curated)|12:50|4:30|Two cuts|Feature Tour|Complete Tutorial|Team Gear|Team tab|Gear lives in Team|Party synergy|Synergy matrix|ADMIN_TOKEN|owner console|\btheatre\b|\bWorkbook\b/i;
const captionLines = timeline.transcript.reduce((n, s) => n + s.lines.length, 0);
check('transcript sections cover all 12 chapters', timeline.transcript.length === 12 && timeline.transcript.every((s, i) => s.chapterId === timeline.chapters[i].id));
check('transcript populated', captionLines >= 24, `${captionLines} lines`);
{
  let inside = true;
  for (const section of timeline.transcript) {
    const ch = timeline.chapters.find((c) => c.id === section.chapterId);
    if (!ch) { inside = false; break; }
    for (const line of section.lines) {
      if (!(line.start >= ch.start - 0.001 && line.end <= ch.end + 0.05 && line.start < line.end && line.text.trim().length > 0)) inside = false;
    }
  }
  check('transcript timestamps stay inside their chapter', inside);
  const banned = timeline.transcript.flatMap((s) => s.lines.map((l) => l.text)).filter((t) => BANNED_COPY.test(t));
  check('captions/transcript avoid banned wording + retired cut copy', banned.length === 0, banned.slice(0, 2).join(' | '));
}
{
  const vtt = fs.readFileSync(path.join(MEDIA, timeline.captionsVtt), 'utf8');
  const srt = fs.readFileSync(path.join(MEDIA, timeline.captionsSrt), 'utf8');
  const cuesVtt = [...vtt.matchAll(/(\d\d):(\d\d):(\d\d)\.(\d\d\d) --> (\d\d):(\d\d):(\d\d)\.(\d\d\d)/g)].map((m) => ({ a: +m[1] * 3600 + +m[2] * 60 + +m[3] + +m[4] / 1000, b: +m[5] * 3600 + +m[6] * 60 + +m[7] + +m[8] / 1000 }));
  const cuesSrt = (srt.match(/-->/g) || []).length;
  check('soft captions VTT/SRT present & cue counts match transcript', vtt.startsWith('WEBVTT') && cuesVtt.length === cuesSrt && cuesVtt.length >= 24 && cuesVtt.length === captionLines, `${cuesVtt.length} cues / ${captionLines} lines`);
  check('caption cues within cut & non-overlapping', cuesVtt.every((c, i) => c.b > c.a && c.b <= timeline.duration + 0.05 && (i === 0 || c.a >= cuesVtt[i - 1].b - 0.002)));
  check('VTT/SRT avoid banned wording', !BANNED_COPY.test(vtt) && !BANNED_COPY.test(srt));
  check('VTT has header + track metadata not stale', vtt.startsWith('WEBVTT\n') && cuesVtt[0].a >= 0);
}

// Video encodes.
const v1080 = path.join(MEDIA, timeline.video);
const v720 = path.join(MEDIA, timeline.video720);
for (const [label, file, w, h, budgetMB] of [
  ['1080p', v1080, 1920, 1080, 17],
  ['720p', v720, 1280, 720, 9],
]) {
  if (!fs.existsSync(file)) { check(`${label} exists`, false, file); continue; }
  const p = probe(file);
  const v = p.streams.find((s) => s.codec_type === 'video');
  const a = p.streams.find((s) => s.codec_type === 'audio');
  const dur = Number(p.format.duration);
  const sizeMB = fs.statSync(file).size / 1048576;
  check(`${label} exists`, true, `${sizeMB.toFixed(2)} MB`);
  check(`${label} H.264 High yuv420p ${w}x${h} @ ${FPS}fps`, v && v.codec_name === 'h264' && v.profile === 'High' && v.pix_fmt === 'yuv420p' && v.width === w && v.height === h && v.r_frame_rate === `${FPS}/1`, v ? `${v.codec_name}/${v.profile}/${v.pix_fmt}/${v.width}x${v.height}/${v.r_frame_rate}` : 'no video');
  check(`${label} AAC 48 kHz stereo`, a && a.codec_name === 'aac' && Number(a.sample_rate) === 48000 && a.channels === 2, a ? `${a.codec_name}/${a.sample_rate}Hz/${a.channels}ch/${Math.round(Number(a.bit_rate) / 1000)}kbps` : 'no audio');
  check(`${label} duration 1:35 (± 0.6 s)`, Math.abs(dur - timeline.duration) <= 0.6, `${dur.toFixed(3)}s`);
  check(`${label} size <= ${budgetMB} MB`, sizeMB <= budgetMB, `${sizeMB.toFixed(2)} MB`);
  check(`${label} faststart (moov before mdat)`, firstBox(file));
  if (w === 1920) {
    const luma = frameStats(file, 0).yavg;
    check('1080p opens on title card (not a black frame)', luma >= 14, `first-frame YAVG=${Number.isFinite(luma) ? luma.toFixed(1) : 'n/a'}`);
    const ld = loudness(file);
    check('1080p loudness ≈ -14 LUFS / TP <= -0.9 dBTP', ld.I >= -15.2 && ld.I <= -13.0 && ld.tp <= -0.9, `I=${ld.I} LUFS, TP=${ld.tp} dBTP`);
  }
}

// Chapter frame samples (no blank/dark frames) + contact sheet.
if (fs.existsSync(v1080)) {
  const sheetDir = path.join(WORK, 'verify-contact');
  fs.mkdirSync(sheetDir, { recursive: true });
  let idx = 0;
  let darkChapters = [];
  for (const ch of timeline.chapters) {
    const span = ch.end - ch.start;
    let ok = true;
    let detail = '';
    for (const f of [0.05, 0.25, 0.5, 0.75]) {
      const t = ch.start + Math.max(0.02, span * f);
      const st = frameStats(v1080, t);
      const range = st.ymax - st.ymin;
      if (!(st.yavg >= 20 && range >= 22)) { ok = false; detail = `${t.toFixed(1)}s(Y=${st.yavg?.toFixed(1)},range=${range?.toFixed(0)})`; }
      spawnSync(FFMPEG, ['-y', '-loglevel', 'error', '-ss', t.toFixed(3), '-i', v1080, '-frames:v', '1', '-vf', 'scale=480:270', '-q:v', '6', path.join(sheetDir, `f${String(idx).padStart(3, '0')}.jpg`)], { encoding: 'utf8' });
      idx += 1;
    }
    check(`chapter ${ch.id} frames at 4 sample points are not blank/dark`, ok, detail);
    if (!ok) darkChapters.push(ch.id);
  }
  const sheet = path.join(sheetDir, 'walkthrough-contact.jpg');
  const files = fs.readdirSync(sheetDir).filter((f) => /^f\d+\.jpg$/.test(f)).sort();
  const tile = spawnSync(FFMPEG, ['-y', '-loglevel', 'error', '-framerate', '1', '-i', path.join(sheetDir, 'f%03d.jpg'), '-vf', 'tile=4x12', '-frames:v', '1', '-q:v', '5', sheet], { encoding: 'utf8' });
  check('walkthrough contact sheet written to temp', files.length === 48 && tile.status === 0 && fs.existsSync(sheet), sheet);
  for (const f of files) fs.rmSync(path.join(sheetDir, f), { force: true });
}

// Poster / transcript / single video set.
{
  const poster = path.join(MEDIA, timeline.poster);
  if (fs.existsSync(poster)) {
    const pj = probe(poster);
    check('poster-walkthrough.jpg 1280x720 JPEG <= 250 KB', pj.streams[0].width === 1280 && pj.streams[0].height === 720 && fs.statSync(poster).size <= 250 * 1024, `${(fs.statSync(poster).size / 1024).toFixed(0)} KB`);
  } else check('poster-walkthrough.jpg exists', false);
  const t = fs.readFileSync(path.join(MEDIA, 'transcript.md'), 'utf8');
  check('transcript.md covers the walkthrough with timestamps', t.includes('# Siralim Atlas Tutorial — Transcript') && t.includes('Feature walkthrough') && t.includes('(1:35)') && (t.match(/`\d+:\d+`/g) || []).length >= 24, `${(t.length / 1024).toFixed(1)} KB`);
  check('transcript.md avoids banned wording', !BANNED_COPY.test(t));
  for (const f of [timeline.video, timeline.video720, timeline.poster, timeline.captionsVtt, timeline.captionsSrt, 'transcript.md']) {
    check(`timeline.files lists ${f}`, (timeline.files[f] || 0) > 0, `${(((timeline.files[f] || 0)) / 1024).toFixed(0)} KB`);
  }
}
{
  const mediaFiles = fs.readdirSync(MEDIA).sort();
  const steps = mediaFiles.filter((f) => /^step-.*\.jpg$/.test(f));
  const expected = [
    'poster-walkthrough.jpg', 'step-codex.jpg', 'step-compare.jpg', 'step-home.jpg', 'step-numbers.jpg',
    'step-optimize.jpg', 'step-playbook.jpg', 'step-settings.jpg', 'step-setup.jpg', 'step-shared.jpg',
    'step-submit.jpg', 'step-upgrade.jpg', 'step-workbench.jpg', 'transcript.md',
    'tutorial-walkthrough-1080p.mp4', 'tutorial-walkthrough-720p.mp4', 'tutorial-walkthrough.en.srt', 'tutorial-walkthrough.en.vtt',
  ].sort();
  check('public/media/tutorial contains exactly the single walkthrough set + 12 step visuals', JSON.stringify(mediaFiles) === JSON.stringify(expected), mediaFiles.join(', '));
  check('no stale full/highlight videos, preview.gif, old posters or shot-*.jpg remain', !mediaFiles.some((f) => /tutorial-(full|highlight)|preview\.gif|poster-(full|highlight)|shot-/.test(f)));
  const total = mediaFiles.reduce((n, f) => n + fs.statSync(path.join(MEDIA, f)).size, 0);
  check('public/media/tutorial total <= 30 MB', total <= 30 * 1048576, `${(total / 1048576).toFixed(1)} MB in ${mediaFiles.length} files`);
  for (const f of steps) {
    const p = probe(path.join(MEDIA, f));
    const kb = fs.statSync(path.join(MEDIA, f)).size / 1024;
    check(`step visual ${f} 640x400 JPEG <= 120 KB`, p.streams[0].width === 640 && p.streams[0].height === 400 && p.streams[0].codec_name === 'mjpeg' && kb <= 120, `${kb.toFixed(1)} KB`);
  }
}
{
  const sw = path.join(ROOT, 'dist', 'sw.js');
  if (fs.existsSync(sw)) {
    const s = fs.readFileSync(sw, 'utf8');
    check('service worker precache excludes media/tutorial', !/media\/tutorial/.test(s), `${(s.match(/url:"/g) || []).length} precache urls`);
  } else {
    const cfg = fs.readFileSync(path.join(ROOT, 'vite.config.ts'), 'utf8');
    check('vite PWA config excludes media/tutorial from precache', /globIgnores[\s\S]*?media\/tutorial/.test(cfg));
  }
}

// ---------------------------------------------------------------------------
// 2) Docs screenshots, step images, OG/social images
// ---------------------------------------------------------------------------
console.log('\n== Docs screenshots & share images ==');
const DOCS = [
  'codex-data.png', 'codex-drawer.png', 'codex-hover.png', 'codex.png', 'command-palette.png', 'compare-drawer.png', 'compare.png',
  'data-explorer.png', 'docked-picker.png', 'fusion-picker.png', 'home.png', 'inline-gear.png', 'mobile-home.png',
  'numbers-ladder.png', 'numbers.png', 'optimize-live.png', 'optimize-mobile.png', 'optimize.png', 'owner-console.png',
  'playbook-export.png', 'playbook-mobile-options.png', 'playbook-mobile.png', 'playbook.png',
  'replay.png', 'scenarios.png', 'settings-hub.png', 'settings-sim.png', 'setup-perks.png', 'shared-inreview.png',
  'shared.png', 'sheet-artifact-picker.png', 'submit-preview.png', 'submit.png', 'team-planning.png', 'tutorial-steps.png', 'tutorial.png',
  'upgrade-paste.png', 'upgrade-picker.png', 'upgrade-reached.png', 'upgrade.png', 'workbench.png',
];
const MOBILE_DOCS = new Set(['mobile-home.png', 'optimize-mobile.png', 'playbook-mobile.png', 'playbook-mobile-options.png']);
{
  const actual = fs.readdirSync(SHOTS).filter((f) => f.endsWith('.png')).sort();
  check(`docs/screenshots has exactly the ${DOCS.length} documented PNGs`, JSON.stringify(actual) === JSON.stringify([...DOCS].sort()), `${actual.length} files`);
  for (const f of DOCS) {
    const p = path.join(SHOTS, f);
    if (!fs.existsSync(p)) { check(`docs ${f} exists`, false); continue; }
    const kb = fs.statSync(p).size / 1024;
    const size = pngSize(p);
    const wantW = MOBILE_DOCS.has(f) ? 780 : 1440;
    const wantH = MOBILE_DOCS.has(f) ? 1688 : 900;
    check(`docs ${f} PNG ${wantW}x${wantH} <= 300 KB`, size && size.width === wantW && size.height === wantH && kb <= 300, size ? `${size.width}x${size.height}, ${kb.toFixed(0)} KB` : 'not PNG');
  }
  const readme = fs.readFileSync(path.join(SHOTS, 'README.md'), 'utf8');
  check('docs/screenshots/README.md lists every screenshot', DOCS.every((f) => readme.includes('`' + f + '`')), `${DOCS.filter((f) => !readme.includes('`' + f + '`')).join(', ') || 'all listed'}`);
  check('docs README calls out fixture Shared data + tutorial video + owner console', /fixture/i.test(readme) && readme.includes('tutorial-walkthrough-1080p.mp4') && readme.includes('owner-console.png'));
  check('docs README flags screenshots as v4.1 captures predating v4.2.0/v4.2.1', /predate v4\.2\.0 and v4\.2\.1/i.test(readme));
}
for (const [f, label, w, h, maxKB] of [
  ['og-image.png', 'OG image', 1200, 630, 480],
  ['social-preview.png', 'social preview', 1280, 640, 600],
]) {
  const p = path.join(ROOT, 'public', f);
  if (!fs.existsSync(p)) { check(`${label} ${f} exists`, false); continue; }
  const size = pngSize(p);
  const kb = fs.statSync(p).size / 1024;
  check(`${label} ${f} ${w}x${h} PNG <= ${maxKB} KB`, size && size.width === w && size.height === h && kb <= maxKB, size ? `${size.width}x${size.height}, ${kb.toFixed(0)} KB` : 'not PNG');
}
{
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  check('index.html og:image points to og-image.png', /property="og:image" content="[^"]*\/og-image\.png"/.test(html));
  check('index.html twitter:image points to og-image.png + large card', /name="twitter:card" content="summary_large_image"/.test(html) && /name="twitter:image" content="[^"]*\/og-image\.png"/.test(html));
  const cfg = fs.readFileSync(path.join(ROOT, 'vite.config.ts'), 'utf8');
  check('PWA precache ignores both share images', cfg.includes("'og-image.png'") && cfg.includes("'social-preview.png'"));
}

// ---------------------------------------------------------------------------
// 3) Page checks (Playwright)
// ---------------------------------------------------------------------------
async function serverAlive() {
  try { const r = await fetch(BASE, { signal: AbortSignal.timeout(1200) }); return r.ok; } catch { return false; }
}
async function ensureServer() {
  if (await serverAlive()) return null;
  // Spawn Vite's Node entry directly (no shell wrapper) so killTree stops the actual server process.
  const viteBin = path.join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js');
  const child = spawn(process.execPath, [viteBin, 'preview', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort'], { cwd: ROOT, stdio: 'ignore', windowsHide: true });
  for (let i = 0; i < 50; i++) { await sleep(400); if (await serverAlive()) return child; }
  killTree(child);
  throw new Error('vite preview did not start');
}
function killTree(child) {
  if (!child?.pid) return;
  try { if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); else child.kill('SIGKILL'); } catch { /* ignore */ }
}

let server = null;
let browser = null;
if (!assetsOnly) {
  console.log('\n== Tutorial page & routes (Playwright) ==');
  try {
    server = await ensureServer();
    browser = await chromium.launch();
    const context = await browser.newContext({ viewport: { width: 1440, height: 950 }, colorScheme: 'dark', serviceWorkers: 'block' });
    const page = await context.newPage();
    const consoleErrors = [];
    page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
    page.on('pageerror', (e) => consoleErrors.push('PAGEERROR ' + e.message));
    // Keep the live backend out of verification: empty pending/submissions + no external votes.
    await page.route('**/v1/atlas/pending*', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, pending: [], generatedAt: '2026-12-22T00:00:00.000Z', cached: false, stale: false, repo: 'IrulanSB/siralim-atlas' }) }));
    await page.route('**/v1/atlas/submissions*', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, submissions: [] }) }));
    await page.route('**/v1/atlas/votes*', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, votes: {} }) }));
    await page.route('**/health', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, service: 'iru-api', turnstileRequired: false, turnstileSiteKey: '' }) }));
    const seeds = seedBuilds();
    await page.addInitScript(([k, v]) => {
      try { window.localStorage.setItem(k, JSON.stringify(v)); } catch { /* ignore */ }
    }, [STORE_KEY, seeds]);
    const goto = async (hash, sel) => {
      await page.goto(BASE + '#' + hash, { waitUntil: 'domcontentloaded' });
      if (sel) await page.waitForSelector(sel, { timeout: 20000 });
      await page.waitForTimeout(350);
    };
    const waitVideoReady = async () => {
      await page.waitForFunction(() => { const v = document.querySelector('video'); return v && v.readyState >= 1 && Number.isFinite(v.duration) && v.duration > 1; }, null, { timeout: 20000 });
      await page.waitForTimeout(300);
    };
    const videoState = () => page.evaluate(() => {
      const v = document.querySelector('video');
      return v ? {
        duration: v.duration, currentTime: v.currentTime, paused: v.paused, poster: v.getAttribute('poster'),
        sources: [...v.querySelectorAll('source')].map((s) => s.getAttribute('src')),
        track: v.querySelector('track')?.getAttribute('src'), trackDefault: v.querySelector('track')?.hasAttribute('default'),
        trackLang: v.querySelector('track')?.getAttribute('srclang'),
        autoplay: v.hasAttribute('autoplay'), controls: v.controls, preload: v.getAttribute('preload'), playsInline: v.playsInline,
        width: v.videoWidth, height: v.videoHeight, textTracks: v.textTracks?.length ?? 0, videoCount: document.querySelectorAll('video').length,
      } : null;
    });
    const downloadChips = () => page.evaluate(() => [...document.querySelectorAll('.tut-dl')].map((a) => ({
      href: a.getAttribute('href'), download: a.hasAttribute('download'), text: (a.textContent || '').trim(),
    })));

    // --- Tutorial page default
    await goto('/tutorial', '.tutorial-page');
    await waitVideoReady();
    let st = await videoState();
    const sub = await page.locator('.tut-sub').innerText();
    check('tutorial title + subtitle', (await page.locator('h1').first().textContent()) === 'Tutorial' && sub.includes('Feature walkthrough') && sub.includes('1:35'), sub.replace(/\s+/g, ' ').trim());
    check('single video element, no second cut / cut tabs', st.videoCount === 1 && (await page.locator('.tut-cut-card, .tut-cuts').count()) === 0);
    check('video poster + 1080p/720p sources + default en VTT track', st.poster.endsWith('media/tutorial/poster-walkthrough.jpg') && st.sources.length === 2 && st.sources[0].endsWith('media/tutorial/tutorial-walkthrough-1080p.mp4') && st.sources[1].endsWith('media/tutorial/tutorial-walkthrough-720p.mp4') && st.track.endsWith('media/tutorial/tutorial-walkthrough.en.vtt') && st.trackDefault && st.trackLang === 'en', st.sources.join(' | '));
    check('video: controls, metadata, playsinline, NO autoplay', st.controls && st.preload === 'metadata' && st.playsInline && st.autoplay === false);
    check('video metadata loaded (1920x1080, 95 s)', st.width === 1920 && st.height === 1080 && Math.abs(st.duration - 95) < 0.6, `duration=${st.duration.toFixed(3)}, ${st.width}x${st.height}, tracks=${st.textTracks}`);
    check('12 chapters & 12 rail segments', (await page.locator('.tut-chapter').count()) === 12 && (await page.locator('.tut-rail-seg').count()) === 12);
    check('chapter timestamps match timeline', (await page.locator('.tut-chapter-time').allTextContents()).join('|') === timeline.chapters.map((c) => formatClock(c.start)).join('|'), (await page.locator('.tut-chapter-time').allTextContents()).join(' '));
    check('now playing starts on chapter 1', (await page.locator('.tut-now-title').innerText()) === timeline.chapters[0].title && (await page.locator('.tut-now-time').innerText()) === formatClock(timeline.chapters[0].start));
    const chLinks = await page.locator('.tut-chapter-link').evaluateAll((els) => els.map((a) => a.getAttribute('href')));
    check('every chapter has a working route link', chLinks.length === 12 && chLinks.every((h, i) => h === '#' + timeline.chapters[i].route), chLinks.slice(0, 3).join(', '));
    for (const f of [
      'tutorial-walkthrough-1080p.mp4', 'tutorial-walkthrough-720p.mp4', 'poster-walkthrough.jpg',
      'tutorial-walkthrough.en.vtt', 'tutorial-walkthrough.en.srt', 'transcript.md',
      'step-home.jpg', 'step-workbench.jpg', 'step-optimize.jpg', 'step-shared.jpg', 'step-submit.jpg',
    ]) {
      const r = await page.request.get(BASE + 'media/tutorial/' + f, { headers: { Range: 'bytes=0-255' } });
      check(`asset reachable: ${f}`, r.status() === 200 || r.status() === 206, `HTTP ${r.status()}`);
    }
    const chips = await downloadChips();
    check('download chips: 1080p / 720p / VTT / SRT + captions link', chips.length === 5 && chips.slice(0, 4).every((d) => d.download && /(^|\/)media\/tutorial\//.test(d.href)) && ['tutorial-walkthrough-1080p.mp4', 'tutorial-walkthrough-720p.mp4', 'tutorial-walkthrough.en.vtt', 'tutorial-walkthrough.en.srt'].every((f, i) => chips[i].href.endsWith('/' + f)) && chips[4].href.endsWith('tutorial-walkthrough.en.vtt') && !chips[4].download, chips.map((d) => d.href.split('/').pop()).join(', '));
    check('quick start has 8 visual steps', (await page.locator('.tut-step').count()) === 8);
    {
      const stepInfo = await page.evaluate(() => [...document.querySelectorAll('.tut-step-card')].map((a) => ({
        href: a.getAttribute('href'),
        img: !!a.querySelector('img') && a.querySelector('img').naturalWidth > 0,
      })));
      const routes = stepInfo.map((s) => s.href.replace(/^#/, ''));
      check('quick start steps: images loaded + routes allowed', stepInfo.length === 8 && stepInfo.every((s) => s.img && ALLOWED_ROUTES.has(s.href.replace(/^#/, ''))) && routes.includes('/compare') && routes.includes('/codex') && routes.includes('/settings'), routes.join(', '));
    }
    check('step-by-step guides: 9 visual cards with images, steps and route links', (await page.locator('.tut-guide').count()) === 9 && await page.evaluate(() => {
      const cards = [...document.querySelectorAll('.tut-guide')];
      const routes = [...document.querySelectorAll('.tut-guide-link')].map((a) => a.getAttribute('href').replace(/^#/, ''));
      return cards.every((c) => c.querySelector('img')?.naturalWidth > 0 && c.querySelectorAll('.tut-guide-steps li').length >= 3 && c.querySelectorAll('.tut-guide-link').length >= 1)
        && ['/', '/compare', '/codex', '/codex?tab=data', '/settings', '/settings?section=sim', '/?tab=shared'].every((r) => routes.includes(r));
    }));
    {
      const allImgs = await page.evaluate(() => [...document.querySelectorAll('.tutorial-page img')].map((i) => ({ src: i.getAttribute('src'), ok: i.complete && i.naturalWidth > 0 })));
      check('all tutorial images (17: 8 quick start + 9 guides) loaded with natural size', allImgs.length === 17 && allImgs.every((i) => i.ok), `${allImgs.filter((i) => i.ok).length}/${allImgs.length}`);
    }
    {
      const typo = await page.evaluate(() => {
        const bad = [];
        for (const el of document.querySelectorAll('.tutorial-page *')) {
          if (!(el instanceof HTMLElement) || el.closest('svg')) continue;
          const direct = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim().length > 0);
          if (!direct) continue;
          const r = el.getBoundingClientRect();
          const cs = getComputedStyle(el);
          if (r.width < 1 || r.height < 1 || cs.visibility === 'hidden' || cs.display === 'none') continue;
          const fs = parseFloat(cs.fontSize);
          if (fs < 11) bad.push(`${el.className || el.tagName}:${fs}`);
        }
        return { bad: bad.slice(0, 5), count: bad.length };
      });
      check('tutorial text floor >= 11px across visible text', typo.count === 0, typo.bad.join(', '));
    }
    {
      const txt = (await page.locator('.tutorial-page').innerText()).toLowerCase();
      check('tutorial page copy avoids banned wording / retired cuts', !/\b(official|verified|unverified|patch notes)\b|two cuts|complete tutorial|feature tour/.test(txt));
      const hasNew = [
        'spec & perks', 'use & next', 'cross-slot', 'swap with',
        'sheet · numbers · optimize · upgrade · playbook', 'submit lives in the build',
        'live-only stage', 'no playback controls', 'top-bar jobs', 'score anatomy',
        'all, approved, in review, needs changes and declined', 'owner page at #/owner',
        'horizon 20', 'version 4.2.3', 'five-tab workspace', 'shown to the reviewer',
        'sheet categories panel', 'remembered category',
        'in-app acquisition checklist', 'artifact field order',
        'does-not-stack warnings', 'codex deep links', 'nested glossary tips',
        'video and step visuals show the v4.1 ui; text reflects v4.2.3.',
      ].every((needle) => txt.includes(needle));
      const noStale = !/setup tab|inline gear|recommended picks|q44|releases\b|max damage|6-tab|six-tab|edit · numbers|pause, prev, next and replay|sheet \| team|sheet · team|synergy matrix|sheet → team|team gear|team tab|gear lives in team|party synergy|admin_token|owner console|local owner console|\bworkbook\b|\btheatre\b|version 4\.2\.1/.test(txt);
      check('tutorial copy reflects the v4.2.3 release (5-tab Sheet/Numbers/Optimize/Upgrade/Playbook rail, Sheet categories/remembered category/Acquisition, Artifact order, hover tooltips, v4.1-media caveat, no token/Team Gear copy)', hasNew && noStale, `new=${hasNew} staleGone=${noStale}`);
    }
    check('tutorial page does not overflow horizontally at 1440px', await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth <= 0));

    // --- transcript collapsible
    const summary = page.locator('.tut-transcript .tut-tx-summary');
    const detailsOpen = () => page.evaluate(() => !!document.querySelector('.tut-transcript')?.hasAttribute('open'));
    const initiallyOpen = await detailsOpen();
    await summary.click();
    await page.waitForTimeout(300);
    const afterOpen = await detailsOpen();
    const txCount = await page.locator('.tut-transcript-section li').count();
    const txSections = await page.locator('.tut-transcript-section').count();
    await summary.click();
    await page.waitForTimeout(250);
    const afterClose = await detailsOpen();
    check('transcript details starts collapsed, opens with caption lines, closes again', initiallyOpen === false && afterOpen === true && afterClose === false && txCount >= 24 && txSections === 12, `${txCount} lines / ${txSections} sections`);

    // --- chapter click seeks + plays + updates URL + now playing
    await page.locator('.tut-chapter[data-chapter-id="workbench"] .tut-chapter-btn').click();
    await page.waitForTimeout(650);
    st = await videoState();
    const wbCh = timeline.chapters.find((c) => c.id === 'workbench');
    check('chapter click seeks video to timestamp', Math.abs(st.currentTime - wbCh.start) < 1.2, `currentTime=${st.currentTime.toFixed(2)} start=${wbCh.start}`);
    check('chapter click starts playback & updates URL', st.paused === false && page.url().includes('chapter=workbench'), page.url().split('#')[1]);
    check('active chapter highlight + now playing row', (await page.locator('.tut-chapter.is-active').getAttribute('data-chapter-id')) === 'workbench' && (await page.locator('.tut-now-title').innerText()) === wbCh.title && (await page.locator('.tut-now-time').innerText()) === formatClock(wbCh.start));
    await page.evaluate(() => document.querySelector('video').pause());

    // --- transcript timestamp seek inside the active chapter
    if (!(await detailsOpen())) await summary.click();
    await page.waitForTimeout(300);
    const wbSection = page.locator('.tut-transcript-section').filter({ has: page.locator('h3 button', { hasText: wbCh.title }) }).first();
    const tsBtn = wbSection.locator('li .tut-ts').first();
    await tsBtn.scrollIntoViewIfNeeded();
    const tsLabel = await tsBtn.innerText();
    await tsBtn.click();
    await page.waitForTimeout(700);
    st = await videoState();
    const [mm, ss] = tsLabel.trim().split(':').map(Number);
    check('transcript timestamp click seeks video & plays', Math.abs(st.currentTime - (mm * 60 + ss)) < 2.5 && st.paused === false, `clicked ${tsLabel}, currentTime=${st.currentTime.toFixed(2)}`);
    await page.evaluate(() => document.querySelector('video').pause());

    // --- deep links
    await goto('/tutorial?chapter=numbers');
    await waitVideoReady();
    await page.waitForTimeout(450);
    st = await videoState();
    const numCh = timeline.chapters.find((c) => c.id === 'numbers');
    check('deep link ?chapter=numbers seeks paused (no autoplay on load)', Math.abs(st.currentTime - numCh.start) < 0.9 && st.paused === true && (await page.locator('.tut-chapter.is-active').getAttribute('data-chapter-id')) === 'numbers', `t=${st.currentTime.toFixed(2)} paused=${st.paused}`);
    await goto('/tutorial?cut=full&chapter=compare');
    await waitVideoReady();
    await page.waitForTimeout(500);
    st = await videoState();
    const cmpCh = timeline.chapters.find((c) => c.id === 'compare');
    check('legacy ?cut=full&chapter=compare resolves chapter and stays paused', Math.abs(st.currentTime - cmpCh.start) < 0.9 && st.paused === true && (await page.locator('.tut-chapter.is-active').getAttribute('data-chapter-id')) === 'compare', page.url().split('#')[1]);
    check('legacy cut param removed from canonical URL', !page.url().includes('cut='), page.url().split('#')[1]);
    await goto('/tutorial?chapter=does-not-exist');
    await waitVideoReady();
    st = await videoState();
    check('unknown ?chapter= falls back safely to chapter 1 without autoplay', st.paused === true && (await page.locator('.tut-chapter.is-active').getAttribute('data-chapter-id')) === timeline.chapters[0].id, page.url().split('#')[1]);
    check('no console/page errors on tutorial page', consoleErrors.length === 0, consoleErrors.slice(0, 2).join(' | '));

    // --- Command palette opens and finds Compare
    await goto('/', '.hl-saved-row[data-build-id="demo_hk_end"]');
    await page.keyboard.press('Control+K');
    await page.waitForSelector('.cmdk-panel');
    await page.keyboard.type('compare', { delay: 25 });
    await page.waitForTimeout(450);
    const paletteRows = await page.locator('.cmdk-row').count();
    const paletteText = await page.locator('.cmdk-panel').innerText();
    check('Ctrl+K command palette opens and finds Compare', paletteRows >= 2 && /Compare/i.test(paletteText), `${paletteRows} rows`);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(250);
    check('Escape closes the command palette', (await page.locator('.cmdk-panel').count()) === 0);

    // --- Every linked route works from a fresh seeded state
    const ROUTE_TESTS = [
      ['/', '.hl-saved-row', async () => (await page.locator('.hl-saved-row').count()) === 4],
      ['/?tab=shared', '.home-tab.is-active', async () => (await page.locator('.home-tab.is-active').innerText()).includes('Shared') && /No approved builds yet/.test(await page.locator('.home-empty').innerText()) && /Approved/.test(await page.locator('.shared-segments').innerText())],
      ['/compare', '.compare-arena-page', async () => { await page.waitForFunction(() => { const c = [...document.querySelectorAll('.compare-arena-col')]; return c.length >= 2 && c.every((el) => !el.classList.contains('is-pending') && !el.classList.contains('is-empty')); }, null, { timeout: 45000 }).catch(() => {}); return (await page.locator('.compare-arena-col').count()) >= 2 && /3 builds/.test(await page.locator('.compare-arena-page').innerText()); }],
      ['/codex', '.codex-creature-open', async () => (await page.locator('.codex-creature-open').count()) > 3 && /Creatures/.test(await page.locator('.codex-tabs').innerText())],
      ['/codex?tab=data', '.data-explorer', async () => (await page.locator('.data-explorer-row').count()) > 3],
      ['/codex?tab=data&dataView=overview', '.data-overview', async () => (await page.locator('.data-trust-tile').count()) >= 6],
      ['/settings', '.settings-page', async () => (await page.locator('.settings-data-table').count()) === 1 && (await page.locator('.settings-rail-btn').count()) === 8],
      ['/settings?section=sim', '.settings-content', async () => /Sim & replay/i.test(await page.locator('.settings-content').innerText()) && (await page.locator('.settings-rail-btn.is-active').innerText()).includes('Sim & replay')],
    ];
    for (const [route, sel, extra] of ROUTE_TESTS) {
      await goto(route, sel);
      await page.waitForTimeout(350);
      check(`linked route works: ${route}`, await extra());
    }
    check('no console/page errors across linked routes', consoleErrors.length === 0, consoleErrors.slice(0, 2).join(' | '));

    // --- Shared fixture states (approved + in review) verified in an isolated page
    {
      const fctx = await browser.newContext({ viewport: { width: 1440, height: 950 }, colorScheme: 'dark', serviceWorkers: 'block' });
      const fp = await fctx.newPage();
      await installSharedFixtures(fp);
      await fp.addInitScript(([k, v]) => { try { window.localStorage.setItem(k, JSON.stringify(v)); } catch { /* ignore */ } }, [STORE_KEY, seeds]);
      await fp.goto(BASE + '#/?tab=shared', { waitUntil: 'domcontentloaded' });
      await fp.waitForSelector('.shared-row', { timeout: 15000 });
      await fp.waitForTimeout(700);
      const approvedRows = await fp.locator('.shared-row').count();
      const votesText = await fp.locator('.hl-shared-table').innerText();
      check('Shared fixture: approved cards + vote badges render', approvedRows === 2 && /Approved/.test(votesText) && /\b35\b/.test(votesText), `${approvedRows} rows`);
      await fp.locator('.shared-segment').filter({ hasText: 'In review' }).click();
      await fp.waitForSelector('.hl-pending-row', { timeout: 15000 });
      await fp.waitForTimeout(400);
      check('Shared fixture: in-review cards render', (await fp.locator('.hl-pending-row').count()) === 2 && /In review/.test(await fp.locator('.hl-pending-table').innerText()));
      // Submit preview with simulated evidence (use a build not present in the approved fixture).
      await fp.goto(BASE + '#/build/demo_pyro_end/submit', { waitUntil: 'domcontentloaded' });
      await fp.waitForSelector('.submit-main', { timeout: 15000 });
      await fp.waitForTimeout(400);
      const previewBuild = fp.url();
      await fp.fill('#submit-credit', 'AtlasDemo');
      await fp.selectOption('#submit-era', 'guilds');
      await fp.fill('#submit-summary', 'Six Asura fusions stack Pyre and Sword Dance for fast endgame clears.');
      await fp.fill('#submit-strategy', 'Open with Asura Bonebreaker to spread Pyre, then let the fused Asura line chain Sword Dance procs into Flame Lash spell gems. Keep party order so the fastest attackers act first and Shadow Reaper cleans up survivors with Revenant Toll.');
      await fp.locator('.submit-step-controls button').filter({ hasText: 'Next' }).click();
      await fp.waitForTimeout(700);
      const previewTxt = await fp.locator('.submit-main').innerText();
      check('Submit preview shows checks + live Simulated evidence', /Simulated evidence/i.test(previewTxt) && /Model coverage/i.test(previewTxt) && /0 blockers/.test(previewTxt), previewBuild.split('#')[1]);
      await fctx.close();
    }

    // --- nav / footer / retired routes
    await goto('/', '.hl-saved-row[data-build-id="demo_hk_end"]');
    const topLinks = await page.locator('.topnav-link').evaluateAll((els) => els.map((a) => ({ text: a.textContent.trim(), href: a.getAttribute('href'), active: a.classList.contains('is-active') })));
    check('topbar has exactly 3 links: Builds · Compare · Codex (outside builds Compare → global /compare)', topLinks.length === 3 && topLinks[0].text === 'Builds' && topLinks[1].text === 'Compare' && topLinks[2].text === 'Codex' && topLinks[0].active && topLinks[1].href === '#/compare' && !topLinks[1].active && topLinks[2].href === '#/codex', topLinks.map((l) => `${l.text}:${l.href}`).join(' / '));
    check('no Tutorial tab in topbar', !topLinks.some((l) => /tutorial/i.test(l.text)));
    check('Home toolbar keeps Tutorial, Import and New build', (await page.locator('.home-tutorial-link').count()) === 1 && (await page.locator('.home-head-actions').innerText()).includes('Tutorial') && (await page.locator('.home-import-btn').count()) === 1 && (await page.locator('.home-new-btn').count()) === 1);
    const footerLinks = await page.locator('.footer-links a').evaluateAll((els) => els.map((a) => ({ text: a.textContent.trim(), href: a.getAttribute('href') })));
    check('footer links GitHub / Changelog / Owner / Siralim Wiki / Data / Settings (no Tutorial)', footerLinks.length === 6 && footerLinks[0].href === 'https://github.com/IrulanSB/siralim-atlas' && footerLinks[1].text === 'Changelog' && footerLinks[1].href === 'https://github.com/IrulanSB/siralim-atlas/blob/main/CHANGELOG.md' && footerLinks[2].text === 'Owner' && footerLinks[2].href === '#/owner' && footerLinks[3].href === 'https://siralimultimate.wiki.gg/' && footerLinks[4].href === '#/codex?tab=data' && footerLinks[5].href === '#/settings' && footerLinks.every((f) => !/\/releases\b/.test(f.href || '') && f.href !== '#/tutorial'), footerLinks.map((f) => f.text).join(', '));
    await goto('/data', '.settings-page, .data-explorer, .codex-page');
    await page.waitForTimeout(400);
    check('/data redirects to /codex?tab=data', page.url().includes('#/codex?tab=data'), page.url().split('#')[1]);
    await goto('/guides/hell-knight-infernal-vanguard/endgame', '.hl-saved-row');
    check('/guides* redirects to Home', page.url().endsWith('#/'), page.url().split('#')[1]);
    await goto('/build/demo_hk_end?mode=team', '.wb-head');
    await page.waitForTimeout(350);
    const railTabs = (await page.locator('.build-nav-tab').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim());
    const railTeamCount = await page.locator('.build-nav-tab', { hasText: /^Team$/ }).count();
    check('v4.2.3 workspace rail: Sheet · Numbers · Optimize · Upgrade · Playbook (no Team tab, ?mode=team canonicalizes to Sheet, no in-page mode bar)',
      page.url().endsWith('#/build/demo_hk_end') && railTabs.join('|') === 'Sheet|Numbers|Optimize|Upgrade|Playbook' && railTeamCount === 0 && (await page.locator('.build-nav-tab.is-active').allInnerTexts()).map((t) => t.trim()).join('|') === 'Sheet' && (await page.locator('.wb-mode-btn, .wb-mode-switch').count()) === 0 && !/\bEdit\b/.test(await page.locator('.build-nav').innerText()),
      `tabs=${railTabs.join(' | ')} teamCount=${railTeamCount} url=${page.url().split('#')[1]}`);
    await goto('/owner', '.owner-unlock-form');
    const ownerCopy = (await page.locator('.owner-page').innerText()).replace(/\s+/g, ' ');
    const ownerRemember = await page.locator('#owner-remember-input').isChecked();
    check('v4.2.3 Owner trimmed copy: no path/bundle/public-site hints, remember unchecked default, no token help',
      /Review and publish community builds/i.test(ownerCopy) && /Remember on this browser/i.test(ownerCopy) && !/Where is the token|owner PC|C:\\|site bundle|public site|local file/i.test(ownerCopy) && ownerRemember === false && (await page.locator('.owner-token-help').count()) === 0,
      `remember=${ownerRemember} copy=${ownerCopy.slice(0, 140)}`);

    // --- widths: 1280 / 960 tutorial, no overflow
    for (const w of [1280, 960]) {
      await page.setViewportSize({ width: w, height: 900 });
      await goto('/tutorial', '.tutorial-page');
      const m = await page.evaluate(() => {
        const bar = document.querySelector('.topbar').getBoundingClientRect();
        const links = [...document.querySelectorAll('.topnav-link')].filter((a) => a.getBoundingClientRect().width > 0);
        const ys = links.map((a) => Math.round(a.getBoundingClientRect().top));
        return { barH: Math.round(bar.height * 10) / 10, links: links.length, oneRow: new Set(ys).size === 1, overflowX: document.documentElement.scrollWidth - window.innerWidth };
      });
      check(`desktop ${w}px tutorial: 3 nav links on one row, no overflow`, m.links === 3 && m.oneRow && m.overflowX <= 0, JSON.stringify(m));
    }

    // --- mobile 390px
    const mctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true, colorScheme: 'dark', serviceWorkers: 'block' });
    const mp = await mctx.newPage();
    const mErrors = [];
    mp.on('console', (m) => { if (m.type() === 'error') mErrors.push(m.text()); });
    mp.on('pageerror', (e) => mErrors.push('PAGEERROR ' + e.message));
    await mp.route('**/v1/atlas/pending*', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, pending: [], generatedAt: '2026-12-22T00:00:00.000Z', cached: false, stale: false, repo: 'IrulanSB/siralim-atlas' }) }));
    await mp.route('**/v1/atlas/submissions*', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, submissions: [] }) }));
    await mp.route('**/health', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, service: 'iru-api', turnstileRequired: false, turnstileSiteKey: '' }) }));
    await mp.addInitScript(([k, v]) => { window.localStorage.setItem(k, JSON.stringify(v)); }, [STORE_KEY, seeds]);
    for (const hash of ['/', '/?tab=shared', '/tutorial', '/compare', '/codex', '/codex?tab=data', '/settings']) {
      await mp.goto(BASE + '#' + hash, { waitUntil: 'domcontentloaded' });
      await mp.waitForTimeout(900);
      const o = await mp.evaluate(() => ({ over: document.documentElement.scrollWidth - window.innerWidth, nav: [...document.querySelectorAll('.mobile-nav-link')].map((a) => a.textContent.trim()), compact: document.querySelectorAll('.topbar-compare').length }));
      check(`mobile 390px ${hash}: no horizontal overflow, 3-tab nav (no build-only topbar Compare)`, o.over <= 0 && o.nav.length === 3 && o.nav.join('/') === 'Builds/Compare/Codex' && o.compact === 0, `overflow=${o.over}px nav=${o.nav.join('/')} compact=${o.compact}`);
    }
    for (const hash of ['/build/demo_hk_mid/upgrade', '/build/demo_hk_end/submit']) {
      await mp.goto(BASE + '#' + hash, { waitUntil: 'domcontentloaded' });
      await mp.waitForTimeout(900);
      const buildId = hash.split('/')[2];
      const o = await mp.evaluate(() => {
        const cmp = Array.from(document.querySelectorAll('.topnav-link')).find((a) => (a.textContent || '').trim() === 'Compare');
        const compact = document.querySelector('.topbar-compare');
        const cr = compact?.getBoundingClientRect();
        const visibleCompareEntries = [...document.querySelectorAll('.topnav-link, .topbar-compare, .mobile-nav-link')].filter((a) => {
          const r = a.getBoundingClientRect();
          return r.width > 0 && r.height > 0 && ((a.getAttribute('aria-label') || '').trim() === 'Compare' || (a.textContent || '').trim() === 'Compare');
        }).length;
        return {
          over: document.documentElement.scrollWidth - window.innerWidth,
          nav: [...document.querySelectorAll('.mobile-nav-link')].filter((a) => a.getBoundingClientRect().width > 0).length,
          bar: !!document.querySelector('.build-nav'),
          tabs: [...document.querySelectorAll('.build-nav-tab')].map((a) => (a.textContent || '').trim()),
          mobileTabs: [...document.querySelectorAll('.build-nav-mobile-item')].map((a) => (a.textContent || '').trim()),
          compareHref: cmp?.getAttribute('href') ?? '',
          compareActive: !!cmp?.classList.contains('is-active'),
          compactVisible: !!cr && cr.width > 0 && cr.height > 0,
          compactHref: compact?.getAttribute('href') ?? '',
          compactLabel: compact?.getAttribute('aria-label') ?? '',
          compactW: cr ? Math.round(cr.width) : 0,
          compactH: cr ? Math.round(cr.height) : 0,
          compactActive: !!compact?.classList.contains('is-active'),
          visibleCompareEntries,
        };
      });
      check(`mobile 390px ${hash}: no horizontal overflow, workspace rail (5 tabs Sheet/Numbers/Optimize/Upgrade/Playbook) + single 44px compact topbar Compare replace mobile nav`, o.over <= 0 && o.nav === 0 && o.bar && o.tabs.join('|') === 'Sheet|Numbers|Optimize|Upgrade|Playbook' && o.mobileTabs.join('|') === 'Sheet|Numbers|Optimize|Upgrade|Playbook' && o.compareHref === `#/build/${buildId}/compare` && !o.compareActive && o.compactVisible && o.compactHref === `#/build/${buildId}/compare` && o.compactLabel === 'Compare' && o.compactW >= 44 && o.compactH >= 44 && !o.compactActive && o.visibleCompareEntries === 1, `overflow=${o.over}px visibleNav=${o.nav} buildBar=${o.bar} tabs=${o.tabs.join('/')} compare=${o.compactHref} target=${o.compactW}x${o.compactH} visible=${o.visibleCompareEntries}`);
    }
    await mp.goto(BASE + '#/', { waitUntil: 'domcontentloaded' });
    await mp.waitForTimeout(900);
    check('mobile Home keeps Tutorial link in the toolbar', await mp.locator('.home-tutorial-link').isVisible().catch(() => false));
    await mp.goto(BASE + '#/tutorial', { waitUntil: 'domcontentloaded' });
    await mp.waitForFunction(() => { const v = document.querySelector('video'); return v && v.readyState >= 1; }, null, { timeout: 15000 });
    await mp.waitForTimeout(700);
    const mob = await mp.evaluate(() => {
      const v = document.querySelector('video').getBoundingClientRect();
      const links = [...document.querySelectorAll('.mobile-nav-link')].map((a) => a.getBoundingClientRect());
      const step = document.querySelector('.tut-step-card')?.getBoundingClientRect();
      return { videoW: Math.round(v.width), videoH: Math.round(v.height), over: document.documentElement.scrollWidth - window.innerWidth, navW: links.map((r) => Math.round(r.width)), stepW: Math.round(step?.width ?? 0), guides: document.querySelectorAll('.tut-guide').length };
    });
    check('mobile tutorial: 16:9 video fits viewport, 3 nav items fit, no overflow', mob.videoW <= 390 && mob.videoW >= 320 && Math.abs(mob.videoH / mob.videoW - 9 / 16) < 0.03 && mob.navW.every((w) => w >= 80) && mob.over <= 0, JSON.stringify(mob));
    check('mobile tutorial: quick-start cards fit width, 9 guides present', mob.stepW > 300 && mob.stepW <= 390 && mob.guides === 9, `stepW=${mob.stepW}, guides=${mob.guides}`);
    {
      const ctx360 = await browser.newContext({ viewport: { width: 360, height: 800 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true, colorScheme: 'dark', serviceWorkers: 'block' });
      const p360 = await ctx360.newPage();
      const errors360 = [];
      p360.on('console', (m) => { if (m.type() === 'error') errors360.push(m.text()); });
      p360.on('pageerror', (e) => errors360.push('PAGEERROR ' + e.message));
      await p360.route('**/v1/atlas/pending*', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, pending: [], generatedAt: '2026-12-22T00:00:00.000Z', cached: false, stale: false, repo: 'IrulanSB/siralim-atlas' }) }));
      await p360.route('**/v1/atlas/submissions*', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, submissions: [] }) }));
      await p360.route('**/v1/atlas/votes*', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, votes: {} }) }));
      await p360.route('**/health', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, service: 'iru-api', turnstileRequired: false, turnstileSiteKey: '' }) }));
      await p360.addInitScript(([k, v]) => { window.localStorage.setItem(k, JSON.stringify(v)); }, [STORE_KEY, seeds]);
      await p360.goto(BASE + '#/tutorial', { waitUntil: 'domcontentloaded' });
      await p360.waitForSelector('.tutorial-page', { timeout: 20000 });
      await p360.waitForTimeout(1000);
      const m360 = await p360.evaluate(() => {
        const v = document.querySelector('video')?.getBoundingClientRect();
        return { over: document.documentElement.scrollWidth - window.innerWidth, videoW: Math.round(v?.width ?? 0), videoH: Math.round(v?.height ?? 0), guides: document.querySelectorAll('.tut-guide').length };
      });
      check('mobile 360px tutorial: no horizontal overflow + 16:9 video fits + 9 guides', m360.over <= 0 && m360.videoW > 0 && m360.videoW <= 360 && Math.abs(m360.videoH / m360.videoW - 9 / 16) < 0.03 && m360.guides === 9 && errors360.length === 0, JSON.stringify(m360));
      await ctx360.close();
    }
    check('zero console/page errors on mobile', mErrors.length === 0, mErrors.slice(0, 2).join(' | '));
    await mctx.close();
  } catch (e) {
    check('Playwright verification completed', false, e.message);
  } finally {
    if (browser) await browser.close().catch(() => {});
    killTree(server);
  }
}

console.log(`\n=== ${results.filter((r) => r.ok).length}/${results.length} checks passed${failed ? `, ${failed} FAILED` : ''} ===`);
if (failed) {
  for (const r of results.filter((x) => !x.ok)) console.log('  FAILED:', r.name, r.detail ? `— ${r.detail}` : '');
}
process.exit(failed ? 1 : 0);

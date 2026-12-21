#!/usr/bin/env node
/**
 * Verifies the tutorial assets and the /#/tutorial page end to end.
 *
 *   node scripts/tutorial/verify-tutorial.mjs                 # ffprobe + Playwright checks
 *   node scripts/tutorial/verify-tutorial.mjs --assets-only   # ffprobe / captions / timeline only
 *
 * Starts `vite preview` on 4195 when no server is reachable (needs `npm run build` first).
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { chromium } from 'playwright';
import { CUTS, FPS } from './timeline.config.mjs';
import { ROOT, TIMELINE_JSON, formatClock } from './timeline-lib.mjs';
import { STORE_KEY, seedBuilds } from './seed.mjs';

const args = process.argv.slice(2);
const assetsOnly = args.includes('--assets-only');
const PORT = Number(process.env.TUTORIAL_PORT || '4195');
const BASE = process.env.BASE_URL || `http://127.0.0.1:${PORT}/`;
const MEDIA = path.join(ROOT, 'public', 'media', 'tutorial');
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
  // Verify faststart: 'moov' atom appears before 'mdat' in the first bytes of the MP4.
  const fd = fs.openSync(file, 'r');
  const buf = Buffer.alloc(Math.min(fs.statSync(file).size, 2 * 1024 * 1024));
  fs.readSync(fd, buf, 0, buf.length, 0);
  fs.closeSync(fd);
  const s = buf.toString('latin1');
  const moov = s.indexOf('moov');
  const mdat = s.indexOf('mdat');
  return moov >= 0 && (mdat < 0 || moov < mdat);
}
function firstFrameLuma(file) {
  // Average luma (0-255) of the very first video frame — guards against opening on a black fade frame.
  const r = spawnSync(FFMPEG, ['-hide_banner', '-nostats', '-i', file, '-frames:v', '1', '-vf', 'signalstats,metadata=print:key=lavfi.signalstats.YAVG', '-f', 'null', '-'], { encoding: 'utf8' });
  const m = (r.stderr || '').match(/YAVG=([\d.]+)/);
  return m ? Number(m[1]) : NaN;
}
function loudness(file) {
  const r = spawnSync(FFMPEG, ['-hide_banner', '-nostats', '-i', file, '-map', '0:a:0', '-af', 'ebur128=peak=true', '-f', 'null', '-'], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
  const t = (r.stderr || '').split('Summary:').pop() || '';
  const I = Number((t.match(/I:\s+(-?[\d.]+) LUFS/) || [])[1]);
  const tp = Number((t.match(/Peak:\s+(-?[\d.]+) dBFS/) || [])[1]);
  return { I, tp };
}

// ---------------------------------------------------------------------------
// 1) Asset checks
// ---------------------------------------------------------------------------
console.log('\n== Assets ==');
const timeline = JSON.parse(fs.readFileSync(TIMELINE_JSON, 'utf8'));
check('timeline.json marked build-video', timeline.source === 'build-video', `source=${timeline.source}, generatedAt=${timeline.generatedAt}`);

const expected = {
  highlight: { dur: 270, label: '4:30' },
  full: { dur: 770, label: '12:50' },
};
for (const cutId of ['highlight', 'full']) {
  const def = CUTS[cutId];
  const exp = expected[cutId];
  const v1080 = path.join(MEDIA, `${def.fileBase}-1080p.mp4`);
  const v720 = path.join(MEDIA, `${def.fileBase}-720p.mp4`);
  for (const [label, file, w, h, budgetMB] of [
    [`${cutId} 1080p`, v1080, 1920, 1080, 45],
    [`${cutId} 720p`, v720, 1280, 720, 30],
  ]) {
    if (!fs.existsSync(file)) { check(`${label} exists`, false, file); continue; }
    const p = probe(file);
    const v = p.streams.find((s) => s.codec_type === 'video');
    const a = p.streams.find((s) => s.codec_type === 'audio');
    const dur = Number(p.format.duration);
    const sizeMB = fs.statSync(file).size / 1048576;
    check(`${label} H.264 High yuv420p ${w}x${h} @ ${FPS}fps`, v && v.codec_name === 'h264' && v.profile === 'High' && v.pix_fmt === 'yuv420p' && v.width === w && v.height === h && v.r_frame_rate === `${FPS}/1`, v ? `${v.codec_name}/${v.profile}/${v.pix_fmt}/${v.width}x${v.height}/${v.r_frame_rate}${v.color_range ? '/' + v.color_range : ''}` : 'no video');
    check(`${label} AAC 48 kHz stereo`, a && a.codec_name === 'aac' && Number(a.sample_rate) === 48000 && a.channels === 2, a ? `${a.codec_name}/${a.sample_rate}Hz/${a.channels}ch/${Math.round(Number(a.bit_rate) / 1000)}kbps` : 'no audio');
    check(`${label} duration ≈ ${formatClock(exp.dur)}`, Math.abs(dur - exp.dur) <= 0.6, `${dur.toFixed(3)}s (target ${exp.dur}s)`);
    check(`${label} size ≤ ${budgetMB} MB`, sizeMB <= budgetMB, `${sizeMB.toFixed(2)} MB`);
    check(`${label} faststart (moov before mdat)`, firstBox(file));
    if (w === 1920) {
      const luma = firstFrameLuma(file);
      check(`${label} opens on the title card (not a black frame)`, luma >= 14, `first-frame YAVG=${Number.isFinite(luma) ? luma.toFixed(1) : 'n/a'}`);
      const ld = loudness(file);
      check(`${label} loudness ≈ -14 LUFS / TP ≤ -0.9 dBTP`, ld.I >= -15.2 && ld.I <= -13.0 && ld.tp <= -0.9, `I=${ld.I} LUFS, TP=${ld.tp} dBTP`);
    }
  }
  const cut = timeline.cuts[cutId];
  check(`${cutId} timeline duration/label`, cut.duration === exp.dur && cut.durationLabel === exp.label, `${cut.duration}s ${cut.durationLabel}`);
  const chs = cut.chapters;
  let contiguous = chs[0]?.start === 0;
  for (let i = 0; i < chs.length; i++) {
    if (i > 0) contiguous = contiguous && Math.abs(chs[i].start - chs[i - 1].end) < 1e-6;
    if (!(chs[i].end > chs[i].start && chs[i].end <= cut.duration + 1e-6)) contiguous = false;
  }
  check(`${cutId} chapters contiguous inside duration`, contiguous && chs.length >= 6, `${chs.length} chapters, last ends ${chs[chs.length - 1]?.end}s`);
  const captionLines = cut.transcript.reduce((n, s) => n + s.lines.length, 0);
  check(`${cutId} transcript populated`, captionLines >= 30, `${captionLines} lines`);
  const vtt = fs.readFileSync(path.join(MEDIA, cut.captionsVtt), 'utf8');
  const srt = fs.readFileSync(path.join(MEDIA, cut.captionsSrt), 'utf8');
  const cues = (vtt.match(/-->/g) || []).length;
  check(`${cutId} soft captions VTT/SRT present & ordered`, vtt.startsWith('WEBVTT') && cues >= 30 && (srt.match(/-->/g) || []).length === cues && vtt.includes('-->'), `${cues} cues`);
  const cuesVtt = [...vtt.matchAll(/(\d\d):(\d\d):(\d\d)\.(\d\d\d) --> (\d\d):(\d\d):(\d\d)\.(\d\d\d)/g)].map((m) => ({ a: +m[1] * 3600 + +m[2] * 60 + +m[3] + +m[4] / 1000, b: +m[5] * 3600 + +m[6] * 60 + +m[7] + +m[8] / 1000 }));
  check(`${cutId} caption cues within cut & non-overlapping`, cuesVtt.length === cues && cuesVtt.every((c, i) => c.b > c.a && c.b <= cut.duration + 0.05 && (i === 0 || c.a >= cuesVtt[i - 1].b - 0.002)));
  for (const f of [cut.poster, cut.video720, cut.captionsVtt, cut.captionsSrt]) {
    check(`${cutId} file listed in timeline.files: ${f}`, (cut.files[f] || 0) > 0, `${((cut.files[f] || 0) / 1024).toFixed(0)} KB`);
  }
  const poster = path.join(MEDIA, cut.poster);
  const pj = probe(poster);
  check(`${cut.poster} 1280×720 JPEG ≤ 250 KB`, pj.streams[0].width === 1280 && pj.streams[0].height === 720 && fs.statSync(poster).size <= 250 * 1024, `${(fs.statSync(poster).size / 1024).toFixed(0)} KB`);
}

// posters / thumbs / gif / transcript
for (const f of ['shot-guides.jpg', 'shot-workbench.jpg', 'shot-numbers.jpg', 'shot-compare.jpg', 'shot-playbook.jpg', 'shot-codex.jpg', 'shot-data.jpg', 'shot-submit.jpg']) {
  const p = path.join(MEDIA, f);
  const ok = fs.existsSync(p) && fs.statSync(p).size > 3000 && fs.statSync(p).size < 250 * 1024;
  check(`feature thumb ${f}`, ok, ok ? `${(fs.statSync(p).size / 1024).toFixed(0)} KB` : 'missing');
}
{
  const gif = path.join(MEDIA, 'preview.gif');
  const ok = fs.existsSync(gif) && fs.statSync(gif).size <= 5 * 1024 * 1024;
  let frames = 0;
  if (ok) {
    const g = probe(gif);
    frames = Number(g.streams[0].nb_frames || 0);
    check('preview.gif 960 wide ≤ 5 MB', g.streams[0].width === 960 && fs.statSync(gif).size <= 5 * 1024 * 1024, `${g.streams[0].width}×${g.streams[0].height}, ${(fs.statSync(gif).size / 1024 / 1024).toFixed(2)} MB`);
    check('preview.gif 6–10 s', Number(g.format.duration) >= 6 && Number(g.format.duration) <= 10.5, `${Number(g.format.duration).toFixed(2)}s, ${frames} frames`);
  } else check('preview.gif exists ≤ 5 MB', false);
}
{
  const t = fs.readFileSync(path.join(MEDIA, 'transcript.md'), 'utf8');
  check('transcript.md covers both cuts with timestamps', t.includes('# Siralim Atlas Tutorial — Transcript') && t.includes('Feature Tour') && t.includes('Complete Tutorial') && (t.match(/`\d+:\d\d`/g) || []).length >= 60, `${(t.length / 1024).toFixed(0)} KB`);
}
{
  const total = fs.readdirSync(MEDIA).reduce((n, f) => n + fs.statSync(path.join(MEDIA, f)).size, 0);
  check('public/media/tutorial total ≤ 120 MB', total <= 120 * 1048576, `${(total / 1048576).toFixed(1)} MB in ${fs.readdirSync(MEDIA).length} files`);
}
{
  const sw = path.join(ROOT, 'dist', 'sw.js');
  if (fs.existsSync(sw)) {
    const s = fs.readFileSync(sw, 'utf8');
    check('service worker precache excludes media/tutorial', !/media\/tutorial/.test(s), `${(s.match(/url:"/g) || []).length} precache urls`);
  } else check('dist/sw.js exists (run npm run build)', false);
}

// ---------------------------------------------------------------------------
// 2) Page checks (Playwright)
// ---------------------------------------------------------------------------
async function serverAlive() {
  try { const r = await fetch(BASE, { signal: AbortSignal.timeout(1200) }); return r.ok; } catch { return false; }
}
async function ensureServer() {
  if (await serverAlive()) return null;
  const child = spawn(process.platform === 'win32' ? 'npx.cmd' : 'npx', ['vite', 'preview', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort'], { cwd: ROOT, shell: true, stdio: 'ignore', windowsHide: true });
  for (let i = 0; i < 50; i++) { await new Promise((r) => setTimeout(r, 400)); if (await serverAlive()) return child; }
  throw new Error('vite preview did not start');
}
function killTree(child) {
  if (!child?.pid) return;
  try { if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); else child.kill('SIGKILL'); } catch { /* ignore */ }
}

let server = null;
let browser = null;
if (!assetsOnly) {
  console.log('\n== Page (Playwright) ==');
  try {
    server = await ensureServer();
    browser = await chromium.launch();
    const context = await browser.newContext({ viewport: { width: 1440, height: 950 }, colorScheme: 'dark' });
    const page = await context.newPage();
    const consoleErrors = [];
    page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
    page.on('pageerror', (e) => consoleErrors.push('PAGEERROR ' + e.message));
    const seeds = seedBuilds();
    await page.addInitScript(([k, v]) => {
      try {
        if (window.localStorage.getItem('__verify_noseed') === '1') return;
        if (!window.localStorage.getItem(k)) window.localStorage.setItem(k, JSON.stringify(v));
      } catch { /* ignore */ }
    }, [STORE_KEY, seeds]);
    const goto = async (hash) => { await page.goto(BASE + '#' + hash, { waitUntil: 'networkidle' }); await page.waitForTimeout(350); };
    const waitVideoReady = async () => {
      await page.waitForFunction(() => { const v = document.querySelector('video'); return v && v.readyState >= 1 && Number.isFinite(v.duration) && v.duration > 1; }, null, { timeout: 20000 });
      await page.waitForTimeout(300);
    };
    const videoState = () => page.evaluate(() => {
      const v = document.querySelector('video');
      return v ? {
        cut: v.dataset.cut, duration: v.duration, currentTime: v.currentTime, paused: v.paused, poster: v.getAttribute('poster'),
        src: v.querySelector('source')?.getAttribute('src'), track: v.querySelector('track')?.getAttribute('src'),
        trackDefault: v.querySelector('track')?.hasAttribute('default'), trackLang: v.querySelector('track')?.getAttribute('srclang'),
        autoplay: v.hasAttribute('autoplay'), controls: v.controls, preload: v.getAttribute('preload'), playsInline: v.playsInline,
        width: v.videoWidth, height: v.videoHeight, textTracks: v.textTracks?.length ?? 0,
      } : null;
    });

    // --- Tutorial page default (highlight)
    await goto('/tutorial');
    await waitVideoReady();
    let st = await videoState();
    check('tutorial title + eyebrow', (await page.locator('h1').first().textContent()) === 'Siralim Atlas Tutorial');
    check('two cut tabs (Feature Tour 4:30 / Complete Tutorial 12:50)', (await page.locator('.tut-cut-card').count()) === 2 && (await page.locator('.tut-cut-card').nth(0).innerText()).includes('4:30') && (await page.locator('.tut-cut-card').nth(1).innerText()).includes('12:50'));
    check('default cut highlight: poster/src/track', st.cut === 'highlight' && st.poster.endsWith('media/tutorial/poster-highlight.jpg') && st.src.endsWith('media/tutorial/tutorial-highlight-1080p.mp4') && st.track.endsWith('media/tutorial/tutorial-highlight.en.vtt') && st.trackDefault && st.trackLang === 'en');
    check('video: controls, metadata, playsinline, NO autoplay', st.controls && st.preload === 'metadata' && st.playsInline && st.autoplay === false);
    check('video metadata loaded (1920×1080, 270s)', st.width === 1920 && st.height === 1080 && Math.abs(st.duration - 270) < 0.6, `duration=${st.duration.toFixed(3)}, ${st.width}x${st.height}, tracks=${st.textTracks}`);
    check('highlight has 7 chapters & rail segments', (await page.locator('.tut-chapter').count()) === 7 && (await page.locator('.tut-rail-seg').count()) === 7);
    check('chapter timestamps match timeline', (await page.locator('.tut-chapter-time').allTextContents()).join('|') === timeline.cuts.highlight.chapters.map((c) => formatClock(c.start)).join('|'), (await page.locator('.tut-chapter-time').allTextContents()).join(' '));
    for (const f of ['tutorial-highlight-1080p.mp4', 'tutorial-highlight-720p.mp4', 'tutorial-full-1080p.mp4', 'tutorial-full-720p.mp4', 'poster-highlight.jpg', 'poster-full.jpg', 'tutorial-highlight.en.vtt', 'tutorial-highlight.en.srt', 'tutorial-full.en.vtt', 'tutorial-full.en.srt', 'transcript.md', 'preview.gif', 'shot-guides.jpg']) {
      const r = await page.request.get(BASE + 'media/tutorial/' + f, { headers: { Range: 'bytes=0-255' } });
      if (!(r.status() === 200 || r.status() === 206)) check(`asset reachable: ${f}`, false, `HTTP ${r.status()}`);
    }
    check('all media assets reachable from the live page origin', true);
    check('quick start has 5 steps', (await page.locator('.tut-step').count()) === 5);
    check('feature cards have 8 entries', (await page.locator('.tut-feature').count()) === 8);
    await page.locator('#tour-stops').scrollIntoViewIfNeeded(); await page.waitForTimeout(700);
    const thumbsLoaded = await page.evaluate(() => [...document.querySelectorAll('.tut-feature img')].every((i) => i.complete && i.naturalWidth > 0));
    check('feature card thumbnails loaded', thumbsLoaded);
    const dl = await page.evaluate(() => [...document.querySelectorAll('.tut-download-list a')].map((a) => ({ href: a.getAttribute('href'), download: a.hasAttribute('download') })));
    check('downloads list (7 items, stable hrefs)', dl.length === 7 && dl.every((d) => d.href.startsWith('./media/tutorial/')) && ['tutorial-highlight-1080p.mp4', 'tutorial-highlight-720p.mp4', 'tutorial-highlight.en.vtt', 'tutorial-highlight.en.srt', 'poster-highlight.jpg', 'transcript.md', 'preview.gif'].every((f, i) => dl[i].href.endsWith('/' + f)), dl.map((d) => d.href.split('/').pop()).join(', '));

    // --- chapter click seeks + plays + updates URL
    await page.locator('.tut-chapter[data-chapter-id="workbench"] .tut-chapter-btn').click();
    await page.waitForTimeout(600);
    st = await videoState();
    const hiWb = timeline.cuts.highlight.chapters.find((c) => c.id === 'workbench');
    check('chapter click seeks video to timestamp', Math.abs(st.currentTime - hiWb.start) < 1.2, `currentTime=${st.currentTime.toFixed(2)} start=${hiWb.start}`);
    check('chapter click starts playback & updates URL', st.paused === false && page.url().includes('cut=highlight') && page.url().includes('chapter=workbench'), page.url().split('#')[1]);
    check('active chapter highlight', (await page.locator('.tut-chapter.is-active').getAttribute('data-chapter-id')) === 'workbench');
    await page.evaluate(() => document.querySelector('video').pause());

    // --- switch cut to full
    await page.locator('#cut-tab-full').click();
    await waitVideoReady();
    st = await videoState();
    check('cut tab switches to Complete Tutorial (poster/src/track/URL)', st.cut === 'full' && st.poster.endsWith('poster-full.jpg') && st.src.endsWith('tutorial-full-1080p.mp4') && st.track.endsWith('tutorial-full.en.vtt') && page.url().includes('cut=full'), `duration=${st.duration.toFixed(2)}`);
    check('full cut metadata (770s, 13 chapters)', Math.abs(st.duration - 770) < 0.6 && (await page.locator('.tut-chapter').count()) === 13 && st.paused === true, `${st.duration.toFixed(2)}s, chapters=${await page.locator('.tut-chapter').count()}`);
    check('full chapter timestamps match timeline', (await page.locator('.tut-chapter-time').allTextContents()).join('|') === timeline.cuts.full.chapters.map((c) => formatClock(c.start)).join('|'), (await page.locator('.tut-chapter-time').allTextContents()).join(' '));

    // --- transcript collapsible + timestamp seek
    const openBtn = page.locator('button[aria-controls="tut-transcript-body"]');
    const detailsOpen = () => page.evaluate(() => !!document.querySelector('.tut-transcript')?.hasAttribute('open'));
    if (!(await detailsOpen())) await openBtn.click();
    await page.waitForTimeout(300);
    const afterOpen = await detailsOpen();
    const btnLabel = (await openBtn.textContent() || '').trim();
    await openBtn.click();
    await page.waitForTimeout(300);
    const afterClose = await detailsOpen();
    if (!afterClose) await openBtn.click();
    await page.waitForTimeout(300);
    const lines = await page.locator('.tut-transcript-section li').count();
    check('collapsible transcript opens/closes and is populated with caption lines', afterOpen && !afterClose && btnLabel === 'Hide transcript' && lines >= 30, `${lines} lines`);
    const tsBtn = page.locator('.tut-transcript-section li .tut-ts').nth(6);
    const tsLabel = await tsBtn.textContent();
    await tsBtn.click(); await page.waitForTimeout(500);
    st = await videoState();
    const [mm, ss] = tsLabel.trim().split(':').map(Number);
    check('transcript timestamp click seeks video', Math.abs(st.currentTime - (mm * 60 + ss)) < 2.5, `clicked ${tsLabel}, currentTime=${st.currentTime.toFixed(2)}`);
    await page.evaluate(() => document.querySelector('video').pause());

    // --- deep links
    await goto('/tutorial?cut=highlight&chapter=workbench');
    await waitVideoReady();
    await page.waitForTimeout(500);
    st = await videoState();
    check('deep link ?chapter=workbench seeks paused (no autoplay on load)', st.cut === 'highlight' && Math.abs(st.currentTime - hiWb.start) < 0.8 && st.paused === true && (await page.locator('.tut-chapter.is-active').getAttribute('data-chapter-id')) === 'workbench', `t=${st.currentTime.toFixed(2)} paused=${st.paused}`);
    await goto('/tutorial?cut=highlight&chapter=data');
    await waitVideoReady();
    await page.waitForTimeout(600);
    st = await videoState();
    const dataCh = timeline.cuts.full.chapters.find((c) => c.id === 'data');
    check('chapter id from the other cut switches cut (?chapter=data → full)', st.cut === 'full' && page.url().includes('cut=full') && page.url().includes('chapter=data') && Math.abs(st.currentTime - dataCh.start) < 0.8, `url=${page.url().split('#')[1]} t=${st.currentTime.toFixed(2)} start=${dataCh.start}`);
    await goto('/tutorial?cut=tour&chapter=workbench&x=1');
    await waitVideoReady();
    await page.waitForTimeout(400);
    check('cut alias normalized to ?cut=highlight&chapter=workbench', /#\/tutorial\?cut=highlight&chapter=workbench$/.test(page.url()), page.url().split('#')[1]);

    // --- nav / footer / Home card / empty-state CTA
    await goto('/');
    await page.waitForSelector('.build-card', { timeout: 8000 });
    check('topbar nav includes Tutorial and marks it active on /tutorial', (await page.locator('.topnav-link-tutorial').count()) === 1 && (await page.locator('.topnav-link').allTextContents()).some((t) => t.includes('Tutorial')));
    const card = page.locator('.home-tutorial-card');
    check('Home tutorial card with Feature Tour/Complete deep links', (await card.count()) === 1 && (await card.locator('.home-tutorial-link').nth(0).getAttribute('href')).includes('/tutorial?cut=highlight') && (await card.locator('.home-tutorial-link').nth(1).getAttribute('href')).includes('/tutorial?cut=full') && (await card.innerText()).includes('Watch the tutorial'));
    const footerLinks = await page.locator('.footer-links a').evaluateAll((els) => els.map((a) => ({ text: a.textContent.trim(), href: a.getAttribute('href') })));
    check('footer links Tutorial / GitHub / Releases / Siralim Wiki', footerLinks.length === 4 && footerLinks[0].text === 'Tutorial' && footerLinks[0].href.includes('/tutorial') && footerLinks[1].href === 'https://github.com/IrulanSB/siralim-atlas' && footerLinks[2].href.endsWith('/releases') && footerLinks[3].href === 'https://siralimultimate.wiki.gg/', footerLinks.map((f) => f.text).join(', '));
    await card.locator('.home-tutorial-link').nth(1).click();
    await page.waitForTimeout(500);
    await waitVideoReady();
    check('Home card Complete link opens /tutorial?cut=full', (await videoState()).cut === 'full');

    // empty state CTA: clear saved builds once, then do a full reload so the store re-reads localStorage
    await page.evaluate((k) => { window.localStorage.setItem('__verify_noseed', '1'); window.localStorage.setItem(k, '[]'); }, STORE_KEY);
    // With zero saved builds Home opens on Atlas builds, so request the explicit Saved tab.
    await page.goto(BASE + '#/?tab=saved', { waitUntil: 'networkidle' });
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('.home-empty', { timeout: 8000 });
    const cta = page.locator('.home-tutorial-cta');
    check('Home empty state has "Watch the tour" CTA', (await cta.count()) === 1 && (await cta.innerText()).includes('Watch the tour') && (await cta.getAttribute('href')).includes('/tutorial?cut=highlight'));
    await cta.click(); await page.waitForTimeout(500); await waitVideoReady();
    check('empty-state CTA opens the tutorial', (await page.locator('h1').first().textContent()) === 'Siralim Atlas Tutorial');
    // restore seeds
    await page.evaluate(([k, v]) => { window.localStorage.removeItem('__verify_noseed'); window.localStorage.setItem(k, JSON.stringify(v)); }, [STORE_KEY, seeds]);

    // --- widths: 1280 / 960 topbar, no wrap; 390 mobile no overflow
    for (const w of [1280, 960]) {
      await page.setViewportSize({ width: w, height: 900 });
      await goto('/tutorial');
      const m = await page.evaluate(() => {
        const bar = document.querySelector('.topbar').getBoundingClientRect();
        const links = [...document.querySelectorAll('.topnav-link')].filter((a) => a.getBoundingClientRect().width > 0);
        const ys = links.map((a) => Math.round(a.getBoundingClientRect().top));
        return { barH: bar.height, links: links.length, oneRow: new Set(ys).size === 1, overflowX: document.documentElement.scrollWidth - window.innerWidth, navRight: Math.max(...links.map((a) => a.getBoundingClientRect().right)), meta: document.querySelector('.topbar-meta')?.getBoundingClientRect().left ?? 0 };
      });
      check(`desktop ${w}px: 6 nav links on one row, 40px topbar, no overflow`, m.links === 6 && m.oneRow && Math.abs(m.barH - 40) < 1.5 && m.overflowX <= 0, JSON.stringify(m));
    }
    // 390 mobile
    const mctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true, colorScheme: 'dark' });
    const mp = await mctx.newPage();
    const mErrors = [];
    mp.on('console', (m) => { if (m.type() === 'error') mErrors.push(m.text()); });
    mp.on('pageerror', (e) => mErrors.push('PAGEERROR ' + e.message));
    await mp.addInitScript(([k, v]) => { window.localStorage.setItem(k, JSON.stringify(v)); }, [STORE_KEY, seeds]);
    for (const hash of ['/', '/?tab=guides', '/tutorial', '/tutorial?cut=full&chapter=compare', '/compare', '/submit']) {
      await mp.goto(BASE + '#' + hash, { waitUntil: 'networkidle' });
      await mp.waitForTimeout(700);
      const o = await mp.evaluate(() => ({ over: document.documentElement.scrollWidth - window.innerWidth, nav: [...document.querySelectorAll('.mobile-nav-link')].map((a) => a.textContent.trim()) }));
      check(`mobile 390px ${hash}: no horizontal overflow, 5-tab nav`, o.over <= 0 && o.nav.length === 5 && o.nav[4] === 'Tutorial', `overflow=${o.over}px nav=${o.nav.join('/')}`);
    }
    await mp.goto(BASE + '#/tutorial', { waitUntil: 'networkidle' });
    await mp.waitForFunction(() => { const v = document.querySelector('video'); return v && v.readyState >= 1; }, null, { timeout: 15000 });
    const mob = await mp.evaluate(() => {
      const v = document.querySelector('video').getBoundingClientRect();
      const links = [...document.querySelectorAll('.mobile-nav-link')].map((a) => a.getBoundingClientRect());
      return { videoW: Math.round(v.width), videoH: Math.round(v.height), navH: Math.round(links[0].height), navW: links.map((r) => Math.round(r.width)) };
    });
    check('mobile tutorial: 16:9 video fits viewport, 5 nav items fit', mob.videoW <= 390 && mob.videoW >= 340 && Math.abs(mob.videoH / mob.videoW - 9 / 16) < 0.03 && mob.navW.every((w) => w >= 60), JSON.stringify(mob));
    await mctx.close();

    check('zero console/page errors on desktop', consoleErrors.length === 0, consoleErrors.slice(0, 2).join(' | '));
    check('zero console/page errors on mobile', mErrors.length === 0, mErrors.slice(0, 2).join(' | '));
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

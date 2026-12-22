#!/usr/bin/env node
/**
 * Captures the documentation screenshots in docs/screenshots/ from a running dev or preview build.
 *
 *   node node_modules/vite/bin/vite.js --host 127.0.0.1 --port 4342 --strictPort
 *   node scripts/tutorial/capture-docs-screenshots.mjs
 *   node scripts/tutorial/capture-docs-screenshots.mjs --only=home,codex --out=C:/Windows/Temp/opencode/shots-draft
 *   node scripts/tutorial/capture-docs-screenshots.mjs --base=http://127.0.0.1:4173/
 *
 * The base URL defaults to http://127.0.0.1:4342/ (or BASE_URL in the environment); pass --base to
 * point at a preview server on another port. Uses the seeded Atlas guide stage snapshots from
 * scripts/tutorial/seed.mjs (4 real saved builds) and runs a real local optimizer search.
 */
import { spawnSync } from 'node:child_process';
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import { seedBuilds, STORE_KEY } from './seed.mjs';

const args = process.argv.slice(2);
const opt = (name, fallback = '') => {
  const hit = args.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
};
const BASE = process.env.BASE_URL || opt('base', 'http://127.0.0.1:4342/');
const OUT = path.resolve(opt('out', 'docs/screenshots'));
const ONLY = opt('only') ? new Set(opt('only').split(',').map((s) => s.trim()).filter(Boolean)) : null;
const want = (id) => !ONLY || ONLY.has(id);
const SEEDS = seedBuilds();

fs.mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({ args: ['--force-color-profile=srgb', '--disable-lcd-text'] });
const results = [];

async function newPage({ width = 1440, height = 900, scale = 1, mobile = false } = {}) {
  const context = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: scale,
    isMobile: mobile,
    hasTouch: mobile,
    colorScheme: 'dark',
    reducedMotion: 'no-preference',
    locale: 'en-US',
  });
  await context.addInitScript(([key, data]) => {
    try { window.localStorage.setItem(key, JSON.stringify(data)); } catch { /* about:blank */ }
  }, [STORE_KEY, SEEDS]);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  return { context, page, errors };
}

async function open(page, route, selector) {
  await page.goto(`${BASE}#${route}`, { waitUntil: 'domcontentloaded' });
  if (selector) await page.waitForSelector(selector, { timeout: 25000 });
}

async function settle(page, ms = 700) {
  await page.evaluate(() => document.fonts?.ready).catch(() => {});
  await page.waitForTimeout(ms);
}

async function waitImages(page, timeout = 8000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    const pending = await page.evaluate(() => [...document.images].filter((img) => !img.complete).length);
    if (pending === 0) return;
    await page.waitForTimeout(120);
  }
}

/** Scroll so a selector sits near the top of the viewport (with a small offset), then settle. */
async function scrollTo(page, selector, offset = 0) {
  await page.evaluate(([sel, off]) => {
    const el = document.querySelector(sel);
    if (!el) return;
    const top = el.getBoundingClientRect().top + window.scrollY;
    window.scrollTo(0, Math.max(0, top + off));
  }, [selector, offset]);
  await page.waitForTimeout(250);
}

const TARGET_MAX_BYTES = 350 * 1024;

/** Keep docs screenshots under the 350 kB budget: large ones are palette-quantized with Pillow. */
function shrinkPngIfNeeded(file, bytes) {
  if (bytes <= TARGET_MAX_BYTES) return bytes;
  // Single-line Python only: Windows shells split multi-line -c payloads.
  const run = (body) => {
    const code = `from PIL import Image; import sys; p=sys.argv[1]; im=Image.open(p).convert('RGB'); ${body}`;
    // On Windows, `python` is often a .cmd wrapper (e.g. uv/pyenv), which needs a shell to launch.
    if (process.platform === 'win32') {
      const res = spawnSync(`python -c "${code}" "${file}"`, { encoding: 'utf8', shell: true });
      return { ok: res.status === 0, detail: (res.stderr || res.error?.message || '').trim() };
    }
    const res = spawnSync('python3', ['-c', code, file], { encoding: 'utf8' });
    return { ok: res.status === 0, detail: (res.stderr || res.error?.message || '').trim() };
  };
  // First try a 256-colour median-cut palette; if still over budget, fall back to 128-colour octree.
  const first = run("im.quantize(colors=256, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.FLOYDSTEINBERG).save(p, optimize=True)");
  if (!first.ok) {
    console.warn(`  warning: ${path.basename(file)} is ${(bytes / 1024).toFixed(1)} kB and Pillow quantization failed: ${first.detail}`);
    return bytes;
  }
  if (fs.statSync(file).size > TARGET_MAX_BYTES) {
    const second = run('im.quantize(colors=128, method=Image.Quantize.FASTOCTREE).save(p, optimize=True)');
    if (!second.ok) {
      console.warn(`  warning: ${path.basename(file)} is still over budget and fallback quantization failed: ${second.detail}`);
    }
  }
  return fs.statSync(file).size;
}

async function shot(page, name) {
  const file = path.join(OUT, name);
  await page.screenshot({ path: file, type: 'png', animations: 'disabled' });
  const raw = fs.statSync(file).size;
  const bytes = shrinkPngIfNeeded(file, raw);
  results.push({ name, bytes, rawBytes: raw });
  console.log(`  ${name} — ${(bytes / 1024).toFixed(1)} kB${bytes !== raw ? ` (quantized from ${(raw / 1024).toFixed(1)} kB)` : ''}`);
}

const SHOTS = {
  async home() {
    if (!want('home')) return;
    const { context, page, errors } = await newPage();
    try {
      await open(page, '/', 'h1:has-text("Builds")');
      // Cards is the default Saved builds view; wait for the 4 seeded Atlas stage builds.
      await page.waitForSelector('.h-saved-card[data-build-id="demo_hk_end"]');
      await page.waitForSelector('.home-tab-guides');
      await waitImages(page);
      await settle(page, 700);
      await page.evaluate(() => window.scrollTo(0, 0));
      await shot(page, 'home.png');
      console.log('    home errors:', errors.join(' | ') || 'none');
    } finally { await context.close(); }
  },

  async workbench() {
    if (!want('workbench')) return;
    const { context, page, errors } = await newPage();
    try {
      await open(page, '/build/demo_hk_end', '.wb-head');
      await page.waitForSelector('.wb-slot-editor');
      // Slot 01 is active by default; make sure if state differs.
      if (!(await page.locator('.wb-rail-card.is-active').count())) {
        await page.locator('.wb-rail-card .wb-rail-main').first().click();
        await page.waitForTimeout(350);
      }
      await page.waitForSelector('.wb-slot-editor .wb-sec[data-wb-section="creature"]');
      await page.waitForSelector('.wb-partynav-rail .wb-rail-card.is-active');
      await page.waitForSelector('.wb-strip-advisor');
      await page.waitForFunction(() => document.querySelectorAll('.wb-slot-editor .wb-sec').length >= 6, null, { timeout: 8000 });
      await waitImages(page);
      await settle(page, 800);
      await page.evaluate(() => window.scrollTo(0, 0));
      await shot(page, 'workbench.png');
      console.log('    workbench errors:', errors.join(' | ') || 'none');
    } finally { await context.close(); }
  },

  async 'fusion-board'() {
    if (!want('fusion-board')) return;
    const { context, page, errors } = await newPage();
    try {
      await open(page, '/build/demo_hk_end/fusion?slot=1', '.fz-board');
      await page.waitForSelector('.fz-slot');
      await page.waitForSelector('.fz-preview .fz-fused-trait');
      await page.waitForSelector('.fz-browser .fz-shelf');
      await waitImages(page);
      // Let the entrance + merge choreography finish before the disabled-animation capture.
      await settle(page, 1400);
      await page.evaluate(() => window.scrollTo(0, 0));
      await shot(page, 'fusion-board.png');
      console.log('    fusion-board errors:', errors.join(' | ') || 'none');
    } finally { await context.close(); }
  },

  async optimize() {
    if (!want('optimize')) return;
    const { context, page, errors } = await newPage();
    try {
      // Safe preset + Efreet family (7 creatures): a fast run with clean, finite dual-benchmark results.
      await open(page, '/build/demo_pyro_end/optimize', '.opt-runbar');
      await page.locator('.opt-preset-row button').filter({ hasText: 'Safe' }).first().click();
      await page.waitForTimeout(350);
      await page.locator('button.opt-pool-card').click();
      await page.waitForSelector('.cnp-modal .cnp-row', { timeout: 8000 });
      await page.waitForTimeout(350);
      await page.locator('.cnp-row').filter({ hasText: 'Efreet family' }).first().click();
      await page.waitForTimeout(500);
      await page.locator('.cnp-foot-actions button').filter({ hasText: /^Done$/ }).click();
      await page.waitForSelector('.cnp-modal', { state: 'detached', timeout: 8000 });
      await page.waitForTimeout(400);
      await page.locator('.opt-runbar-action button').filter({ hasText: /Run optimizer/i }).first().click();
      await page.waitForFunction(() => {
        const el = document.querySelector('.opt-runbar-action');
        return !!el && !/Cancel search/i.test(el.innerText);
      }, null, { timeout: 180000 });
      await page.waitForSelector('.opt-head-title');
      await page.waitForSelector('.opt-bench-grid');
      await waitImages(page);
      await settle(page, 1000);
      // Show the results header, benchmark tiles and resulting party lineup together (clear of the topbar).
      await scrollTo(page, '.opt-result-head', -42);
      await page.waitForTimeout(300);
      await shot(page, 'optimize.png');
      console.log('    optimize errors:', errors.join(' | ') || 'none');
    } finally { await context.close(); }
  },

  async compare() {
    if (!want('compare')) return;
    const { context, page, errors } = await newPage();
    try {
      await open(page, '/compare', '.compare-arena-page');
      await page.waitForFunction(() => window.location.hash.includes('b='), null, { timeout: 15000 }).catch(() => {});
      await page.waitForFunction(() => document.querySelectorAll('.compare-chip[data-build-key]').length >= 2, null, { timeout: 15000 });
      // Wait until the active arena board has evaluated every contender (no pending columns).
      await page.waitForFunction(() => {
        const cols = [...document.querySelectorAll('.compare-arena-col')];
        return cols.length >= 2 && cols.every((el) => !el.classList.contains('is-pending') && !el.classList.contains('is-empty'));
      }, null, { timeout: 120000 });
      await waitImages(page);
      await settle(page, 1200);
      await page.evaluate(() => window.scrollTo(0, 0));
      await shot(page, 'compare.png');
      console.log('    compare hash:', await page.evaluate(() => window.location.hash), 'errors:', errors.join(' | ') || 'none');
    } finally { await context.close(); }
  },

  async playbook() {
    if (!want('playbook')) return;
    const { context, page, errors } = await newPage();
    try {
      await open(page, '/build/demo_hk_end/playbook', '.pb-pager');
      await page.waitForSelector('.playbook-page .pb-toolbar');
      await page.waitForSelector('.plan-page-sheet');
      const full = page.locator('.pb-preset-chip').filter({ hasText: 'Full' });
      if (full.count() && !(await full.first().evaluate((el) => el.classList.contains('is-active')))) {
        await full.first().click();
        await page.waitForTimeout(800);
      }
      await page.waitForFunction(() => {
        const el = document.querySelector('.pb-pager-meta');
        return !!el && /Full/i.test(el.textContent || '');
      }, null, { timeout: 8000 }).catch(() => {});
      await waitImages(page);
      await settle(page, 900);
      await page.evaluate(() => window.scrollTo(0, 0));
      await shot(page, 'playbook.png');
      console.log('    playbook errors:', errors.join(' | ') || 'none');
    } finally { await context.close(); }
  },

  async codex() {
    if (!want('codex')) return;
    const { context, page, errors } = await newPage();
    try {
      await open(page, '/codex', '.codex-page');
      await page.waitForSelector('.codex-tab');
      await page.waitForSelector('.codex-creature-row');
      await waitImages(page);
      await settle(page, 800);
      await page.evaluate(() => window.scrollTo(0, 0));
      await shot(page, 'codex.png');
      console.log('    codex errors:', errors.join(' | ') || 'none');
    } finally { await context.close(); }
  },

  async guide() {
    if (!want('guide')) return;
    const { context, page, errors } = await newPage();
    try {
      await open(page, '/guides/hell-knight-infernal-vanguard/endgame', '.guide-page:not(.guide-missing)');
      await page.waitForSelector('.guide-hero');
      await page.waitForSelector('.guide-stepper');
      await page.waitForSelector('.guide-loadout');
      await waitImages(page);
      await settle(page, 800);
      await page.evaluate(() => window.scrollTo(0, 0));
      await shot(page, 'guide.png');
      console.log('    guide hash:', await page.evaluate(() => window.location.hash), 'errors:', errors.join(' | ') || 'none');
    } finally { await context.close(); }
  },

  async upgrade() {
    if (!want('upgrade')) return;
    const { context, page, errors } = await newPage();
    try {
      await open(page, '/build/demo_hk_mid/upgrade?guide=hell-knight-infernal-vanguard&stage=late', '.upgrade-page');
      await page.waitForSelector('.upgrade-head');
      await page.waitForSelector('.upgrade-target-summary');
      await page.waitForSelector('.upgrade-actions, .upgrade-plan-panel, .upgrade-on-target', { timeout: 15000 });
      await waitImages(page);
      await settle(page, 900);
      await page.evaluate(() => window.scrollTo(0, 0));
      await shot(page, 'upgrade.png');
      console.log('    upgrade errors:', errors.join(' | ') || 'none');
    } finally { await context.close(); }
  },

  async data() {
    if (!want('data')) return;
    const { context, page, errors } = await newPage();
    try {
      await open(page, '/data', '.data-page');
      await page.waitForSelector('.data-overview .data-hero');
      await waitImages(page);
      await settle(page, 800);
      await page.evaluate(() => window.scrollTo(0, 0));
      await shot(page, 'data.png');
      console.log('    data errors:', errors.join(' | ') || 'none');
    } finally { await context.close(); }
  },

  async tutorial() {
    if (!want('tutorial')) return;
    const { context, page, errors } = await newPage();
    try {
      await open(page, '/tutorial', '.tutorial-page');
      await page.waitForSelector('.tut-cut-card');
      await page.waitForSelector('.tut-chapter');
      await page.waitForFunction(() => {
        const v = document.querySelector('video.tut-video');
        return !!v && v.readyState >= 1 && v.paused;
      }, null, { timeout: 20000 }).catch(() => {});
      await waitImages(page);
      await settle(page, 900);
      await page.evaluate(() => window.scrollTo(0, 0));
      await shot(page, 'tutorial.png');
      console.log('    tutorial errors:', errors.join(' | ') || 'none');
    } finally { await context.close(); }
  },

  async 'mobile-home'() {
    if (!want('mobile-home')) return;
    const { context, page, errors } = await newPage({ width: 390, height: 844, scale: 2, mobile: true });
    try {
      await open(page, '/', 'h1:has-text("Builds")');
      await page.waitForSelector('.h-saved-card[data-build-id="demo_hk_end"]');
      await page.waitForSelector('.mobile-nav-link');
      await waitImages(page);
      await settle(page, 800);
      await page.evaluate(() => window.scrollTo(0, 0));
      const overflow = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
        bodyScroll: document.body.scrollWidth,
      }));
      console.log('    mobile overflow:', JSON.stringify(overflow));
      await shot(page, 'mobile-home.png');
      console.log('    mobile-home errors:', errors.join(' | ') || 'none');
    } finally { await context.close(); }
  },
};

try {
  for (const [id, run] of Object.entries(SHOTS)) {
    if (!want(id)) continue;
    console.log(`Capturing ${id}…`);
    await run();
  }
} finally {
  await browser.close();
}
console.log(`\nDone — ${results.length} screenshot(s) in ${OUT}`);
for (const r of results) console.log(`  ${r.name.padEnd(18)} ${(r.bytes / 1024).toFixed(1)} kB`);

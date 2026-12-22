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
 * point at a preview server on another port. Uses the guide-free seeded demo Saved builds from
 * scripts/tutorial/seed.mjs (4 real builds) and exercises the final Siralim Industrial UI:
 * Home Builds dense table, unified sheet + docked inspector, docked fusion picker with live
 * preview, a real fast-pool background Optimize job, Compare, Playbook sticky rail, 13-tab
 * Codex, Codex Data tab, Upgrade saved-target diff, build-context Submit, Tutorial and mobile Home.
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
const rawBase = process.env.BASE_URL || opt('base', 'http://127.0.0.1:4342/');
const BASE = rawBase.endsWith('/') ? rawBase : `${rawBase}/`;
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
  if (selector) await page.waitForSelector(selector, { timeout: 30000 });
}

async function settle(page, ms = 700) {
  await page.evaluate(() => document.fonts?.ready).catch(() => {});
  await page.waitForTimeout(ms);
}

async function waitImages(page, timeout = 10000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    const pending = await page.evaluate(() => [...document.images].filter((img) => !img.complete).length);
    if (pending === 0) return;
    await page.waitForTimeout(120);
  }
}

async function top(page) {
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(200);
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
  const first = run('im.quantize(colors=256, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.FLOYDSTEINBERG).save(p, optimize=True)');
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
  console.log(`  ${name} - ${(bytes / 1024).toFixed(1)} kB${bytes !== raw ? ` (quantized from ${(raw / 1024).toFixed(1)} kB)` : ''}`);
}

const SHOTS = {
  async home() {
    if (!want('home')) return;
    const { context, page, errors } = await newPage();
    try {
      await open(page, '/', '.hl-saved-row[data-build-id="demo_hk_end"]');
      await page.waitForSelector('.home-tab');
      await waitImages(page);
      await settle(page, 800);
      await top(page);
      await shot(page, 'home.png');
      console.log('    home errors:', errors.join(' | ') || 'none');
    } finally { await context.close(); }
  },

  async workbench() {
    if (!want('workbench')) return;
    const { context, page, errors } = await newPage();
    try {
      await open(page, '/build/demo_hk_end', '.wb-row');
      await page.waitForSelector('.wb-roster');
      await page.waitForSelector('.wb-inspector-panel');
      await page.waitForSelector('.wb-row [data-trait-slot="innate"]');
      await page.waitForSelector('.wb-row [data-trait-slot="fused"]');
      await page.waitForSelector('.wb-row [data-trait-slot="artifact"]');
      if (!(await page.locator('.wb-mode-btn.is-active').filter({ hasText: 'Sheet' }).count())) {
        await page.locator('.wb-mode-btn').filter({ hasText: 'Sheet' }).first().click();
        await page.waitForTimeout(350);
      }
      await waitImages(page);
      await settle(page, 800);
      await top(page);
      await shot(page, 'workbench.png');
      console.log('    workbench errors:', errors.join(' | ') || 'none');
    } finally { await context.close(); }
  },

  async 'fusion-picker'() {
    if (!want('fusion-picker')) return;
    const { context, page, errors } = await newPage();
    try {
      await open(page, '/build/demo_hk_end', '.wb-row');
      await page.locator('.wb-row').first().locator('[data-trait-slot="fused"]').click();
      await page.waitForSelector('.dp-controls', { timeout: 10000 });
      await page.waitForSelector('.dp-preview.is-fusion', { timeout: 10000 });
      const search = page.locator('.dp-search input');
      await search.fill('asura');
      await page.waitForFunction(() => {
        const el = document.querySelector('.dp-preview.is-fusion');
        return !!el && /Fused trait/i.test(el.textContent || '') && document.querySelectorAll('.dp-row').length > 0;
      }, null, { timeout: 10000 });
      await waitImages(page);
      await settle(page, 900);
      await top(page);
      await shot(page, 'fusion-picker.png');
      console.log('    fusion-picker errors:', errors.join(' | ') || 'none');
    } finally { await context.close(); }
  },

  async optimize() {
    if (!want('optimize')) return;
    const { context, page, errors } = await newPage();
    try {
      // Safe preset + Efreet family (7 creatures): a fast background job with clean dual-benchmark results.
      await open(page, '/build/demo_pyro_end/optimize', '.opt-runbar');
      await page.locator('.opt-preset-row button').filter({ hasText: 'Safe' }).first().click();
      await page.waitForTimeout(350);
      await page.locator('button.opt-pool-card').click();
      await page.waitForSelector('.cnp-modal .cnp-row', { timeout: 10000 });
      await page.waitForTimeout(350);
      await page.locator('.cnp-row').filter({ hasText: 'Efreet family' }).first().click();
      await page.waitForTimeout(500);
      await page.locator('.cnp-foot-actions button').filter({ hasText: /^Done$/ }).click();
      await page.waitForSelector('.cnp-modal', { state: 'detached', timeout: 10000 });
      await page.waitForTimeout(400);
      await page.locator('.opt-runbar-action button').filter({ hasText: /Run optimizer/i }).first().click();
      await page.waitForFunction(() => {
        const el = document.querySelector('.opt-runbar-action');
        return !!el && !/Cancel (search|queued)/i.test(el.innerText) && !!document.querySelector('.opt-bench-grid');
      }, null, { timeout: 240000 });
      await page.waitForSelector('.opt-head-title', { timeout: 15000 });
      await page.waitForSelector('.opt-bench-grid', { timeout: 15000 });
      // Dismiss the completion toast if it is still visible; leave the Results ready job-strip row visible.
      const dismissToast = page.locator('.opt-job-toast .opt-job-x');
      if (await dismissToast.count()) {
        await dismissToast.first().click().catch(() => {});
      }
      await waitImages(page);
      await settle(page, 900);
      await top(page);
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
      await top(page);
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
      await page.waitForSelector('.pb-rail');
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
      // Scroll the desktop rail to show Detail levels, Sections & order and Defaults while keeping the pinned header.
      await page.evaluate(() => {
        const rail = document.querySelector('.pb-rail');
        if (rail) rail.scrollTop = 170;
      });
      await page.waitForTimeout(350);
      await top(page);
      await shot(page, 'playbook.png');
      console.log('    playbook errors:', errors.join(' | ') || 'none');
    } finally { await context.close(); }
  },

  async codex() {
    if (!want('codex')) return;
    const { context, page, errors } = await newPage();
    try {
      await open(page, '/codex', '.codex-page');
      await page.waitForSelector('.codex-row');
      await page.waitForFunction(() => document.querySelectorAll('.codex-tab').length === 13, null, { timeout: 10000 });
      await waitImages(page);
      await settle(page, 800);
      await top(page);
      await shot(page, 'codex.png');
      console.log('    codex errors:', errors.join(' | ') || 'none');
    } finally { await context.close(); }
  },

  async 'codex-data'() {
    if (!want('codex-data')) return;
    const { context, page, errors } = await newPage();
    try {
      await open(page, '/codex?tab=data', '.data-overview .data-hero');
      await page.waitForSelector('.codex-tab');
      await waitImages(page);
      await settle(page, 800);
      await top(page);
      await shot(page, 'codex-data.png');
      console.log('    codex-data errors:', errors.join(' | ') || 'none');
    } finally { await context.close(); }
  },

  async upgrade() {
    if (!want('upgrade')) return;
    const { context, page, errors } = await newPage();
    try {
      await open(page, '/build/demo_hk_mid/upgrade', '.up-target-bar');
      await page.locator('.up-select').selectOption('saved:demo_hk_end');
      await page.waitForSelector('.up-diff', { timeout: 15000 });
      await page.waitForSelector('.up-target-summary', { timeout: 15000 });
      await page.waitForSelector('.up-sticky', { timeout: 15000 }).catch(() => {});
      await waitImages(page);
      await settle(page, 900);
      await top(page);
      await shot(page, 'upgrade.png');
      console.log('    upgrade errors:', errors.join(' | ') || 'none');
    } finally { await context.close(); }
  },

  async submit() {
    if (!want('submit')) return;
    const { context, page, errors } = await newPage();
    try {
      await open(page, '/build/demo_hk_end/submit', '.submit-page');
      await page.waitForSelector('.submit-main');
      await page.waitForSelector('.submit-rail');
      await page.waitForSelector('.submit-preview-tabs');
      await waitImages(page);
      await settle(page, 800);
      await top(page);
      await shot(page, 'submit.png');
      console.log('    submit hash:', await page.evaluate(() => window.location.hash), 'errors:', errors.join(' | ') || 'none');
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
      await top(page);
      await shot(page, 'tutorial.png');
      console.log('    tutorial errors:', errors.join(' | ') || 'none');
    } finally { await context.close(); }
  },

  async 'mobile-home'() {
    if (!want('mobile-home')) return;
    const { context, page, errors } = await newPage({ width: 390, height: 844, scale: 2, mobile: true });
    try {
      await open(page, '/', '.hl-saved-row[data-build-id="demo_hk_end"]');
      await page.waitForSelector('.mobile-nav-link');
      await waitImages(page);
      await settle(page, 800);
      await top(page);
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
    console.log(`Capturing ${id}...`);
    await run();
  }
} finally {
  await browser.close();
}
console.log(`\nDone - ${results.length} screenshot(s) in ${OUT}`);
for (const r of results) console.log(`  ${r.name.padEnd(18)} ${(r.bytes / 1024).toFixed(1)} kB`);

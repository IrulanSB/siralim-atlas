#!/usr/bin/env node
/**
 * Captures the documentation screenshots in docs/screenshots/ from a running preview build.
 *
 *   npm run build
 *   node node_modules/vite/bin/vite.js preview --host 127.0.0.1 --port 4196 --strictPort
 *   node scripts/tutorial/capture-docs-screenshots.mjs
 *   node scripts/tutorial/capture-docs-screenshots.mjs --only=home,codex --out=C:/Windows/Temp/opencode/shots-draft
 *
 * Uses the seeded Atlas guide stage snapshots from scripts/tutorial/seed.mjs (4 real saved builds).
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
const BASE = process.env.BASE_URL || opt('base', 'http://127.0.0.1:4196/');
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

const TARGET_MAX_BYTES = 350 * 1024;

/** Keep docs screenshots under the 350 kB budget: large ones (detailed video posters) are palette-quantized with Pillow. */
function shrinkPngIfNeeded(file, bytes) {
  if (bytes <= TARGET_MAX_BYTES) return bytes;
  const code = "from PIL import Image; import sys; p=sys.argv[1]; im=Image.open(p).convert('RGB'); im.quantize(colors=256, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.FLOYDSTEINBERG).save(p, optimize=True)";
  let ok = false;
  let detail = '';
  // On Windows, `python` is often a .cmd wrapper (e.g. uv/pyenv), which needs a shell to launch.
  if (process.platform === 'win32') {
    const res = spawnSync(`python -c "${code}" "${file}"`, { encoding: 'utf8', shell: true });
    ok = res.status === 0;
    detail = (res.stderr || res.error?.message || '').trim();
  } else {
    const res = spawnSync('python3', ['-c', code, file], { encoding: 'utf8' });
    ok = res.status === 0;
    detail = (res.stderr || res.error?.message || '').trim();
  }
  if (!ok) {
    console.warn(`  warning: ${path.basename(file)} is ${(bytes / 1024).toFixed(1)} kB and Pillow quantization failed: ${detail}`);
    return bytes;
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
      await page.waitForSelector('.build-card[data-build-id="demo_hk_end"]');
      await page.waitForSelector('.home-tab-guides');
      await waitImages(page);
      await settle(page, 600);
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
      await page.waitForSelector('.wb-slot:visible');
      await page.locator('.wb-slot:visible').first().click();
      await page.waitForTimeout(350);
      await page.locator('.wb-tab:has-text("Advisor")').click();
      await page.waitForSelector('.adv-head, .adv-list, .adv-card', { timeout: 8000 });
      await waitImages(page);
      await settle(page, 700);
      await page.evaluate(() => window.scrollTo(0, 0));
      await shot(page, 'workbench.png');
      console.log('    workbench errors:', errors.join(' | ') || 'none');
    } finally { await context.close(); }
  },

  async 'fusion-board'() {
    if (!want('fusion-board')) return;
    const { context, page, errors } = await newPage();
    try {
      await open(page, '/build/demo_hk_end', '.wb-head');
      await page.waitForSelector('.wb-slot:visible');
      await page.locator('.wb-slot:visible').first().click();
      await page.waitForTimeout(400);
      const btn = page.getByRole('button', { name: /Open fusion board/i }).first();
      await btn.scrollIntoViewIfNeeded();
      await btn.click();
      await page.waitForSelector('.fb-modal', { timeout: 8000 });
      await waitImages(page);
      await settle(page, 800);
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
      await page.locator('.opt-runbar button[aria-label^="Creature pool"]').click();
      await page.waitForSelector('.cnp-modal', { timeout: 8000 });
      await page.waitForTimeout(350);
      await page.locator('.cnp-row').filter({ hasText: 'Efreet family' }).first().click();
      await page.waitForTimeout(500);
      await page.keyboard.press('Escape');
      await page.waitForTimeout(600);
      await page.locator('.opt-runbar-action button').filter({ hasText: /Run optimizer/i }).first().click();
      await page.waitForTimeout(500);
      await page.waitForFunction(() => {
        const el = document.querySelector('.opt-runbar-action');
        return !!el && !/Cancel search/i.test(el.innerText);
      }, null, { timeout: 180000 });
      await waitImages(page);
      await settle(page, 900);
      await shot(page, 'optimize.png');
      console.log('    optimize errors:', errors.join(' | ') || 'none');
    } finally { await context.close(); }
  },

  async compare() {
    if (!want('compare')) return;
    const { context, page, errors } = await newPage();
    try {
      await open(page, '/compare', '.compare-tray');
      await page.waitForFunction(() => window.location.hash.includes('b='), null, { timeout: 10000 }).catch(() => {});
      await waitImages(page);
      await settle(page, 1400);
      await shot(page, 'compare.png');
      console.log('    compare hash:', await page.evaluate(() => window.location.hash), 'errors:', errors.join(' | ') || 'none');
    } finally { await context.close(); }
  },

  async playbook() {
    if (!want('playbook')) return;
    const { context, page, errors } = await newPage();
    try {
      await open(page, '/build/demo_hk_end/playbook', '.pb-pager');
      await page.waitForSelector('.playbook-page');
      const full = page.locator('.pb-preset-chip').filter({ hasText: 'Full' });
      if (full.count() && !(await full.first().evaluate((el) => el.classList.contains('is-active')))) {
        await full.first().click();
        await page.waitForTimeout(800);
      }
      await waitImages(page);
      await settle(page, 800);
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
      await waitImages(page);
      await settle(page, 800);
      await shot(page, 'codex.png');
      console.log('    codex errors:', errors.join(' | ') || 'none');
    } finally { await context.close(); }
  },

  async guide() {
    if (!want('guide')) return;
    const { context, page, errors } = await newPage();
    try {
      await open(page, '/guides/hell-knight-infernal-vanguard/endgame', '.guide-page:not(.guide-missing)');
      await page.waitForSelector('.guide-stepper');
      await waitImages(page);
      await settle(page, 800);
      await shot(page, 'guide.png');
      console.log('    guide hash:', await page.evaluate(() => window.location.hash), 'errors:', errors.join(' | ') || 'none');
    } finally { await context.close(); }
  },

  async upgrade() {
    if (!want('upgrade')) return;
    const { context, page, errors } = await newPage();
    try {
      await open(page, '/build/demo_hk_mid/upgrade?guide=hell-knight-infernal-vanguard&stage=mid', '.upgrade-page');
      await page.waitForSelector('.upgrade-head');
      const sel = page.locator('select').nth(1);
      await sel.scrollIntoViewIfNeeded();
      await sel.selectOption({ index: 2 });
      await page.waitForTimeout(1000);
      await waitImages(page);
      await settle(page, 700);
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
      await settle(page, 700);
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
      await page.waitForFunction(() => {
        const v = document.querySelector('video.tut-video');
        return !!v && v.readyState >= 1 && v.paused;
      }, null, { timeout: 20000 }).catch(() => {});
      await waitImages(page);
      await settle(page, 900);
      await shot(page, 'tutorial.png');
      console.log('    tutorial errors:', errors.join(' | ') || 'none');
    } finally { await context.close(); }
  },

  async 'mobile-home'() {
    if (!want('mobile-home')) return;
    const { context, page, errors } = await newPage({ width: 390, height: 844, scale: 2, mobile: true });
    try {
      await open(page, '/', 'h1:has-text("Builds")');
      await page.waitForSelector('.build-card[data-build-id="demo_hk_end"]');
      await page.waitForSelector('.mobile-nav-link');
      await waitImages(page);
      await settle(page, 700);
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

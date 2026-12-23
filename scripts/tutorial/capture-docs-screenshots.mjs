#!/usr/bin/env node
/**
 * Captures the v4.0.0 documentation screenshots in docs/screenshots/ from a running dev or
 * preview build, then derives the lightweight step-*.jpg visuals used by the Tutorial page
 * (public/media/tutorial/step-*.jpg).
 *
 *   node scripts/tutorial/capture-docs-screenshots.mjs
 *   node scripts/tutorial/capture-docs-screenshots.mjs --only=home,codex --out=C:/Windows/Temp/opencode/shots-draft
 *   node scripts/tutorial/capture-docs-screenshots.mjs --base=http://127.0.0.1:4195/ --skip-visuals
 *
 * Defaults to BASE_URL or http://127.0.0.1:4342/. Uses the guide-free seeded demo Saved builds
 * from scripts/tutorial/seed.mjs and deterministic fixture responses for Shared/Backend pages
 * (no test data is written to the live backend). Every PNG stays under 350 kB.
 */
import { spawnSync } from 'node:child_process';
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { seedBuilds, STORE_KEY } from './seed.mjs';
import { installSharedFixtures } from './fixtures.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const args = process.argv.slice(2);
const opt = (name, fallback = '') => {
  const hit = args.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
};
const hasFlag = (name) => args.includes(`--${name}`);
const rawBase = process.env.BASE_URL || opt('base', 'http://127.0.0.1:4342/');
const BASE = rawBase.endsWith('/') ? rawBase : `${rawBase}/`;
const OUT = path.resolve(opt('out', path.join(ROOT, 'docs', 'screenshots')));
const ONLY = opt('only') ? new Set(opt('only').split(',').map((s) => s.trim()).filter(Boolean)) : null;
const want = (id) => !ONLY || ONLY.has(id);
const SEEDS = seedBuilds();
const TUTORIAL_MEDIA = path.join(ROOT, 'public', 'media', 'tutorial');
const PYTHON = process.env.PYTHON || [
  'C:/Users/iru/AppData/Roaming/uv/python/cpython-3.13-windows-x86_64-none/python.exe',
  'python',
].find((p) => p === 'python' || fs.existsSync(p));
const TARGET_MAX_BYTES = 350 * 1024;

fs.mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({ args: ['--force-color-profile=srgb', '--disable-lcd-text'] });
const results = [];

async function newPage({ width = 1440, height = 900, scale = 1, mobile = false, fixtures = false } = {}) {
  const context = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: scale,
    isMobile: mobile,
    hasTouch: mobile,
    colorScheme: 'dark',
    reducedMotion: 'no-preference',
    locale: 'en-US',
    serviceWorkers: 'block',
  });
  await context.addInitScript(([key, data]) => {
    try { window.localStorage.setItem(key, JSON.stringify(data)); } catch { /* about:blank */ }
  }, [STORE_KEY, SEEDS]);
  const page = await context.newPage();
  if (fixtures) await installSharedFixtures(page);
  const errors = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  return { context, page, errors };
}

async function open(page, route, selector) {
  await page.goto(`${BASE}#${route}`, { waitUntil: 'domcontentloaded' });
  if (selector) await page.waitForSelector(selector, { timeout: 30000 });
}

async function settle(page, ms = 600) {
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

async function scrollToSel(page, selector, block = 'start') {
  await page.locator(selector).first().evaluate((el, b) => el.scrollIntoView({ block: b, behavior: 'instant' }), block).catch(() => {});
  await page.waitForTimeout(350);
}

function runPython(code, extraArgs) {
  return spawnSync(PYTHON, ['-c', code, ...extraArgs], { encoding: 'utf8' });
}

/** Keep docs screenshots under the 350 kB budget: palette-quantize with Pillow when needed. */
function shrinkPngIfNeeded(file, bytes) {
  if (bytes <= TARGET_MAX_BYTES) return bytes;
  const body = `from PIL import Image; import sys; p=sys.argv[1]; im=Image.open(p).convert('RGB'); im.quantize(colors=256, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.FLOYDSTEINBERG).save(p, optimize=True)`;
  const first = runPython(body, [file]);
  if (first.status !== 0) {
    console.warn(`  warning: ${path.basename(file)} is ${(bytes / 1024).toFixed(1)} kB and Pillow quantization failed: ${(first.stderr || '').trim().slice(0, 160)}`);
    return bytes;
  }
  if (fs.statSync(file).size > TARGET_MAX_BYTES) {
    const second = runPython(`from PIL import Image; import sys; p=sys.argv[1]; im=Image.open(p).convert('RGB'); im.quantize(colors=128, method=Image.Quantize.FASTOCTREE).save(p, optimize=True)`, [file]);
    if (second.status !== 0) console.warn(`  warning: ${path.basename(file)} still over budget; fallback failed`);
  }
  return fs.statSync(file).size;
}

async function shot(page, name) {
  const file = path.join(OUT, name);
  await page.screenshot({ path: file, type: 'png', animations: 'disabled' });
  const raw = fs.statSync(file).size;
  const bytes = shrinkPngIfNeeded(file, raw);
  results.push({ name, bytes, rawBytes: raw });
  console.log(`  ${name.padEnd(24)} ${(bytes / 1024).toFixed(1)} kB${bytes !== raw ? ` (quantized from ${(raw / 1024).toFixed(1)} kB)` : ''}`);
}

/** Opens the Optimize pool modal and selects the fast Efreet family pool + Safe preset. */
async function setupFastOptimize(page) {
  await page.locator('.opt-preset-row button').filter({ hasText: 'Safe' }).first().click();
  await page.waitForTimeout(300);
  await page.locator('button.opt-pool-card').click();
  await page.waitForSelector('.cnp-modal .cnp-row', { timeout: 10000 });
  await page.waitForTimeout(300);
  await page.locator('.cnp-row').filter({ hasText: 'Efreet family' }).first().click();
  await page.waitForTimeout(400);
  await page.locator('.cnp-foot-actions button').filter({ hasText: /^Done$/ }).click();
  await page.waitForSelector('.cnp-modal', { state: 'detached', timeout: 10000 });
  await page.waitForTimeout(350);
}

/** Gets a real build share code from the app's Share modal (for the Upgrade Paste screenshot). */
async function getShareCode() {
  const { context, page } = await newPage();
  try {
    await open(page, '/', '.hl-saved-row[data-build-id="demo_anim_end"]');
    await settle(page, 500);
    const row = page.locator('.hl-saved-row[data-build-id="demo_anim_end"]');
    await row.locator('.card-menu-trigger').click();
    await page.waitForSelector('.card-menu-pop');
    await page.locator('.card-menu-pop .home-share-action').click();
    await page.waitForSelector('.share-modal');
    await page.waitForTimeout(400);
    const code = await page.locator('.share-textarea').nth(1).inputValue();
    return code;
  } catch (e) {
    console.warn('  share code lookup failed:', e.message);
    return '';
  } finally {
    await context.close();
  }
}

async function fillSubmitMeta(page) {
  await page.fill('#submit-credit', 'AtlasDemo');
  await page.selectOption('#submit-era', 'guilds');
  await page.fill('#submit-summary', 'Six Asura fusions stack Pyre and Sword Dance for fast endgame clears.');
  await page.fill('#submit-strategy', 'Open with Asura Bonebreaker to spread Pyre, then let the fused Asura line chain Sword Dance procs into Flame Lash spell gems. Keep party order so the fastest attackers act first and Shadow Reaper cleans up survivors with Revenant Toll.');
}

const SHOTS = {
  async home() {
    if (!want('home')) return;
    const { context, page, errors } = await newPage();
    try {
      await open(page, '/', '.hl-saved-row[data-build-id="demo_hk_end"]');
      await waitImages(page);
      await settle(page, 700);
      await top(page);
      await shot(page, 'home.png');
      console.log('    errors:', errors.join(' | ') || 'none');
    } finally { await context.close(); }
  },

  async 'command-palette'() {
    if (!want('command-palette')) return;
    const { context, page, errors } = await newPage();
    try {
      await open(page, '/', '.hl-saved-row[data-build-id="demo_hk_end"]');
      await settle(page, 500);
      await page.keyboard.press('Control+K');
      await page.waitForSelector('.cmdk-panel');
      await page.keyboard.type('compare', { delay: 35 });
      await settle(page, 450);
      await shot(page, 'command-palette.png');
      console.log('    errors:', errors.join(' | ') || 'none');
    } finally { await context.close(); }
  },

  async workbench() {
    if (!want('workbench')) return;
    const { context, page, errors } = await newPage();
    try {
      await open(page, '/build/demo_hk_end', '.wb-row');
      await page.waitForSelector('.wb-roster');
      await page.waitForSelector('.wb-inspector-panel');
      await page.waitForSelector('.wb-row [data-trait-slot="fused"]');
      await waitImages(page);
      await settle(page, 700);
      await top(page);
      await shot(page, 'workbench.png');
      console.log('    errors:', errors.join(' | ') || 'none');
    } finally { await context.close(); }
  },

  async 'setup-perks'() {
    if (!want('setup-perks')) return;
    const { context, page, errors } = await newPage();
    try {
      await open(page, '/build/demo_hk_end', '.wb-row');
      await page.locator('.wb-mode-btn').filter({ hasText: 'Setup' }).click();
      await page.waitForSelector('.setup-perk-list');
      await waitImages(page);
      await settle(page, 700);
      await top(page);
      await shot(page, 'setup-perks.png');
      console.log('    errors:', errors.join(' | ') || 'none');
    } finally { await context.close(); }
  },

  async 'inline-gear'() {
    if (!want('inline-gear')) return;
    const { context, page, errors } = await newPage();
    try {
      await open(page, '/build/demo_hk_end', '.wb-row');
      await waitImages(page);
      await settle(page, 500);
      await page.locator('.wb-row-more-btn').first().click();
      await page.waitForSelector('.wb-row-more');
      await waitImages(page);
      await settle(page, 700);
      await top(page);
      await shot(page, 'inline-gear.png');
      console.log('    errors:', errors.join(' | ') || 'none');
    } finally { await context.close(); }
  },

  async 'team-planning'() {
    if (!want('team-planning')) return;
    const { context, page, errors } = await newPage();
    try {
      await open(page, '/build/demo_hk_end', '.wb-row');
      await page.locator('.wb-mode-btn').filter({ hasText: 'Team' }).click();
      await page.waitForSelector('.teamw');
      await waitImages(page);
      await settle(page, 700);
      await top(page);
      await shot(page, 'team-planning.png');
      console.log('    errors:', errors.join(' | ') || 'none');
    } finally { await context.close(); }
  },

  async 'docked-picker'() {
    if (!want('docked-picker')) return;
    const { context, page, errors } = await newPage();
    try {
      await open(page, '/build/demo_hk_end', '.wb-row');
      await page.locator('.wb-row').first().locator('[data-trait-slot="innate"]').click();
      await page.waitForSelector('.dp-controls', { timeout: 10000 });
      await page.waitForTimeout(500);
      const search = page.locator('.dp-search input');
      await search.fill('efreet');
      await page.waitForFunction(() => document.querySelectorAll('.dp-row').length > 0, null, { timeout: 10000 });
      await page.locator('.dp-row').first().hover();
      await page.waitForTimeout(700);
      await waitImages(page);
      await settle(page, 600);
      await top(page);
      await shot(page, 'docked-picker.png');
      console.log('    errors:', errors.join(' | ') || 'none');
    } finally { await context.close(); }
  },

  async 'fusion-picker'() {
    if (!want('fusion-picker')) return;
    const { context, page, errors } = await newPage();
    try {
      await open(page, '/build/demo_hk_end', '.wb-row');
      await page.locator('.wb-row').first().locator('[data-trait-slot="fused"]').click();
      await page.waitForSelector('.dp-controls', { timeout: 10000 });
      const search = page.locator('.dp-search input');
      await search.fill('asura');
      await page.waitForFunction(() => document.querySelectorAll('.dp-row').length > 0, null, { timeout: 10000 });
      await page.locator('.dp-row').first().hover();
      await page.waitForTimeout(800);
      await waitImages(page);
      await settle(page, 700);
      await top(page);
      await shot(page, 'fusion-picker.png');
      console.log('    errors:', errors.join(' | ') || 'none');
    } finally { await context.close(); }
  },

  async numbers() {
    if (!want('numbers')) return;
    const { context, page, errors } = await newPage();
    try {
      await open(page, '/build/demo_hk_end/numbers', '.numbers-hero');
      await settle(page, 900);
      await waitImages(page);
      await top(page);
      await shot(page, 'numbers.png');
      console.log('    errors:', errors.join(' | ') || 'none');
    } finally { await context.close(); }
  },

  async 'numbers-ladder'() {
    if (!want('numbers-ladder')) return;
    const { context, page, errors } = await newPage();
    try {
      await open(page, '/build/demo_hk_end/numbers', '.numbers-hero');
      await settle(page, 700);
      await page.locator('.numbers-settings-trigger').click();
      await page.waitForSelector('.numbers-overrides-drawer');
      await page.waitForSelector('.numbers-ladder-list', { timeout: 15000 }).catch(() => {});
      await settle(page, 700);
      await top(page);
      await shot(page, 'numbers-ladder.png');
      console.log('    errors:', errors.join(' | ') || 'none');
    } finally { await context.close(); }
  },

  async replay() {
    if (!want('replay')) return;
    const { context, page, errors } = await newPage();
    try {
      await open(page, '/build/demo_hk_end/replay', '.replay-ctl-play');
      await settle(page, 500);
      await page.locator('.replay-speed-btn').filter({ hasText: '2×' }).click();
      await page.locator('.replay-ctl-play').click();
      await page.waitForTimeout(1100);
      await page.locator('.replay-ctl-play').click().catch(() => {});
      await settle(page, 350);
      await waitImages(page);
      await top(page);
      await shot(page, 'replay.png');
      console.log('    errors:', errors.join(' | ') || 'none');
    } finally { await context.close(); }
  },

  async compare() {
    if (!want('compare')) return;
    const { context, page, errors } = await newPage();
    try {
      await open(page, '/compare', '.compare-arena-page');
      await page.waitForFunction(() => {
        const cols = [...document.querySelectorAll('.compare-arena-col')];
        return cols.length >= 2 && cols.every((el) => !el.classList.contains('is-pending') && !el.classList.contains('is-empty'));
      }, null, { timeout: 120000 });
      await waitImages(page);
      await settle(page, 900);
      await top(page);
      await shot(page, 'compare.png');
      console.log('    errors:', errors.join(' | ') || 'none');
    } finally { await context.close(); }
  },

  async 'compare-drawer'() {
    if (!want('compare-drawer')) return;
    const { context, page, errors } = await newPage();
    try {
      await open(page, '/compare', '.compare-arena-page');
      await page.waitForFunction(() => {
        const cols = [...document.querySelectorAll('.compare-arena-col')];
        return cols.length >= 2 && cols.every((el) => !el.classList.contains('is-pending') && !el.classList.contains('is-empty'));
      }, null, { timeout: 120000 });
      await settle(page, 600);
      await page.locator('button[aria-label="Open comparison details"]').click();
      await page.waitForSelector('.compare-details-drawer');
      await settle(page, 700);
      await top(page);
      await shot(page, 'compare-drawer.png');
      console.log('    errors:', errors.join(' | ') || 'none');
    } finally { await context.close(); }
  },

  async optimize() {
    if (!want('optimize')) return;
    const { context, page, errors } = await newPage();
    try {
      await open(page, '/build/demo_pyro_end/optimize', '.opt-runbar');
      await setupFastOptimize(page);
      await page.locator('.opt-runbar-action button').filter({ hasText: /Run optimizer/i }).first().click();
      await page.waitForFunction(() => !!document.querySelector('.opt-outcome-block') && !document.querySelector('.opt-live-panel'), null, { timeout: 180000 });
      await page.waitForTimeout(700);
      const dismissToast = page.locator('.opt-job-toast .opt-job-x');
      if (await dismissToast.count()) await dismissToast.first().click().catch(() => {});
      await waitImages(page);
      await settle(page, 800);
      await top(page);
      await shot(page, 'optimize.png');
      console.log('    errors:', errors.join(' | ') || 'none');
    } finally { await context.close(); }
  },

  async 'optimize-live'() {
    if (!want('optimize-live')) return;
    const { context, page, errors } = await newPage();
    try {
      await open(page, '/build/demo_pyro_end/optimize', '.opt-runbar');
      await setupFastOptimize(page);
      // Enable the full move set for a longer, realistic live-stage run.
      await page.locator('.opt-moves-section .link-btn').filter({ hasText: /^All$/ }).click().catch(() => {});
      await page.waitForTimeout(250);
      await page.locator('.opt-runbar-action button').filter({ hasText: /Run optimizer/i }).first().click();
      await page.waitForSelector('.opt-live-panel', { timeout: 15000 });
      await page.waitForTimeout(4200);
      await waitImages(page);
      await top(page);
      await shot(page, 'optimize-live.png');
      console.log('    errors:', errors.join(' | ') || 'none');
    } finally { await context.close(); }
  },

  async upgrade() {
    if (!want('upgrade')) return;
    const { context, page, errors } = await newPage();
    try {
      await open(page, '/build/demo_hk_mid/upgrade', '.up-target-trigger');
      await page.locator('.up-target-trigger').click();
      await page.waitForSelector('.up-target-panel');
      await page.locator('.up-target-option').filter({ hasText: 'Endgame' }).first().click();
      await page.waitForSelector('.up-diff', { timeout: 15000 });
      await page.waitForSelector('.up-sticky', { timeout: 15000 }).catch(() => {});
      await waitImages(page);
      await settle(page, 800);
      await top(page);
      await shot(page, 'upgrade.png');
      console.log('    errors:', errors.join(' | ') || 'none');
    } finally { await context.close(); }
  },

  async 'upgrade-picker'() {
    if (!want('upgrade-picker')) return;
    const { context, page, errors } = await newPage();
    try {
      await open(page, '/build/demo_hk_mid/upgrade', '.up-target-trigger');
      await settle(page, 350);
      await page.locator('.up-target-trigger').click();
      await page.waitForSelector('.up-target-panel');
      await settle(page, 450);
      await top(page);
      await shot(page, 'upgrade-picker.png');
      console.log('    errors:', errors.join(' | ') || 'none');
    } finally { await context.close(); }
  },

  async 'upgrade-paste'() {
    if (!want('upgrade-paste')) return;
    const shareCode = await getShareCode();
    const { context, page, errors } = await newPage();
    try {
      await open(page, '/build/demo_hk_mid/upgrade', '.up-target-trigger');
      await settle(page, 350);
      await page.locator('.up-target-trigger').click();
      await page.waitForSelector('.up-target-panel');
      await page.locator('[data-testid="upgrade-paste-toggle"]').click();
      await page.waitForSelector('[data-testid="upgrade-paste-input"]');
      if (shareCode) {
        await page.locator('[data-testid="upgrade-paste-input"]').fill(shareCode);
        await page.waitForTimeout(700);
      }
      await settle(page, 450);
      await top(page);
      await shot(page, 'upgrade-paste.png');
      console.log('    errors:', errors.join(' | ') || 'none');
    } finally { await context.close(); }
  },

  async playbook() {
    if (!want('playbook')) return;
    const { context, page, errors } = await newPage();
    try {
      await open(page, '/build/demo_hk_end/playbook', '.pb-pager');
      await page.waitForSelector('.pb-toolbar');
      await page.waitForSelector('.plan-page-sheet');
      await page.waitForSelector('.pb-rail');
      await waitImages(page);
      await settle(page, 800);
      await top(page);
      await shot(page, 'playbook.png');
      console.log('    errors:', errors.join(' | ') || 'none');
    } finally { await context.close(); }
  },

  async 'playbook-export'() {
    if (!want('playbook-export')) return;
    const { context, page, errors } = await newPage();
    try {
      await open(page, '/build/demo_hk_end/playbook', '.pb-pager');
      await page.waitForSelector('.plan-page-sheet');
      await settle(page, 500);
      await page.locator('.pb-export-btn').click();
      await page.waitForSelector('.pb-export-sheet');
      await settle(page, 500);
      await top(page);
      await shot(page, 'playbook-export.png');
      console.log('    errors:', errors.join(' | ') || 'none');
    } finally { await context.close(); }
  },

  async codex() {
    if (!want('codex')) return;
    const { context, page, errors } = await newPage();
    try {
      await open(page, '/codex', '.codex-row');
      await page.waitForFunction(() => document.querySelectorAll('.codex-tab').length >= 5, null, { timeout: 10000 });
      await waitImages(page);
      await settle(page, 700);
      await top(page);
      await shot(page, 'codex.png');
      console.log('    errors:', errors.join(' | ') || 'none');
    } finally { await context.close(); }
  },

  async 'codex-drawer'() {
    if (!want('codex-drawer')) return;
    const { context, page, errors } = await newPage();
    try {
      await open(page, '/codex', '.codex-row');
      await settle(page, 500);
      await page.locator('.codex-creature-open').first().click();
      await page.waitForSelector('.codex-drawer');
      await waitImages(page);
      await settle(page, 700);
      await top(page);
      await shot(page, 'codex-drawer.png');
      console.log('    errors:', errors.join(' | ') || 'none');
    } finally { await context.close(); }
  },

  async 'codex-data'() {
    if (!want('codex-data')) return;
    const { context, page, errors } = await newPage();
    try {
      await open(page, '/codex?tab=data&dataView=overview', '.data-overview .data-trust-tile');
      await settle(page, 700);
      await waitImages(page);
      await top(page);
      await shot(page, 'codex-data.png');
      console.log('    errors:', errors.join(' | ') || 'none');
    } finally { await context.close(); }
  },

  async 'data-explorer'() {
    if (!want('data-explorer')) return;
    const { context, page, errors } = await newPage();
    try {
      await open(page, '/codex?tab=data', '.data-explorer');
      await page.waitForSelector('.data-explorer-row');
      await settle(page, 500);
      await page.locator('.data-explorer-row').first().click();
      await page.waitForSelector('.data-drawer');
      await settle(page, 600);
      await top(page);
      await shot(page, 'data-explorer.png');
      console.log('    errors:', errors.join(' | ') || 'none');
    } finally { await context.close(); }
  },

  async scenarios() {
    if (!want('scenarios')) return;
    const { context, page, errors } = await newPage();
    try {
      await open(page, '/codex?tab=scenarios', '.codex-scenario-open');
      await settle(page, 700);
      await waitImages(page);
      await top(page);
      await shot(page, 'scenarios.png');
      console.log('    errors:', errors.join(' | ') || 'none');
    } finally { await context.close(); }
  },

  async 'settings-hub'() {
    if (!want('settings-hub')) return;
    const { context, page, errors } = await newPage();
    try {
      await open(page, '/settings', '.settings-page');
      await page.waitForSelector('.settings-data-table');
      await settle(page, 700);
      await top(page);
      await shot(page, 'settings-hub.png');
      console.log('    errors:', errors.join(' | ') || 'none');
    } finally { await context.close(); }
  },

  async 'settings-sim'() {
    if (!want('settings-sim')) return;
    const { context, page, errors } = await newPage();
    try {
      await open(page, '/settings?section=sim', '.settings-page');
      await settle(page, 700);
      await top(page);
      await shot(page, 'settings-sim.png');
      console.log('    errors:', errors.join(' | ') || 'none');
    } finally { await context.close(); }
  },

  async shared() {
    if (!want('shared')) return;
    const { context, page, errors } = await newPage({ fixtures: true });
    try {
      await open(page, '/?tab=shared', '.shared-row');
      await settle(page, 1000);
      await waitImages(page);
      await top(page);
      await shot(page, 'shared.png');
      console.log('    errors:', errors.filter((e) => !/404|400/.test(e)).join(' | ') || 'none');
    } finally { await context.close(); }
  },

  async 'shared-inreview'() {
    if (!want('shared-inreview')) return;
    const { context, page, errors } = await newPage({ fixtures: true });
    try {
      await open(page, '/?tab=shared', '.shared-segment');
      await page.locator('.shared-segment').filter({ hasText: 'In review' }).click();
      await page.waitForSelector('.hl-pending-row', { timeout: 15000 });
      await settle(page, 800);
      await waitImages(page);
      await top(page);
      await shot(page, 'shared-inreview.png');
      console.log('    errors:', errors.filter((e) => !/404|400/.test(e)).join(' | ') || 'none');
    } finally { await context.close(); }
  },

  async submit() {
    if (!want('submit')) return;
    const { context, page, errors } = await newPage();
    try {
      await open(page, '/build/demo_hk_end/submit', '.submit-main');
      await page.waitForSelector('.submit-rail');
      await settle(page, 700);
      await waitImages(page);
      await top(page);
      await shot(page, 'submit.png');
      console.log('    errors:', errors.filter((e) => !/400/.test(e)).join(' | ') || 'none');
    } finally { await context.close(); }
  },

  async 'submit-preview'() {
    if (!want('submit-preview')) return;
    const { context, page, errors } = await newPage();
    try {
      await open(page, '/build/demo_hk_end/submit', '.submit-main');
      await settle(page, 400);
      await fillSubmitMeta(page);
      await page.locator('.submit-step-controls button').filter({ hasText: 'Next' }).click();
      await page.waitForSelector('.submit-readiness, .submit-rail');
      await settle(page, 900);
      await waitImages(page);
      await top(page);
      await shot(page, 'submit-preview.png');
      console.log('    errors:', errors.filter((e) => !/400/.test(e)).join(' | ') || 'none');
    } finally { await context.close(); }
  },

  async 'mobile-home'() {
    if (!want('mobile-home')) return;
    const { context, page, errors } = await newPage({ width: 390, height: 844, scale: 2, mobile: true });
    try {
      await open(page, '/', '.hl-saved-row[data-build-id="demo_hk_end"]');
      await page.waitForSelector('.mobile-nav-link');
      await waitImages(page);
      await settle(page, 700);
      await top(page);
      const overflow = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
      }));
      console.log('    mobile overflow:', JSON.stringify(overflow));
      await shot(page, 'mobile-home.png');
      console.log('    errors:', errors.join(' | ') || 'none');
    } finally { await context.close(); }
  },

  // Captured after the step-*.jpg visuals are derived from the main screenshots.
  async tutorial() {
    if (!want('tutorial')) return;
    const { context, page, errors } = await newPage();
    try {
      await open(page, '/tutorial', '.tutorial-page');
      await page.waitForSelector('.tut-chapter');
      await page.waitForFunction(() => {
        const v = document.querySelector('video.tut-video');
        return !!v && v.readyState >= 1 && v.paused;
      }, null, { timeout: 20000 }).catch(() => {});
      await waitImages(page);
      await settle(page, 800);
      await top(page);
      await shot(page, 'tutorial.png');
      await page.evaluate(() => {
        const el = document.querySelector('#step-tutorials');
        if (el) window.scrollTo({ top: Math.max(0, el.getBoundingClientRect().top + window.scrollY - 62), behavior: 'instant' });
      });
      await page.waitForTimeout(400);
      await shot(page, 'tutorial-steps.png');
      console.log('    errors:', errors.join(' | ') || 'none');
    } finally { await context.close(); }
  },
};

const STEP_VISUALS = [
  ['step-home.jpg', 'home.png'],
  ['step-setup.jpg', 'setup-perks.png'],
  ['step-workbench.jpg', 'inline-gear.png'],
  ['step-numbers.jpg', 'numbers.png'],
  ['step-compare.jpg', 'compare.png'],
  ['step-optimize.jpg', 'optimize-live.png'],
  ['step-upgrade.jpg', 'upgrade.png'],
  ['step-playbook.jpg', 'playbook.png'],
  ['step-codex.jpg', 'codex.png'],
  ['step-settings.jpg', 'settings-hub.png'],
  ['step-shared.jpg', 'shared.png'],
  ['step-submit.jpg', 'submit-preview.png'],
];

function buildStepVisuals() {
  if (hasFlag('skip-visuals') || (ONLY && !hasFlag('visuals-only'))) return;
  fs.mkdirSync(TUTORIAL_MEDIA, { recursive: true });
  const code = 'from PIL import Image; import sys; src,dst=sys.argv[1],sys.argv[2]; im=Image.open(src).convert(\'RGB\').resize((640,400), Image.Resampling.LANCZOS); im.save(dst, \'JPEG\', quality=78, optimize=True, progressive=True)';
  console.log('Deriving tutorial step visuals (640x400 JPEG)...');
  for (const [outName, srcName] of STEP_VISUALS) {
    const src = path.join(OUT, srcName);
    if (!fs.existsSync(src)) { console.warn(`  skip ${outName}: missing ${srcName}`); continue; }
    const dst = path.join(TUTORIAL_MEDIA, outName);
    const res = runPython(code, [src, dst]);
    if (res.status !== 0) { console.warn(`  warning: ${outName} failed: ${(res.stderr || '').trim().slice(0, 160)}`); continue; }
    console.log(`  ${outName.padEnd(22)} ${(fs.statSync(dst).size / 1024).toFixed(1)} kB`);
  }
}

const AFTER_IDS = new Set(['tutorial']);
try {
  if (hasFlag('visuals-only')) {
    buildStepVisuals();
  } else {
    const MAIN_IDS = 'home,command-palette,workbench,setup-perks,inline-gear,team-planning,docked-picker,fusion-picker,numbers,numbers-ladder,replay,compare,compare-drawer,optimize,optimize-live,upgrade,upgrade-picker,upgrade-paste,playbook,playbook-export,codex,codex-drawer,codex-data,data-explorer,scenarios,settings-hub,settings-sim,shared,shared-inreview,submit,submit-preview,mobile-home';
    for (const [id, run] of Object.entries(SHOTS)) {
      if (AFTER_IDS.has(id)) continue;
      if (ONLY && !ONLY.has(id)) continue;
      if (!ONLY && !MAIN_IDS.split(',').includes(id)) continue;
      console.log(`Capturing ${id}...`);
      await run();
    }
    buildStepVisuals();
    for (const id of AFTER_IDS) {
      if (ONLY && !ONLY.has(id)) continue;
      console.log(`Capturing ${id}...`);
      await SHOTS[id]();
    }
  }
} finally {
  await browser.close();
}
console.log(`\nDone — ${results.length} screenshot(s) in ${OUT}`);
for (const r of results) console.log(`  ${r.name.padEnd(24)} ${(r.bytes / 1024).toFixed(1)} kB`);

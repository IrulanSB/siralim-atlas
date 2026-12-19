// End-to-end smoke checks and screenshots. Start the preview server first:
//   npm run build && npm run preview -- --port 4173
//   node scripts/smoke.mjs
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const BASE = process.env.BASE_URL || 'http://127.0.0.1:4173/';
const OUT = path.resolve('test-results');
fs.mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch();
const errors = [];
const results = [];
let sharedCode = '';

async function newPage(viewport) {
  const context = await browser.newContext({ viewport, deviceScaleFactor: 1 });
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
  return { context, page };
}

async function shot(page, name, fullPage = true) {
  await page.screenshot({ path: path.join(OUT, `${name}.png`), fullPage });
}

function ok(name, detail = '') {
  results.push({ name, detail });
  console.log(`ok   ${name}${detail ? ' — ' + detail : ''}`);
}

function assert(cond, msg) {
  if (!cond) throw new Error(`Assertion failed: ${msg}`);
}

async function openPreset(page, specName, queryText) {
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await page.waitForSelector('.home');
  await page.locator('.home-tab', { hasText: 'Build library' }).click();
  await page.locator('.lib-filter-field select').selectOption(specName);
  await page.locator('.home-search input').fill(queryText);
  await page.waitForTimeout(250);
  await page.locator('.lib-row', { hasText: queryText }).first().getByRole('button', { name: /^Use build$/ }).click();
  await page.waitForSelector('.wb-head');
  await page.waitForTimeout(500);
}

try {
  // ---------------------------------------------------------------- desktop home
  {
    const { context, page } = await newPage({ width: 1440, height: 1000 });
    await page.goto(BASE, { waitUntil: 'networkidle' });
    await page.waitForSelector('.home');
    await page.waitForTimeout(400);
    await shot(page, '01-home-desktop');
    ok('home loads', await page.title());
    const libTotal = await page.locator('.home-tab', { hasText: 'Build library' }).innerText();
    assert(libTotal.includes('430'), `build library total: ${libTotal}`);
    assert((await page.locator('.lib-row').count()) === 30, 'library first page has 30 presets');
    const firstDepth = await page.locator('.lib-row .depth-tag').first().innerText();
    assert(/^RD \d/.test(firstDepth), `first row shows a Realm Depth band: ${firstDepth}`);
    ok('build library shows 430 presets (first page of 30)', `first band ${firstDepth}`);
    // Filter by specialization + stage
    await page.locator('.lib-filter-field select').selectOption('Cleric');
    await page.waitForTimeout(150);
    assert((await page.locator('.lib-row').count()) === 10, 'Cleric has 10 presets');
    await page.locator('.lib-filters .chip', { hasText: /^Leveling/ }).click();
    await page.waitForTimeout(150);
    assert((await page.locator('.lib-row').count()) === 2, 'two Cleric leveling presets');
    await page.locator('.lib-filters .chip', { hasText: /^All stages/ }).click();
    await page.locator('.lib-filter-field select').selectOption('all');
    await page.waitForTimeout(150);
    ok('library filters: 10 presets per spec, leveling + endgame stages');
    // Preset details modal (focus trap + Add/Use buttons)
    await page.locator('.lib-row-name').first().click();
    await page.waitForSelector('.modal-card');
    await page.waitForTimeout(200);
    const detailText = (await page.locator('.modal-card').innerText()).toLowerCase();
    assert(detailText.includes('party') && detailText.includes('team setup'), 'preset details render');
    assert(detailText.includes('progression path') && detailText.includes('next upgrade'), 'progression path and next upgrade render');
    assert(/switch in at rd|use from the start/.test(detailText), 'switch-in guidance shown');
    assert(/pushes to rd|deep push/.test(detailText), 'push target shown');
    const nextBtn = page.locator('.preset-next');
    assert((await nextBtn.count()) === 1, 'next upgrade button present');
    const nextLabel = (await nextBtn.innerText()).trim();
    await nextBtn.click();
    await page.waitForTimeout(250);
    const nextTitle = await page.locator('.modal-title').innerText();
    assert(nextLabel.includes('Next upgrade') && nextTitle.length > 0, 'next upgrade switches the preset');
    await shot(page, '01b-preset-detail', false);
    await page.keyboard.press('Escape');
    ok('preset details: depth plan, path, next upgrade');
    await context.close();
  }

  // ---------------------------------------------------------------- data ledger
  {
    const { context, page } = await newPage({ width: 1440, height: 1000 });
    await page.goto(BASE + '#/data', { waitUntil: 'networkidle' });
    await page.waitForSelector('.data-page');
    await shot(page, '02-data-desktop');
    assert((await page.locator('.coverage-table').count()) === 1, 'coverage table present');
    ok('data page loads');
    await context.close();
  }

  // ---------------------------------------------------------------- codex
  {
    const { context, page } = await newPage({ width: 1440, height: 1000 });
    await page.goto(BASE + '#/codex', { waitUntil: 'networkidle' });
    await page.waitForSelector('.codex-page');
    await page.waitForTimeout(500);
    await shot(page, '03-codex-desktop');
    ok('codex loads');
    await page.locator('#codex-tab-traits').click();
    await page.locator('#codex-search').fill('Flesh Rot');
    const traitRow = page.locator('[aria-label="Open trait entry for Flesh Rot"]');
    await traitRow.waitFor({ timeout: 5000 });
    await traitRow.click();
    const dialog = page.locator('[role="dialog"]');
    await dialog.waitFor();
    await page.waitForTimeout(250);
    assert((await dialog.innerText()).toLowerCase().includes('where to get it'), 'trait detail has sources');
    await shot(page, '03b-codex-trait-detail', false);
    ok('codex trait detail + source section');
    assert(await page.evaluate(() => !!document.activeElement?.closest('[role="dialog"]')), 'modal moves focus into the dialog');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(150);
    assert((await page.locator('[role="dialog"]').count()) === 0, 'dialog closes on Escape');
    assert(await page.evaluate(() => !!document.activeElement?.getAttribute('aria-label')?.startsWith('Open trait entry')), 'focus returns to the opening row');
    ok('modal traps focus and returns it on close');
    await page.locator('#codex-tab-creatures').click();
    await page.locator('#codex-search').fill('Aegis Angel');
    await page.locator('[aria-label="Open creature entry for Aegis Angel"]').click();
    await dialog.waitFor();
    await page.waitForTimeout(200);
    await shot(page, '03c-codex-creature-detail', false);
    ok('codex creature detail opens');
    await page.keyboard.press('Escape');
    await page.locator('#codex-tab-reference').click();
    await page.waitForTimeout(250);
    await shot(page, '03d-codex-reference');
    ok('codex reference opens');
    await context.close();
  }

  // ---------------------------------------------------------------- workbench (desktop) + plan sheet + share code
  {
    const { context, page } = await newPage({ width: 1440, height: 1000 });
    await openPreset(page, 'Cleric', 'Endgame · Life Wall');
    assert((await page.locator('.wb-name-input').inputValue()) === 'Cleric — Endgame · Life Wall', 'preset name');
    const checksText = (await page.locator('.wb-head-checks').innerText()).replace(/\s+/g, ' ');
    assert(checksText.includes('0 errors') && checksText.includes('0 warnings'), `preset legal: ${checksText}`);
    await shot(page, '10-workbench-desktop', false);
    await shot(page, '10-workbench-desktop-full');
    ok('preset loads in workbench, legal', checksText);

    // Sources aside is populated for the selected slot
    await page.locator('.wb-sources, aside').last().waitFor();
    assert((await page.locator('body').innerText()).includes('Aegis Angel'), 'creature visible');
    ok('workbench sources panel');

    // Team & rules
    await page.locator('.wb-rail-wrap').locator('text=Team & rules').first().click();
    await page.waitForTimeout(500);
    const editorText = await page.locator('.wb-editor').innerText();
    assert(editorText.includes('Specialization') && editorText.includes('Perks — Cleric'), 'team panel rendered');
    await shot(page, '12-workbench-team', false);
    ok('team & rules panel renders');

    // Plan sheet
    await page.getByRole('link', { name: /Plan sheet/i }).click();
    await page.waitForSelector('.plan-doc', { timeout: 10000 });
    await page.waitForTimeout(500);
    const planText = await page.locator('.plan-doc').innerText();
    assert(planText.includes('Cleric — Endgame · Life Wall') && planText.includes('Party'), 'plan sheet content');
    assert(planText.includes('Depth RD 415+') && /Next upgrade:/i.test(planText), 'plan sheet carries the depth plan and next upgrade');
    assert(planText.toLowerCase().includes('sources'), 'plan sheet sources');
    await shot(page, '13-plan-sheet', false);
    ok('plan sheet renders');

    // Share modal
    await page.getByRole('button', { name: /^Share$/i }).click();
    await page.waitForSelector('.modal-card');
    const vals = await page.locator('.modal-card textarea, .modal-card input[readonly]').evaluateAll((els) => els.map((e) => e.value));
    sharedCode = vals.find((v) => v.startsWith('SA1')) || '';
    assert(sharedCode.length > 200, 'share code produced');
    assert(vals.some((v) => v.includes('#/import/SA1')), 'share URL produced');
    await shot(page, '13b-plan-share', false);
    await page.keyboard.press('Escape');
    ok('plan share code + link', `${sharedCode.length} chars`);

    // Print emulation
    await page.emulateMedia({ media: 'print' });
    await page.waitForTimeout(200);
    await shot(page, '13c-plan-print', false);
    await page.emulateMedia({ media: 'screen' });
    ok('print layout renders');
    await context.close();
  }

  // ---------------------------------------------------------------- new build flow + validation + persistence
  {
    const { context, page } = await newPage({ width: 1440, height: 1000 });
    await page.goto(BASE, { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: /New build/i }).last().click();
    await page.waitForSelector('.wb-empty');
    await page.locator('.wb-name-input').fill('E2E Smoke Build');
    await page.getByRole('button', { name: 'Choose a creature', exact: true }).click();
    await page.waitForSelector('.picker-modal');
    await page.locator('.picker-modal input[type=search]').fill('Aegis Angel');
    await page.locator('.picker-row', { hasText: 'Aegis Angel' }).first().click();
    await page.waitForTimeout(350);
    assert((await page.locator('.wb-editor').innerText()).includes('Aegis Angel'), 'creature selected');

    // Artifact type Sword, tier 25 via the range input
    await page.locator('.wb-editor button', { hasText: 'Sword' }).first().click();
    const range = page.locator('.wb-editor input[type=range]').first();
    await range.evaluate((el) => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      setter.call(el, '25');
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await page.waitForTimeout(250);

    // Stat Slot I -> Defense
    await page.locator('.wb-editor button', { hasText: /^Choose$/ }).first().click();
    await page.waitForSelector('.picker-modal');
    assert((await page.locator('.picker-modal .modal-title').innerText()).includes('Stat Slot I'), 'stat picker open');
    await page.locator('.picker-row', { hasText: 'Defense' }).first().click();
    await page.waitForTimeout(250);

    // First Spell Gem -> Fireball (off-class warning expected)
    await page.locator('.wb-editor button', { hasText: 'Choose a spell' }).first().click();
    await page.waitForSelector('.picker-modal');
    await page.locator('.picker-modal input[type=search]').fill('Fireball');
    await page.locator('.picker-row', { hasText: 'Fireball' }).first().click();
    await page.waitForTimeout(350);
    const afterChecks = (await page.locator('.wb-head-checks').innerText()).replace(/\s+/g, ' ');
    assert(afterChecks.includes('0 errors') && afterChecks.includes('1 warning'), `class mismatch warning expected, got: ${afterChecks}`);

    // Checks tab shows the explanation
    await page.locator('.wb-head-checks button').nth(1).click();
    await page.waitForTimeout(300);
    const bodyText = await page.locator('body').innerText();
    assert(bodyText.includes('Fireball is Chaos') && bodyText.includes('Aegis Angel is Life'), 'warning text present');
    await shot(page, '21-new-build-checks', false);
    ok('new build: creature, artifact, material, gem, checks warning');

    // Persistence across reload
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('.wb-head');
    assert((await page.locator('.wb-name-input').inputValue()) === 'E2E Smoke Build', 'name persisted');
    assert((await page.locator('body').innerText()).includes('Fireball'), 'gem persisted');
    ok('local save persists after reload');
    await context.close();
  }

  // ---------------------------------------------------------------- import share code
  {
    const { context, page } = await newPage({ width: 1440, height: 1000 });
    await page.goto(BASE, { waitUntil: 'networkidle' });
    await page.locator('.section-actions').getByRole('button', { name: /Import/i }).click();
    await page.waitForSelector('.modal-card');
    await page.locator('.import-textarea').fill(sharedCode);
    await page.getByRole('button', { name: /Import build/i }).click();
    await page.waitForSelector('.wb-head', { timeout: 10000 });
    await page.waitForTimeout(300);
    assert((await page.locator('.wb-name-input').inputValue()).includes('Cleric — Endgame · Life Wall'), 'imported build name');
    const checks = (await page.locator('.wb-head-checks').innerText()).replace(/\s+/g, ' ');
    assert(checks.includes('0 errors'), 'imported build legal');
    ok('share code imports into workbench');
    await context.close();
  }

  // ---------------------------------------------------------------- mobile home, codex, workbench, plan sheet
  {
    const { context, page } = await newPage({ width: 390, height: 844 });
    await page.goto(BASE, { waitUntil: 'networkidle' });
    await page.waitForSelector('.home');
    await page.waitForTimeout(400);
    await shot(page, '04-home-mobile');
    assert((await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)) <= 1, 'mobile home overflow');
    ok('mobile home loads without overflow');

    await page.goto(BASE + '#/codex', { waitUntil: 'networkidle' });
    await page.waitForSelector('.codex-page');
    await page.waitForTimeout(400);
    await shot(page, '05-codex-mobile');
    assert((await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)) <= 1, 'mobile codex overflow');
    ok('mobile codex loads without overflow');

    // Deep link to a far-right tab: the strip must scroll the active tab into view on load.
    await page.goto(BASE + '#/codex?tab=perks', { waitUntil: 'networkidle' });
    await page.waitForSelector('.codex-page');
    await page.waitForTimeout(450);
    const activeTabVisible = await page.evaluate(() => {
      const active = document.querySelector('.codex-tab.is-active');
      const strip = document.querySelector('.codex-tabs');
      if (!active || !strip) return false;
      const a = active.getBoundingClientRect();
      const s = strip.getBoundingClientRect();
      return a.left >= s.left - 1 && a.right <= s.right + 1;
    });
    assert(activeTabVisible, 'deep-linked tab visible in the mobile strip');
    await shot(page, '05b-codex-perks-mobile');
    ok('mobile codex deep link centers the active tab');

    await openPreset(page, 'Cleric', 'Endgame · Life Wall');
    await shot(page, '14-workbench-mobile', false);
    assert((await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)) <= 1, 'mobile workbench overflow');
    ok('mobile workbench loads without overflow');
    // Mobile action bar should lead to Checks
    const checksBtn = page.locator('.wb-mobilebar button', { hasText: 'Checks' }).first();
    if (await checksBtn.count()) {
      await checksBtn.click();
      await page.waitForTimeout(500);
    }
    await shot(page, '14b-workbench-mobile-checks', false);
    ok('mobile workbench checks view');

    // Mobile plan sheet
    await page.getByRole('link', { name: /Plan sheet/i }).click();
    await page.waitForSelector('.plan-doc', { timeout: 10000 });
    await page.waitForTimeout(400);
    assert((await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)) <= 1, 'mobile plan overflow');
    await shot(page, '15-plan-mobile', false);
    ok('mobile plan sheet loads without overflow');
    await context.close();
  }

  // ---------------------------------------------------------------- tablet (820px)
  {
    const { context, page } = await newPage({ width: 820, height: 1000 });
    await page.goto(BASE, { waitUntil: 'networkidle' });
    await page.waitForSelector('.home');
    const navNamed = await page.evaluate(() => Array.from(document.querySelectorAll('.topnav-link')).every((a) => (a.textContent || '').trim().length > 0 && getComputedStyle(a).display !== 'none'));
    assert(navNamed, 'top nav links keep visible text labels at 820px');
    await openPreset(page, 'Cleric', 'Endgame · Life Wall');
    assert(await page.evaluate(() => getComputedStyle(document.querySelector('.wb-mobilebar')).display !== 'none'), 'workbench quick bar visible at 820px');
    ok('tablet nav keeps labels and workbench quick bar is available');
    await context.close();
  }

  // ---------------------------------------------------------------- PWA offline
  {
    const { context, page } = await newPage({ width: 1280, height: 900 });
    await page.goto(BASE, { waitUntil: 'networkidle' });
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
      await new Promise((resolve) => setTimeout(resolve, 900));
    });
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForTimeout(600);
    await context.setOffline(true);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.home', { timeout: 15000 });
    await page.waitForTimeout(500);
    assert((await page.locator('.lib-row').count()) >= 10, 'offline home shows the build library');
    await page.goto(BASE + '#/codex', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.codex-page', { timeout: 15000 });
    assert((await page.locator('[role="tab"]').count()) === 10, 'offline codex tabs');
    await context.setOffline(false);
    ok('PWA service worker serves home + codex offline');
    await context.close();
  }
} catch (e) {
  errors.push(`script: ${e.stack || e}`);
}

await browser.close();
console.log(`\n${results.length} checks passed.`);
if (errors.length) {
  console.error('\nErrors / console noise:');
  for (const e of errors) console.error('  ' + e);
  process.exit(1);
}
console.log('No console or script errors.');

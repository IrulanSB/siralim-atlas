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

async function openCommunityBuild(page, specName, queryText) {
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

/** Screen pages have min-height 297mm; any page taller than A4 is overflowing its printable box. */
async function planPageHeights(page) {
  return page.evaluate(() => Array.from(document.querySelectorAll('.plan-doc.plan-page-sheet')).map((el) => {
    const label = el.querySelector('.plan-page-foot-label')?.textContent || '';
    const body = el.querySelector('.plan-page-body');
    const foot = el.querySelector('.plan-page-foot');
    const cs = getComputedStyle(el);
    const contentPx = body.scrollHeight + (foot?.offsetHeight || 0) + parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom);
    return { label, height: Math.round(el.getBoundingClientRect().height), content: Math.round(contentPx) };
  }));
}

try {
  // ---------------------------------------------------------------- desktop home / library
  {
    const { context, page } = await newPage({ width: 1440, height: 1000 });
    await page.goto(BASE, { waitUntil: 'networkidle' });
    await page.waitForSelector('.home');
    await page.waitForTimeout(400);
    await shot(page, '01-home-desktop');
    ok('home loads', await page.title());
    const libTotal = await page.locator('.home-tab', { hasText: 'Build library' }).innerText();
    assert(libTotal.includes('334'), `community library total: ${libTotal}`);
    assert((await page.locator('.lib-row').count()) === 30, 'library first page has 30 community builds');
    const rowText = await page.locator('.lib-row').first().innerText();
    assert(/by /.test(rowText), 'row shows author byline');
    assert((await page.locator('.lib-row .conf-tag').count()) > 0, 'rows show era confidence badges');
    ok('community library shows 334 builds (first page of 30)');

    // Filter by specialization + stage
    await page.locator('.lib-filter-field select').selectOption('Evoker');
    await page.waitForTimeout(150);
    assert((await page.locator('.lib-row').count()) === 20, 'Evoker has 20 community builds');
    await page.locator('.lib-filters .chip', { hasText: /^Guilds/ }).click();
    await page.waitForTimeout(150);
    assert((await page.locator('.lib-row').count()) === 2, 'two Evoker Guilds-era builds');
    await page.locator('.lib-filters .chip', { hasText: /^All/ }).first().click();
    await page.locator('.lib-filter-field select').selectOption('all');
    await page.waitForTimeout(150);
    await page.locator('.lib-filters .chip', { hasText: /^Story/ }).click();
    await page.waitForTimeout(150);
    assert((await page.locator('.lib-row').count()) === 25, '25 story-era community builds');
    await page.locator('.lib-filters .chip', { hasText: /^All/ }).first().click();
    await page.waitForTimeout(150);
    ok('library filters: 20 Evoker builds, 2 Guilds-era, 25 story-era');

    // Search + community detail modal
    await page.locator('.home-search input').fill('Chain Lightning Evoker');
    await page.waitForTimeout(250);
    assert((await page.locator('.lib-row').count()) === 1, 'search finds Chain Lightning Evoker');
    await page.locator('.lib-row-name').first().click();
    await page.waitForSelector('.modal-card');
    await page.waitForTimeout(200);
    const modalText = (await page.locator('.modal-card').innerText()).toLowerCase();
    assert(modalText.includes('party') && modalText.includes('team setup from the planner link'), 'community detail modal renders party + team setup');
    assert(modalText.includes('where this build comes from') && modalText.includes('overzealous'), 'detail credits the author');
    assert(modalText.includes('not encoded'), 'detail lists what the planner link does not encode');
    assert(modalText.includes('artifact trait:'), 'detail lists Artifact traits');
    assert((await page.locator('.preset-origin-links a[href*="berated-bert.github.io/siralim-planner"]').count()) === 1, 'planner share link present');
    assert((await page.locator('.preset-origin-links a[href*="gamerofpassion.com"]').count()) >= 1, 'directory source link present');
    assert((await page.locator('.modal-card .lib-party-list li').count()) === 6, 'modal lists all six party slots');
    await shot(page, '01b-community-detail', false);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(150);
    assert((await page.locator('.modal-card').count()) === 0, 'modal closes on Escape');
    ok('community detail modal: author, links, party, not-encoded notes');
    await context.close();
  }

  // ---------------------------------------------------------------- acquisition guide (community)
  {
    const { context, page } = await newPage({ width: 1440, height: 1000 });
    await page.goto(BASE, { waitUntil: 'networkidle' });
    await page.waitForSelector('.home');
    await page.locator('.home-tab', { hasText: 'Build library' }).click();
    await page.locator('.lib-filter-field select').selectOption('Evoker');
    await page.locator('.home-search input').fill('Chain Lightning Evoker');
    await page.waitForTimeout(250);
    await page.locator('.lib-row-name').first().click();
    await page.waitForSelector('.modal-card');
    await page.waitForTimeout(200);
    await page.locator('.modal-card button', { hasText: 'Acquisition guide' }).click();
    await page.waitForURL(/\/guide$/, { timeout: 10000 });
    await page.waitForSelector('.guide-page');
    await page.waitForTimeout(700);
    assert((await page.locator('.guide-title').innerText()).includes('Chain Lightning Evoker'), 'guide title');
    const phaseCount = await page.locator('.guide-phase').count();
    assert(phaseCount >= 4, `guide phases render: ${phaseCount}`);
    const routeText = (await page.locator('.guide-route').innerText()).toLowerCase();
    assert(routeText.includes('unlock & perks') && routeText.includes('guilds & anointments') && routeText.includes('fuse '), 'route phases + fusion steps');
    const shopCount = await page.locator('.guide-shop-item').count();
    assert(shopCount > 20, `shopping list entries: ${shopCount}`);
    const originText = await page.locator('.guide-origin').innerText();
    assert(originText.includes('Overzealous'), 'guide credits the community author');
    assert((await page.locator('.guide-origin-links a[href*="berated-bert.github.io/siralim-planner"]').count()) === 1, 'guide links the original planner share link');
    // Open a step fold-out and check its sources appear.
    await page.locator('.guide-step-details summary').nth(3).click();
    await page.waitForTimeout(200);
    assert((await page.locator('.guide-step-details[open] .claim').count()) > 0, 'step fold-out shows source claims');
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(150);
    await shot(page, '01d-guide-desktop');
    // Workbench and Plan sheet both link to the guide.
    await page.locator('.guide-top a', { hasText: 'Edit build' }).click();
    await page.waitForSelector('.wb-head');
    assert((await page.locator('.wb-head a[href$="/guide"]').count()) === 1 && (await page.locator('.wb-head a[href$="/plan"]').count()) === 1, 'workbench header links to guide + plan sheet');
    await page.locator('.wb-head a[href$="/plan"]').click();
    await page.waitForSelector('.plan-doc');
    assert((await page.locator('.plan-toolbar a[href$="/guide"]').count()) === 1, 'plan sheet toolbar links back to the guide');
    ok('acquisition guide: phases, fusions, shopping list, author origin, step sources', `${phaseCount} phases, ${shopCount} shopping entries`);
    await context.close();
  }

  // ---------------------------------------------------------------- data ledger
  {
    const { context, page } = await newPage({ width: 1440, height: 1000 });
    await page.goto(BASE + '#/data', { waitUntil: 'networkidle' });
    await page.waitForSelector('.data-page');
    await page.waitForTimeout(350);
    await shot(page, '02-data-desktop');
    assert((await page.locator('.coverage-table').count()) === 1, 'coverage table present');
    assert((await page.locator('.source-registry .registry-card').count()) === 3, 'source registry lists game files, patch notes and wiki only');
    const dataText = await page.locator('.data-page').innerText();
    assert(dataText.toLowerCase().includes('community build library') && dataText.includes('334'), 'community library ledger present');
    assert(!/Rover|Compendium|spreadsheet/i.test(dataText), 'data page has no removed community-sheet source names');
    ok('data page loads: 3 allowed sources, community library ledger');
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
    const refText = await page.locator('.codex-page').innerText();
    assert(!/Rover|Compendium/i.test(refText), 'codex reference has no removed community source names');
    await shot(page, '03d-codex-reference');
    ok('codex reference opens');
    await context.close();
  }

  // ---------------------------------------------------------------- workbench + paginated A4 plan sheet + share
  {
    const { context, page } = await newPage({ width: 1440, height: 1000 });
    await openCommunityBuild(page, 'Evoker', 'Chain Lightning Evoker');
    assert((await page.locator('.wb-name-input').inputValue()).includes('Chain Lightning Evoker'), 'community build name copied');
    const checksText = (await page.locator('.wb-head-checks').innerText()).replace(/\s+/g, ' ');
    assert(checksText.includes('0 errors') && /6 warnings/.test(checksText), `community build legal with known warnings: ${checksText}`);
    await shot(page, '10-workbench-desktop', false);
    await shot(page, '10-workbench-desktop-full');
    ok('community build loads in workbench, legal', checksText);

    // Sources aside is populated for the selected slot
    await page.locator('.wb-sources, aside').last().waitFor();
    assert((await page.locator('body').innerText()).includes('Phase Champion'), 'creature visible');
    ok('workbench sources panel');

    // Team & rules
    await page.locator('.wb-rail-wrap').locator('text=Team & rules').first().click();
    await page.waitForTimeout(500);
    const editorText = await page.locator('.wb-editor').innerText();
    assert(editorText.includes('Specialization') && editorText.includes('Perks — Evoker'), 'team panel rendered');
    await shot(page, '12-workbench-team', false);
    ok('team & rules panel renders');

    // Plan sheet — A4 pages
    await page.getByRole('link', { name: /Plan sheet/i }).click();
    await page.waitForSelector('.plan-doc', { timeout: 10000 });
    await page.waitForTimeout(600);
    const pageCount = await page.locator('.plan-doc.plan-page-sheet').count();
    assert(pageCount >= 5, `plan sheet is paginated into A4 pages: ${pageCount}`);
    const labels = await page.locator('.plan-page-foot-label').allInnerTexts();
    assert(/^Summary/.test(labels[0]), `first page is the summary: ${labels[0]}`);
    assert(labels.some((l) => l.includes('full loadout')), 'slot pages present');
    assert(labels.some((l) => l.includes('Sources')), 'sources pages present');
    const pageNums = await page.locator('.plan-page-foot-num').allInnerTexts();
    assert(pageNums.every((t, i) => t === `Page ${i + 1} / ${pageCount}`), `page footers numbered: ${pageNums.slice(0, 3).join(', ')} …`);
    const firstPageText = await page.locator('.plan-doc.plan-page-sheet').first().innerText();
    assert(firstPageText.includes('Chain Lightning Evoker') && firstPageText.includes('Party & team'), 'summary page content');
    assert(firstPageText.includes('Where this build comes from') && firstPageText.includes('Overzealous'), 'summary page carries community origin');
    assert(firstPageText.toLowerCase().includes('warning'), 'summary page lists warnings');
    assert((await page.locator('.plan-doc.plan-page-sheet').first().locator('.plan-overview-table tbody tr').count()) === 6, 'overview table has six slots');
    // All screen pages fit inside A4 (min-height 297mm would grow if content overflowed).
    const heights = await planPageHeights(page);
    const overScreen = heights.filter((h) => h.height > 1124);
    assert(overScreen.length === 0, `screen pages taller than A4: ${JSON.stringify(overScreen)}`);
    await shot(page, '13-plan-sheet', false);
    ok('plan sheet paginates into A4 pages', `${pageCount} pages: ${labels.slice(0, 4).join(' | ')} … max height ${Math.max(...heights.map((h) => h.height))}px`);

    // Print emulation: each .plan-page-sheet is one A4 page, content must fit.
    await page.emulateMedia({ media: 'print' });
    await page.waitForTimeout(300);
    const printFit = await page.evaluate(() => Array.from(document.querySelectorAll('.plan-doc.plan-page-sheet')).map((el) => {
      const label = el.querySelector('.plan-page-foot-label')?.textContent || '';
      const cs = getComputedStyle(el);
      const body = el.querySelector('.plan-page-body');
      const foot = el.querySelector('.plan-page-foot');
      const height = el.clientHeight;
      return {
        label,
        height: Math.round(el.getBoundingClientRect().height),
        pageOverflow: el.scrollHeight > height + 1,
        bodyOverflow: body.scrollHeight > body.clientHeight + 1,
        footOverflow: foot.scrollHeight > foot.clientHeight + 1,
        overflow: el.scrollHeight > height + 1 || body.scrollHeight > body.clientHeight + 1 || foot.scrollHeight > foot.clientHeight + 1,
        pageBreak: cs.breakAfter,
      };
    }));
    const overflowing = printFit.filter((p) => p.overflow);
    assert(overflowing.length === 0, `print pages overflow A4: ${JSON.stringify(overflowing)}`);
    assert(printFit.every((p) => Math.abs(p.height - 1123) <= 2), `print pages are A4 height: ${printFit.map((p) => p.height).join(',')}`);
    await shot(page, '13c-plan-print', false);
    await page.emulateMedia({ media: 'screen' });
    ok('print layout: one A4 page per sheet, no clipped content', `${printFit.length} pages, ${printFit[0].height}px tall`);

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
    await context.close();
  }

  // ---------------------------------------------------------------- print fit check on two more builds (relics + team pages)
  {
    const { context, page } = await newPage({ width: 1440, height: 1000 });
    for (const [name, query] of [['Never Battle, Never Lose (Occultist Evoker)', 'Never Battle'], ['Animator: Provoke Stack', 'Provoke Stack']]) {
      await openCommunityBuild(page, name.startsWith('Animator') ? 'Animator' : 'Evoker', query);
      await page.getByRole('link', { name: /Plan sheet/i }).click();
      await page.waitForSelector('.plan-doc', { timeout: 10000 });
      await page.waitForTimeout(450);
      const count = await page.locator('.plan-doc.plan-page-sheet').count();
      const heights = await planPageHeights(page);
      const over = heights.filter((h) => h.height > 1124);
      assert(over.length === 0, `${name}: screen pages taller than A4: ${JSON.stringify(over)}`);
      await page.emulateMedia({ media: 'print' });
      await page.waitForTimeout(250);
      const fit = await page.evaluate(() => Array.from(document.querySelectorAll('.plan-doc.plan-page-sheet')).map((el) => {
        const body = el.querySelector('.plan-page-body');
        const foot = el.querySelector('.plan-page-foot');
        return {
          label: el.querySelector('.plan-page-foot-label')?.textContent || '',
          overflow: el.scrollHeight > el.clientHeight + 1 || body.scrollHeight > body.clientHeight + 1 || foot.scrollHeight > foot.clientHeight + 1,
          height: Math.round(el.getBoundingClientRect().height),
        };
      }));
      assert(fit.every((p) => !p.overflow), `${name}: print pages overflow: ${JSON.stringify(fit.filter((p) => p.overflow))}`);
      await page.emulateMedia({ media: 'screen' });
      if (name.startsWith('Never Battle')) await shot(page, '13d-plan-sheet-relics', true);
      ok(`plan sheet fits A4 for ${name}`, `${count} pages, all 297mm`);
    }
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
    assert((await page.locator('.wb-name-input').inputValue()).includes('Chain Lightning Evoker'), 'imported build name');
    const checks = (await page.locator('.wb-head-checks').innerText()).replace(/\s+/g, ' ');
    assert(checks.includes('0 errors'), 'imported build legal');
    ok('share code imports into workbench');
    await context.close();
  }

  // ---------------------------------------------------------------- mobile home, codex, workbench, plan sheet, guide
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

    await openCommunityBuild(page, 'Evoker', 'Chain Lightning Evoker');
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
    assert((await page.locator('.plan-doc.plan-page-sheet').count()) >= 5, 'mobile plan sheet renders pages');
    assert((await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)) <= 1, 'mobile plan overflow');
    await shot(page, '15-plan-mobile', false);
    ok('mobile plan sheet loads without overflow');

    // Mobile acquisition guide (from the plan toolbar link)
    await page.locator('.plan-toolbar a[href$="/guide"]').click();
    await page.waitForSelector('.guide-page', { timeout: 10000 });
    await page.waitForTimeout(700);
    assert((await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)) <= 1, 'mobile guide overflow');
    assert((await page.locator('.guide-phase').count()) >= 4 && (await page.locator('.guide-shop-item').count()) > 20, 'mobile guide content');
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(150);
    await shot(page, '16-guide-mobile', false);
    ok('mobile acquisition guide loads without overflow');
    await context.close();
  }

  // ---------------------------------------------------------------- tablet (820px)
  {
    const { context, page } = await newPage({ width: 820, height: 1000 });
    await page.goto(BASE, { waitUntil: 'networkidle' });
    await page.waitForSelector('.home');
    const navNamed = await page.evaluate(() => Array.from(document.querySelectorAll('.topnav-link')).every((a) => (a.textContent || '').trim().length > 0 && getComputedStyle(a).display !== 'none'));
    assert(navNamed, 'top nav links keep visible text labels at 820px');
    await openCommunityBuild(page, 'Evoker', 'Chain Lightning Evoker');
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
    assert((await page.locator('.lib-row').count()) >= 10, 'offline home shows the community build library');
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

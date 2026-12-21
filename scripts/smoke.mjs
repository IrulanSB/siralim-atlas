// End-to-end smoke checks and screenshots. Start the preview server first:
//   npm run build && npm run preview -- --host 127.0.0.1 --port 4173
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
let chainBuildId = '';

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

async function playbookHeights(page) {
  return page.evaluate(() => Array.from(document.querySelectorAll('.plan-page-sheet')).map((el) => {
    const body = el.querySelector('.plan-page-body');
    const foot = el.querySelector('.plan-page-foot');
    return {
      label: (el.querySelector('.plan-page-foot-label')?.textContent || '').slice(0, 60),
      height: Math.round(el.getBoundingClientRect().height),
      pageOverflow: el.scrollHeight > el.clientHeight + 1,
      bodyOverflow: body ? body.scrollHeight > body.clientHeight + 1 : false,
      footOverflow: foot ? foot.scrollHeight > foot.clientHeight + 1 : false,
    };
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
    assert((await page.locator('.topnav-link').allInnerTexts()).some((t) => /Compare/.test(t)), 'top nav has Compare');
    const libTotal = await page.locator('.home-tab', { hasText: 'Build library' }).innerText();
    assert(libTotal.includes('334'), `community library total: ${libTotal}`);
    assert((await page.locator('.lib-row').count()) === 30, 'library first page has 30 community builds');
    ok('community library shows 334 builds (first page of 30)');

    await page.locator('.lib-filter-field select').selectOption('Evoker');
    await page.waitForTimeout(150);
    assert((await page.locator('.lib-row').count()) === 20, 'Evoker has 20 community builds');
    await page.locator('.lib-filters .chip', { hasText: /^Guilds/ }).click();
    await page.waitForTimeout(150);
    assert((await page.locator('.lib-row').count()) === 2, 'two Evoker Guilds-era builds');
    await page.locator('.lib-filters .chip', { hasText: /^All/ }).first().click();
    await page.locator('.lib-filter-field select').selectOption('all');
    await page.waitForTimeout(150);

    await page.locator('.home-search input').fill('Chain Lightning Evoker');
    await page.waitForTimeout(250);
    assert((await page.locator('.lib-row').count()) === 1, 'search finds Chain Lightning Evoker');
    await page.locator('.lib-row-name').first().click();
    await page.waitForSelector('.modal-card');
    await page.waitForTimeout(200);
    const modalText = (await page.locator('.modal-card').innerText()).toLowerCase();
    assert(modalText.includes('party') && modalText.includes('team setup from the planner link'), 'community detail modal renders party + team setup');
    assert(modalText.includes('overzealous') && modalText.includes('not encoded'), 'detail credits author and lists missing encoded pieces');
    assert((await page.locator('.preset-origin-links a[href*="berated-bert.github.io/siralim-planner"]').count()) === 1, 'planner share link present');
    assert((await page.locator('.modal-card button', { hasText: /Playbook/i }).count()) === 1, 'modal offers Playbook');
    await shot(page, '01b-community-detail', false);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(150);
    assert((await page.locator('.modal-card').count()) === 0, 'modal closes on Escape');
    ok('community detail modal: author, links, party, Playbook action');
    await context.close();
  }

  // ---------------------------------------------------------------- workbench + numbers + playbook + share
  {
    const { context, page } = await newPage({ width: 1440, height: 1000 });
    await openCommunityBuild(page, 'Evoker', 'Chain Lightning Evoker');
    chainBuildId = page.url().split('/build/')[1].split('/')[0];
    assert((await page.locator('.wb-name-input').inputValue()).includes('Chain Lightning Evoker'), 'community build name copied');
    assert((await page.locator('.build-nav-tab').count()) === 5, 'workspace has Edit, Numbers, Optimize, Playbook, Compare tabs');
    const checksText = (await page.locator('.wb-head-checks').innerText()).replace(/\s+/g, ' ');
    assert(checksText.includes('0 errors') && /6 warnings/.test(checksText), `community build legal with known warnings: ${checksText}`);
    assert((await page.locator('.wb-tab', { hasText: 'Sources' }).count()) === 1, 'slot with selected items shows Sources tab');
    await shot(page, '10-workbench-desktop', false);
    ok('community build loads in workbench with workspace tabs', checksText);

    // Hide irrelevant panels: Team & rules has no Sources tab / empty hint.
    await page.locator('.wb-rail-wrap').locator('text=Team & rules').first().click();
    await page.waitForTimeout(400);
    assert((await page.locator('.wb-tabs .wb-tab').count()) === 1, 'Team & rules hides the Sources tab');
    assert((await page.locator('.wb-aside').innerText()).includes('Checks'), 'Checks tab remains visible');
    assert(!(await page.locator('.wb-aside').innerText()).includes('Team sources live next to each choice'), 'empty Sources panel removed');
    const editorText = await page.locator('.wb-editor').innerText();
    assert(editorText.includes('Specialization') && editorText.includes('Perks'), 'team panel rendered');
    await shot(page, '12-workbench-team', false);
    ok('irrelevant Sources panel hidden on Team & rules; checks visible');

    // Numbers tab
    await page.locator('.build-nav-tab', { hasText: 'Numbers' }).click();
    await page.waitForSelector('.numbers-page .sim-stats');
    await page.waitForTimeout(500);
    assert((await page.locator('.numbers-page .sim-stat').count()) === 6, 'Numbers shows six headline metrics');
    const numbersText = await page.locator('.numbers-page .sim-stats').innerText();
    assert(/MODELED EFFECTS/i.test(numbersText) && !/0 of \d+ active effects/i.test(numbersText), `Numbers shows modeled coverage: ${numbersText.replace(/\s+/g, ' ').slice(0, 220)}`);
    assert(!/0%/.test(await page.locator('.numbers-page .sim-stat', { hasText: 'Modeled effects' }).innerText()), 'modeled coverage is above zero');
    assert((await page.locator('.numbers-page .sim-table tbody tr').count()) >= 5, 'per-turn table populated');
    await shot(page, '11-numbers-desktop', true);
    // Switch scenario to realm pack and confirm enemies deal damage, then back to dummy.
    await page.locator('.numbers-page .sim-settings select').first().selectOption('realm');
    await page.waitForTimeout(500);
    const realmText = await page.locator('.numbers-page .sim-stats').innerText();
    assert(/took [1-9]/i.test(realmText), `realm scenario reports damage taken: ${realmText.replace(/\s+/g, ' ').slice(0, 160)}`);
    await page.locator('.numbers-page .sim-settings select').first().selectOption('dummy');
    await page.waitForTimeout(400);
    const covDetails = page.locator('.numbers-page .sim-details', { hasText: 'Coverage & unmodeled' });
    await covDetails.locator('summary').click();
    assert((await covDetails.innerText()).toLowerCase().includes('unmodeled'), 'Numbers lists unmodeled effects');
    const formulas = page.locator('.numbers-page .sim-details', { hasText: 'Modeled formulas & assumptions' });
    await formulas.locator('summary').click();
    assert((await formulas.innerText()).toLowerCase().includes('attack, spell and indirect damage'), 'assumptions documented');
    ok('Numbers tab: metrics, realm scenario damage taken, coverage list, assumptions');

    // Playbook tab
    await page.locator('.build-nav-tab', { hasText: 'Playbook' }).click();
    await page.waitForSelector('.playbook-page .plan-page-sheet');
    await page.waitForTimeout(500);
    const initialPages = await page.locator('.plan-page-sheet').count();
    assert(initialPages >= 15, `default Playbook has many A4 pages: ${initialPages}`);
    assert((await page.locator('.pb-option').count()) === 9, 'Playbook offers 9 section toggles');
    assert((await page.locator('.pb-option input:checked').count()) === 7, '7 sections ON by default');
    const countsText = await page.locator('.pb-options-count').innerText();
    assert(countsText.includes(`${initialPages} A4 page`), `page count matches sheets: ${countsText}`);
    const pageNums = await page.locator('.plan-page-foot-num').allInnerTexts();
    assert(pageNums.every((t, i) => t === `Page ${i + 1} / ${initialPages}`), 'every sheet is numbered Page n / N');
    assert((await page.locator('.pb-step-row').count()) > 10, 'acquisition route steps rendered as compact checklist');
    assert((await page.locator('.pb-shop-row').count()) > 20, 'shopping list rendered');
    await shot(page, '13-playbook-desktop', false);

    // Section toggles + live page count
    await page.locator('.pb-option', { hasText: 'Acquisition route' }).locator('input').click();
    await page.locator('.pb-option', { hasText: 'Shopping list' }).locator('input').click();
    await page.locator('.pb-option', { hasText: 'Sources & evidence' }).locator('input').click();
    await page.waitForTimeout(300);
    const fewerPages = await page.locator('.plan-page-sheet').count();
    assert(fewerPages < initialPages - 4, `toggling sections off removes pages: ${initialPages} -> ${fewerPages}`);
    assert((await page.locator('.plan-sheet-route, .plan-sheet-shopping, .plan-sheet-sources').count()) === 0, 'route/shopping/sources pages removed');
    assert((await page.locator('.pb-options-count').innerText()).includes(`${fewerPages} A4 page`), 'page count updates live');
    // Simulator summary toggle on adds a page
    await page.locator('.pb-option', { hasText: 'Simulator summary' }).locator('input').click();
    await page.waitForTimeout(500);
    const withNumbers = await page.locator('.plan-page-sheet').count();
    assert(withNumbers === fewerPages + 1, 'toggling Simulator summary adds one page');
    assert((await page.locator('.plan-sheet-numbers').count()) === 1, 'simulator summary page rendered');
    // Toggle back, then clear per-build override so defaults return.
    await page.locator('.pb-option', { hasText: 'Simulator summary' }).locator('input').click();
    await page.getByRole('button', { name: /Use global default/i }).click();
    await page.waitForTimeout(400);
    assert((await page.locator('.plan-page-sheet').count()) === initialPages, 'Use global default restores the default sections');
    assert((await page.locator('.pb-option input:checked').count()) === 7, 'default checkboxes restored');
    ok('Playbook section checklist, live page count, Simulator summary page, reset to global default');

    // Check-off persistence and reset
    const stepChecks = page.locator('.pb-step-row .pb-check');
    const firstCheck = stepChecks.first();
    await firstCheck.click();
    await page.waitForTimeout(150);
    assert((await firstCheck.getAttribute('aria-checked')) === 'true', 'route step check-off toggles on');
    assert(/1 route step/.test(await page.locator('.pb-options-progress').innerText()), 'check-off counter updates');
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('.playbook-page .plan-page-sheet');
    await page.waitForTimeout(500);
    assert((await page.locator('.pb-step-row .pb-check').first().getAttribute('aria-checked')) === 'true', 'check-off persists across reload');
    await page.getByRole('button', { name: /Reset check-offs/i }).click();
    await page.waitForTimeout(150);
    assert((await page.locator('.pb-step-row .pb-check').first().getAttribute('aria-checked')) === 'false', 'reset check-offs clears them');
    ok('Playbook check-offs persist locally and reset');

    // Print fit + blank printed checkboxes
    await page.emulateMedia({ media: 'print' });
    await page.waitForTimeout(300);
    const fit = await playbookHeights(page);
    assert(fit.length === initialPages, 'all pages present in print media');
    assert(fit.every((p) => !p.pageOverflow && !p.bodyOverflow && !p.footOverflow), `print pages fit A4 without clipping: ${JSON.stringify(fit.filter((p) => p.pageOverflow || p.bodyOverflow || p.footOverflow))}`);
    assert(fit.every((p) => Math.abs(p.height - 1123) <= 2), `print pages are A4 height: ${fit.map((p) => p.height).slice(0, 3).join(',')}`);
    const svgDisplay = await page.locator('.pb-step-row .pb-check svg').first().evaluate((el) => getComputedStyle(el).display).catch(() => 'none');
    assert(svgDisplay === 'none', 'printed check boxes hide on-screen ticks');
    await shot(page, '13b-playbook-print', false);
    await page.emulateMedia({ media: 'screen' });
    const maxContent = Math.max(...(await Promise.all([])).map(() => 0), 0);
    void maxContent;
    ok('Playbook print layout: A4 pages fit with no clipped content, checkboxes print blank', `${fit.length} pages`);

    // Markdown + Share modals
    await page.getByRole('button', { name: /^Markdown$/i }).click();
    await page.waitForSelector('.modal-card');
    const md = await page.locator('.modal-card textarea').inputValue();
    assert(md.includes('Chain Lightning Evoker'), 'Markdown sheet carries the build name');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(150);
    await page.getByRole('button', { name: /^Share$/i }).click();
    await page.waitForSelector('.modal-card');
    const vals = await page.locator('.modal-card textarea').evaluateAll((els) => els.map((e) => e.value));
    sharedCode = vals.find((v) => v.startsWith('SA1')) || '';
    assert(sharedCode.length > 200, 'share code produced');
    assert(vals.some((v) => v.includes('#/import/SA1')), 'share URL produced');
    await shot(page, '13c-playbook-share', false);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(150);
    ok('Playbook Markdown and Share modals', `${sharedCode.length} char share code`);

    // Old guide/plan URLs redirect to Playbook
    await page.goto(`${BASE}#/build/${chainBuildId}/guide`, { waitUntil: 'networkidle' });
    await page.waitForSelector('.playbook-page');
    assert(page.url().includes(`/build/${chainBuildId}/playbook`), 'legacy /guide URL redirects to Playbook');
    await page.goto(`${BASE}#/build/${chainBuildId}/plan`, { waitUntil: 'networkidle' });
    await page.waitForSelector('.playbook-page');
    assert(page.url().includes(`/build/${chainBuildId}/playbook`), 'legacy /plan URL redirects to Playbook');
    ok('legacy plan/guide routes redirect to Playbook');
    await context.close();
  }

  // ---------------------------------------------------------------- data ledger + codex
  {
    const { context, page } = await newPage({ width: 1440, height: 1000 });
    await page.goto(BASE + '#/data', { waitUntil: 'networkidle' });
    await page.waitForSelector('.data-page');
    await page.waitForTimeout(350);
    await shot(page, '02-data-desktop');
    assert((await page.locator('.coverage-table').count()) === 1, 'coverage table present');
    assert((await page.locator('.source-registry .registry-card').count()) === 3, 'source registry lists game files, patch notes and wiki only');
    const dataText = await page.locator('.data-page').innerText();
    assert(!/Rover|Compendium|spreadsheet/i.test(dataText), 'data page has no removed community-sheet source names');
    ok('data page loads: 3 allowed sources');
    await context.close();
  }
  {
    const { context, page } = await newPage({ width: 1440, height: 1000 });
    await page.goto(BASE + '#/codex', { waitUntil: 'networkidle' });
    await page.waitForSelector('.codex-page');
    await page.waitForTimeout(400);
    await shot(page, '03-codex-desktop');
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
    await page.keyboard.press('Escape');
    await page.waitForTimeout(150);
    assert((await page.locator('[role="dialog"]').count()) === 0, 'dialog closes on Escape');
    await page.locator('#codex-tab-creatures').click();
    await page.locator('#codex-search').fill('Aegis Angel');
    await page.locator('[aria-label="Open creature entry for Aegis Angel"]').click();
    await dialog.waitFor();
    await page.waitForTimeout(200);
    await page.keyboard.press('Escape');
    await page.locator('#codex-tab-reference').click();
    await page.waitForTimeout(250);
    assert(!/Rover|Compendium/i.test(await page.locator('.codex-page').innerText()), 'codex reference clean');
    await shot(page, '03d-codex-reference');
    ok('codex creature + reference views clean');
    await context.close();
  }

  // ---------------------------------------------------------------- compare (build context + suggestions + global)
  {
    const { context, page } = await newPage({ width: 1440, height: 1000 });
    await openCommunityBuild(page, 'Evoker', 'Chain Lightning Evoker');
    await page.locator('.build-nav-tab', { hasText: 'Compare' }).click();
    await page.waitForSelector('.compare-page');
    await page.waitForTimeout(500);
    assert((await page.locator('.compare-picked .compare-chip').count()) === 1, 'Compare starts with the current build');
    assert((await page.locator('.compare-suggest-row').count()) >= 2, 'relevant community suggestions appear');
    const suggestText = await page.locator('.compare-suggest-list').innerText();
    assert(/same specialization/i.test(suggestText) && /shares/i.test(suggestText), 'suggestions explain why they are relevant');
    await page.locator('.compare-suggest-row').first().getByRole('button', { name: /Compare/i }).click();
    await page.waitForTimeout(600);
    assert((await page.locator('.compare-picked .compare-chip').count()) === 2, 'suggestion added to comparison');
    const cols = await page.locator('.compare-table').first().locator('thead th').count();
    assert(cols === 3, `metrics table has metric + 2 build columns: ${cols}`);
    assert((await page.locator('.compare-table td.is-best').count()) > 0, 'winner per metric highlighted');
    assert((await page.locator('.compare-panel', { hasText: 'Damage by source' }).count()) === 1, 'damage source comparison present');
    assert((await page.locator('.compare-panel', { hasText: 'Party & fusions' }).count()) === 1, 'party comparison present');
    await shot(page, '14-compare-desktop', true);
    ok('per-build Compare: relevant suggestions, add, winners, source and party tables');

    // Community library picker tab
    await page.locator('.compare-picker-tab', { hasText: 'Community library' }).click();
    await page.waitForSelector('.compare-lib-filters input');
    await page.locator('.compare-lib-filters input').fill('Animator');
    await page.waitForTimeout(250);
    assert((await page.locator('.compare-lib-row').count()) > 0, 'community library picker filters builds');
    await page.locator('.compare-lib-row').first().getByRole('button', { name: /Add/i }).click();
    await page.waitForTimeout(600);
    assert((await page.locator('.compare-picked .compare-chip').count()) === 3, 'third build added from full library');
    assert((await page.locator('.compare-picker').count()) === 0, 'picker hidden once 3 builds selected');
    await page.locator('.compare-chip button[aria-label^="Remove"]').first().click();
    await page.waitForTimeout(300);
    assert((await page.locator('.compare-picked .compare-chip').count()) === 2, 'removing a non-anchor build works');

    // Global /compare route
    await page.goto(BASE + '#/compare', { waitUntil: 'networkidle' });
    await page.waitForSelector('.compare-page');
    await page.waitForTimeout(300);
    assert((await page.locator('.compare-topbar').innerText()).includes('Compare'), 'global Compare route renders');
    ok('Compare library picker, remove, and global /compare route');
    await context.close();
  }

  // ---------------------------------------------------------------- optimizer (worker) + save copy
  {
    const { context, page } = await newPage({ width: 1440, height: 1000 });
    await openCommunityBuild(page, 'Evoker', 'Chain Lightning Evoker');
    await page.locator('.build-nav-tab', { hasText: 'Optimize' }).click();
    await page.waitForSelector('.optimize-page');
    await page.waitForTimeout(300);
    await shot(page, '15-optimize-config', false);
    // Configure Efreet golden pool, let the optimizer pick the specialization, quick budget.
    await page.locator('.opt-config .sim-field', { hasText: 'Creature pool' }).locator('select').selectOption('efreet-burning');
    await page.locator('.opt-config .sim-field', { hasText: 'Specialization' }).locator('select').selectOption('choose');
    await page.locator('.opt-config .sim-field', { hasText: 'Time budget' }).locator('select').selectOption('5000');
    await page.getByRole('button', { name: /Run optimizer/i }).click();
    await page.waitForSelector('.opt-config .btn-danger', { timeout: 5000 });
    await page.waitForSelector('.opt-alts, .opt-error', { timeout: 60000 });
    await page.waitForTimeout(500);
    assert((await page.locator('.opt-error').count()) === 0, `optimizer error: ${await page.locator('.opt-error').innerText().catch(() => '')}`);
    assert((await page.locator('.opt-alts tbody tr').count()) >= 2, 'optimizer returns ranked alternatives');
    const optText = await page.locator('.opt-results').innerText();
    assert(/Why this wins/i.test(optText) && /Per-effect contribution/i.test(optText), 'optimizer explains the result');
    assert(/Pareto/.test(optText), 'Pareto tags shown');
    assert(/Anointments:|Fusions:/.test(optText), 'changes list shows fusions/perks');
    await shot(page, '15b-optimize-result', true);
    // Inspect an alternative row switches the view.
    await page.locator('.opt-alts tbody tr').nth(1).getByRole('button', { name: /Inspect/i }).click();
    await page.waitForTimeout(250);
    assert((await page.locator('.opt-alts tbody tr').nth(1).getByRole('button', { name: /Viewing/i }).count()) === 1, 'inspect alternative switches selected candidate');
    // Save as new build copies to My builds and opens Numbers.
    await page.getByRole('button', { name: /Save as new build/i }).click();
    await page.waitForURL(/\/numbers$/, { timeout: 10000 });
    await page.waitForSelector('.numbers-page .sim-stats');
    await page.waitForTimeout(500);
    assert((await page.locator('.wb-name-input').count()) === 0, 'optimized copy opened in Numbers workspace');
    const optName = await page.locator('.numbers-page .sim-head h1').innerText();
    assert(optName.includes('Optimized'), `optimized copy name: ${optName}`);
    const optNumbers = await page.locator('.numbers-page .sim-stats').innerText();
    assert(!/0% of modeled|MODELED EFFECTS\s*0%/i.test(optNumbers.replace(/\s+/g, ' ')), 'optimized build has modeled coverage');
    await shot(page, '15c-optimized-numbers', false);
    // Back on Home the original and optimized copy exist in My builds.
    await page.goto(BASE, { waitUntil: 'networkidle' });
    await page.waitForSelector('.home');
    const mineTab = page.locator('.home-tab', { hasText: 'My builds' });
    assert((await mineTab.innerText()).includes('2'), 'My builds shows original + optimized copy');
    ok('Optimize tab: worker search, ranked/Pareto alternatives, explanation, save as new build', optName);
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
    // Empty Sources tab should disappear once this slot has an item? It appears now (entries exist) - then on empty slot 2 it should hide.
    await page.locator('.wb-editor button', { hasText: 'Sword' }).first().click();
    const range = page.locator('.wb-editor input[type=range]').first();
    await range.evaluate((el) => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      setter.call(el, '25');
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await page.waitForTimeout(250);
    await page.locator('.wb-editor button', { hasText: /^Choose$/ }).first().click();
    await page.waitForSelector('.picker-modal');
    assert((await page.locator('.picker-modal .modal-title').innerText()).includes('Stat Slot I'), 'stat picker open');
    await page.locator('.picker-row', { hasText: 'Defense' }).first().click();
    await page.waitForTimeout(250);
    await page.locator('.wb-editor button', { hasText: 'Choose a spell' }).first().click();
    await page.waitForSelector('.picker-modal');
    await page.locator('.picker-modal input[type=search]').fill('Fireball');
    await page.locator('.picker-row', { hasText: 'Fireball' }).first().click();
    await page.waitForTimeout(350);
    const afterChecks = (await page.locator('.wb-head-checks').innerText()).replace(/\s+/g, ' ');
    assert(afterChecks.includes('0 errors') && afterChecks.includes('1 warning'), `class mismatch warning expected, got: ${afterChecks}`);
    await page.locator('.wb-head-checks button').nth(1).click();
    await page.waitForTimeout(300);
    const bodyText = await page.locator('body').innerText();
    assert(bodyText.includes('Fireball is Chaos') && bodyText.includes('Aegis Angel is Life'), 'warning text present');
    await shot(page, '21-new-build-checks', false);
    ok('new build: creature, artifact, material, gem, checks warning');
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

  // ---------------------------------------------------------------- mobile
  {
    const { context, page } = await newPage({ width: 390, height: 844 });
    await page.goto(BASE, { waitUntil: 'networkidle' });
    await page.waitForSelector('.home');
    await page.waitForTimeout(400);
    await shot(page, '04-home-mobile');
    assert((await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)) <= 1, 'mobile home overflow');
    assert((await page.locator('.mobile-nav-link').count()) === 4, 'mobile nav shows Builds, Compare, Codex, Data');
    ok('mobile home loads without overflow');

    await page.goto(BASE + '#/codex', { waitUntil: 'networkidle' });
    await page.waitForSelector('.codex-page');
    await page.waitForTimeout(400);
    await shot(page, '05-codex-mobile');
    assert((await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)) <= 1, 'mobile codex overflow');
    ok('mobile codex loads without overflow');

    await page.goto(BASE + '#/codex?tab=perks', { waitUntil: 'networkidle' });
    await page.waitForSelector('.codex-page');
    await page.waitForTimeout(450);
    const activeTabVisible = await page.evaluate(() => {
      const active = document.querySelector('.codex-tab.is-active');
      const strip = document.querySelector('.codex-tabs');
      if (!active || !strip) return false;
      const a = active.getBoundingClientRect(); const s = strip.getBoundingClientRect();
      return a.left >= s.left - 1 && a.right <= s.right + 1;
    });
    assert(activeTabVisible, 'deep-linked tab visible in the mobile strip');
    ok('mobile codex deep link centers the active tab');

    await openCommunityBuild(page, 'Evoker', 'Chain Lightning Evoker');
    await shot(page, '14-workbench-mobile', false);
    assert((await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)) <= 1, 'mobile workbench overflow');
    assert((await page.locator('.build-nav-tab').count()) === 5, 'mobile workspace tabs available');
    ok('mobile workbench + tabs load without overflow');

    // mobile Numbers
    await page.locator('.build-nav-tab', { hasText: 'Numbers' }).click();
    await page.waitForSelector('.numbers-page .sim-stats');
    await page.waitForTimeout(400);
    assert((await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)) <= 1, 'mobile numbers overflow');
    await shot(page, '14b-numbers-mobile', false);
    ok('mobile Numbers loads without overflow');

    // mobile Playbook
    await page.locator('.build-nav-tab', { hasText: 'Playbook' }).click();
    await page.waitForSelector('.playbook-page .plan-page-sheet');
    await page.waitForTimeout(500);
    assert((await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)) <= 1, 'mobile playbook overflow');
    assert((await page.locator('.pb-options .pb-option').count()) === 9, 'mobile sheet options visible');
    await shot(page, '15-playbook-mobile', false);
    ok('mobile Playbook loads without overflow');

    // mobile Compare
    await page.locator('.build-nav-tab', { hasText: 'Compare' }).click();
    await page.waitForSelector('.compare-page');
    await page.waitForTimeout(500);
    assert((await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)) <= 1, 'mobile compare overflow');
    await page.locator('.compare-suggest-row').first().getByRole('button', { name: /Compare/i }).click();
    await page.waitForTimeout(600);
    assert((await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)) <= 1, 'mobile compare table no body overflow');
    await shot(page, '15b-compare-mobile', false);
    ok('mobile Compare loads and compares without body overflow');

    // mobile Optimize page renders without overflow (no long search needed)
    await page.locator('.build-nav-tab', { hasText: 'Optimize' }).click();
    await page.waitForSelector('.optimize-page');
    await page.waitForTimeout(350);
    assert((await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)) <= 1, 'mobile optimize overflow');
    await shot(page, '15c-optimize-mobile', false);
    ok('mobile Optimize config loads without overflow');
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

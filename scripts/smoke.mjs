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
let chainBuildName = '';

function norm(value) {
  return (value || '').replace(/\s+/g, ' ').trim();
}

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

async function inViewport(page, locator) {
  if (!(await locator.isVisible().catch(() => false))) return false;
  const box = await locator.boundingBox();
  if (!box) return false;
  const vp = page.viewportSize();
  return box.width > 1 && box.height > 1
    && box.x >= -1 && box.y >= -1
    && box.x + box.width <= vp.width + 1
    && box.y + box.height <= vp.height + 1;
}

async function assertOptimizeRunAccess(page, label) {
  const runBtn = page.locator('.opt-runbar .opt-run-btn');
  await runBtn.waitFor({ state: 'visible' });
  assert((await page.locator('.opt-runbar .opt-run-btn').count()) === 1, `${label}: one primary run-bar button`);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(150);
  assert(await inViewport(page, runBtn), `${label}: Run optimizer is in the viewport without scrolling`);
  const vp = page.viewportSize();
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await page.waitForTimeout(350);
  if (vp.width <= 1020) {
    assert(await inViewport(page, runBtn), `${label}: sticky run bar keeps Run optimizer visible after scrolling`);
  } else {
    await page.evaluate(() => document.querySelector('.opt-runbar .opt-run-btn')?.scrollIntoView({ block: 'center' }));
    await page.waitForTimeout(250);
    assert(await inViewport(page, runBtn), `${label}: Run optimizer stays reachable after scrolling`);
  }
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(150);
}

async function verifyScenarioPickerBasics(page, label) {
  await page.waitForSelector('.scn-modal');
  const tabs = (await page.locator('.scn-modal .scn-tabs .scn-tab').allInnerTexts()).map(norm);
  assert(tabs.some((t) => t === 'Quick presets'), `${label}: Quick presets tab present`);
  assert(tabs.some((t) => /^Scenario library 708$/.test(t)), `${label}: Scenario library shows 708 scenarios (${tabs.join(' | ')})`);
  assert(tabs.some((t) => t === 'Custom encounter'), `${label}: Custom encounter tab present`);

  assert((await page.locator('.scn-modal .scn-presets .scn-preset-card').count()) === 3, `${label}: 3 quick presets`);
  const presetText = norm(await page.locator('.scn-modal .scn-presets').innerText());
  assert(/Training dummy/i.test(presetText) && /Default/.test(presetText) && /Legacy/.test(presetText), `${label}: quick presets include default and legacy labels`);
  const selectedPreset = page.locator('.scn-modal .scn-preset-card.is-selected .scn-preset-name');
  assert((await selectedPreset.count()) === 1 && /Training dummy/i.test(await selectedPreset.innerText()), `${label}: Training dummy is the selected default preset`);

  await page.locator('.scn-modal .scn-tabs .scn-tab', { hasText: 'Scenario library' }).click();
  await page.waitForSelector('.scn-modal .scn-cat-row');
  const cats = (await page.locator('.scn-modal .scn-cat-row .chip').allInnerTexts()).map(norm);
  for (const expected of ['All 708', 'Realm packs 116', 'Story 21', 'Nether 105', 'Gate of the Gods 300', 'Rodian Masters 156', 'False Gods 10']) {
    assert(cats.includes(expected), `${label}: scenario category "${expected}" present (${cats.join(', ')})`);
  }

  await page.locator('.scn-modal .scn-cat-row .chip', { hasText: 'False Gods' }).click();
  await page.waitForTimeout(200);
  const blockedNote = norm(await page.locator('.scn-modal .scn-lib-note').innerText());
  assert(/Profile-only category/i.test(blockedNote) && /cannot be selected/i.test(blockedNote), `${label}: profile-only category notice shown`);
  assert((await page.locator('.scn-modal .scn-list .scn-card.is-blocked').count()) === 10, `${label}: 10 False Gods profile cards blocked`);
  assert((await page.locator('.scn-modal .scn-list .scn-card-select:not(.is-blocked)').count()) === 0, `${label}: profile-only cards are not selectable`);
  assert((await page.locator('.scn-modal .scn-list .scn-card-select.is-blocked[aria-disabled="true"]').count()) === 10, `${label}: profile-only cards marked aria-disabled`);
  const blockedText = norm(await page.locator('.scn-modal .scn-list').innerText());
  assert(/Profile only/i.test(blockedText) && /no verified enemy stats/i.test(blockedText), `${label}: profile-only labels shown on cards`);

  await page.locator('.scn-modal .scn-cat-row .chip', { hasText: 'Gate of the Gods' }).click();
  await page.waitForSelector('.scn-modal .scn-gate-controls');
  assert((await page.locator('.scn-modal .scn-gate-controls select').count()) === 2, `${label}: Gate god/realm and difficulty filters present`);
  const gateStatus = norm(await page.locator('.scn-modal .scn-lib-status').innerText());
  assert(/^300 scenarios/.test(gateStatus) && /30 gods × D1–D10/.test(gateStatus), `${label}: Gate filter shows 300 scenarios / 30 gods (${gateStatus})`);
  const gateCard = norm(await page.locator('.scn-modal .scn-list .scn-card').first().innerText());
  assert(/Proxy stats/.test(gateCard) && /Proxy god stats · god challenge trait unmodeled/i.test(gateCard), `${label}: Gate card shows proxy labels`);
  assert((await page.locator('.scn-modal .scn-list .scn-card').count()) >= 10, `${label}: Gate scenarios listed`);

  await page.locator('.scn-modal .scn-cat-row .chip', { hasText: /^All/ }).click();
  await page.waitForTimeout(200);
  assert(/^708 scenarios/.test(norm(await page.locator('.scn-modal .scn-lib-status').innerText())), `${label}: All category restores 708 scenarios`);
}

async function applyLibraryScenario(page, { categoryText, searchText, difficulty, cardNamePart }) {
  await page.locator('.scn-modal .scn-tabs .scn-tab', { hasText: 'Scenario library' }).click();
  await page.waitForSelector('.scn-modal .scn-cat-row');
  await page.locator('.scn-modal .scn-cat-row .chip', { hasText: categoryText || /^All/ }).click();
  await page.waitForTimeout(200);
  if (difficulty != null) {
    await page.locator('.scn-modal .scn-gate-controls select').nth(1).selectOption(String(difficulty));
    await page.waitForTimeout(250);
  }
  if (searchText) {
    await page.locator('.scn-modal .scn-search input').fill(searchText);
    await page.waitForTimeout(300);
  }
  const cards = page.locator('.scn-modal .scn-list .scn-card');
  await cards.first().waitFor();
  const card = cardNamePart ? cards.filter({ hasText: cardNamePart }).first() : cards.first();
  assert((await card.count()) > 0, `scenario card "${cardNamePart || 'first'}" found`);
  const select = card.locator('.scn-card-select:not(.is-blocked)');
  assert((await select.count()) === 1, `scenario card "${cardNamePart || 'first'}" is selectable`);
  await select.click();
  await page.waitForTimeout(150);
  const preview = norm(await page.locator('.scn-modal .scn-foot').innerText());
  if (cardNamePart) assert(preview.includes(cardNamePart), `scenario preview includes ${cardNamePart}: ${preview.slice(0, 160)}`);
  await page.getByRole('button', { name: /Apply scenario/i }).click();
  await page.waitForSelector('.scn-modal', { state: 'detached' });
  await page.waitForTimeout(450);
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

  // ---------------------------------------------------------------- workbench + numbers + scenarios + playbook + share
  {
    const { context, page } = await newPage({ width: 1440, height: 1000 });
    await openCommunityBuild(page, 'Evoker', 'Chain Lightning Evoker');
    chainBuildId = page.url().split('/build/')[1].split('/')[0];
    chainBuildName = await page.locator('.wb-name-input').inputValue();
    assert(chainBuildName.includes('Chain Lightning Evoker'), 'community build name copied');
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

    // Numbers tab (fresh context: Training Dummy is the default scenario).
    await page.locator('.build-nav-tab', { hasText: 'Numbers' }).click();
    await page.waitForSelector('.numbers-page .sim-stats');
    await page.waitForTimeout(500);
    assert((await page.locator('.numbers-page .sim-stat').count()) === 6, 'Numbers shows six headline metrics');
    const defaultScenario = norm(await page.locator('.numbers-page .scn-trigger-field').innerText());
    assert(/Training Dummy/i.test(defaultScenario), `fresh Numbers defaults to Training Dummy: ${defaultScenario}`);
    assert(/No enemy turns|Dummy/i.test(defaultScenario), 'default scenario shows dummy badges');
    const defaultLabels = (await page.locator('.numbers-page .sim-stat .label').allInnerTexts()).map((t) => t.toLowerCase());
    assert(defaultLabels.some((l) => l.includes('damage · 5 turns')) && defaultLabels.some((l) => l.includes('time to kill')), `dummy uses horizon/dummy labels: ${defaultLabels.join(' | ')}`);
    assert(!defaultLabels.some((l) => l.includes('damage to clear')), 'dummy does not use clear-aware labels');
    const numbersText = await page.locator('.numbers-page .sim-stats').innerText();
    assert(/MODELED EFFECTS/i.test(numbersText) && !/0 of \d+ active effects/i.test(numbersText), `Numbers shows modeled coverage: ${numbersText.replace(/\s+/g, ' ').slice(0, 220)}`);
    assert(!/0%/.test(await page.locator('.numbers-page .sim-stat', { hasText: 'Modeled effects' }).innerText()), 'modeled coverage is above zero');
    assert((await page.locator('.numbers-page .sim-table tbody tr').count()) >= 5, 'per-turn table populated');
    await shot(page, '11-numbers-desktop', true);
    const covDetails = page.locator('.numbers-page .sim-details', { hasText: 'Coverage & unmodeled' });
    await covDetails.locator('summary').click();
    assert((await covDetails.innerText()).toLowerCase().includes('unmodeled'), 'Numbers lists unmodeled effects');
    const formulas = page.locator('.numbers-page .sim-details', { hasText: 'Modeled formulas & assumptions' });
    await formulas.locator('summary').click();
    assert((await formulas.innerText()).toLowerCase().includes('attack, spell and indirect damage'), 'assumptions documented');
    ok('Numbers default Training Dummy: six metrics, modeled coverage, per-turn table, coverage, assumptions');

    // Scenario picker: quick presets, library categories/counts, profile-only disabled, Gate proxy labels.
    await page.locator('.numbers-page .scn-trigger-field').click();
    await verifyScenarioPickerBasics(page, 'Numbers scenario picker');
    ok('scenario picker: Quick presets, library categories/counts, profile-only blocked, Gate proxy labels');

    // Pick Gate of the Gods D10, verify clear labels + Gate/proxy warnings + enemies + enemy coverage.
    await applyLibraryScenario(page, { categoryText: 'Gate of the Gods', difficulty: '10', cardNamePart: 'Difficulty 10' });
    const gateTrigger = norm(await page.locator('.numbers-page .scn-trigger-field').innerText());
    assert(/Gate of the Gods.*Difficulty 10/i.test(gateTrigger) && /enemy Lv 1500/i.test(gateTrigger), `Numbers trigger shows Gate D10: ${gateTrigger.slice(0, 220)}`);
    const gateStrip = norm(await page.locator('.numbers-scenario-strip').innerText());
    assert(/Gate of the Gods/.test(gateStrip) && /clear/i.test(gateStrip) && /Proxy stats/.test(gateStrip), `Gate strip shows clear + proxy badges: ${gateStrip.slice(0, 220)}`);
    assert(/Proxy god stats · god challenge trait unmodeled/i.test(gateStrip), 'Gate strip shows proxy god warning');
    assert(/Ally Lv 100 vs enemy Lv 1500/i.test(gateStrip), 'Gate strip shows fixed ally level vs D10 enemy level');
    const gateLabels = (await page.locator('.numbers-page .sim-stat .label').allInnerTexts()).join(' | ').toLowerCase();
    assert(gateLabels.includes('damage to clear') && gateLabels.includes('turns to clear'), `Gate uses clear-aware stat labels: ${gateLabels}`);
    assert(!gateLabels.includes('time to kill'), 'clear scenario does not show dummy Time to kill label');
    assert((await page.locator('.numbers-enemies-panel').count()) === 1, 'Gate enemies panel rendered');
    assert((await page.locator('.numbers-enemies-panel tbody tr').count()) === 6, 'Gate enemies list has six enemies');
    const gateEnemyText = norm(await page.locator('.numbers-enemies-panel').innerText());
    assert(/Gate god proxy \(stats assumed\)/i.test(gateEnemyText) && /Proxy stats/i.test(gateEnemyText), 'Gate enemy table marks proxy god');
    assert(/1,500|1500/.test(gateEnemyText), 'Gate D10 enemy level shown in enemy table');
    const gateEnemyNote = norm(await page.locator('.numbers-enemy-note').innerText());
    assert(/Gate of the Gods/.test(gateEnemyNote) && /proxy approximations/i.test(gateEnemyNote), `Gate enemy note explains proxy stats: ${gateEnemyNote.slice(0, 160)}`);
    const enemyCov = page.locator('.numbers-enemy-coverage');
    assert((await enemyCov.count()) === 1, 'enemy coverage & gaps section rendered');
    assert(/Enemy coverage & gaps/i.test(norm(await enemyCov.locator('summary').innerText())), 'enemy coverage summary visible');
    assert((await page.locator('.numbers-cov-crosslink').count()) === 1, 'enemy coverage crosslink present');
    await shot(page, '11b-numbers-gate-desktop', true);
    ok('Numbers Gate D10: clear labels, proxy warning, 6 enemies, enemy coverage section');

    // Pick family six-stack (Luckmantria), verify labels/notes/enemies update.
    await page.locator('.numbers-page .scn-trigger-field').click();
    await applyLibraryScenario(page, { categoryText: 'Realm packs', searchText: 'Luckmantria', cardNamePart: 'Luckmantria Family Six-Stack' });
    const luckTrigger = norm(await page.locator('.numbers-page .scn-trigger-field').innerText());
    assert(/Luckmantria Family Six-Stack/i.test(luckTrigger) && /1 wave \/ 6 enemies/i.test(luckTrigger), `Numbers trigger shows family stack: ${luckTrigger.slice(0, 200)}`);
    const luckStrip = norm(await page.locator('.numbers-scenario-strip').innerText());
    assert(/Realm · Gambler's Hive/.test(luckStrip) && /clear/i.test(luckStrip) && /1 wave \/ 6 enemies/.test(luckStrip) && /RD 75/.test(luckStrip), `Luckmantria clear-aware strip shown: ${luckStrip.slice(0, 220)}`);
    assert(/Verified/.test(luckStrip) && /Data-backed stats/.test(luckStrip), 'Luckmantria strip shows verified data-backed badges');
    assert(/Unmodeled notes \(2\)/.test(luckStrip), 'Luckmantria shows unmodeled notes');
    const luckEnemyText = norm(await page.locator('.numbers-enemies-panel').innerText());
    assert((await page.locator('.numbers-enemies-panel tbody tr').count()) === 6, 'Luckmantria enemies list has six enemies');
    for (const name of ['Ace Luckmantria', 'Club Luckmantria', 'Diamond Luckmantria', 'Heart Luckmantria', 'Joker Luckmantria', 'Spade Luckmantria']) {
      assert(luckEnemyText.includes(name), `Luckmantria enemy list includes ${name}`);
    }
    assert((await page.locator('.numbers-enemy-coverage').count()) === 1, 'Luckmantria enemy coverage section rendered');
    await shot(page, '11c-numbers-luckmantria-desktop', true);
    ok('Numbers Luckmantria family six-stack: clear labels, six enemies, unmodeled notes, enemy coverage');

    // Custom encounter builder: create one enemy and apply.
    await page.locator('.numbers-page .scn-trigger-field').click();
    await page.waitForSelector('.scn-modal');
    await page.locator('.scn-modal .scn-tabs .scn-tab', { hasText: 'Custom encounter' }).click();
    await page.waitForSelector('.scn-modal .enb');
    assert(/0 usable waves · 0 valid enemies/.test(norm(await page.locator('.scn-modal .enb-foot').innerText())), 'empty custom builder reports 0 usable');
    assert(await page.getByRole('button', { name: /Apply scenario/i }).isDisabled(), 'custom encounter cannot apply empty');
    await page.locator('.scn-modal .enb input[placeholder="Custom encounter"]').fill('Smoke custom encounter');
    const creatureCombo = page.locator('.scn-modal .enb input[role="combobox"][aria-label="Enemy 1 creature"]');
    await creatureCombo.click();
    await creatureCombo.fill('Aegis Angel');
    await page.waitForSelector('.scn-modal .enb-combo-option');
    await page.locator('.scn-modal .enb-combo-option', { hasText: 'Aegis Angel' }).first().click();
    await page.waitForTimeout(200);
    assert(/1 usable wave · 1 valid enemy/.test(norm(await page.locator('.scn-modal .enb-foot').innerText())), 'custom builder reports one valid enemy');
    assert(!(await page.getByRole('button', { name: /Apply scenario/i }).isDisabled()), 'custom encounter can apply');
    await page.getByRole('button', { name: /Apply scenario/i }).click();
    await page.waitForSelector('.scn-modal', { state: 'detached' });
    await page.waitForTimeout(450);
    const customTrigger = norm(await page.locator('.numbers-page .scn-trigger-field').innerText());
    assert(/Smoke custom encounter/.test(customTrigger) && /Custom/.test(customTrigger), `custom encounter applied: ${customTrigger.slice(0, 180)}`);
    const customStrip = norm(await page.locator('.numbers-scenario-strip').innerText());
    assert(/Custom · clear/i.test(customStrip) && /1 wave \/ 1 enemy/.test(customStrip), `custom strip updated: ${customStrip.slice(0, 180)}`);
    assert((await page.locator('.numbers-enemies-panel tbody tr').count()) === 1, 'custom encounter has one enemy row');
    assert(/Aegis Angel/.test(norm(await page.locator('.numbers-enemies-panel').innerText())), 'custom enemy is Aegis Angel');
    const customLabels = (await page.locator('.numbers-page .sim-stat .label').allInnerTexts()).join(' | ').toLowerCase();
    assert(customLabels.includes('damage to clear') && customLabels.includes('turns to clear'), 'custom encounter uses clear-aware labels');

    // Settings persistence after reload.
    const turnsInput = page.locator('.numbers-page .sim-settings input[aria-label="Turns"]');
    await turnsInput.fill('7');
    await turnsInput.press('Tab');
    await page.locator('.numbers-page .sim-settings select[aria-label="Gear assumed"]').selectOption('max');
    await page.waitForTimeout(400);
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('.numbers-page .sim-stats');
    await page.waitForTimeout(500);
    assert((await page.locator('.numbers-page .sim-settings input[aria-label="Turns"]').inputValue()) === '7', 'Turns persisted across reload');
    assert((await page.locator('.numbers-page .sim-settings select[aria-label="Gear assumed"]').inputValue()) === 'max', 'Gear assumed persisted across reload');
    const reloadTrigger = norm(await page.locator('.numbers-page .scn-trigger-field').innerText());
    assert(/Smoke custom encounter/.test(reloadTrigger), 'custom scenario persisted across reload');
    assert((await page.locator('.numbers-enemies-panel tbody tr').count()) === 1, 'custom encounter enemies persisted across reload');
    await shot(page, '11d-numbers-custom-desktop', true);
    ok('custom encounter builder (one enemy) + simulator settings persist after reload');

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

  // ---------------------------------------------------------------- compare (auto-fill + persistence + pickers + global)
  {
    const { context, page } = await newPage({ width: 1440, height: 1000 });
    await openCommunityBuild(page, 'Evoker', 'Chain Lightning Evoker');
    await page.locator('.build-nav-tab', { hasText: 'Compare' }).click();
    await page.waitForSelector('.compare-page');
    await page.waitForFunction(() => document.querySelectorAll('.compare-chip').length >= 2, null, { timeout: 15000 });
    await page.waitForTimeout(600);

    // Auto-filled starting build + relevant community builds without clicking.
    const initialTitles = (await page.locator('.compare-chip .compare-chip-title').allInnerTexts()).map(norm);
    assert((await page.locator('.compare-chip').count()) === 3, `per-build Compare auto-fills 3 chips (${initialTitles.join(' | ')})`);
    assert(initialTitles[0].includes('Chain Lightning Evoker'), 'first auto-filled chip is the starting build');
    assert((await page.locator('.compare-chip.is-anchor .compare-badge.is-anchor').innerText()).includes('Starting build'), 'anchor chip has Starting build badge');
    assert((await page.locator('.compare-chip.is-anchor .compare-badge.is-mine').innerText()).includes('My build'), 'anchor chip is marked My build');
    assert((await page.locator('.compare-chip.is-anchor .compare-swap-btn').count()) === 0, 'starting build cannot be swapped');
    assert((await page.locator('.compare-chip.is-anchor .compare-remove-btn').count()) === 0, 'starting build cannot be removed');
    assert((await page.locator('.compare-chip:not(.is-anchor)').count()) === 2, 'two relevant community builds auto-suggested');
    const url0 = page.url();
    assert(/\/build\/[^/]+\/compare\?b=/.test(url0) && url0.includes('mine:') && (url0.match(/lib:community:/g) || []).length >= 2, `Compare URL persists picks: ${url0}`);
    const suggestReasons = norm(await page.locator('.compare-chip:not(.is-anchor)').first().innerText());
    assert(/same specialization|shares|modeled coverage|community/i.test(suggestReasons), 'auto-filled chips explain relevance/coverage');

    const cols = await page.locator('.compare-table').first().locator('thead th').count();
    assert(cols === 4, `metrics table has metric + 3 build columns: ${cols}`);
    assert((await page.locator('.compare-table td.is-best').count()) > 0, 'winner per metric highlighted');
    assert((await page.locator('.compare-table .compare-best-icon').count()) > 0, 'winner icons rendered');
    assert((await page.locator('.compare-panel', { hasText: 'Damage by source' }).count()) === 1, 'damage source comparison present');
    assert((await page.locator('.compare-panel', { hasText: 'Party & fusions' }).count()) === 1, 'party comparison present');
    await shot(page, '14-compare-desktop', true);
    ok('per-build Compare auto-fills anchor + 2 community builds; winners, source and party tables');

    // Removing a non-anchor chip persists without auto re-add, including across reload.
    await page.locator('.compare-chip').nth(1).locator('.compare-remove-btn').click();
    await page.waitForTimeout(500);
    assert((await page.locator('.compare-chip').count()) === 2, 'removing a non-anchor chip leaves 2 builds');
    assert((await page.locator('.compare-chip .compare-chip-title').allInnerTexts()).every((t) => norm(t) !== initialTitles[1]), 'removed chip is not auto re-added');
    const urlRemoved = page.url();
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('.compare-page');
    await page.waitForTimeout(500);
    const reloadTitles = (await page.locator('.compare-chip .compare-chip-title').allInnerTexts()).map(norm);
    assert(reloadTitles.length === 2 && reloadTitles.every((t) => t !== initialTitles[1]), 'removed pick stays removed after reload (URL/session persistence)');
    assert(page.url() === urlRemoved, 'URL persisted removed picks');

    // Reset picks restores auto-fill.
    await page.getByRole('button', { name: /Reset picks/i }).click();
    await page.waitForTimeout(600);
    const resetTitles = (await page.locator('.compare-chip .compare-chip-title').allInnerTexts()).map(norm);
    assert((await page.locator('.compare-chip').count()) === 3 && resetTitles[1] === initialTitles[1], 'Reset picks restores the auto-filled defaults');

    // Swap modal opens; library search + spec filter work.
    await page.locator('.compare-chip').nth(1).locator('.compare-swap-btn').click();
    await page.waitForSelector('.compare-picker-modal');
    assert((await page.locator('.compare-picker-modal .modal-title').innerText()).includes('Swap build in slot 2'), 'Swap modal opens for slot 2');
    const pickerTabs = (await page.locator('.compare-picker-tab').allInnerTexts()).map(norm);
    assert(pickerTabs.some((t) => /^Suggested/.test(t)) && pickerTabs.some((t) => /^Community library/.test(t)) && pickerTabs.some((t) => /^My builds/.test(t)), `picker tabs: ${pickerTabs.join(' | ')}`);
    assert((await page.locator('.compare-suggest-row').count()) > 0, 'Suggested tab lists swap candidates');
    await page.locator('.compare-picker-tab', { hasText: 'Community library' }).click();
    await page.waitForSelector('.compare-lib-filters input');
    assert((await page.locator('.compare-lib-row').count()) > 0, 'community library rows render');
    await page.locator('.compare-lib-filters input').fill('Animator');
    await page.waitForTimeout(300);
    const animRows = await page.locator('.compare-lib-row').count();
    assert(animRows > 0 && animRows < 80, `search narrows community library: ${animRows} rows`);
    assert(/Animator/.test(norm(await page.locator('.compare-lib-row').first().innerText())), 'search results match query');
    await page.locator('.compare-lib-filters select').selectOption('Evoker');
    await page.waitForTimeout(300);
    assert((await page.locator('.compare-lib-row').count()) === 0 && (await page.locator('.compare-picker-empty').count()) === 1, 'search + spec filter can yield empty state');
    await page.locator('.compare-lib-filters input').fill('');
    await page.waitForTimeout(300);
    const evokerRows = await page.locator('.compare-lib-row').count();
    assert(evokerRows > 0, `spec filter alone returns Evoker rows: ${evokerRows}`);
    await page.locator('.compare-lib-row').first().getByRole('button').click();
    await page.waitForSelector('.compare-picker-modal', { state: 'detached' });
    await page.waitForTimeout(450);
    const swappedTitles = (await page.locator('.compare-chip .compare-chip-title').allInnerTexts()).map(norm);
    assert((await page.locator('.compare-chip').count()) === 3 && swappedTitles[1] !== initialTitles[1], 'Swap replaces the chosen slot');
    assert(/Swapped in/.test(norm(await page.locator('.toast').innerText())), 'swap toast appears');

    // Add modal opens from a free slot and Suggested tab can add a build.
    await page.locator('.compare-chip').nth(2).locator('.compare-remove-btn').click();
    await page.waitForTimeout(350);
    assert((await page.locator('.compare-add-card').count()) === 1, 'empty slot shows Add build card');
    assert((await page.locator('.compare-add-card').getAttribute('aria-label')) === 'Add build to slot 3', 'Add card targets slot 3');
    await page.locator('.compare-add-card').click();
    await page.waitForSelector('.compare-picker-modal');
    assert((await page.locator('.compare-picker-modal .modal-title').innerText()).includes('Add build to compare'), 'Add modal opens');
    assert((await page.locator('.compare-suggest-row').count()) > 0, 'Add modal lists suggestions');
    await page.locator('.compare-suggest-row').first().getByRole('button').click();
    await page.waitForSelector('.compare-picker-modal', { state: 'detached' });
    await page.waitForTimeout(450);
    assert((await page.locator('.compare-chip').count()) === 3, 'Add modal adds third build');
    assert(/Added /.test(norm(await page.locator('.toast').innerText())), 'add toast appears');
    ok('Compare persistence, Reset picks, Swap/Add modals with search + spec filter');

    // Scenario-aware labels on a clear scenario.
    await page.locator('.compare-page .sim-settings .scn-trigger-field').click();
    await page.waitForSelector('.scn-modal');
    await page.locator('.scn-modal .scn-tabs .scn-tab', { hasText: 'Scenario library' }).click();
    await page.locator('.scn-modal .scn-search input').fill('Luckmantria');
    await page.waitForTimeout(300);
    await page.locator('.scn-modal .scn-list .scn-card .scn-card-select').first().click();
    await page.getByRole('button', { name: /Apply scenario/i }).click();
    await page.waitForSelector('.scn-modal', { state: 'detached' });
    await page.waitForTimeout(600);
    const compareScenario = norm(await page.locator('.compare-scenario-line').innerText());
    assert(/Luckmantria Family Six-Stack/.test(compareScenario) && /clear/i.test(compareScenario), `Compare scenario line reflects clear scenario: ${compareScenario}`);
    const metricLabels = (await page.locator('.compare-table').first().locator('tbody th[scope="row"]').allInnerTexts()).map(norm);
    assert(metricLabels.includes('Damage to clear') && metricLabels.includes('Turns to clear'), `Compare uses clear-aware metric labels: ${metricLabels.join(' | ')}`);
    assert(metricLabels.includes('Waves cleared'), 'Compare adds Waves cleared row on clear scenario');
    assert((await page.locator('.compare-alert').count()) === 0, 'no Compare evaluation errors on clear scenario');
    await shot(page, '14b-compare-scenario-desktop', true);
    ok('Compare scenario-aware labels: clear metrics + Waves cleared');
    await context.close();
  }
  {
    // Global /compare in a fresh context with no saved My builds auto-fills defaults.
    const { context, page } = await newPage({ width: 1440, height: 1000 });
    await page.goto(BASE + '#/compare', { waitUntil: 'networkidle' });
    await page.waitForSelector('.compare-page');
    await page.waitForFunction(() => document.querySelectorAll('.compare-chip').length >= 2, null, { timeout: 15000 });
    await page.waitForTimeout(600);
    const titles = (await page.locator('.compare-chip .compare-chip-title').allInnerTexts()).map(norm);
    assert((await page.locator('.compare-chip').count()) === 3, `global Compare auto-fills 3 chips with no saved builds (${titles.join(' | ')})`);
    const topbar = norm(await page.locator('.compare-topbar').innerText());
    assert(/Compare/.test(topbar) && /0 My builds/.test(topbar), `global topbar shows Compare + 0 My builds: ${topbar}`);
    assert((await page.locator('.compare-chip.is-anchor .compare-badge.is-anchor').innerText()).includes('Starting build'), 'global starting build badge');
    assert((await page.locator('.compare-chip.is-anchor .compare-badge.is-community').innerText()).includes('Community'), 'global anchor is a community build');
    assert((await page.locator('.compare-chip .compare-badge.is-mine').count()) === 0, 'no My build chips in fresh global Compare');
    assert(page.url().includes('#/compare?b=') && (page.url().match(/lib:community:/g) || []).length === 3, `global URL persists 3 community picks: ${page.url()}`);
    assert((await page.locator('.compare-table').first().locator('thead th').count()) === 4, 'global metrics table has 4 columns');
    assert((await page.locator('.compare-table td.is-best').count()) > 0, 'global Compare highlights winners');
    await shot(page, '14c-compare-global-desktop', true);
    ok('global /compare fresh context auto-fills defaults without saved builds');
    await context.close();
  }

  // ---------------------------------------------------------------- optimizer (run bar, pool modal, scenario, cancel, stale, save copy)
  {
    const { context, page } = await newPage({ width: 1440, height: 1000 });
    await openCommunityBuild(page, 'Evoker', 'Chain Lightning Evoker');
    const originalBuildId = page.url().split('/build/')[1].split('/')[0];
    const originalBuildName = await page.locator('.wb-name-input').inputValue();
    await page.locator('.build-nav-tab', { hasText: 'Optimize' }).click();
    await page.waitForSelector('.optimize-page');
    await page.waitForTimeout(350);
    await assertOptimizeRunAccess(page, 'desktop 1440x1000');
    assert((await page.locator('.opt-runbar .opt-run-btn').innerText()).match(/Run optimizer/i), 'primary run bar has Run optimizer');
    await shot(page, '15-optimize-config', false);

    // Move toggles: 9 groups incl. Replace creatures and Fusion partners.
    const moveLabels = (await page.locator('.opt-moves .opt-move strong').allInnerTexts()).map(norm);
    assert((await page.locator('.opt-moves input[type=checkbox]').count()) === 9, 'optimizer shows 9 move toggles');
    assert(moveLabels.includes('Replace creatures') && moveLabels.includes('Fusion partners'), `roster and fusion toggles present: ${moveLabels.join(', ')}`);
    assert(/9 of 9 move groups enabled/.test(norm(await page.locator('.opt-config').innerText())), 'all 9 move groups enabled by default');
    ok('Optimize run bar in viewport + 9 move toggles incl. Replace creatures / Fusion partners');

    // Creature pool modal: rich groups, Burning + Efreet count 27, constraints tab.
    await page.locator('.opt-pool-card').click();
    await page.waitForSelector('.cnp-modal');
    await page.waitForTimeout(300);
    assert((await page.locator('.cnp-group[aria-label="General"]').count()) === 1, 'pool modal has General group');
    assert((await page.locator('.cnp-group[aria-label="Archetypes"] .cnp-row').count()) === 8, 'pool modal has 8 Archetypes');
    assert((await page.locator('.cnp-group[aria-label="Classes"] .cnp-row').count()) === 5, 'pool modal has 5 Classes');
    assert((await page.locator('.cnp-group[aria-label="Families"] .cnp-row').count()) > 100, 'pool modal has full Families group');
    assert((await page.locator('.cnp-group[aria-label="Origins"] .cnp-row').count()) === 4, 'pool modal has 4 Origins');
    const burningRow = page.locator('.cnp-row', { hasText: 'Burning + Efreet' }).first();
    assert((await burningRow.locator('.cnp-count').innerText()).trim() === '27', 'Burning + Efreet pool count is 27');
    await burningRow.click();
    await page.waitForTimeout(300);
    assert((await burningRow.getAttribute('aria-pressed')) === 'true', 'Burning + Efreet pool selected');
    assert((await burningRow.locator('.cnp-count').innerText()).trim() === '27', 'selected Burning + Efreet count shows 27');
    const activePool = norm(await page.locator('.cnp-active').innerText());
    assert(/Burning theme/.test(activePool) && /27 eligible/.test(activePool), `pool active summary updates: ${activePool}`);
    assert(/27 eligible/.test(norm(await page.locator('.cnp-foot').innerText())), 'pool footer preview shows 27 eligible');

    // Required & banned tab: add a required creature and a banned creature.
    await page.locator('.cnp-modal .scn-tab', { hasText: 'Required & banned' }).click();
    await page.waitForSelector('.cnp-panel');
    const constraintInput = page.locator('.cnp-search-row input[aria-label="Search creatures or traits"]');
    await constraintInput.fill('Aegis Angel');
    await page.waitForTimeout(250);
    await page.locator('.cnp-cresult').first().getByRole('button', { name: 'Require Aegis Angel' }).click();
    await page.waitForTimeout(200);
    let groupsText = norm(await page.locator('.cnp-active-groups').innerText());
    assert(/Required creatures 1/i.test(groupsText) && /Aegis Angel/.test(groupsText), `required creature added: ${groupsText}`);
    assert((await page.locator('.cnp-tab-badge').innerText()).trim() === '1', 'constraint tab badge shows 1');
    await constraintInput.fill('Efreet');
    await page.waitForTimeout(250);
    const firstEfreet = page.locator('.cnp-cresult').first();
    const banButton = firstEfreet.locator('button.cnp-toggle.is-ban');
    const bannedName = (await firstEfreet.locator('.cnp-cresult-main strong').innerText()).trim();
    await banButton.click();
    await page.waitForTimeout(200);
    groupsText = norm(await page.locator('.cnp-active-groups').innerText());
    assert(/Required creatures 1/i.test(groupsText) && /Banned creatures 1/i.test(groupsText) && groupsText.includes(bannedName), `banned creature added: ${groupsText}`);
    assert((await page.locator('.cnp-tab-badge').innerText()).trim() === '2', 'constraint tab badge shows 2');
    assert((await page.locator('.cnp-search-row input[aria-label="Search creatures or traits"]').inputValue()) === 'Efreet', 'constraint search still works');
    // Remove both constraints (row toggles) so the optimizer run is unconstrained.
    await page.locator('.cnp-active-groups .cnp-chip-x').first().click();
    await page.waitForTimeout(150);
    await page.locator('.cnp-active-groups .cnp-chip-x').first().click();
    await page.waitForTimeout(150);
    assert(/No required or banned items yet/.test(norm(await page.locator('.cnp-panel').innerText())), 'constraint row toggles remove items');
    assert((await page.locator('.cnp-tab-badge').count()) === 0, 'constraint badge clears when empty');
    await page.locator('.cnp-foot button', { hasText: 'Done' }).click();
    await page.waitForSelector('.cnp-modal', { state: 'detached' });
    await page.waitForTimeout(250);
    const poolCardText = norm(await page.locator('.opt-pool-card').innerText());
    assert(/Burning theme/.test(poolCardText) && /27 eligible/.test(poolCardText), `run bar pool card reflects choice: ${poolCardText}`);
    assert(!/required|banned/i.test(poolCardText), 'run bar pool card has no leftover constraints');
    ok('Creature pool modal: rich groups, Burning + Efreet 27, required/banned toggles');

    // Scenario picker from run bar target card.
    await page.locator('.opt-runbar .scn-card-trigger').click();
    await verifyScenarioPickerBasics(page, 'Optimize scenario picker');
    await applyLibraryScenario(page, { categoryText: 'Realm packs', searchText: 'Luckmantria', cardNamePart: 'Luckmantria Family Six-Stack' });
    const targetText = norm(await page.locator('.opt-runbar .scn-card-trigger').innerText());
    assert(/Luckmantria Family Six-Stack/.test(targetText) && /Realm/.test(targetText) && /clear/.test(targetText), `run bar target reflects family stack: ${targetText.slice(0, 200)}`);
    assert(/1 wave \/ 6 enemies/.test(targetText) && /Lv 100/.test(targetText) && /RD 75/.test(targetText), 'run bar target shows scenario detail');
    assert(/2 unmodeled notes/.test(targetText), 'run bar target shows unmodeled notes count');
    ok('Optimize scenario picker: presets, categories/counts, profile-only/proxy, family six-stack applied');

    // Configure quick 5s, optimizer chooses specialization.
    await page.locator('.opt-runfield', { hasText: 'Specialization' }).locator('select').selectOption('choose');
    await page.locator('.opt-runfield', { hasText: 'Time budget' }).locator('select').selectOption('5000');

    // Progress + Cancel co-located, cancel flow.
    await page.locator('.opt-runbar .opt-run-btn').click();
    await page.waitForSelector('.opt-progress', { timeout: 5000 });
    assert(await page.locator('.opt-progress').isVisible(), 'progress card visible while optimizing');
    const progressBar = page.locator('.opt-progress [role="progressbar"]');
    assert((await progressBar.count()) === 1 && (await progressBar.getAttribute('aria-label')) === 'Optimization progress', 'progressbar labelled');
    const progressCancel = page.locator('.opt-progress .opt-progress-actions button', { hasText: /Cancel search/i });
    assert((await progressCancel.count()) === 1 && await progressCancel.isVisible(), 'Cancel button co-located in progress card');
    assert(/Optimizing/i.test(norm(await page.locator('.opt-progress').innerText())), 'progress card shows Optimizing');
    const runbarCancel = page.locator('.opt-runbar .opt-run-btn');
    assert(/Cancel search/i.test(norm(await runbarCancel.innerText())), 'run bar swaps to Cancel search while running');
    await progressCancel.click();
    await page.waitForSelector('.opt-progress', { state: 'detached' });
    await page.waitForTimeout(300);
    assert(/Optimization cancelled\./.test(norm(await page.locator('.toast').innerText())), 'cancel notice appears');
    assert((await page.locator('.opt-error').count()) === 0, 'cancel does not surface an error');
    assert(/Run optimizer/i.test(norm(await page.locator('.opt-runbar .opt-run-btn').innerText())), 'Run optimizer returns after cancel');
    assert(!(await page.locator('.opt-runbar .opt-run-btn').isDisabled()), 'Run optimizer enabled after cancel');
    ok('Optimize progress + co-located Cancel, cancel notice, no error, Run returns');

    // Complete a full run.
    await page.locator('.opt-runbar .opt-run-btn').click();
    await page.waitForSelector('.opt-results .opt-alts, .opt-error', { timeout: 60000 });
    await page.waitForTimeout(500);
    assert((await page.locator('.opt-error').count()) === 0, `optimizer error: ${await page.locator('.opt-error').innerText().catch(() => '')}`);
    assert((await page.locator('.opt-progress').count()) === 0, 'progress card gone after run completes');
    assert(await page.locator('.opt-results .opt-alts').isVisible(), '.opt-results ranked alternatives visible');
    assert((await page.locator('.opt-alts tbody tr').count()) >= 2, 'optimizer returns ranked alternatives');
    const optText = norm(await page.locator('.opt-results').innerText());
    assert(/Why this wins|already wins/i.test(optText) && /Per-effect contribution/i.test(optText), 'optimizer explains the result');
    assert(/Pareto/.test(optText), 'Pareto tags shown');
    const resultHead = norm(await page.locator('.opt-result-head').innerText());
    assert(/Luckmantria Family Six-Stack/.test(resultHead) && /Clear objective/.test(resultHead) && /Pool: Burning theme/.test(resultHead), `result head uses snapshot scenario/pool: ${resultHead.slice(0, 180)}`);
    const changes = (await page.locator('.opt-changes li').allInnerTexts()).map(norm);
    assert(changes.length > 0 && changes.every((c) => c.length > 0), 'changes list has no blank entries');
    assert(!changes.some((c) => /^Fusions:\s*$/i.test(c)), 'no awkward empty Fusions: line');
    const partyText = await page.locator('.opt-party').innerText();
    assert(partyText.includes(' + ') || changes.some((c) => /^Fusions:\s*\S/.test(c)), 'resulting party/changes report fusion evidence');
    assert((await page.locator('.opt-party tbody tr').count()) === 6, 'resulting party lists six slots');
    assert(!/^Fusions:\s*$/m.test(await page.locator('.opt-results').innerText()), 'no empty Fusions: line in results');
    await shot(page, '15b-optimize-result', true);
    ok('Optimize full run: results, no error, fusions line clean, explanation, Pareto alternatives', `${changes.length} changes`);

    // Labels use snapshot horizon + stale banner after changing Turns.
    const turnsInput = page.locator('.opt-config input[aria-label="Turns"]');
    assert((await turnsInput.inputValue()) === '5', 'optimizer snapshot horizon starts at 5');
    const statTextBefore = norm(await page.locator('.opt-results .sim-stats').innerText());
    await turnsInput.fill('9');
    await turnsInput.press('Tab');
    await page.waitForTimeout(450);
    const staleText = norm(await page.locator('.opt-stale').innerText());
    assert(/Settings changed since this run/i.test(staleText) && /5 turns/i.test(staleText), `stale banner shows snapshot horizon: ${staleText}`);
    assert(/Luckmantria Family Six-Stack/.test(staleText) && /Burning theme/.test(staleText), 'stale banner names snapshot scenario and pool');
    assert(!/9 turns/i.test(staleText), 'stale banner does not use the changed horizon');
    const statTextAfter = norm(await page.locator('.opt-results .sim-stats').innerText());
    assert(statTextAfter === statTextBefore, 'result labels/values stay on snapshot horizon after Turns changes');
    assert(/Not cleared in 5|1 turn|clear/i.test(statTextAfter) && !/Not cleared in 9/i.test(statTextAfter), 'snapshot horizon labels do not change to 9');
    assert((await page.locator('.opt-actions-note').count()) === 1 && /snapshot settings/i.test(norm(await page.locator('.opt-actions-note').innerText())), 'stale note warns save/export use snapshot');
    await shot(page, '15c-optimize-stale', false);
    ok('stale-result banner after Turns change; snapshot horizon labels unchanged');

    // Inspect an alternative.
    const inspectIndex = await page.locator('.opt-alts tbody tr').evaluateAll((rows) => rows.findIndex((r) => /^Inspect$/.test((r.querySelector('button')?.textContent || '').trim())));
    assert(inspectIndex > 0, 'alternative Inspect button present');
    const altRow = page.locator('.opt-alts tbody tr').nth(inspectIndex);
    await altRow.getByRole('button', { name: /^Inspect$/ }).click();
    await page.waitForTimeout(300);
    assert((await altRow.getByRole('button', { name: /^Viewing$/ }).count()) === 1, 'inspect alternative switches selected candidate');

    // Save as new build copies to My builds and opens Numbers.
    await page.getByRole('button', { name: /Save as new build|Save copy anyway/i }).click();
    await page.waitForURL(/\/numbers$/, { timeout: 10000 });
    await page.waitForSelector('.numbers-page .sim-stats');
    await page.waitForTimeout(400);
    const optBuildId = page.url().split('/build/')[1].split('/')[0];
    assert(optBuildId !== originalBuildId, 'optimized copy has a separate build id');
    const saveToast = norm(await page.locator('.toast').innerText());
    assert(/Saved/.test(saveToast) && /original untouched/i.test(saveToast), `Numbers toast/notice after save: ${saveToast}`);
    assert((await page.locator('.wb-name-input').count()) === 0, 'optimized copy opened in Numbers workspace');
    const optName = norm(await page.locator('.numbers-page .sim-head h1').innerText());
    assert(optName.includes('Optimized'), `optimized copy name: ${optName}`);
    const optNumbers = await page.locator('.numbers-page .sim-stats').innerText();
    assert(!/0% of modeled|MODELED EFFECTS\s*0%/i.test(optNumbers.replace(/\s+/g, ' ')), 'optimized build has modeled coverage');
    await shot(page, '15d-optimized-numbers', false);

    // Original untouched + My builds has original and optimized copy.
    await page.goto(BASE, { waitUntil: 'networkidle' });
    await page.waitForSelector('.home');
    const mineTab = page.locator('.home-tab', { hasText: 'My builds' });
    assert((await mineTab.innerText()).includes('2'), 'My builds shows original + optimized copy');
    await mineTab.click();
    await page.waitForTimeout(300);
    const myTitles = (await page.locator('.build-card-title').allInnerTexts()).map(norm);
    assert(myTitles.some((t) => t === originalBuildName), `original build still listed: ${myTitles.join(' | ')}`);
    assert(myTitles.some((t) => t.includes('Optimized')), 'optimized copy listed in My builds');
    await page.goto(`${BASE}#/build/${originalBuildId}`, { waitUntil: 'networkidle' });
    await page.waitForSelector('.wb-head');
    await page.waitForTimeout(300);
    assert((await page.locator('.wb-name-input').inputValue()) === originalBuildName, 'original build name untouched');
    const origChecks = norm(await page.locator('.wb-head-checks').innerText());
    assert(origChecks.includes('0 errors') && /6 warnings/.test(origChecks), `original checks untouched: ${origChecks}`);
    ok('Optimize Save as new build: separate copy on Numbers with toast, original untouched', optName);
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
    const mobileNav = (await page.locator('.mobile-nav-link').allInnerTexts()).map(norm);
    assert(mobileNav.length === 4 && ['Builds', 'Compare', 'Codex', 'Data'].every((x) => mobileNav.includes(x)), `mobile nav shows Builds, Compare, Codex, Data (${mobileNav.join(', ')})`);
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

    // mobile Numbers (fresh mobile context still defaults to Training Dummy)
    await page.locator('.build-nav-tab', { hasText: 'Numbers' }).click();
    await page.waitForSelector('.numbers-page .sim-stats');
    await page.waitForTimeout(400);
    assert((await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)) <= 1, 'mobile numbers overflow');
    assert(/Training Dummy/i.test(norm(await page.locator('.numbers-page .scn-trigger-field').innerText())), 'mobile fresh context defaults to Training Dummy');
    await shot(page, '14b-numbers-mobile', false);
    ok('mobile Numbers loads without overflow; Training Dummy default');

    // mobile Playbook
    await page.locator('.build-nav-tab', { hasText: 'Playbook' }).click();
    await page.waitForSelector('.playbook-page .plan-page-sheet');
    await page.waitForTimeout(500);
    assert((await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)) <= 1, 'mobile playbook overflow');
    assert((await page.locator('.pb-options .pb-option').count()) === 9, 'mobile sheet options visible');
    await shot(page, '15-playbook-mobile', false);
    ok('mobile Playbook loads without overflow');

    // mobile Compare auto-fills, no body overflow, tray/table usable.
    await page.locator('.build-nav-tab', { hasText: 'Compare' }).click();
    await page.waitForSelector('.compare-page');
    await page.waitForFunction(() => document.querySelectorAll('.compare-chip').length >= 2, null, { timeout: 15000 });
    await page.waitForTimeout(600);
    assert((await page.locator('.compare-chip').count()) === 3, 'mobile Compare auto-fills 3 chips');
    assert(await page.locator('.compare-tray').isVisible(), 'mobile Compare tray visible');
    assert((await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)) <= 1, 'mobile compare overflow');
    const mobileTable = page.locator('.compare-table-wrap').first();
    const mobileScroll = await mobileTable.evaluate((el) => ({ sw: el.scrollWidth, cw: el.clientWidth, ox: getComputedStyle(el).overflowX }));
    assert(mobileScroll.cw > 0 && mobileScroll.ox === 'auto', `mobile compare table wrap scrolls internally: ${JSON.stringify(mobileScroll)}`);
    assert((await page.locator('.compare-table td.is-best').count()) > 0, 'mobile Compare highlights winners');
    await shot(page, '15b-compare-mobile', false);
    await page.locator('.compare-chip').nth(1).locator('.compare-remove-btn').click();
    await page.waitForTimeout(400);
    assert((await page.locator('.compare-chip').count()) === 2, 'mobile Compare tray remove works');
    assert((await page.locator('.compare-add-card').count()) === 1, 'mobile Compare offers Add build slot');
    await page.getByRole('button', { name: /Reset picks/i }).click();
    await page.waitForTimeout(500);
    assert((await page.locator('.compare-chip').count()) === 3, 'mobile Reset picks restores 3 chips');
    assert((await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)) <= 1, 'mobile compare no overflow after tray changes');
    ok('mobile Compare auto-fills 3, tray/table usable, no horizontal overflow');

    // mobile Optimize: run in viewport and sticky after scrolling, no overflow.
    await page.locator('.build-nav-tab', { hasText: 'Optimize' }).click();
    await page.waitForSelector('.optimize-page');
    await page.waitForTimeout(350);
    assert((await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)) <= 1, 'mobile optimize overflow');
    await shot(page, '15c-optimize-mobile', false);
    await assertOptimizeRunAccess(page, 'mobile 390x844');
    ok('mobile Optimize: Run in viewport + sticky after scrolling, no overflow');
    await context.close();
  }

  // ---------------------------------------------------------------- tablet (820px)
  {
    const { context, page } = await newPage({ width: 820, height: 1000 });
    await page.goto(BASE, { waitUntil: 'networkidle' });
    await page.waitForSelector('.home');
    const navNamed = await page.evaluate(() => Array.from(document.querySelectorAll('.topnav-link')).every((a) => (a.textContent || '').trim().length > 0 && getComputedStyle(a).display !== 'none'));
    assert(navNamed, 'top nav links keep visible text labels at 820px');
    assert((await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)) <= 1, 'tablet home overflow');
    await openCommunityBuild(page, 'Evoker', 'Chain Lightning Evoker');
    assert(await page.evaluate(() => getComputedStyle(document.querySelector('.wb-mobilebar')).display !== 'none'), 'workbench quick bar visible at 820px');
    assert((await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)) <= 1, 'tablet workbench overflow');
    ok('tablet nav keeps labels and workbench quick bar is available');

    await page.locator('.build-nav-tab', { hasText: 'Optimize' }).click();
    await page.waitForSelector('.optimize-page');
    await page.waitForTimeout(350);
    assert((await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)) <= 1, 'tablet optimize overflow');
    await assertOptimizeRunAccess(page, 'tablet 820x1000');
    await shot(page, '16-optimize-tablet', false);
    ok('tablet Optimize: Run in viewport + sticky after scrolling, no overflow');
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

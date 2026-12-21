// End-to-end smoke checks and screenshots for Saved builds, Shared builds and the
// submission workflow. Start the production preview server first:
//   npm run build && npm run preview -- --host 127.0.0.1 --port 4173
//   $env:BASE_URL='http://127.0.0.1:4173/'; node scripts/smoke.mjs
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const BASE = process.env.BASE_URL || 'http://127.0.0.1:4173/';
const OUT = path.resolve('test-results');
fs.mkdirSync(OUT, { recursive: true });

const STORE_KEY = 'siralim-atlas.builds.v1';
const RECEIPTS_KEY = 'siralim-atlas.submissions.v1';

// ---------------------------------------------------------------------------
// Fixtures derived from the committed data shards
// ---------------------------------------------------------------------------
function readShard(name) {
  return JSON.parse(fs.readFileSync(path.resolve('public', 'data', `${name}.json`), 'utf8'));
}
const META = readShard('meta');
const SPELLS = readShard('spells');
const SPECS = readShard('specs');
const PERKS = readShard('perks');
const RELICS = readShard('relics');
const CARDS = readShard('cards');
const REFERENCE = readShard('reference');

const SPELLS_BY_CLASS = new Map();
for (const spell of SPELLS) {
  if (spell.legacyApiOnly) continue;
  const list = SPELLS_BY_CLASS.get(spell.klass) ?? [];
  list.push(spell.id);
  SPELLS_BY_CLASS.set(spell.klass, list);
}
const CREATURES = readShard('creatures');
const CREATURE_BY_ID = new Map(CREATURES.map((c) => [c.id, c]));

const SET_A = [
  'creature:aegis-angel',
  'creature:diamond-paragon',
  'creature:asura-blooddrinker',
  'creature:ace-luckmantria',
  'creature:club-luckmantria',
  'creature:heart-luckmantria',
];
const SET_B = [
  'creature:abomination-brute',
  'creature:abomination-volatile',
  'creature:abyss-banshee',
  'creature:abyssal-kraken',
  'creature:abyssal-spectre',
  'creature:abyssal-wisp',
];
const SET_C = [
  'creature:accursed-pit-worm',
  'creature:accursed-warhog',
  'creature:acedia-sin',
  'creature:addled-leper',
  'creature:aen-rift-dancer',
  'creature:aegis-angel',
];

function emptyGem() {
  return { spellId: null, tier: 1, propertyIds: [null, null, null] };
}

function classGemsFor(creatureId) {
  const creature = CREATURE_BY_ID.get(creatureId);
  const spells = creature ? (SPELLS_BY_CLASS.get(creature.klass) ?? []) : [];
  return [0, 1, 2].map((i) => (spells[i]
    ? { spellId: spells[i], tier: 1, propertyIds: [null, null, null] }
    : emptyGem()));
}

function makeBuild({
  id,
  name,
  specId = 'spec:evoker',
  creatureIds = SET_A,
  gear = 'light',
  updatedAt = '2026-06-03T12:00:00.000Z',
  createdAt,
  notes = '',
  originSharedId,
  ...extra
}) {
  const spec = SPECS.find((s) => s.id === specId);
  const specPerks = spec ? spec.perkIds.map((pid) => PERKS.find((p) => p.id === pid)).filter(Boolean) : [];
  const perk = gear === 'full' ? specPerks.find((p) => !p.ascension && p.ranks >= 1) : null;
  const anoint = gear === 'full'
    ? specPerks.find((p) => p.anointmentEligible && p.id !== perk?.id)
    : null;
  const party = Array.from({ length: 6 }, (_, i) => {
    const creatureId = creatureIds[i] ?? null;
    return {
      id: `slot_${id}_${i}`,
      creatureId,
      fusionId: null,
      artifact: {
        typeId: gear === 'none' ? null : (i % 2 === 0 ? 'sword' : 'staff'),
        tier: 1,
        extraUpgrade: false,
        statSlots: [null, null, null],
        trickSlots: [null, null],
        spellSlotId: null,
      },
      artifactTraitId: null,
      nether: {
        enabled: false, rarity: 0, traitIds: [null, null, null], spellIds: [null, null, null], extraGemSlots: 0, note: '',
      },
      gems: gear === 'full' && creatureId ? classGemsFor(creatureId) : [emptyGem(), emptyGem(), emptyGem()],
      notes: '',
    };
  });
  const build = {
    id,
    name,
    createdAt: createdAt || updatedAt,
    updatedAt,
    dataVersion: META.snapshot,
    notes,
    specializationId: specId,
    party,
    perkRanks: perk ? { [perk.id]: 1 } : {},
    anointments: anoint ? [anoint.id] : [],
    ascensionAllSpecs: false,
    relics: gear === 'full' ? [{ id: `relic_plan_${id}`, relicId: RELICS[0].id, bearer: 0, rank: 1 }] : [],
    cardTargets: gear === 'full' ? { [CARDS[0].id]: 1 } : {},
    guildTargets: gear === 'full' ? { [REFERENCE.guilds[0].id]: 1 } : {},
  };
  if (originSharedId) build.originSharedId = originSharedId;
  return Object.assign(build, extra);
}

const MAIN_BUILD = makeBuild({
  id: 'build_smoke_main',
  name: 'Smoke Evoker Squad',
  gear: 'full',
  updatedAt: '2026-06-03T12:00:00.000Z',
  notes: 'Smoke fixture user note.',
});
const ALPHA_BUILD = makeBuild({
  id: 'build_smoke_alpha',
  name: 'Smoke Cleric Ward',
  specId: 'spec:cleric',
  creatureIds: SET_B,
  gear: 'light',
  updatedAt: '2026-06-02T12:00:00.000Z',
});
const BETA_BUILD = makeBuild({
  id: 'build_smoke_beta',
  name: 'Smoke Animator Pack',
  specId: 'spec:animator',
  creatureIds: SET_C,
  gear: 'none',
  updatedAt: '2026-06-01T12:00:00.000Z',
});

const LEGACY_NOTE = [
  'This older planner link lists more Anointments than the 2.0 base cap of 5; only the first five are kept — swap them in the workbench.',
  'Community build by Westrah (Gamer of Passion - Siralim Ultimate Community Build Directory).',
  'Gate of the Gods · RD 240+ · tested at Realm Depth 245 · 2.0 era · high confidence.',
  'Mandatory: Keep an Occultist in the first slot and keep the Clawing Cockatrice trait in the team.',
  "Source: the Siralim Planner link encodes the specialization, creatures + fusions + traits, Nether traits, Anointments and Relics only. Artifact types/tiers/materials, Spell Gems, cards, scrolls and specialization perks are not in the link — fill them in the workbench and read the author's guide for those details.",
  'Planner link: https://berated-bert.github.io/siralim-planner/?b=abc&s=EV',
].join(' ');

function sharedExtras(build, missing = []) {
  const party = build.party || [];
  return {
    fusionCount: party.filter((s) => !!s.creatureId && !!s.fusionId).length,
    anointmentCount: build.anointments.length,
    relicCount: build.relics.filter((r) => !!r.relicId).length,
    netherTraitCount: party.reduce((n, s) => n + (s.nether?.enabled ? s.nether.traitIds.filter(Boolean).length : 0), 0),
    artifactTraitCount: party.filter((s) => !!s.artifactTraitId).length,
    creatureCount: party.filter((s) => !!s.creatureId).length,
    missing,
  };
}

function makeSharedRecord({
  slug, submissionId = null, name, build, specId, specName, anySpec = false, stage, stageLabel, rd,
  experimental = false, tags = [], author, credit, description, reviewerNote, sourceUrl = null, plannerUrl = null,
  reviewer = 'IrulanSB', reviewedAt = '2026-12-10T12:00:00.000Z', approvedAt = '2026-12-11T12:00:00.000Z',
  publishedRevision = 1, provenanceNote = 'Approved smoke fixture provenance.', extrasMissing = [],
}) {
  const id = `shared:${slug}`;
  return {
    id,
    slug,
    submissionId,
    name,
    buildName: build.name,
    specId,
    specName,
    anySpec,
    stage,
    stageLabel,
    rd,
    experimental,
    tags,
    author,
    credit,
    description,
    whenToUse: 'Use this build when testing the Shared builds ledger and Compare suggestions in smoke runs.',
    mandatory: 'Keep the fixture party legal and all six slots filled.',
    gate: 'Gate note: fixture data only.',
    weakness: 'Weakness note: fixture only.',
    setup: 'Setup note: fixture only, used to verify the shared detail modal and Playbook origin.',
    anointNotes: 'Anointment note: fixture only.',
    relicNotes: 'Relic note: fixture only.',
    license: 'cc-by-4.0',
    reviewer,
    reviewerNote,
    reviewedAt,
    approvedAt,
    publishedRevision,
    sourceUrl,
    plannerUrl,
    provenanceNote,
    build,
    extras: sharedExtras(build, extrasMissing),
  };
}

const BLAZE_BUILD = makeBuild({
  id: 'build_shared_smoke_blaze',
  name: 'Evoker — Smoke Blaze',
  specId: 'spec:evoker',
  creatureIds: SET_A,
  gear: 'full',
  updatedAt: '2026-12-01T00:00:00.000Z',
});
const EMBER_BUILD = makeBuild({
  id: 'build_shared_smoke_ember',
  name: 'Evoker — Smoke Ember',
  specId: 'spec:evoker',
  creatureIds: SET_A,
  gear: 'light',
  updatedAt: '2026-12-02T00:00:00.000Z',
});
const FROST_BUILD = makeBuild({
  id: 'build_shared_smoke_frost',
  name: 'Evoker — Smoke Frost',
  specId: 'spec:evoker',
  creatureIds: SET_A,
  gear: 'none',
  updatedAt: '2026-12-03T00:00:00.000Z',
});
const CLERIC_SHARED_BUILD = makeBuild({
  id: 'build_shared_smoke_cleric',
  name: 'Cleric — Smoke Ward',
  specId: 'spec:cleric',
  creatureIds: SET_B,
  gear: 'light',
  updatedAt: '2026-12-04T00:00:00.000Z',
});

const SHARED_RECORDS = [
  makeSharedRecord({
    slug: 'smoke-evoker-blaze',
    submissionId: 'sub_smokeapproved0001',
    name: 'Smoke Blaze Evoker',
    build: BLAZE_BUILD,
    specId: 'spec:evoker',
    specName: 'Evoker',
    stage: 'guilds',
    stageLabel: 'Guilds · RD 415+',
    rd: 430,
    tags: ['endgame', 'boss-killer'],
    author: 'Smoke Author',
    credit: 'Smoke Author',
    description: 'Full-gear Evoker smoke fixture with complete artifacts, gems, relic, cards and guild targets.',
    reviewerNote: 'Legality, clarity and credit verified for the smoke fixture.',
    sourceUrl: 'https://example.com/smoke-blaze',
    plannerUrl: 'https://berated-bert.github.io/siralim-planner/?b=smoke-blaze',
  }),
  makeSharedRecord({
    slug: 'smoke-evoker-ember',
    name: 'Smoke Ember Evoker',
    build: EMBER_BUILD,
    specId: 'spec:evoker',
    specName: 'Evoker',
    stage: 'guilds',
    stageLabel: 'Guilds · RD 415+',
    rd: 420,
    tags: ['boss-killer', 'combo'],
    author: 'Ember Author',
    credit: 'Ember Author',
    description: 'Lighter-gear Evoker fixture used to compare modeled coverage against the full-gear anchor.',
    reviewerNote: 'Approved after fixture review.',
    reviewedAt: '2026-12-08T12:00:00.000Z',
    approvedAt: '2026-12-09T12:00:00.000Z',
    extrasMissing: ['Cards'],
  }),
  makeSharedRecord({
    slug: 'smoke-evoker-frost',
    name: 'Smoke Frost Evoker',
    build: FROST_BUILD,
    specId: 'spec:evoker',
    specName: 'Evoker',
    stage: 'post-story',
    stageLabel: 'Post-story · RD 65+',
    rd: 210,
    tags: ['budget', 'combo'],
    author: 'Frost Author',
    credit: 'Frost Author',
    description: 'Bare-creature Evoker fixture for post-story stage filtering and lower modeled coverage.',
    reviewerNote: 'Budget fixture approved for smoke tests.',
    reviewedAt: '2026-12-06T12:00:00.000Z',
    approvedAt: '2026-12-07T12:00:00.000Z',
  }),
  makeSharedRecord({
    slug: 'smoke-cleric-clean',
    name: 'Smoke Cleric Clean',
    build: CLERIC_SHARED_BUILD,
    specId: 'spec:cleric',
    specName: 'Cleric',
    stage: 'story',
    stageLabel: 'Story · RD 1–64',
    rd: 40,
    tags: ['beginner-friendly'],
    author: 'Cleric Author',
    credit: 'Cleric Author',
    description: 'Cleric fixture for shared specialization filters and the picker Shared builds tab.',
    reviewerNote: 'Beginner-friendly fixture approved for smoke tests.',
    reviewedAt: '2026-12-05T12:00:00.000Z',
    approvedAt: '2026-12-06T12:00:00.000Z',
  }),
];

const SHARED_SHARD = {
  meta: {
    schemaVersion: 1,
    generatedAt: '2026-12-12T00:00:00.000Z',
    count: SHARED_RECORDS.length,
    reviewPolicy: 'owner-approved-shared-builds',
    note: 'Owner-approved shared builds only. Smoke fixture shard.',
  },
  builds: SHARED_RECORDS,
};

// ---------------------------------------------------------------------------
// Browser / assertion helpers
// ---------------------------------------------------------------------------
const browser = await chromium.launch();
const errors = [];
const results = [];
let sharedCode = '';

function norm(value) {
  return (value || '').replace(/\s+/g, ' ').trim();
}

async function newPage(viewport, opts = {}) {
  const context = await browser.newContext({
    viewport,
    deviceScaleFactor: 1,
    serviceWorkers: opts.serviceWorkers ?? 'block',
    permissions: opts.permissions ?? [],
  });
  if (opts.sharedShard) {
    const shard = opts.sharedShard;
    await context.route(/\/data\/sharedBuilds\.json(\?.*)?$/, (route) => route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(shard),
    }));
  }
  if (opts.mockExternal) {
    const baseOrigin = new URL(BASE).origin;
    await context.route(/^https?:\/\//, (route) => {
      const requestUrl = new URL(route.request().url());
      if (requestUrl.origin === baseOrigin) return route.fallback();
      return route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><html><body>Mock external page</body></html>' });
    });
  }
  if (opts.seedBuilds !== undefined || opts.seedStorage || opts.seedLegacy) {
    const payload = {
      builds: opts.seedBuilds === undefined ? null : opts.seedBuilds,
      storage: opts.seedStorage || {},
    };
    await context.addInitScript((seed) => {
      try {
        if (seed.builds !== null && window.localStorage.getItem('siralim-atlas.builds.v1') == null) {
          window.localStorage.setItem('siralim-atlas.builds.v1', JSON.stringify(seed.builds));
        }
        for (const [key, value] of Object.entries(seed.storage || {})) {
          if (window.localStorage.getItem(key) == null) window.localStorage.setItem(key, JSON.stringify(value));
        }
      } catch {
        // Seeding is best effort; the smoke assertions catch failed seed flows.
      }
    }, payload);
  }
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

async function gotoRoute(page, route) {
  await page.goto(`${BASE}#${route}`, { waitUntil: 'networkidle' });
}

async function gotoHome(page) {
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await page.waitForSelector('.home');
  await page.waitForTimeout(250);
}

async function openSavedBuildFromHome(page, name) {
  await gotoHome(page);
  const card = page.locator('.build-card', { hasText: name }).first();
  await card.waitFor();
  await card.locator('.build-row-main').click();
  await page.waitForSelector('.wb-head');
  await page.waitForTimeout(350);
}

async function openSavedBuildById(page, id) {
  await gotoRoute(page, `/build/${id}`);
  await page.waitForSelector('.wb-head');
  await page.waitForTimeout(350);
}

async function assertNoOverflow(page, label) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert(overflow <= 1, `${label}: horizontal overflow ${overflow}px`);
}

async function readStorageJson(page, key) {
  return page.evaluate((k) => {
    const raw = window.localStorage.getItem(k);
    return raw == null ? null : JSON.parse(raw);
  }, key);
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

async function fillSubmissionForm(page, {
  title,
  credit = 'Smoke Submitter',
  stage = 'guilds',
  rd = '430',
  tags = ['Endgame', 'Boss killer'],
  summary = 'A six-creature Evoker fixture build submitted by the automated smoke test.',
  strategy = 'Open with the Evoker spell chain, keep the party alive through the first wave, and use the tested guild-era setup. This strategy note is long enough to satisfy validation and describes the plan clearly.',
  plannerUrl = 'https://berated-bert.github.io/siralim-planner/?b=smoke-submit',
  sourceUrl = 'https://example.com/smoke-submit',
} = {}) {
  await page.locator('#submit-title').fill(title);
  await page.locator('#submit-credit').fill(credit);
  await page.locator('#submit-stage').selectOption(stage);
  await page.locator('#submit-rd').fill(rd);
  for (const tag of tags) {
    const tagButton = page.locator('#submit-tags .chip', { hasText: new RegExp(`^${tag.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`) });
    if ((await tagButton.getAttribute('aria-pressed')) !== 'true') await tagButton.click();
  }
  await page.locator('#submit-summary').fill(summary);
  await page.locator('#submit-strategy').fill(strategy);
  await page.locator('#submit-planner-url').fill(plannerUrl);
  await page.locator('#submit-source-url').fill(sourceUrl);
  await page.locator('#submit-declaration').check();
  await page.locator('#submit-license').check();
  await page.waitForTimeout(250);
}

try {
  // ---------------------------------------------------------------- desktop Home fresh empty state
  {
    const { context, page } = await newPage({ width: 1440, height: 1000 });
    await gotoHome(page);
    await shot(page, '01-home-desktop');
    ok('home loads', await page.title());
    const topnav = (await page.locator('.topnav-link').allInnerTexts()).map(norm);
    for (const label of ['Builds', 'Compare', 'Codex', 'Data', 'Submit']) {
      assert(topnav.includes(label), `top nav has ${label}: ${topnav.join(', ')}`);
    }
    assert((await page.locator('.home-tab').count()) === 1, 'fresh Home shows only the Saved builds tab');
    assert(/Saved builds\s+0/.test(norm(await page.locator('.home-tab').innerText())), 'Saved builds tab count is 0');
    assert((await page.locator('.home-tab', { hasText: 'Shared builds' }).count()) === 0, 'Shared builds tab hidden when the ledger is empty');
    const emptyText = norm(await page.locator('.home-empty').innerText());
    assert(emptyText.includes('No saved builds yet'), 'fresh empty state title');
    assert(emptyText.includes('Saved builds stay on this device'), 'empty state explains local storage');
    assert((await page.locator('.home-empty-actions button', { hasText: /New build/ }).count()) === 1, 'empty state New build CTA');
    assert((await page.locator('.home-empty-actions button', { hasText: /Import build/ }).count()) === 1, 'empty state Import build CTA');
    assert((await page.locator('.home-empty-actions a[href="#/submit"]').count()) === 1, 'empty state Submit a build CTA');
    assert((await page.locator('.home-steps .home-step-copy').count()) === 3, '3-step saved-build explanation shown');
    assert((await page.locator('.home-head a[href="#/submit"]').count()) === 1, 'header Submit a build link');
    assert((await page.locator('.home-side a[href="#/submit"]').count()) >= 1, 'side panel Submit a build link');
    const homeText = norm(await page.locator('.home').innerText());
    assert(!/My builds|this browser|Build library|Community library|334|Gamer of Passion|Community build/i.test(homeText), `no legacy community copy on Home: ${homeText.slice(0, 260)}`);
    assert(homeText.includes('Saved on this device'), 'saved-on-this-device label present');
    ok('fresh Home: empty Saved builds, 0 shared / hidden Shared tab, Submit/Import/New CTAs, neutral copy');
    await context.close();
  }

  // ---------------------------------------------------------------- data ledger + codex
  {
    const { context, page } = await newPage({ width: 1440, height: 1000 });
    await gotoRoute(page, '/data');
    await page.waitForSelector('.data-page');
    await page.waitForTimeout(350);
    await shot(page, '02-data-desktop');
    assert((await page.locator('.coverage-table').count()) === 1, 'coverage table present');
    assert((await page.locator('.source-registry .registry-card').count()) === 3, 'source registry lists game files, patch notes and wiki only');
    const dataText = norm(await page.locator('.data-page').innerText());
    assert(/0 approved shared builds/.test(dataText), 'Data page shows 0 approved shared builds');
    assert(/Published builds: 0/.test(dataText) && /ledger count 0/.test(dataText), 'Data page shows empty shared ledger counts');
    assert(!/334|community build|build_community_library|build_presets|Gamer of Passion|Compendium|Rover/i.test(dataText), `data page has no legacy community counts or old pipeline command: ${dataText.slice(0, 240)}`);
    assert(!/not modelled at all|not a combat calculator/i.test(dataText), 'data page copy reflects the modeled simulator accurately');
    assert(dataText.includes('build_shared_library.py'), 'data page names the new shared-build pipeline command');
    assert(!/\bCommunity\b/.test(dataText), 'Data labels use Wiki rather than Community');
    ok('Data page: 3 allowed sources, shared ledger 0, no legacy counts/old pipeline command, Wiki labels');
    await context.close();
  }
  {
    const { context, page } = await newPage({ width: 1440, height: 1000 });
    await gotoRoute(page, '/codex');
    await page.waitForSelector('.codex-page');
    await page.waitForTimeout(400);
    await shot(page, '03-codex-desktop');
    assert((await page.locator('.codex-tab').count()) === 10, 'codex renders ten category tabs');
    await page.locator('#codex-tab-traits').click();
    await page.locator('#codex-search').fill('Flesh Rot');
    const traitRow = page.locator('[aria-label="Open trait entry for Flesh Rot"]');
    await traitRow.waitFor({ timeout: 5000 });
    await traitRow.click();
    const dialog = page.locator('[role="dialog"]');
    await dialog.waitFor();
    await page.waitForTimeout(250);
    const dialogText = norm(await dialog.innerText());
    assert(dialogText.toLowerCase().includes('where to get it'), 'trait detail has sources');
    assert(!/\bCommunity\b|Rover|Compendium/i.test(dialogText), 'trait detail uses clean Wiki/source labels');
    await shot(page, '03b-codex-trait-detail', false);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(150);
    assert((await page.locator('[role="dialog"]').count()) === 0, 'dialog closes on Escape');
    await page.locator('#codex-tab-creatures').click();
    await page.locator('#codex-search').fill('Aegis Angel');
    await page.locator('[aria-label="Open creature entry for Aegis Angel"]').click();
    await dialog.waitFor();
    await page.waitForTimeout(200);
    assert(!/\bCommunity\b|Rover|Compendium/i.test(await dialog.innerText()), 'creature detail clean');
    await page.keyboard.press('Escape');
    await page.locator('#codex-tab-reference').click();
    await page.waitForTimeout(250);
    const refText = norm(await page.locator('.codex-page').innerText());
    assert(!/Rover|Compendium|\bCommunity\b/i.test(refText), 'codex reference uses clean labels');
    assert(/Siralim Ultimate Wiki/i.test(refText), 'codex reference names the Siralim Wiki');
    await shot(page, '03d-codex-reference');
    ok('Codex trait/creature detail + reference views clean, Wiki labels');
    await context.close();
  }

  // ---------------------------------------------------------------- legacy saved-build migration
  {
    const legacyRaw = makeBuild({
      id: 'build_smoke_legacy',
      name: 'Legacy Migrated Build',
      gear: 'light',
      updatedAt: '2026-05-01T12:00:00.000Z',
      notes: `${LEGACY_NOTE}\n\nKeep this user note.\n\nAlso this line.`,
      originCommunityId: 'community:old-community-id',
      originPresetId: 'preset:old-preset',
    });
    const { context, page } = await newPage({ width: 1440, height: 1000 }, { seedBuilds: [legacyRaw] });
    await gotoHome(page);
    await page.waitForFunction((key) => {
      const raw = window.localStorage.getItem(key);
      if (!raw) return false;
      try {
        const arr = JSON.parse(raw);
        return Array.isArray(arr) && arr.length === 1 && !('originCommunityId' in arr[0])
          && !(arr[0].notes || '').includes('Community build by');
      } catch {
        return false;
      }
    }, STORE_KEY, { timeout: 5000 });
    const stored = await readStorageJson(page, STORE_KEY);
    assert(Array.isArray(stored) && stored.length === 1, 'legacy build kept in storage');
    assert(!('originCommunityId' in stored[0]), 'originCommunityId stripped from persisted build');
    assert(!('originPresetId' in stored[0]), 'originPresetId stripped from persisted build');
    assert(!('originSharedId' in stored[0]), 'legacy origin does not become a shared origin');
    assert(stored[0].notes === 'Keep this user note.\n\nAlso this line.', `generated community note stripped, user notes kept: ${JSON.stringify(stored[0].notes)}`);
    assert(!/Community build by|originCommunityId/i.test(norm(await page.locator('body').innerText())), 'legacy generated copy absent from Home UI');
    const card = page.locator('.build-card', { hasText: 'Legacy Migrated Build' }).first();
    await card.waitFor();
    await card.locator('.build-row-main').click();
    await page.waitForSelector('.wb-head');
    await page.waitForTimeout(350);
    const checks = norm(await page.locator('.wb-head-checks').innerText());
    assert(checks.includes('0 errors'), `migrated build remains legal: ${checks}`);
    await shot(page, '01d-legacy-migration', false);
    ok('legacy build migration: dead community origin dropped, generated note stripped, user notes kept, legal in workbench');
    await context.close();
  }

  // ---------------------------------------------------------------- workbench + numbers + playbook + share (seeded saved build)
  {
    const { context, page } = await newPage({ width: 1440, height: 1000 }, { seedBuilds: [MAIN_BUILD] });
    await gotoHome(page);
    const homeCard = page.locator('.build-card', { hasText: MAIN_BUILD.name }).first();
    await homeCard.waitFor();
    assert((await page.locator('.build-card').count()) === 1, 'one saved build listed on Home');
    assert((await page.locator('.home-tab', { hasText: 'Shared builds' }).count()) === 0, 'Shared builds tab hidden with empty ledger');
    const savedTabText = norm(await page.locator('.home-tab', { hasText: 'Saved builds' }).innerText());
    assert(/Saved builds 1/.test(savedTabText), `Saved builds count 1: ${savedTabText}`);
    const cardText = norm(await homeCard.innerText());
    assert(cardText.includes(MAIN_BUILD.name) && cardText.includes('Evoker') && cardText.includes('6/6 slots'), `saved card shows build summary: ${cardText.slice(0, 160)}`);
    assert((await homeCard.locator('a.home-submit-link').getAttribute('href')).includes(`/submit?build=${MAIN_BUILD.id}`), 'saved card has a Submit link for this build');
    await homeCard.locator('.build-row-main').click();
    await page.waitForSelector('.wb-head');
    await page.waitForTimeout(400);

    const buildId = page.url().split('/build/')[1].split('/')[0];
    assert(buildId === MAIN_BUILD.id, 'opened main saved build');
    const navTabs = (await page.locator('.build-nav-tab').allInnerTexts()).map(norm);
    for (const label of ['Edit', 'Numbers', 'Optimize', 'Playbook', 'Compare']) {
      assert(navTabs.includes(label), `workspace tab ${label} present: ${navTabs.join(', ')}`);
    }
    assert((await page.locator('.wb-name-input').inputValue()) === MAIN_BUILD.name, 'saved build name loaded');
    const checksText = norm(await page.locator('.wb-head-checks').innerText());
    assert(checksText.includes('0 errors') && /0 warnings/.test(checksText), `fixture build legal with clean checks: ${checksText}`);
    const wbPageText = norm(await page.locator('body').innerText());
    assert(!/My builds|Community library|Build library|Gamer of Passion|this browser|334/i.test(wbPageText), 'workbench uses neutral Saved builds copy');
    assert((await page.locator('.wb-tab', { hasText: 'Sources' }).count()) === 1, 'slot with selected items shows Sources tab');
    await shot(page, '10-workbench-desktop', false);
    ok('saved build loads in workbench with workspace tabs, clean checks, Submit link on Home card', checksText);

    // Team & rules hides the irrelevant Sources tab but keeps Checks.
    await page.locator('.wb-rail-wrap').locator('text=Team & rules').first().click();
    await page.waitForTimeout(400);
    assert((await page.locator('.wb-tabs .wb-tab').count()) === 1, 'Team & rules hides the Sources tab');
    assert((await page.locator('.wb-aside').innerText()).includes('Checks'), 'Checks tab remains visible');
    assert(!(await page.locator('.wb-aside').innerText()).includes('Team sources live next to each choice'), 'empty Sources panel removed');
    const editorText = await page.locator('.wb-editor').innerText();
    assert(editorText.includes('Specialization') && editorText.includes('Perks'), 'team panel rendered');
    await shot(page, '12-workbench-team', false);
    ok('irrelevant Sources panel hidden on Team & rules; checks visible');

    // Numbers tab: Training Dummy default.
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
    const modeledValue = norm(await page.locator('.numbers-page .sim-stat', { hasText: 'Modeled effects' }).locator('.value').innerText());
    assert(modeledValue !== '0%' && modeledValue.length > 0, `modeled coverage is above zero: ${modeledValue}`);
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

    // Gate of the Gods D10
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

    // Luckmantria family six-stack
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

    // Custom encounter builder: one enemy validation, then a multi-wave clear long encounter for Playbook.
    await page.locator('.numbers-page .scn-trigger-field').click();
    await page.waitForSelector('.scn-modal');
    await page.locator('.scn-modal .scn-tabs .scn-tab', { hasText: 'Custom encounter' }).click();
    await page.waitForSelector('.scn-modal .enb');
    assert(/0 usable waves · 0 valid enemies/.test(norm(await page.locator('.scn-modal .enb-foot').innerText())), 'empty custom builder reports 0 usable');
    assert(await page.getByRole('button', { name: /Apply scenario/i }).isDisabled(), 'custom encounter cannot apply empty');
    await page.locator('.scn-modal .enb input[placeholder="Custom encounter"]').fill('Smoke multi-wave clear');
    const wave1 = page.locator('.scn-modal .enb-wave').nth(0);
    const creatureCombo = wave1.locator('input[role="combobox"][aria-label="Enemy 1 creature"]');
    await creatureCombo.click();
    await creatureCombo.fill('Aegis Angel');
    await page.waitForSelector('.scn-modal .enb-combo-option');
    await page.locator('.scn-modal .enb-combo-option', { hasText: 'Aegis Angel' }).first().click();
    await page.waitForTimeout(200);
    assert(/1 usable wave · 1 valid enemy/.test(norm(await page.locator('.scn-modal .enb-foot').innerText())), 'custom builder reports one valid enemy');
    const lvl1 = wave1.locator('input[aria-label="Enemy 1 level override"]');
    await lvl1.fill('1500');
    await lvl1.evaluate((el) => el.blur());
    await page.waitForTimeout(150);
    await page.locator('.scn-modal .enb-foot button', { hasText: /Add wave/ }).click();
    await page.waitForTimeout(200);
    assert((await page.locator('.scn-modal .enb-wave').count()) === 2, 'second wave added');
    const wave2 = page.locator('.scn-modal .enb-wave').nth(1);
    const creatureCombo2 = wave2.locator('input[role="combobox"][aria-label="Enemy 1 creature"]');
    await creatureCombo2.click();
    await creatureCombo2.fill('Asura Blooddrinker');
    await page.waitForSelector('.scn-modal .enb-combo-option');
    await page.locator('.scn-modal .enb-combo-option', { hasText: 'Asura Blooddrinker' }).first().click();
    await page.waitForTimeout(200);
    const lvl2 = wave2.locator('input[aria-label="Enemy 1 level override"]');
    await lvl2.fill('1500');
    await lvl2.evaluate((el) => el.blur());
    await page.waitForTimeout(200);
    assert(/2 usable waves · 2 valid enemies/.test(norm(await page.locator('.scn-modal .enb-foot').innerText())), 'custom builder reports two usable waves / two enemies');
    assert(!(await page.getByRole('button', { name: /Apply scenario/i }).isDisabled()), 'multi-wave custom encounter can apply');
    await page.getByRole('button', { name: /Apply scenario/i }).click();
    await page.waitForSelector('.scn-modal', { state: 'detached' });
    await page.waitForTimeout(450);
    const customTrigger = norm(await page.locator('.numbers-page .scn-trigger-field').innerText());
    assert(/Smoke multi-wave clear/.test(customTrigger) && /Custom/.test(customTrigger), `custom encounter applied: ${customTrigger.slice(0, 180)}`);
    const customStrip = norm(await page.locator('.numbers-scenario-strip').innerText());
    assert(/Custom · clear/i.test(customStrip) && /2 waves \/ 2 enemies/.test(customStrip), `custom strip updated: ${customStrip.slice(0, 180)}`);
    assert((await page.locator('.numbers-enemies-panel tbody tr').count()) === 2, 'custom multi-wave encounter has two enemy rows');
    const customEnemyText = norm(await page.locator('.numbers-enemies-panel').innerText());
    assert(/Aegis Angel/.test(customEnemyText) && /Asura Blooddrinker/.test(customEnemyText), 'custom enemies are Aegis Angel and Asura Blooddrinker');
    const customLabels = (await page.locator('.numbers-page .sim-stat .label').allInnerTexts()).join(' | ').toLowerCase();
    assert(customLabels.includes('damage to clear') && customLabels.includes('turns to clear'), 'custom encounter uses clear-aware labels');

    // Settings persistence after reload: keep the long 20-turn multi-wave scenario for Playbook print fit.
    const turnsInput = page.locator('.numbers-page .sim-settings input[aria-label="Turns"]');
    await turnsInput.fill('20');
    await turnsInput.press('Tab');
    await page.locator('.numbers-page .sim-settings select[aria-label="Gear assumed"]').selectOption('max');
    await page.waitForTimeout(400);
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('.numbers-page .sim-stats');
    await page.waitForTimeout(500);
    assert((await page.locator('.numbers-page .sim-settings input[aria-label="Turns"]').inputValue()) === '20', 'Turns persisted across reload');
    assert((await page.locator('.numbers-page .sim-settings select[aria-label="Gear assumed"]').inputValue()) === 'max', 'Gear assumed persisted across reload');
    const reloadTrigger = norm(await page.locator('.numbers-page .scn-trigger-field').innerText());
    assert(/Smoke multi-wave clear/.test(reloadTrigger) && /2 waves \/ 2 enemies/i.test(reloadTrigger), 'multi-wave custom scenario persisted across reload');
    assert((await page.locator('.numbers-enemies-panel tbody tr').count()) === 2, 'custom encounter enemies persisted across reload');
    await shot(page, '11d-numbers-custom-desktop', true);
    ok('custom encounter builder (validation + 2-wave clear at enemy Lv 1500, 20 turns) and simulator settings persist after reload');

    // Playbook tab
    await page.locator('.build-nav-tab', { hasText: 'Playbook' }).click();
    await page.waitForSelector('.playbook-page .plan-page-sheet');
    await page.waitForTimeout(500);
    const initialPages = await page.locator('.plan-page-sheet').count();
    assert(initialPages >= 15, `default Playbook has many A4 pages: ${initialPages}`);
    assert((await page.locator('.pb-option').count()) === 9, 'Playbook offers 9 section toggles');
    assert((await page.locator('.pb-option input:checked').count()) === 7, '7 sections ON by default');
    assert((await page.locator('.plan-sheet-numbers').count()) === 0, 'Simulator summary is off by default');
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
    // Simulator summary on adds one or two pages (long custom scenario can split across sheets).
    await page.locator('.pb-option', { hasText: 'Simulator summary' }).locator('input').click();
    await page.waitForTimeout(500);
    const withNumbers = await page.locator('.plan-page-sheet').count();
    const numberSheets = await page.locator('.plan-sheet-numbers').count();
    assert(numberSheets >= 1 && withNumbers === fewerPages + numberSheets, `toggling Simulator summary adds its sheet(s): ${fewerPages} + ${numberSheets} = ${withNumbers}`);
    // Toggle back, then clear per-build override so defaults return.
    await page.locator('.pb-option', { hasText: 'Simulator summary' }).locator('input').click();
    await page.waitForTimeout(250);
    await page.getByRole('button', { name: /Use global default/i }).click();
    await page.waitForTimeout(400);
    assert((await page.locator('.plan-page-sheet').count()) === initialPages, 'Use global default restores the default sections');
    assert((await page.locator('.pb-option input:checked').count()) === 7, 'default checkboxes restored');
    ok('Playbook section checklist, live page count, Simulator summary sheet(s), reset to global default');

    // Print-fit test with the long multi-wave 20-turn Simulator summary enabled.
    await page.locator('.pb-option', { hasText: 'Simulator summary' }).locator('input').click();
    await page.waitForTimeout(600);
    const printPages = await page.locator('.plan-page-sheet').count();
    const printNumberSheets = await page.locator('.plan-sheet-numbers').count();
    assert(printNumberSheets >= 1, 'Simulator summary sheets enabled for print fit');
    const numbersSheetText = norm(await page.locator('.plan-sheet-numbers').allInnerTexts().then((a) => a.join(' ')));
    assert(/Smoke multi-wave clear/.test(numbersSheetText), `Simulator summary names the long custom scenario: ${numbersSheetText.slice(0, 200)}`);
    assert(/clear all 2 waves/i.test(numbersSheetText) && /20 turns/i.test(numbersSheetText), 'Simulator summary shows 2-wave clear + 20 turns');
    assert(/\/2 waves cleared/i.test(numbersSheetText), 'Simulator summary includes wave progress');
    await page.emulateMedia({ media: 'print' });
    await page.waitForTimeout(400);
    const fit = await playbookHeights(page);
    assert(fit.length === printPages, `all pages present in print media: ${fit.length} vs ${printPages}`);
    assert(fit.every((p) => !p.pageOverflow && !p.bodyOverflow && !p.footOverflow), `print pages fit A4 without clipping: ${JSON.stringify(fit.filter((p) => p.pageOverflow || p.bodyOverflow || p.footOverflow))}`);
    assert(fit.every((p) => Math.abs(p.height - 1123) <= 2), `print pages are A4 height: ${fit.map((p) => p.height).slice(0, 3).join(',')}`);
    const svgDisplay = await page.locator('.pb-step-row .pb-check svg').first().evaluate((el) => getComputedStyle(el).display).catch(() => 'none');
    assert(svgDisplay === 'none', 'printed check boxes hide on-screen ticks');
    await shot(page, '13b-playbook-print', false);
    await page.emulateMedia({ media: 'screen' });
    await page.waitForTimeout(200);
    ok('Playbook print layout: A4 pages fit with no clipped content, long 2-wave/20-turn Simulator summary included, checkboxes print blank', `${fit.length} pages / ${printNumberSheets} number sheets`);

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

    // Markdown + Share modals with generic copy.
    await page.getByRole('button', { name: /^Markdown$/i }).click();
    await page.waitForSelector('.modal-card');
    const md = await page.locator('.modal-card textarea').inputValue();
    assert(md.includes(MAIN_BUILD.name), 'Markdown sheet carries the build name');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(150);
    await page.getByRole('button', { name: /^Share$/i }).click();
    await page.waitForSelector('.modal-card');
    const shareModalText = norm(await page.locator('.modal-card').innerText());
    assert(shareModalText.includes('Share this build'), 'Share modal has generic title');
    assert(shareModalText.includes('Saved builds stay on this device') && !/Community|My builds|this browser/i.test(shareModalText), `Share modal uses generic copy: ${shareModalText.slice(0, 200)}`);
    const vals = await page.locator('.modal-card textarea').evaluateAll((els) => els.map((e) => e.value));
    sharedCode = vals.find((v) => v.startsWith('SA1')) || '';
    assert(sharedCode.length > 200, 'share code produced');
    assert(vals.some((v) => v.includes('#/import/SA1')), 'share URL produced');
    await shot(page, '13c-playbook-share', false);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(150);
    ok('Playbook Markdown and generic Share modals', `${sharedCode.length} char share code`);

    // Old guide/plan URLs redirect to Playbook.
    await gotoRoute(page, `/build/${buildId}/guide`);
    await page.waitForSelector('.playbook-page');
    assert(page.url().includes(`/build/${buildId}/playbook`), 'legacy /guide URL redirects to Playbook');
    await gotoRoute(page, `/build/${buildId}/plan`);
    await page.waitForSelector('.playbook-page');
    assert(page.url().includes(`/build/${buildId}/playbook`), 'legacy /plan URL redirects to Playbook');
    ok('legacy plan/guide routes redirect to Playbook');
    await context.close();
  }

  // ---------------------------------------------------------------- new build flow + import share code
  {
    const { context, page } = await newPage({ width: 1440, height: 1000 });
    await gotoHome(page);
    await page.getByRole('button', { name: /New build/i }).last().click();
    await page.waitForSelector('.wb-empty');
    await page.locator('.wb-name-input').fill('E2E Smoke Build');
    await page.getByRole('button', { name: 'Choose a creature', exact: true }).click();
    await page.waitForSelector('.picker-modal');
    await page.locator('.picker-modal input[type=search]').fill('Aegis Angel');
    await page.locator('.picker-row', { hasText: 'Aegis Angel' }).first().click();
    await page.waitForTimeout(350);
    assert((await page.locator('.wb-editor').innerText()).includes('Aegis Angel'), 'creature selected');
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
  {
    const { context, page } = await newPage({ width: 1440, height: 1000 });
    await gotoHome(page);
    await page.locator('.section-actions').getByRole('button', { name: /Import/i }).click();
    await page.waitForSelector('.modal-card');
    await page.locator('.import-textarea').fill(sharedCode);
    await page.locator('.modal-card').getByRole('button', { name: /Import build/i }).click();
    await page.waitForSelector('.wb-head', { timeout: 10000 });
    await page.waitForTimeout(300);
    assert((await page.locator('.wb-name-input').inputValue()).includes(MAIN_BUILD.name), 'imported build name');
    const checks = (await page.locator('.wb-head-checks').innerText()).replace(/\s+/g, ' ');
    assert(checks.includes('0 errors'), 'imported build legal');
    ok('share code imports into workbench');
    await context.close();
  }

  // ---------------------------------------------------------------- submission workflow (saved build, paste source, blockers, previews, receipt, thread URL)
  {
    const { context, page } = await newPage(
      { width: 1440, height: 1000 },
      { seedBuilds: [MAIN_BUILD], permissions: ['clipboard-read', 'clipboard-write'], mockExternal: true },
    );
    await gotoHome(page);
    const submitLink = page.locator('.build-card', { hasText: MAIN_BUILD.name }).locator('a.home-submit-link');
    assert((await submitLink.count()) === 1, 'saved build card has Submit link');
    await submitLink.click();
    await page.waitForSelector('.submit-page');
    await page.waitForTimeout(350);
    assert(page.url().includes('/submit?build='), `Submit opened from saved build card: ${page.url()}`);
    assert((await page.locator('#submit-source-saved').inputValue()) === MAIN_BUILD.id, 'saved build preselected on Submit page');
    const previewText = norm(await page.locator('.submit-build-preview').innerText());
    assert(previewText.includes(MAIN_BUILD.name) && previewText.includes('6/6 creatures'), `selected build summary shown: ${previewText.slice(0, 180)}`);
    assert(/Legal build — 0 errors/i.test(previewText), `Saved build is ready: ${previewText.slice(0, 180)}`);
    assert((await page.locator('.submit-submit-btn').isDisabled()), 'submit disabled with blockers');
    const initialBlockers = (await page.locator('.submit-blocker-list li').allInnerTexts()).map(norm);
    assert(initialBlockers.length >= 5, `blockers listed before metadata: ${initialBlockers.length}`);
    assert(initialBlockers.some((t) => /Credit name is required/i.test(t)) && initialBlockers.some((t) => /Short summary is required/i.test(t)), 'missing metadata blockers shown');
    assert(/Ready|blocker/.test(norm(await page.locator('.submit-rail-head').innerText())), 'checks rail reflects readiness');
    await shot(page, '30-submit-form', true);

    // Paste source tab: reject Planner-only link, accept Atlas share code.
    await page.locator('#submit-mode-paste').click();
    await page.waitForSelector('#submit-source-paste');
    await page.locator('#submit-source-paste').fill('https://berated-bert.github.io/siralim-planner/?b=abc');
    await page.getByRole('button', { name: /Load preview/i }).click();
    await page.waitForTimeout(200);
    assert(/Planner links are accepted only as provenance/i.test(norm(await page.locator('.submit-field .form-error').innerText())), 'Planner link rejected as a build source with provenance guidance');
    await page.locator('#submit-source-paste').fill(sharedCode);
    await page.getByRole('button', { name: /Load preview/i }).click();
    await page.waitForSelector('.submit-loaded-note');
    assert(/Loaded from share code/i.test(norm(await page.locator('.submit-loaded-note').innerText())), 'share code loaded as submission source');
    assert((await page.locator('.submit-build-preview').innerText()).includes(MAIN_BUILD.name), 'pasted build preview shown');
    await page.locator('#submit-mode-saved').click();
    await page.waitForTimeout(200);
    assert((await page.locator('#submit-source-saved').inputValue()) === MAIN_BUILD.id, 'switch back to saved build source');

    await fillSubmissionForm(page, { title: 'Smoke Evoker Submission' });
    assert((await page.locator('#submit-tags .chip[aria-pressed="true"]').count()) === 2, 'two tags selected');
    assert((await page.locator('#submit-credit').inputValue()) === 'Smoke Submitter', 'credit filled');
    // Preview tabs: public card + reviewer snapshot.
    const publicCard = page.locator('.submit-public-card');
    assert((await publicCard.count()) === 1, 'public card preview rendered');
    const publicText = norm(await publicCard.innerText());
    assert(publicText.includes('Smoke Evoker Submission') && publicText.includes('Smoke Submitter') && publicText.includes('Endgame') && publicText.includes('License: CC BY 4.0'), `public preview shows metadata: ${publicText.slice(0, 200)}`);
    assert((await page.locator('.submit-public-party .submit-public-chip').count()) === 6, 'public preview renders six party chips');
    await page.locator('.submit-preview-tabs .chip', { hasText: 'Reviewer view' }).click();
    await page.waitForSelector('.submit-reviewer');
    const reviewerText = norm(await page.locator('.submit-reviewer').innerText());
    const reviewerLower = reviewerText.toLowerCase();
    assert(reviewerLower.includes('smoke evoker submission') && reviewerLower.includes('smoke submitter') && reviewerLower.includes('guilds · rd 415+') && reviewerLower.includes('rd 430'), `reviewer snapshot shows metadata: ${reviewerText.slice(0, 300)}`);
    assert(reviewerLower.includes('party snapshot') && reviewerLower.includes('0 errors') && reviewerLower.includes('6/6 creatures'), `reviewer snapshot shows party + preflight: ${reviewerLower.slice(0, 900)}`);
    assert((await page.locator('.submit-reviewer a[href="https://berated-bert.github.io/siralim-planner/?b=smoke-submit"]').count()) === 1, 'reviewer snapshot planner link');
    await page.locator('.submit-preview-tabs .chip', { hasText: 'Public card' }).click();
    await page.waitForTimeout(200);
    assert((await page.locator('.submit-rail-ok').count()) === 1 && /All checks pass/i.test(norm(await page.locator('.submit-rail-ok').innerText())), 'checks rail all checks pass');
    assert(!(await page.locator('.submit-submit-btn').isDisabled()), 'submit enabled when checks pass');
    await page.waitForTimeout(150);

    const popupPromise = context.waitForEvent('page', { timeout: 2500 }).catch(() => null);
    await page.locator('.submit-submit-btn').click();
    await page.waitForSelector('.submit-confirm');
    await page.waitForTimeout(350);
    const popup = await popupPromise;
    if (popup) await popup.close().catch(() => {});
    const confirmHeading = norm(await page.locator('.submit-head h1').innerText());
    assert(/Packet copied|Packet ready/.test(confirmHeading), `confirmation heading shown: ${confirmHeading}`);
    assert(/Finish the submission on GitHub/.test(norm(await page.locator('.submit-confirm-head').innerText())), 'confirmation explains GitHub finish');
    const issueHref = await page.locator('.submit-confirm-actions a', { hasText: /Open GitHub Issue/ }).getAttribute('href');
    assert(issueHref.startsWith('https://github.com/IrulanSB/siralim-atlas/issues/new?template=submit-build.yml&title='), `GitHub issue link present: ${issueHref}`);
    await page.locator('.submit-packet-details summary').click();
    await page.waitForTimeout(150);
    const packetText = await page.locator('.submit-packet-details textarea').inputValue();
    const packet = JSON.parse(packetText);
    assert(packet.format === 'siralim-atlas-submission' && packet.formatVersion === 1, 'packet format version correct');
    assert(/^sub_[a-z0-9]{6,40}$/.test(packet.submissionId), `packet submission id valid: ${packet.submissionId}`);
    assert(packet.content.title === 'Smoke Evoker Submission' && packet.content.credit === 'Smoke Submitter', 'packet metadata title/credit');
    assert(packet.content.stage === 'guilds' && packet.content.rd === 430 && packet.content.tags.includes('endgame') && packet.content.tags.includes('boss-killer'), 'packet metadata stage/RD/tags');
    assert(packet.content.license === 'cc-by-4.0' && packet.content.licenseAccepted === true && packet.content.declarationAccepted === true, 'packet license/declaration acceptance');
    assert(packet.content.plannerUrl === 'https://berated-bert.github.io/siralim-planner/?b=smoke-submit' && packet.content.sourceUrl === 'https://example.com/smoke-submit', 'packet provenance URLs');
    assert(packet.content.build.party.filter((s) => !!s.creatureId).length === 6, 'packet includes six-creature build');
    assert(packet.clientChecks.preflight.errors === 0 && packet.clientChecks.preflight.creatures === 6, 'packet preflight checks attached');
    if (confirmHeading.includes('Packet copied')) {
      await page.bringToFront();
      await page.waitForTimeout(150);
      const clip = await page.evaluate(() => navigator.clipboard.readText());
      assert(clip.replace(/\r\n/g, '\n') === packetText, 'packet JSON copied to clipboard');
    } else {
      assert((await page.locator('.submit-copy-fallback textarea').count()) === 1, 'clipboard fallback textarea visible when copy blocked');
      assert((await page.locator('.submit-copy-fallback textarea').inputValue()) === packetText, 'fallback textarea carries packet JSON');
    }
    let receiptRow = page.locator('.submit-receipts .submit-receipt').first();
    await receiptRow.waitFor();
    let receiptText = norm(await receiptRow.innerText());
    assert(receiptText.includes('Smoke Evoker Submission') && receiptText.includes(packet.submissionId) && /In review/i.test(receiptText), `receipt created and listed: ${receiptText.slice(0, 200)}`);
    // Optional review thread URL: invalid host rejected, valid GitHub issue saved.
    await page.locator('#submit-review-url').fill('https://example.com/issue/1');
    await page.getByRole('button', { name: /Save link to receipt/i }).click();
    await page.waitForTimeout(150);
    assert(/must be a GitHub issue link/i.test(norm(await page.locator('.submit-field-error').innerText())), 'non-GitHub review URL rejected');
    const threadUrl = 'https://github.com/IrulanSB/siralim-atlas/issues/777';
    await page.locator('#submit-review-url').fill(threadUrl);
    await page.getByRole('button', { name: /Save link to receipt/i }).click();
    await page.waitForTimeout(250);
    assert(/Review thread link saved/i.test(norm(await page.locator('.submit-notice').innerText())), 'review thread link saved notice');
    assert((await page.locator('.submit-receipts .submit-receipt-link').getAttribute('href')) === threadUrl, 'receipt shows review thread link');
    const storedReceipts = await readStorageJson(page, RECEIPTS_KEY);
    assert(Array.isArray(storedReceipts) && storedReceipts.length === 1 && storedReceipts[0].id === packet.submissionId && storedReceipts[0].issueUrl === threadUrl, 'receipt persisted to localStorage with thread URL');
    await shot(page, '30b-submit-confirmation', false);

    // Reload: form returns, receipt persists with link.
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('.submit-page');
    await page.waitForTimeout(400);
    receiptRow = page.locator('.submit-receipts .submit-receipt').first();
    await receiptRow.waitFor();
    receiptText = norm(await receiptRow.innerText());
    assert(receiptText.includes('Smoke Evoker Submission') && receiptText.includes(packet.submissionId) && /In review/i.test(receiptText), 'receipt persists after reload');
    assert((await receiptRow.locator('.submit-receipt-link').getAttribute('href')) === threadUrl, 'review thread link persists after reload');
    ok('Submit flow: saved build + paste source, blockers, previews, packet copy, GitHub issue link, receipt + optional thread URL persisted');
    await context.close();
  }

  // ---------------------------------------------------------------- approved receipt flip via mocked shared shard (submissionId match)
  {
    const { context, page } = await newPage(
      { width: 1440, height: 1000 },
      {
        sharedShard: SHARED_SHARD,
        seedStorage: {
          [RECEIPTS_KEY]: [{
            id: 'sub_smokeapproved0001',
            title: 'Smoke Blaze Evoker',
            slugHint: 'evoker-smoke-blaze',
            createdAt: '2026-12-10T10:00:00.000Z',
            status: 'in-review',
          }],
        },
      },
    );
    await gotoRoute(page, '/submit');
    await page.waitForSelector('.submit-page');
    await page.waitForSelector('.submit-receipts .submit-receipt');
    await page.waitForTimeout(300);
    const row = page.locator('.submit-receipts .submit-receipt').first();
    assert(await row.evaluate((el) => el.classList.contains('is-approved')), 'receipt flips to approved when shard matches submissionId');
    const rowText = norm(await row.innerText());
    assert(/Approved/.test(rowText) && rowText.includes('Smoke Blaze Evoker'), `approved status shown: ${rowText.slice(0, 160)}`);
    const viewLink = row.locator('a', { hasText: 'View shared build' });
    assert((await viewLink.count()) === 1, 'approved receipt links to the shared build');
    assert((await viewLink.getAttribute('href')) === '#/?shared=smoke-evoker-blaze', `shared build link href: ${await viewLink.getAttribute('href')}`);
    await viewLink.click();
    await page.waitForSelector('.home .modal-card .shared-detail');
    await page.waitForTimeout(250);
    assert(norm(await page.locator('.modal-card .modal-title').innerText()) === 'Smoke Blaze Evoker', 'View shared build opens the shared detail modal');
    await shot(page, '31-receipt-approved', false);
    ok('receipt matching a shared build submissionId flips to Approved and links into Shared builds');
    await context.close();
  }

  // ---------------------------------------------------------------- Shared builds Home + Compare fixture
  {
    const { context, page } = await newPage({ width: 1440, height: 1000 }, { sharedShard: SHARED_SHARD });
    await gotoHome(page);
    await page.waitForSelector('.shared-row');
    await page.waitForTimeout(300);
    assert((await page.locator('.home-tab').count()) === 2, 'Shared builds tab appears when ledger has builds');
    assert(/Shared builds 4/.test(norm(await page.locator('.home-tab.is-active').innerText())), 'Shared builds tab is active with 4 builds when no saved builds exist');
    assert(/4 approved builds/i.test(norm(await page.locator('.home-head-copy').innerText())), 'header describes approved shared builds');
    assert((await page.locator('.lib-row.shared-row').count()) === 4, 'four shared build rows rendered');
    const blazeRow = page.locator('.shared-row', { hasText: 'Smoke Blaze Evoker' }).first();
    const blazeText = norm(await blazeRow.innerText());
    assert(blazeText.includes('Approved build'), 'shared card shows Approved build badge');
    assert(/Guilds/i.test(blazeText) && /Tested RD 430/.test(blazeText), `shared card shows stage and RD: ${blazeText.slice(0, 240)}`);
    assert(blazeText.includes('Submitted by Smoke Author') && blazeText.includes('Reviewed & approved by IrulanSB'), 'shared card shows submitter and reviewer');
    assert(blazeText.includes('Endgame') && blazeText.includes('Boss killer'), 'shared card shows tags');
    assert(blazeText.includes('Full-gear Evoker smoke fixture'), 'shared card shows summary');
    assert(blazeText.includes('Reviewer note: Legality, clarity and credit verified'), 'shared card shows reviewer note');
    assert((await blazeRow.locator('.lib-row-actions button', { hasText: 'Details' }).count()) === 1 && (await blazeRow.locator('.lib-row-actions button', { hasText: 'Save a copy' }).count()) === 1, 'shared card has Details and Save a copy actions');
    await shot(page, '01-shared-home-desktop', false);

    // Shared filters + search + empty state.
    await page.locator('select[aria-label="Filter shared builds by specialization"]').selectOption('Cleric');
    await page.waitForTimeout(250);
    assert((await page.locator('.shared-row').count()) === 1 && norm(await page.locator('.shared-row').innerText()).includes('Smoke Cleric Clean'), 'specialization filter narrows to Cleric');
    await page.locator('select[aria-label="Filter shared builds by specialization"]').selectOption('all');
    await page.locator('select[aria-label="Filter shared builds by stage"]').selectOption('post-story');
    await page.waitForTimeout(250);
    assert((await page.locator('.shared-row').count()) === 1 && norm(await page.locator('.shared-row').innerText()).includes('Smoke Frost Evoker'), 'stage filter narrows to post-story');
    await page.locator('select[aria-label="Filter shared builds by stage"]').selectOption('all');
    await page.locator('input[aria-label="Search shared builds"]').fill('Smoke Frost');
    await page.waitForTimeout(250);
    assert((await page.locator('.shared-row').count()) === 1 && norm(await page.locator('.shared-row').innerText()).includes('Smoke Frost Evoker'), 'search narrows shared builds');
    await page.locator('input[aria-label="Search shared builds"]').fill('no such shared build');
    await page.waitForTimeout(250);
    assert((await page.locator('.shared-row').count()) === 0 && (await page.locator('.empty-state .empty-title').innerText()) === 'No shared builds match those filters', 'empty shared filter state shown');
    await page.getByRole('button', { name: 'Clear filters' }).click();
    await page.waitForTimeout(250);
    assert((await page.locator('.shared-row').count()) === 4, 'Clear filters restores shared builds');

    // Detail modal.
    await page.locator('.shared-row', { hasText: 'Smoke Blaze Evoker' }).locator('.lib-row-name').click();
    await page.waitForSelector('.modal-card .shared-detail');
    await page.waitForTimeout(200);
    const detailText = norm(await page.locator('.modal-card .shared-detail').innerText());
    const detailLower = detailText.toLowerCase();
    assert(detailText.includes('Approved build') && detailText.includes('Submitted by Smoke Author') && detailText.includes('Reviewed & approved by IrulanSB'), 'detail modal shows approval and submitter');
    assert(detailLower.includes('reviewer note') && detailLower.includes('legality, clarity and credit verified'), `detail modal shows reviewer note: ${detailText.slice(0, 400)}`);
    assert(detailLower.includes('party') && detailLower.includes('team setup') && detailLower.includes('provenance'), 'detail modal shows party, team setup, provenance');
    assert(detailLower.includes('cc by 4.0') && detailLower.includes('published revision 1'), 'detail modal shows license and revision');
    assert((await page.locator('.preset-origin-links a[href="https://example.com/smoke-blaze"]').count()) === 1 && (await page.locator('.preset-origin-links a[href*="berated-bert.github.io/siralim-planner"]').count()) === 1, 'detail modal source + planner links');
    const detailActions = (await page.locator('.shared-actions button').allInnerTexts()).map(norm);
    assert(detailActions.some((t) => t === 'Save a copy') && detailActions.some((t) => t.includes('Save & open Edit')) && detailActions.some((t) => t.includes('Save & open Playbook')), `detail modal actions: ${detailActions.join(' | ')}`);
    await shot(page, '01b-shared-detail', false);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(150);
    assert((await page.locator('.modal-card').count()) === 0, 'shared detail modal closes on Escape');
    ok('Shared builds Home: tab appears, Approved badge/reviewer/date/note, filters/search, detail modal, source/planner links');

    // Compare pure shared library auto-fill (no saved builds yet).
    await gotoRoute(page, '/compare');
    await page.waitForSelector('.compare-page');
    await page.waitForFunction(() => document.querySelectorAll('.compare-chip').length === 3, null, { timeout: 15000 });
    await page.waitForTimeout(700);
    const sharedTitles = (await page.locator('.compare-chip .compare-chip-title').allInnerTexts()).map(norm);
    assert(sharedTitles.length === 3 && sharedTitles[0] === 'Smoke Blaze Evoker', `global Compare auto-fills clean shared anchor + suggestions (${sharedTitles.join(' | ')})`);
    assert(sharedTitles.includes('Smoke Ember Evoker') && sharedTitles.includes('Smoke Frost Evoker'), 'shared suggestions are relevant Evoker builds');
    assert((await page.locator('.compare-chip .compare-badge.is-approved').count()) === 3, 'all auto-filled shared chips carry Approved build badge');
    assert((await page.locator('.compare-chip .compare-badge.is-shared').count()) === 3, 'all auto-filled shared chips carry Shared build badge');
    assert((await page.locator('.compare-chip .compare-badge.is-mine').count()) === 0, 'no Saved build chips in pure shared auto-fill');
    assert((await page.locator('.compare-chip.is-anchor .compare-badge.is-anchor').innerText()).includes('Starting build'), 'fixed starting-build badge on shared anchor');
    assert((await page.locator('.compare-chip.is-anchor .compare-remove-btn').count()) === 0, 'shared starting build cannot be removed');
    assert((await page.locator('.compare-chip .compare-chip-review').count()) === 3 && (await page.locator('.compare-chip .compare-chip-review').first().innerText()).includes('Reviewed & approved by IrulanSB'), 'shared chips show reviewer');
    assert(/Submitted by Smoke Author/.test(norm(await page.locator('.compare-chip.is-anchor .compare-chip-meta').innerText())), 'shared chip meta shows submitter');
    assert((await page.locator('.compare-chip.is-anchor .compare-chip-links a').count()) === 2, 'shared chip shows source + planner provenance links');
    const sharedCompareUrl = page.url();
    assert(/\/compare\?b=/.test(sharedCompareUrl) && sharedCompareUrl.includes('lib:shared:smoke-evoker-blaze') && (sharedCompareUrl.match(/lib:shared:/g) || []).length === 3, `Compare URL persists 3 shared picks: ${sharedCompareUrl}`);
    assert((await page.locator('.compare-table').first().locator('thead th').count()) === 4, 'shared comparison table has metric + 3 columns');
    assert((await page.locator('.compare-table td.is-best').count()) > 0 && (await page.locator('.compare-table .compare-best-icon').count()) > 0, 'shared Compare highlights per-metric winners');
    assert((await page.locator('.compare-panel', { hasText: 'Damage by source' }).count()) === 1 && (await page.locator('.compare-panel', { hasText: 'Party & fusions' }).count()) === 1, 'shared Compare source and party panels');
    assert((await page.locator('.compare-caution').count()) === 1, 'coverage caution shown when modeled coverage differs across shared picks');
    const cautionText = norm(await page.locator('.compare-caution').innerText());
    assert(/coverage differs between these builds/i.test(cautionText) && /modeled coverage:/i.test(cautionText), `coverage caution explains difference: ${cautionText.slice(0, 240)}`);
    assert((await page.locator('.compare-prefer-btn').count()) === 1 && /Prefer higher coverage/i.test(norm(await page.locator('.compare-prefer-btn').innerText())), 'Prefer higher coverage button offered');
    await shot(page, '14-compare-shared-desktop', true);

    // Remove a chip -> persists after reload without auto re-add; Reset restores.
    const removedSharedTitle = sharedTitles[1];
    await page.locator('.compare-chip').nth(1).locator('.compare-remove-btn').click();
    await page.waitForTimeout(500);
    assert((await page.locator('.compare-chip').count()) === 2, 'removing shared chip leaves 2 builds');
    assert((await page.locator('.compare-chip .compare-chip-title').allInnerTexts()).every((t) => norm(t) !== removedSharedTitle), 'removed shared chip not auto re-added');
    const sharedUrlRemoved = page.url();
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('.compare-page');
    await page.waitForTimeout(600);
    const sharedReloadTitles = (await page.locator('.compare-chip .compare-chip-title').allInnerTexts()).map(norm);
    assert(sharedReloadTitles.length === 2 && sharedReloadTitles.every((t) => t !== removedSharedTitle), 'removed shared pick stays removed after reload (URL/session persistence)');
    assert(page.url() === sharedUrlRemoved, 'shared Compare URL persisted removed picks');
    // Picker tabs Suggested / Shared builds / Saved builds, duplicate disabled rows, search/spec filter.
    // With one slot removed, the removed suggestion is available again so Suggested is shown.
    await page.locator('.compare-chip').nth(1).locator('.compare-swap-btn').click();
    await page.waitForSelector('.compare-picker-modal');
    assert((await page.locator('.compare-picker-modal .modal-title').innerText()).includes('Swap build in slot 2'), 'Swap modal opens for slot 2');
    const pickerTabs = (await page.locator('.compare-picker-tab').allInnerTexts()).map(norm);
    assert(pickerTabs.some((t) => /^Suggested/.test(t)) && pickerTabs.some((t) => /^Shared builds/.test(t)) && pickerTabs.some((t) => /^Saved builds/.test(t)), `picker tabs: ${pickerTabs.join(' | ')}`);
    assert((await page.locator('.compare-suggest-row').count()) > 0, 'Suggested tab lists shared candidates');
    assert((await page.locator('.compare-suggest-row.is-disabled').count()) >= 1, 'already-selected suggestion rows disabled');
    await page.locator('.compare-picker-tab', { hasText: 'Shared builds' }).click();
    await page.waitForSelector('.compare-lib-row');
    assert((await page.locator('.compare-lib-row').count()) === 4, 'Shared builds tab lists all shared records');
    assert((await page.locator('.compare-lib-row.is-disabled').count()) >= 1, 'already-included shared rows marked disabled');
    await page.locator('.compare-lib-filters input[aria-label="Search shared builds"]').fill('Frost');
    await page.waitForTimeout(300);
    assert((await page.locator('.compare-lib-row').count()) === 1 && norm(await page.locator('.compare-lib-row').innerText()).includes('Smoke Frost Evoker'), 'shared picker search narrows rows');
    await page.locator('.compare-lib-filters input[aria-label="Search shared builds"]').fill('');
    await page.locator('.compare-lib-filters select[aria-label="Filter shared builds by specialization"]').selectOption('Cleric');
    await page.waitForTimeout(300);
    assert((await page.locator('.compare-lib-row').count()) === 1 && norm(await page.locator('.compare-lib-row').innerText()).includes('Smoke Cleric Clean'), 'shared picker spec filter narrows rows');
    await page.locator('.compare-picker-modal .modal-foot button', { hasText: 'Close' }).click();
    await page.waitForSelector('.compare-picker-modal', { state: 'detached' });
    await page.waitForTimeout(200);

    await page.getByRole('button', { name: /Reset picks/i }).click();
    await page.waitForTimeout(700);
    const sharedResetTitles = (await page.locator('.compare-chip .compare-chip-title').allInnerTexts()).map(norm);
    assert(sharedResetTitles.length === 3 && sharedResetTitles[0] === 'Smoke Blaze Evoker' && sharedResetTitles.includes(removedSharedTitle), 'Reset picks restores auto-filled shared suggestions');
    assert(/Picks reset to auto-filled defaults/i.test(norm(await page.locator('.toast').innerText())), 'shared reset toast shown');
    ok('Compare shared library: 3-way auto-fill, Approved/Shared badges, coverage caution, persistence/reset, picker tabs/search/spec filter, duplicate rows disabled');

    // Save a copy from Shared detail creates a Saved build with shared origin.
    await gotoHome(page);
    await page.waitForSelector('.shared-row');
    await page.locator('.shared-row', { hasText: 'Smoke Blaze Evoker' }).locator('.lib-row-name').click();
    await page.waitForSelector('.modal-card .shared-detail');
    await page.locator('.shared-actions button', { hasText: 'Save a copy' }).click();
    await page.waitForSelector('.modal-card', { state: 'detached' });
    await page.waitForTimeout(300);
    assert(/Saved .*Smoke Blaze.* to Saved builds/i.test(norm(await page.locator('.toast').innerText())), 'save copy notice appears');
    assert(/Saved builds 1/.test(norm(await page.locator('.home-tab.is-active').innerText())), 'Home switches to Saved builds with 1 copy');
    const copiedCard = page.locator('.build-card', { hasText: 'Evoker — Smoke Blaze' }).first();
    await copiedCard.waitFor();
    const copiedCardText = norm(await copiedCard.innerText());
    assert(copiedCardText.includes('Shared origin') && copiedCardText.includes('Smoke Author'), `saved copy shows shared origin: ${copiedCardText.slice(0, 200)}`);
    const savedAfterCopy = await readStorageJson(page, STORE_KEY);
    assert(Array.isArray(savedAfterCopy) && savedAfterCopy.length === 1 && savedAfterCopy[0].originSharedId === 'shared:smoke-evoker-blaze', 'saved copy persists originSharedId');
    assert(!('originCommunityId' in savedAfterCopy[0]), 'saved copy has no legacy origin field');
    const savedCopyId = savedAfterCopy[0].id;

    // Shared origin renders in Playbook (guide origin).
    await gotoRoute(page, `/build/${savedCopyId}/playbook`);
    await page.waitForSelector('.playbook-page .plan-page-sheet');
    await page.waitForTimeout(500);
    const sharedPbText = norm(await page.locator('.plan-sheet-summary').innerText());
    assert(sharedPbText.includes('Shared build') && sharedPbText.includes('Approved build'), 'shared-origin Playbook shows Shared/Approved badges');
    assert(/Where this build comes from:\s*Shared build "Smoke Blaze Evoker" by Smoke Author/i.test(sharedPbText), `shared-origin attribution: ${sharedPbText.slice(0, 260)}`);
    assert(sharedPbText.includes('Reviewed & approved by IrulanSB') && sharedPbText.includes('License: CC BY 4.0'), 'shared-origin Playbook shows reviewer and license');
    assert(sharedPbText.includes('Reviewer note') && sharedPbText.includes('Legality, clarity and credit verified'), 'shared-origin Playbook shows reviewer note');
    assert((await page.locator('.plan-sheet-summary .plan-origin-links, .plan-sheet-summary .plan-origin a').count()) >= 1, 'shared-origin Playbook shows provenance links');
    await shot(page, '13d-playbook-shared-origin', false);
    ok('Save a copy creates Saved build with shared origin; Playbook renders shared origin/reviewer/license/notes');

    // Compare with shared copy saved: anchor is saved, origin shared excluded, duplicate-origin picker row disabled.
    // Clear the previous global Compare session picks so auto-fill runs for the new saved build.
    await page.evaluate(() => window.sessionStorage.removeItem('atlas.compare.picks.v1.global'));
    await gotoRoute(page, '/compare');
    await page.waitForSelector('.compare-page');
    await page.waitForFunction(() => document.querySelectorAll('.compare-chip').length === 3, null, { timeout: 15000 });
    await page.waitForTimeout(700);
    const mixedTitles = (await page.locator('.compare-chip .compare-chip-title').allInnerTexts()).map(norm);
    assert(mixedTitles[0] === 'Evoker — Smoke Blaze', `saved copy is the Compare anchor (${mixedTitles.join(' | ')})`);
    assert(!mixedTitles.includes('Smoke Blaze Evoker'), 'shared origin is not suggested alongside its saved copy');
    assert((await page.locator('.compare-chip.is-anchor .compare-badge.is-mine').innerText()) === 'Saved build', 'anchor chip is marked Saved build');
    assert((await page.locator('.compare-chip.is-anchor .compare-badge.is-approved').count()) === 0, 'saved copy anchor is not marked Approved build');
    assert(/Based on a shared build/.test(norm(await page.locator('.compare-chip.is-anchor .compare-chip-meta').innerText())), 'saved copy chip notes shared origin');
    assert((await page.locator('.compare-chip:not(.is-anchor) .compare-badge.is-approved').count()) === 2, 'suggested shared chips carry Approved build badge');
    await page.locator('.compare-chip').nth(1).locator('.compare-swap-btn').click();
    await page.waitForSelector('.compare-picker-modal');
    await page.locator('.compare-picker-tab', { hasText: 'Shared builds' }).click();
    await page.waitForSelector('.compare-lib-row');
    const originRow = page.locator('.compare-lib-row', { hasText: 'Smoke Blaze Evoker' }).first();
    assert(await originRow.evaluate((el) => el.classList.contains('is-disabled')), 'shared origin row is disabled in picker');
    assert(await originRow.getByRole('button').isDisabled(), 'shared origin picker button disabled');
    assert(/Already included via saved build/i.test(norm(await originRow.innerText())), 'duplicate-origin disabled reason shown');
    await page.locator('.compare-picker-tab', { hasText: 'Saved builds' }).click();
    await page.waitForSelector('.compare-mine-row');
    const savedPickerRow = page.locator('.compare-mine-row', { hasText: 'Evoker — Smoke Blaze' }).first();
    assert(await savedPickerRow.evaluate((el) => el.classList.contains('is-disabled')), 'saved anchor row disabled in picker');
    assert(/Already in comparison/i.test(norm(await savedPickerRow.innerText())), 'already-in-comparison reason shown');
    await page.locator('.compare-picker-modal .modal-foot button', { hasText: 'Close' }).click();
    await page.waitForSelector('.compare-picker-modal', { state: 'detached' });
    await shot(page, '14b-compare-origin-copy-desktop', true);
    ok('Compare saved-copy anchor: origin shared excluded/suggestions marked Approved, duplicate-origin rows disabled in Shared/Saved pickers');
    await context.close();
  }

  // ---------------------------------------------------------------- Compare empty shared library: zero, one, three saved builds
  {
    const { context, page } = await newPage({ width: 1440, height: 1000 });
    await gotoRoute(page, '/compare?b=lib:community:retired-build-key');
    await page.waitForSelector('.compare-page');
    await page.waitForSelector('.sim-empty');
    await page.waitForTimeout(600);
    assert(!page.url().includes('lib:community'), `retired lib:community key dropped from URL: ${page.url()}`);
    assert((await page.locator('.compare-chip').count()) === 0, 'zero-state Compare has no selected chips');
    const emptyText = norm(await page.locator('.sim-empty').innerText());
    assert(emptyText.includes('Nothing to compare yet'), `zero-state Compare title: ${emptyText.slice(0, 120)}`);
    assert((await page.locator('.compare-empty-actions button', { hasText: /Create build|New build/i }).count()) === 1, 'zero-state Create build action');
    assert((await page.locator('.compare-empty-actions a[href="#/?import=1"]', { hasText: /Import build/i }).count()) === 1, 'zero-state Import build action');
    assert((await page.locator('.compare-empty-actions a[href="#/submit"]', { hasText: /Submit a build/i }).count()) === 1, 'zero-state Submit a build action');
    assert(/0 saved \+ 0 shared/.test(norm(await page.locator('.compare-topbar').innerText())), 'zero-state topbar counts');
    assert(/0\/3 selected/.test(norm(await page.locator('.compare-tray-count').innerText())), 'zero-state tray count');
    await shot(page, '14c-compare-empty-desktop', true);
    ok('global Compare zero state: retired lib:community key dropped, Nothing to compare yet + New build/Import/Submit');

    // Missing-build states across workspace routes use the neutral Build not found copy.
    for (const [route, selector] of [
      ['/build/build_missing', '.wb-missing'],
      ['/build/build_missing/numbers', '.sim-page .empty-state'],
      ['/build/build_missing/optimize', '.optimize-page .empty-state'],
      ['/build/build_missing/playbook', '.playbook-page .empty-state'],
      ['/build/build_missing/compare', '.compare-missing-anchor .empty-state'],
    ]) {
      await gotoRoute(page, route);
      await page.waitForSelector(selector);
      const missingText = norm(await page.locator(selector).innerText());
      assert(missingText.includes('Build not found') && /This build isn.t in Saved builds/i.test(missingText), `${route} shows Build not found copy: ${missingText.slice(0, 140)}`);
      assert(!/community|preset/i.test(missingText), `${route} missing state uses neutral copy`);
    }
    ok('missing-build states across Edit/Numbers/Optimize/Playbook/Compare show neutral Build not found copy');
    await context.close();
  }
  {
    const { context, page } = await newPage({ width: 1440, height: 1000 }, { seedBuilds: [MAIN_BUILD] });
    await gotoRoute(page, '/compare');
    await page.waitForSelector('.compare-page');
    await page.waitForFunction(() => document.querySelectorAll('.compare-chip').length === 1, null, { timeout: 15000 });
    await page.waitForTimeout(600);
    const titles = (await page.locator('.compare-chip .compare-chip-title').allInnerTexts()).map(norm);
    assert(titles.length === 1 && titles[0] === MAIN_BUILD.name, `one saved build auto-fills as the single anchor (${titles.join(' | ')})`);
    assert((await page.locator('.compare-chip .compare-badge.is-anchor').innerText()) === 'Starting build', 'single saved build gets Starting build badge');
    assert((await page.locator('.compare-chip .compare-badge.is-mine').innerText()) === 'Saved build', 'single saved build is marked Saved build');
    assert((await page.locator('.compare-chip .compare-badge.is-approved').count()) === 0 && (await page.locator('.compare-chip .compare-badge.is-shared').count()) === 0, 'saved-only Compare has no shared badges');
    assert(page.url().includes(`#/compare?b=mine:${MAIN_BUILD.id}`), `single saved Compare URL persists pick: ${page.url()}`);
    assert((await page.locator('.compare-single-note').count()) === 1 && /Add at least one more build/i.test(norm(await page.locator('.compare-single-note').innerText())), 'single-build note shown');
    assert((await page.locator('.compare-alert').count()) === 0, 'no evaluation error for single saved build');
    assert((await page.locator('.compare-table').first().locator('thead th').count()) === 2, 'single saved comparison table has metric + 1 column');
    await page.locator('.compare-add-card').first().click();
    await page.waitForSelector('.compare-picker-modal');
    const tabs = (await page.locator('.compare-picker-tab').allInnerTexts()).map(norm);
    assert(tabs.length === 1 && /Saved builds/.test(tabs[0]), `empty-library picker shows only Saved builds tab: ${tabs.join(' | ')}`);
    const singleRow = page.locator('.compare-mine-row').first();
    assert(await singleRow.evaluate((el) => el.classList.contains('is-disabled')), 'selected saved build row disabled in picker');
    assert(/Already in comparison/i.test(norm(await singleRow.innerText())), 'selected build disabled reason shown');
    await page.locator('.compare-picker-modal .modal-foot button', { hasText: 'Close' }).click();
    await page.waitForSelector('.compare-picker-modal', { state: 'detached' });
    await shot(page, '14d-compare-saved-single-desktop', true);
    ok('global Compare with 1 saved build: single anchor auto-fill, note, picker Saved-builds-only tab/disabled row');
    await context.close();
  }
  {
    const savedThree = [MAIN_BUILD, ALPHA_BUILD, BETA_BUILD];
    const { context, page } = await newPage({ width: 1440, height: 1000 }, { seedBuilds: savedThree });
    await gotoRoute(page, '/compare');
    await page.waitForSelector('.compare-page');
    await page.waitForFunction(() => document.querySelectorAll('.compare-chip').length === 3, null, { timeout: 15000 });
    await page.waitForTimeout(600);
    const titles = (await page.locator('.compare-chip .compare-chip-title').allInnerTexts()).map(norm);
    assert(titles.join('|') === [MAIN_BUILD.name, ALPHA_BUILD.name, BETA_BUILD.name].join('|'), `global Compare auto-fills latest 3 saved builds in order (${titles.join(' | ')})`);
    assert((await page.locator('.compare-chip .compare-badge.is-mine').count()) === 3 && (await page.locator('.compare-chip .compare-badge.is-approved').count()) === 0, 'saved-only auto-fill badges');
    assert((await page.locator('.compare-chip .compare-badge.is-anchor').count()) === 1 && (await page.locator('.compare-chip.is-anchor .compare-badge.is-anchor').innerText()) === 'Starting build', 'newest saved build is the anchor');
    const globalUrl = page.url();
    assert(globalUrl.includes(`#/compare?b=mine:${MAIN_BUILD.id}`) && globalUrl.includes(`mine:${ALPHA_BUILD.id}`) && globalUrl.includes(`mine:${BETA_BUILD.id}`), `global saved-only URL persists 3 picks: ${globalUrl}`);
    assert((await page.locator('.compare-table').first().locator('thead th').count()) === 4, 'saved-only 3-way table has 4 columns');
    assert((await page.locator('.compare-table td.is-best').count()) > 0, 'saved-only Compare highlights winners');
    await shot(page, '14e-compare-saved-three-desktop', true);

    // Per-build Compare: explicit anchor first + latest two saved builds, fixed anchor, persistence, reset, picker search.
    await gotoRoute(page, `/build/${BETA_BUILD.id}/compare`);
    await page.waitForSelector('.compare-page');
    await page.waitForFunction(() => document.querySelectorAll('.compare-chip').length === 3, null, { timeout: 15000 });
    await page.waitForTimeout(600);
    const anchorTitles = (await page.locator('.compare-chip .compare-chip-title').allInnerTexts()).map(norm);
    assert(anchorTitles[0] === BETA_BUILD.name && anchorTitles[1] === MAIN_BUILD.name && anchorTitles[2] === ALPHA_BUILD.name, `per-build Compare auto-fills explicit anchor + latest 2 saved (${anchorTitles.join(' | ')})`);
    assert((await page.locator('.compare-chip.is-anchor .compare-badge.is-anchor').innerText()) === 'Starting build' && (await page.locator('.compare-chip.is-anchor .compare-badge.is-mine').innerText()) === 'Saved build', 'per-build anchor badges');
    assert((await page.locator('.compare-chip.is-anchor .compare-swap-btn').count()) === 0 && (await page.locator('.compare-chip.is-anchor .compare-remove-btn').count()) === 0, 'per-build anchor cannot be swapped or removed');
    assert(page.url().includes('?b=') && page.url().includes(`mine:${BETA_BUILD.id}`), 'per-build Compare URL persists anchor + picks');
    assert((await page.locator('.compare-table').first().locator('thead th').count()) === 4 && (await page.locator('.compare-table td.is-best').count()) > 0, 'per-build saved comparison table + winners');
    await shot(page, '14f-compare-saved-anchor-desktop', true);
    const removedTitle = anchorTitles[1];
    await page.locator('.compare-chip').nth(1).locator('.compare-remove-btn').click();
    await page.waitForTimeout(500);
    assert((await page.locator('.compare-chip').count()) === 2 && (await page.locator('.compare-chip .compare-chip-title').allInnerTexts()).every((t) => norm(t) !== removedTitle), 'removed non-anchor saved chip stays out');
    const anchorUrlRemoved = page.url();
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('.compare-page');
    await page.waitForTimeout(600);
    const anchorReloadTitles = (await page.locator('.compare-chip .compare-chip-title').allInnerTexts()).map(norm);
    assert(anchorReloadTitles.length === 2 && anchorReloadTitles[0] === BETA_BUILD.name && anchorReloadTitles.every((t) => t !== removedTitle), 'removed saved pick persists after reload without auto re-add');
    assert(page.url() === anchorUrlRemoved, 'per-build Compare URL persisted removed picks');
    await page.getByRole('button', { name: /Reset picks/i }).click();
    await page.waitForTimeout(700);
    const anchorResetTitles = (await page.locator('.compare-chip .compare-chip-title').allInnerTexts()).map(norm);
    assert(anchorResetTitles.length === 3 && anchorResetTitles[0] === BETA_BUILD.name && anchorResetTitles[1] === removedTitle, 'Reset picks restores per-build saved auto-fill');
    await page.locator('.compare-chip').nth(1).locator('.compare-swap-btn').click();
    await page.waitForSelector('.compare-picker-modal');
    assert((await page.locator('.compare-picker-modal .modal-title').innerText()).includes('Swap build in slot 2'), 'per-build Swap modal opens');
    const savedTabs = (await page.locator('.compare-picker-tab').allInnerTexts()).map(norm);
    assert(savedTabs.length === 1 && /Saved builds/.test(savedTabs[0]), 'per-build picker has only Saved builds tab with empty shared library');
    await page.locator('.compare-lib-filters input[aria-label="Search saved builds"]').fill('Cleric');
    await page.waitForTimeout(300);
    assert((await page.locator('.compare-mine-row').count()) === 1 && norm(await page.locator('.compare-mine-row').innerText()).includes('Smoke Cleric Ward'), 'saved build picker search narrows rows');
    await page.locator('.compare-picker-modal .modal-foot button', { hasText: 'Close' }).click();
    await page.waitForSelector('.compare-picker-modal', { state: 'detached' });
    ok('Compare saved-only global 3-way + per-build anchor/latest-2 auto-fill, fixed anchor, persistence/reset, saved picker search');
    await context.close();
  }

  // ---------------------------------------------------------------- Optimizer (fusion policy, run bar, pool modal, scenario, cancel, stale, save copy)
  {
    const { context, page } = await newPage({ width: 1440, height: 1000 }, { seedBuilds: [MAIN_BUILD] });
    await openSavedBuildFromHome(page, MAIN_BUILD.name);
    const originalBuildId = page.url().split('/build/')[1].split('/')[0];
    const originalBuildName = await page.locator('.wb-name-input').inputValue();
    await page.locator('.build-nav-tab', { hasText: 'Optimize' }).click();
    await page.waitForSelector('.optimize-page');
    await page.waitForTimeout(350);
    await assertOptimizeRunAccess(page, 'desktop 1440x1000');
    assert((await page.locator('.opt-runbar .opt-run-btn').innerText()).match(/Run optimizer/i), 'primary run bar has Run optimizer');
    const policySelect = page.locator('.opt-fusion-policy select[aria-label="Fusion policy"]');
    assert((await policySelect.count()) === 1, 'Fusion policy select present in config rail');
    assert((await policySelect.inputValue()) === 'prefer', 'Fusion policy defaults to prefer');
    const policyOptions = (await policySelect.locator('option').allInnerTexts()).map(norm);
    for (const label of ['Prefer fusions', 'Any (pure score)', 'Require all slots fused', 'Preserve existing fusions']) {
      assert(policyOptions.includes(label), `Fusion policy option present: ${label} (${policyOptions.join(' | ')})`);
    }
    assert(/fusion policy/i.test(norm(await page.locator('.opt-fusion-policy').innerText())), 'Fusion policy section labelled');
    await shot(page, '15-optimize-config', false);

    // Move toggles: 9 groups incl. Replace creatures and Fusion partners.
    const moveLabels = (await page.locator('.opt-moves .opt-move strong').allInnerTexts()).map(norm);
    assert((await page.locator('.opt-moves input[type=checkbox]').count()) === 9, 'optimizer shows 9 move toggles');
    assert(moveLabels.includes('Replace creatures') && moveLabels.includes('Fusion partners'), `roster and fusion toggles present: ${moveLabels.join(', ')}`);
    assert(/9 of 9 move groups enabled/.test(norm(await page.locator('.opt-config').innerText())), 'all 9 move groups enabled by default');
    ok('Optimize run bar in viewport + fusion policy default Prefer fusions + 9 move toggles');

    // Creature pool modal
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

    // Complete a full run with default Prefer fusions.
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
    assert(/Luckmantria Family Six-Stack/.test(resultHead) && /Clear objective/.test(resultHead) && /Pool: Burning theme/.test(resultHead), `result head uses snapshot scenario/pool: ${resultHead.slice(0, 220)}`);
    assert(/Fusion:\s*Prefer fusions/.test(resultHead), `result head shows fusion policy pill: ${resultHead.slice(0, 220)}`);
    const resultMeta = norm(await page.locator('.opt-meta').innerText());
    const fusedMatch = resultMeta.match(/(\d)\/6 fused · Prefer fusions/);
    assert(fusedMatch && Number(fusedMatch[1]) > 0, `default Prefer fusions produces fused slots: ${resultMeta}`);
    assert(!/No fusion partners in this result/i.test(optText), 'no unfused-policy warning when fused slots are present');
    const changes = (await page.locator('.opt-changes li').allInnerTexts()).map(norm);
    assert(changes.length > 0 && changes.every((c) => c.length > 0), 'changes list has no blank entries');
    assert(!changes.some((c) => /^Fusions:\s*$/i.test(c)), 'no awkward empty Fusions: line');
    const partyText = await page.locator('.opt-party').innerText();
    assert(partyText.includes(' + ') || changes.some((c) => /^Fusions:\s*\S/.test(c)), 'resulting party/changes report fusion evidence');
    assert((await page.locator('.opt-party tbody tr').count()) === 6, 'resulting party lists six slots');
    assert(!/^Fusions:\s*$/m.test(await page.locator('.opt-results').innerText()), 'no empty Fusions: line in results');
    await shot(page, '15b-optimize-result', true);
    ok('Optimize full run: Prefer fusions default, fused slots, policy pill/meta, explanation, Pareto alternatives', `${fusedMatch[0]} / ${changes.length} changes`);

    // Labels use snapshot horizon + stale banner after changing Turns.
    const turnsInput = page.locator('.opt-config input[aria-label="Turns"]');
    assert((await turnsInput.inputValue()) === '5', 'optimizer snapshot horizon starts at 5');
    const statTextBefore = norm(await page.locator('.opt-results .sim-stats').innerText());
    await turnsInput.fill('9');
    await turnsInput.press('Tab');
    await page.waitForTimeout(450);
    const staleText = norm(await page.locator('.opt-stale').innerText());
    assert(/Settings changed since this run/i.test(staleText) && /5 turns/i.test(staleText), `stale banner shows snapshot horizon: ${staleText}`);
    assert(/Luckmantria Family Six-Stack/.test(staleText) && /Burning theme/.test(staleText) && /Prefer fusions/.test(staleText), 'stale banner names snapshot scenario, pool and fusion policy');
    assert(!/9 turns/i.test(staleText), 'stale banner does not use the changed horizon');
    const statTextAfter = norm(await page.locator('.opt-results .sim-stats').innerText());
    assert(statTextAfter === statTextBefore, 'result labels/values stay on snapshot horizon after Turns changes');
    assert(/Not cleared in 5|1 turn|clear/i.test(statTextAfter) && !/Not cleared in 9/i.test(statTextAfter), 'snapshot horizon labels do not change to 9');
    assert((await page.locator('.opt-actions-note').count()) === 1 && /snapshot settings/i.test(norm(await page.locator('.opt-actions-note').innerText())), 'stale note warns save/export use snapshot');
    await shot(page, '15c-optimize-stale', false);
    ok('stale-result banner after Turns change; snapshot horizon + fusion policy labels unchanged');

    // Inspect an alternative.
    const inspectIndex = await page.locator('.opt-alts tbody tr').evaluateAll((rows) => rows.findIndex((r) => /^Inspect$/.test((r.querySelector('button')?.textContent || '').trim())));
    assert(inspectIndex > 0, 'alternative Inspect button present');
    const altRow = page.locator('.opt-alts tbody tr').nth(inspectIndex);
    await altRow.getByRole('button', { name: /^Inspect$/ }).click();
    await page.waitForTimeout(300);
    assert((await altRow.getByRole('button', { name: /^Viewing$/ }).count()) === 1, 'inspect alternative switches selected candidate');

    // Save as new build copies to Saved builds and opens Numbers.
    await page.getByRole('button', { name: /Save as new build|Save separate build anyway/i }).click();
    await page.waitForURL(/\/numbers$/, { timeout: 10000 });
    await page.waitForSelector('.numbers-page .sim-stats');
    await page.waitForTimeout(400);
    const optBuildId = page.url().split('/build/')[1].split('/')[0];
    assert(optBuildId !== originalBuildId, 'optimized copy has a separate build id');
    const saveToast = norm(await page.locator('.toast').innerText());
    assert(/Saved/.test(saveToast) && /original untouched/i.test(saveToast) && /Prefer fusions/.test(saveToast), `Numbers toast/notice after save: ${saveToast}`);
    assert((await page.locator('.wb-name-input').count()) === 0, 'optimized copy opened in Numbers workspace');
    const optName = norm(await page.locator('.numbers-page .sim-head h1').innerText());
    assert(optName.includes('Optimized'), `optimized copy name: ${optName}`);
    const optNumbers = await page.locator('.numbers-page .sim-stats').innerText();
    assert(!/0% of modeled|MODELED EFFECTS\s*0%/i.test(optNumbers.replace(/\s+/g, ' ')), 'optimized build has modeled coverage');
    await shot(page, '15d-optimized-numbers', false);

    // Original untouched + Saved builds has original and optimized copy.
    await gotoHome(page);
    const savedTab = page.locator('.home-tab', { hasText: 'Saved builds' });
    assert(/Saved builds 2/.test(norm(await savedTab.innerText())), `Saved builds shows original + optimized copy: ${norm(await savedTab.innerText())}`);
    assert((await page.locator('.home-tab', { hasText: 'My builds' }).count()) === 0, 'legacy My builds label absent');
    const savedTitles = (await page.locator('.build-card-title').allInnerTexts()).map(norm);
    assert(savedTitles.some((t) => t === originalBuildName), `original build still listed: ${savedTitles.join(' | ')}`);
    assert(savedTitles.some((t) => t.includes('Optimized')), 'optimized copy listed in Saved builds');
    await openSavedBuildById(page, originalBuildId);
    assert((await page.locator('.wb-name-input').inputValue()) === originalBuildName, 'original build name untouched');
    const origChecks = norm(await page.locator('.wb-head-checks').innerText());
    assert(origChecks.includes('0 errors') && /0 warnings/.test(origChecks), `original checks untouched: ${origChecks}`);
    ok('Optimize Save as new build: separate copy on Numbers with toast, original untouched', optName);
    await context.close();
  }

  // ---------------------------------------------------------------- mobile (390)
  {
    const { context, page } = await newPage(
      { width: 390, height: 844 },
      { seedBuilds: [MAIN_BUILD, ALPHA_BUILD, BETA_BUILD] },
    );
    await gotoHome(page);
    await page.waitForTimeout(400);
    await shot(page, '04-home-mobile');
    await assertNoOverflow(page, 'mobile home');
    const mobileNav = (await page.locator('.mobile-nav-link').allInnerTexts()).map(norm);
    assert(mobileNav.length === 4 && ['Builds', 'Compare', 'Codex', 'Data'].every((x) => mobileNav.includes(x)), `mobile nav shows Builds, Compare, Codex, Data (${mobileNav.join(', ')})`);
    ok('mobile home (saved builds) loads without overflow');

    await gotoRoute(page, '/codex');
    await page.waitForSelector('.codex-page');
    await page.waitForTimeout(400);
    await shot(page, '05-codex-mobile');
    await assertNoOverflow(page, 'mobile codex');
    await gotoRoute(page, '/codex?tab=perks');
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
    ok('mobile codex + deep link centers the active tab without overflow');

    await openSavedBuildFromHome(page, MAIN_BUILD.name);
    await shot(page, '14-workbench-mobile', false);
    await assertNoOverflow(page, 'mobile workbench');
    assert((await page.locator('.build-nav-tab').count()) === 5, 'mobile workspace tabs available');
    ok('mobile workbench + tabs load without overflow');

    await page.locator('.build-nav-tab', { hasText: 'Numbers' }).click();
    await page.waitForSelector('.numbers-page .sim-stats');
    await page.waitForTimeout(400);
    await assertNoOverflow(page, 'mobile numbers');
    assert(/Training Dummy/i.test(norm(await page.locator('.numbers-page .scn-trigger-field').innerText())), 'mobile fresh context defaults to Training Dummy');
    await shot(page, '14b-numbers-mobile', false);
    ok('mobile Numbers loads without overflow; Training Dummy default');

    await page.locator('.build-nav-tab', { hasText: 'Playbook' }).click();
    await page.waitForSelector('.playbook-page .plan-page-sheet');
    await page.waitForTimeout(500);
    await assertNoOverflow(page, 'mobile playbook');
    assert((await page.locator('.pb-options .pb-option').count()) === 9, 'mobile sheet options present');
    await shot(page, '15-playbook-mobile', false);
    ok('mobile Playbook loads without overflow');

    await page.locator('.build-nav-tab', { hasText: 'Compare' }).click();
    await page.waitForSelector('.compare-page');
    await page.waitForFunction(() => document.querySelectorAll('.compare-chip').length === 3, null, { timeout: 15000 });
    await page.waitForTimeout(600);
    assert((await page.locator('.compare-chip').count()) === 3, 'mobile Compare auto-fills 3 saved builds');
    assert(await page.locator('.compare-tray').isVisible(), 'mobile Compare tray visible');
    await assertNoOverflow(page, 'mobile compare');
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
    assert((await page.locator('.compare-chip').count()) === 3, 'mobile Reset picks restores 3 saved chips');
    await assertNoOverflow(page, 'mobile compare after tray changes');
    ok('mobile Compare saved-only auto-fills 3, tray/table usable, no horizontal overflow');

    await page.locator('.build-nav-tab', { hasText: 'Optimize' }).click();
    await page.waitForSelector('.optimize-page');
    await page.waitForTimeout(350);
    await assertNoOverflow(page, 'mobile optimize');
    assert(await page.locator('.opt-dock').isVisible(), 'mobile Optimize dock visible');
    await shot(page, '15c-optimize-mobile', false);
    await assertOptimizeRunAccess(page, 'mobile 390x844');
    ok('mobile Optimize: Run in viewport + docked after scrolling, no overflow');
    await context.close();
  }

  // ---------------------------------------------------------------- mobile Shared Save / Compare / Submit flows
  {
    const { context, page } = await newPage(
      { width: 390, height: 844 },
      { sharedShard: SHARED_SHARD, permissions: ['clipboard-read', 'clipboard-write'], mockExternal: true },
    );
    await gotoHome(page);
    await page.waitForSelector('.shared-row');
    await page.waitForTimeout(300);
    await assertNoOverflow(page, 'mobile shared home');
    await shot(page, '16-home-shared-mobile', false);
    const blazeRow = page.locator('.shared-row', { hasText: 'Smoke Blaze Evoker' }).first();
    await blazeRow.locator('.lib-row-actions button', { hasText: 'Save a copy' }).click();
    await page.waitForSelector('.toast');
    await page.waitForTimeout(350);
    assert((await page.locator('.build-card').count()) === 1, 'mobile Save a copy creates one saved build');
    assert(/Saved builds 1/.test(norm(await page.locator('.home-tab.is-active').innerText())), 'mobile Home switches to Saved builds after Save a copy');
    const mobileSaved = await readStorageJson(page, STORE_KEY);
    assert(Array.isArray(mobileSaved) && mobileSaved.length === 1 && mobileSaved[0].originSharedId === 'shared:smoke-evoker-blaze', 'mobile save copy stores shared origin');
    await assertNoOverflow(page, 'mobile saved copy home');
    const savedCopyId = mobileSaved[0].id;

    await gotoRoute(page, '/compare');
    await page.waitForSelector('.compare-page');
    await page.waitForFunction(() => document.querySelectorAll('.compare-chip').length === 3, null, { timeout: 15000 });
    await page.waitForTimeout(600);
    assert((await page.locator('.compare-chip').count()) === 3, 'mobile shared-library Compare auto-fills 3 chips');
    await assertNoOverflow(page, 'mobile compare with shared library');
    await shot(page, '16b-compare-mobile-shared', false);

    await gotoRoute(page, `/submit?build=${savedCopyId}`);
    await page.waitForSelector('.submit-page');
    await page.waitForTimeout(350);
    await assertNoOverflow(page, 'mobile submit form');
    assert((await page.locator('#submit-source-saved').inputValue()) === savedCopyId, 'mobile Submit preselects saved copy');
    await fillSubmissionForm(page, { title: 'Mobile Smoke Submission', credit: 'Mobile Author' });
    await assertNoOverflow(page, 'mobile submit form ready');
    await shot(page, '16c-submit-mobile', false);
    const popupPromise = context.waitForEvent('page', { timeout: 2500 }).catch(() => null);
    await page.locator('.submit-submit-btn').click();
    await page.waitForSelector('.submit-confirm');
    await page.waitForTimeout(350);
    const popup = await popupPromise;
    if (popup) await popup.close().catch(() => {});
    const mobileConfirmText = norm(await page.locator('.submit-confirm').innerText());
    const mobileConfirmLower = mobileConfirmText.toLowerCase();
    const mobileHeadText = norm(await page.locator('.submit-head').innerText());
    assert(mobileConfirmLower.includes('finish the submission on github') && mobileHeadText.includes('Mobile Smoke Submission'), `mobile confirmation view shown: ${mobileHeadText.slice(0, 240)}`);
    assert((await page.locator('.submit-receipts .submit-receipt').count()) === 1, 'mobile confirmation lists saved receipt');
    await assertNoOverflow(page, 'mobile submit confirmation');
    await shot(page, '16d-submit-mobile-confirm', false);
    ok('mobile 390 Shared Save a copy -> Compare -> Submit flow: no horizontal overflow, receipt saved');
    await context.close();
  }

  // ---------------------------------------------------------------- tablet (820px)
  {
    const { context, page } = await newPage({ width: 820, height: 1000 }, { seedBuilds: [MAIN_BUILD] });
    await gotoHome(page);
    const navNamed = await page.evaluate(() => Array.from(document.querySelectorAll('.topnav-link')).every((a) => (a.textContent || '').trim().length > 0 && getComputedStyle(a).display !== 'none'));
    assert(navNamed, 'top nav links keep visible text labels at 820px');
    await assertNoOverflow(page, 'tablet home');
    await openSavedBuildFromHome(page, MAIN_BUILD.name);
    assert(await page.evaluate(() => getComputedStyle(document.querySelector('.wb-mobilebar')).display !== 'none'), 'workbench quick bar visible at 820px');
    await assertNoOverflow(page, 'tablet workbench');
    ok('tablet nav keeps labels and workbench quick bar is available');

    await page.locator('.build-nav-tab', { hasText: 'Optimize' }).click();
    await page.waitForSelector('.optimize-page');
    await page.waitForTimeout(350);
    await assertNoOverflow(page, 'tablet optimize');
    await assertOptimizeRunAccess(page, 'tablet 820x1000');
    await shot(page, '16-optimize-tablet', false);
    ok('tablet Optimize: Run in viewport + docked after scrolling, no overflow');
    await context.close();
  }

  // ---------------------------------------------------------------- PWA offline
  {
    const { context, page } = await newPage({ width: 1280, height: 900 }, { serviceWorkers: 'allow' });
    await gotoHome(page);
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
    assert((await page.locator('.home-empty').count()) === 1 && /No saved builds yet/.test(norm(await page.locator('.home-empty').innerText())), 'offline Home shows fresh empty Saved builds state');
    assert((await page.locator('.lib-row').count()) === 0 && (await page.locator('.shared-row').count()) === 0, 'offline Home has no community/library rows');
    assert((await page.locator('.home-tab', { hasText: 'Shared builds' }).count()) === 0, 'offline Home hides empty Shared builds tab');
    await shot(page, '17-pwa-offline-home', false);
    await gotoRoute(page, '/codex');
    await page.waitForSelector('.codex-page', { timeout: 15000 });
    assert((await page.locator('[role="tab"]').count()) === 10, 'offline codex tabs');
    await context.setOffline(false);
    ok('PWA service worker serves offline Home (fresh empty state, no community rows) + Codex');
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

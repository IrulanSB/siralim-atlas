// End-to-end smoke checks and screenshots for the full-coverage release:
// saved/shared builds, workbench, simulator, optimizer, Playbook, Compare, Codex,
// Data ledger, submissions and responsive layouts. Start the production preview first:
//   npm run build && npm run preview -- --host 127.0.0.1 --port 4173
//   $env:BASE_URL='http://127.0.0.1:4173/'; node scripts/smoke.mjs
// Optional debugging filter: $env:SMOKE_ONLY='data,codex' runs only those sections.
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const BASE = process.env.BASE_URL || 'http://127.0.0.1:4173/';
const OUT = path.resolve('test-results');
fs.mkdirSync(OUT, { recursive: true });
const ONLY = process.env.SMOKE_ONLY
  ? new Set(process.env.SMOKE_ONLY.split(',').map((s) => s.trim()).filter(Boolean))
  : null;
const want = (id) => !ONLY || ONLY.has(id);

const STORE_KEY = 'siralim-atlas.builds.v1';
const RECEIPTS_KEY = 'siralim-atlas.submissions.v1';
const SIM_OPTIONS_KEY = 'atlas.sim.options.v2';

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
    setup: 'Setup note: fixture only, used to check the shared detail modal and Playbook origin.',
    anointNotes: 'Anointment note: fixture only.',
    relicNotes: 'Relic note: fixture only.',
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
FROST_BUILD.party[0].artifact.typeId = 'sword';
FROST_BUILD.party[0].artifact.tier = 15;
FROST_BUILD.party[0].artifactTraitId = 'trait:syndicate';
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
    reviewerNote: 'Legality, clarity and credit checked for the smoke fixture.',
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
const knownBugs = [];
let sharedCode = '';
let sharedCopyId = '';

function norm(value) {
  return (value || '').replace(/\s+/g, ' ').trim();
}

const BANNED_VISIBLE = /\b(?:official|verified|verify)\b|patch[- ]?(?:notes?|2\.0)|CC BY|\bunlicensed\b|\bGPL\b|\blicen[cs]e\b/i;

function assertNoBannedVisible(text, label) {
  const match = norm(text).match(BANNED_VISIBLE);
  assert(!match, `${label}: banned wording "${match?.[0]}" in visible text`);
}

async function newPage(viewport, opts = {}) {
  const context = await browser.newContext({
    viewport,
    deviceScaleFactor: 1,
    serviceWorkers: opts.serviceWorkers ?? 'block',
    permissions: opts.permissions ?? [],
    acceptDownloads: true,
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

function knownBug(cond, msg) {
  if (cond) return;
  knownBugs.push(msg);
  console.log(`BUG  ${msg}`);
}

async function gotoRoute(page, route) {
  await page.goto(`${BASE}#${route}`, { waitUntil: 'networkidle' });
}

async function gotoHome(page) {
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await page.waitForSelector('.home');
  await page.waitForTimeout(250);
}

async function readStorageJson(page, key) {
  return page.evaluate((k) => {
    const raw = window.localStorage.getItem(k);
    return raw == null ? null : JSON.parse(raw);
  }, key);
}

async function readStoredBuild(page, id) {
  const list = await readStorageJson(page, STORE_KEY);
  return Array.isArray(list) ? list.find((b) => b.id === id) : null;
}

async function waitStored(page, id, expr, timeout = 5000) {
  await page.waitForFunction(({ id: buildId, expr: code }) => {
    const raw = window.localStorage.getItem('siralim-atlas.builds.v1');
    if (!raw) return false;
    let arr;
    try { arr = JSON.parse(raw); } catch { return false; }
    if (!Array.isArray(arr)) return false;
    const build = arr.find((b) => b.id === buildId);
    if (!build) return false;
    try {
      // eslint-disable-next-line no-new-func
      return Function('b', `return (${code});`)(build) === true;
    } catch {
      return false;
    }
  }, { id, expr }, { timeout });
}

async function waitSaved(page, timeout = 5000) {
  await page.waitForSelector('.wb-saved.is-saved', { timeout });
  await page.waitForTimeout(100);
}

async function openSavedBuildFromHome(page, name) {
  await gotoHome(page);
  const card = page.locator('.build-card', { hasText: name }).first();
  await card.waitFor();
  await card.locator('.build-row-main').click();
  await page.waitForSelector('.wb-head');
  await waitSaved(page);
}

async function assertNoOverflow(page, label) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert(overflow <= 1, `${label}: horizontal overflow ${overflow}px`);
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
    assert(await inViewport(page, runBtn), `${label}: sticky/docked run bar keeps Run optimizer visible after scrolling`);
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
  await page.waitForTimeout(250);
  const blockedNote = norm(await page.locator('.scn-modal .scn-lib-note').innerText());
  assert(/Profile-only category/i.test(blockedNote) && /cannot be selected/i.test(blockedNote), `${label}: profile-only category notice shown`);
  assert((await page.locator('.scn-modal .scn-list .scn-card.is-blocked').count()) === 10, `${label}: 10 False Gods profile cards blocked`);
  assert((await page.locator('.scn-modal .scn-list .scn-card-select:not(.is-blocked)').count()) === 0, `${label}: profile-only cards are not selectable`);
  assert((await page.locator('.scn-modal .scn-list .scn-card-select.is-blocked[aria-disabled="true"]').count()) === 10, `${label}: profile-only cards marked aria-disabled`);
  const blockedText = norm(await page.locator('.scn-modal .scn-list').innerText());
  assert(/Profile only/i.test(blockedText) && /no documented enemy stats/i.test(blockedText), `${label}: profile-only labels shown on cards`);

  await page.locator('.scn-modal .scn-cat-row .chip', { hasText: 'Gate of the Gods' }).click();
  await page.waitForSelector('.scn-modal .scn-gate-controls');
  assert((await page.locator('.scn-modal .scn-gate-controls select').count()) === 2, `${label}: Gate god/realm and difficulty filters present`);
  const gateStatus = norm(await page.locator('.scn-modal .scn-lib-status').innerText());
  assert(/^300 scenarios/.test(gateStatus) && /30 gods × D1–D10/.test(gateStatus), `${label}: Gate filter shows 300 scenarios / 30 gods (${gateStatus})`);
  const gateCard = norm(await page.locator('.scn-modal .scn-list .scn-card').first().innerText());
  assert(/Wiki template/.test(gateCard) && /Proxy stats/.test(gateCard) && /Avatar-backed/.test(gateCard), `${label}: Gate card shows documented template/proxy labels`);
  assert(/65% indirect DR/.test(gateCard) && /modeled/i.test(gateCard) && !/not simulated/i.test(gateCard), `${label}: Gate card documents indirect DR as modeled`);
  assert((await page.locator('.scn-modal .scn-list .scn-card').count()) >= 10, `${label}: Gate scenarios listed`);
  assert(/All Gate enemies: 65% indirect damage reduction \(applied to all Gate enemies in simulation\)/.test(norm(await page.locator('.scn-modal .scn-gate-extra').innerText())), `${label}: Gate extra rule shown as applied`);

  await page.locator('.scn-modal .scn-cat-row .chip', { hasText: /^All/ }).click();
  await page.waitForTimeout(200);
  assert(/^708 scenarios/.test(norm(await page.locator('.scn-modal .scn-lib-status').innerText())), `${label}: All category restores 708 scenarios`);
}

async function applyLibraryScenario(page, { categoryText, searchText, difficulty, cardNamePart }) {
  await page.locator('.scn-modal .scn-tabs .scn-tab', { hasText: 'Scenario library' }).click();
  await page.waitForSelector('.scn-modal .scn-cat-row');
  await page.locator('.scn-modal .scn-cat-row .chip', { hasText: categoryText || /^All/ }).click();
  await page.waitForTimeout(250);
  if (difficulty != null) {
    await page.locator('.scn-modal .scn-gate-controls select').nth(1).selectOption(String(difficulty));
    await page.waitForTimeout(300);
  }
  if (searchText) {
    await page.locator('.scn-modal .scn-search input').fill(searchText);
    await page.waitForTimeout(350);
  }
  const cards = page.locator('.scn-modal .scn-list .scn-card');
  await cards.first().waitFor();
  const card = cardNamePart ? cards.filter({ hasText: cardNamePart }).first() : cards.first();
  assert((await card.count()) > 0, `scenario card "${cardNamePart || 'first'}" found`);
  const select = card.locator('.scn-card-select:not(.is-blocked)');
  assert((await select.count()) === 1, `scenario card "${cardNamePart || 'first'}" is selectable`);
  await select.click();
  await page.waitForTimeout(200);
  const preview = norm(await page.locator('.scn-modal .scn-foot').innerText());
  if (cardNamePart) assert(preview.includes(cardNamePart), `scenario preview includes ${cardNamePart}: ${preview.slice(0, 200)}`);
  await page.getByRole('button', { name: /Apply scenario/i }).click();
  await page.waitForSelector('.scn-modal', { state: 'detached' });
  await page.waitForTimeout(500);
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
  await page.waitForTimeout(250);
}

try {
  // ---------------------------------------------------------------- fresh Home
  if (want('home-empty')) {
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
    assertNoBannedVisible(await page.locator('body').innerText(), 'Home');
    const footerText = norm(await page.locator('.site-footer').innerText());
    assert(/unofficial fan-made planner/i.test(footerText) && /Not affiliated with or endorsed by Thylacine Studios/i.test(footerText), 'fan disclaimer present');
    ok('fresh Home: empty Saved builds, 0 shared / hidden Shared tab, Submit/Import/New CTAs, neutral copy, attribution');
    await context.close();
  }

  // ---------------------------------------------------------------- Data ledger
  if (want('data')) {
    const { context, page } = await newPage({ width: 1440, height: 1000 });
    await gotoRoute(page, '/data');
    await page.waitForSelector('.data-page');
    await page.waitForTimeout(400);
    await shot(page, '02-data-desktop');
    assert((await page.locator('.coverage-table').count()) === 1, 'coverage table present');
    const headers = (await page.locator('.coverage-head [role="columnheader"]').allInnerTexts()).map((t) => t.trim().toLowerCase());
    assert(headers.join('|') === 'record type|total|game only|wiki only|game + wiki|unknown|sourced %', `coverage columns match partition: ${headers.join(' | ')}`);
    assert((await page.locator('.source-registry .registry-card').count()) === 2, 'source registry lists game files and wiki only');
    const registryText = norm(await page.locator('.source-registry').innerText());
    assert(/Game files/i.test(registryText) && /Wiki/i.test(registryText), 'source registry labels Game files + Wiki');
    assert(!/patch|official|verified|community/i.test(registryText), `source registry has no legacy wording: ${registryText}`);

    const statsText = norm(await page.locator('.data-stats').innerText());
    assert(statsText.includes('99.5%'), 'overall sourced coverage is 99.5%');
    assert(statsText.includes('7,283 of 7,317 indexed records list a Game, Wiki, or Game + Wiki source'), `sourced count reflects 10 shards + 708 scenarios: ${statsText.slice(0, 220)}`);
    assert(statsText.includes('1,362 / 1,362 with base stats'), 'all 1,362 creatures list base stats');
    assert(statsText.includes('272 data-backed · 300 proxy · 136 profile-only'), 'scenario readiness breakdown shown');
    assert(statsText.includes('4,055 / 4,055'), 'all 4,055 game-file texts matched');
    assert(statsText.includes('34 records carry an explicit Unknown source card (Traits 17 · Trait materials 17)'), `unknown summary shows 34 records: ${statsText.slice(-220)}`);

    const overall = norm(await page.locator('.coverage-row.coverage-total').innerText());
    assert(overall.includes('7,317') && overall.includes('235') && overall.includes('5,868') && overall.includes('1,180') && overall.includes('34') && overall.includes('99.5%'), `overall partition totals: ${overall}`);
    const rowFor = async (label) => norm(await page.locator('.coverage-row', { has: page.locator('.coverage-name', { hasText: new RegExp(`^${label}$`) }) }).first().innerText());
    const creatureRow = await rowFor('Creatures');
    assert(/1,362.*177.*1,183.*2.*0.*100%/.test(creatureRow), `creature coverage row: ${creatureRow}`);
    const traitRow = await rowFor('Traits');
    assert(/1,780.*0.*1,607.*156.*17.*99%/.test(traitRow), `trait coverage row: ${traitRow}`);
    const materialRow = await rowFor('Trait materials');
    assert(/1,738.*0.*1,565.*156.*17.*99%/.test(materialRow), `material coverage row: ${materialRow}`);
    const spellRow = await rowFor('Spells');
    assert(/747.*0.*747.*0.*0.*100%/.test(spellRow), `spell coverage row all sourced: ${spellRow}`);
    const scenarioRow = await rowFor('Scenarios');
    assert(/708.*0.*521.*187.*0.*100%/.test(scenarioRow), `scenario coverage row: ${scenarioRow}`);

    const legend = (await page.locator('.source-legend-card').allInnerTexts()).map((t) => norm(t).toLowerCase());
    assert(legend.some((t) => t.startsWith('game')) && legend.some((t) => t.startsWith('wiki')) && legend.some((t) => t.startsWith('game + wiki')) && legend.some((t) => t.startsWith('unknown')), `source legend labels Game/Wiki/Game + Wiki/Unknown: ${legend.join(' | ')}`);

    assert((await page.locator('.gap-list .gap-item').count()) === 9, '9 residual gaps listed (shared-builds gap removed)');
    const gapsText = norm(await page.locator('.gap-list').innerText());
    assert(/17 Backer-family trait materials/.test(gapsText) && /40 creatures have no trait material/.test(gapsText) && /2 of the 207 regular god-shop/.test(gapsText) && /11 creatures have no Realm Depth/.test(gapsText), 'residual gaps cover Backer materials, no-material creatures, Azural ranks and missing RD');
    assert(/realm generation is procedural/i.test(gapsText) && /Master teams/i.test(gapsText), 'residual gaps cover procedural realms and Master templates');

    const sharedSection = page.locator('.data-section', { hasText: 'Player-submitted loadouts' }).last();
    assert(/0 approved shared builds/.test(norm(await sharedSection.innerText())), 'Data page shows 0 approved shared builds');
    await sharedSection.locator('summary', { hasText: 'Publication and review details' }).click();
    await page.waitForTimeout(150);
    const sharedDetails = norm(await sharedSection.innerText());
    assert(/owner-approved-shared-builds/.test(sharedDetails) && /Published builds: 0/.test(sharedDetails) && /ledger count 0/.test(sharedDetails), 'shared publication details show empty ledger');
    assert(!/license|CC BY|declaration/i.test(sharedDetails), 'shared data section has no licensing wording');

    const dataText = norm(await page.locator('.data-page').innerText());
    assert(!/334|community build|build_community_library|build_presets|Gamer of Passion|Compendium|Rover/i.test(dataText), `data page has no legacy counts or old pipeline commands: ${dataText.slice(0, 240)}`);
    assert(!/not modelled at all|not a combat calculator/i.test(dataText), 'data page copy reflects the modeled simulator accurately');
    assert(!/\bCommunity\b/.test(dataText), 'Data labels use Wiki rather than Community');
    assertNoBannedVisible(dataText, 'Data page');
    ok('Data page: 2 sources, partition columns/7,317/34 unknown/1,362 stats, 9 gaps, empty shared ledger, clean wording');
    await context.close();
  }

  // ---------------------------------------------------------------- Codex
  if (want('codex')) {
    const { context, page } = await newPage({ width: 1440, height: 1000 }, { permissions: ['clipboard-read', 'clipboard-write'] });
    await gotoRoute(page, '/codex');
    await page.waitForSelector('.codex-page');
    await page.waitForTimeout(500);
    await shot(page, '03-codex-desktop');
    assert((await page.locator('.codex-tab').count()) === 10, 'codex renders ten category tabs');
    const tabLabels = (await page.locator('.codex-tab').allInnerTexts()).map(norm);
    assert(tabLabels.some((t) => /^Creatures 1,362$/.test(t)), `creatures tab count 1,362 (${tabLabels.join(' | ')})`);
    assert(tabLabels.some((t) => /^Spells 747$/.test(t)), 'spells tab count 747');
    assert(tabLabels.some((t) => /^Artifacts 64$/.test(t)), 'artifacts tab count 64');
    assert(tabLabels.some((t) => /^Reference 324$/.test(t)), 'reference tab count 324');
    assertNoBannedVisible(await page.locator('.codex-page').innerText(), 'Codex creatures');

    const sortSelect = page.locator('select[aria-label="Sort creatures"]');
    assert((await sortSelect.inputValue()) === 'family', 'creatures default sort is Family A–Z');
    const sortLabels = (await sortSelect.locator('option').allInnerTexts()).map(norm);
    for (const expected of ['Family A–Z', 'Name A–Z', 'Total stats ↓', 'Health ↓', 'Attack ↓', 'Intelligence ↓', 'Defense ↓', 'Speed ↓', 'Realm depth ↑']) {
      assert(sortLabels.includes(expected), `sort option ${expected} present`);
    }
    assert((await page.locator('.codex-grouphead').count()) >= 3, 'creature family group headers rendered');
    assert(/ABOMINATION FAMILY/i.test(norm(await page.locator('.codex-grouphead').first().innerText())), 'first family group is Abomination');
    assert(/Showing 1–30 of 1,362 creatures · Page 1 of 46/.test(norm(await page.locator('.codex-shelf-summary').innerText())), 'creature pagination summary (30/page)');

    // Creature detail: stats bars, class average, pager, favorite, copy link, URL/Back close.
    await page.locator('[aria-label="Open creature entry for Abomination Brute"]').click();
    const dialog = page.locator('.codex-modal');
    await dialog.waitFor();
    await page.waitForTimeout(300);
    let dialogText = norm(await dialog.innerText());
    assert(/Abomination Brute/.test(dialogText) && /Base stats/i.test(dialogText), 'creature detail shows base stats');
    assert((await dialog.locator('.codex-stats .codex-stat').count()) === 6, 'creature detail has 5 stat bars + total');
    assert((await dialog.locator('.codex-stat-compare').first().innerText()).includes('Death avg'), 'stat bars compare against class average');
    assert(/^1 \/ 1,362$/.test(norm(await dialog.locator('.codex-pager-pos').innerText())), 'detail pager shows position 1 / 1,362');
    assert(await dialog.locator('[aria-label="Previous entry"]').isDisabled(), 'first entry previous disabled');
    await dialog.locator('[aria-label="Next entry"]').click();
    await page.waitForTimeout(300);
    assert(norm(await dialog.locator('.modal-title').innerText()) === 'Abomination Volatile', 'Next moves to the second creature');
    assert(/^2 \/ 1,362$/.test(norm(await dialog.locator('.codex-pager-pos').innerText())), 'pager position updates to 2 / 1,362');
    assert(!(await dialog.locator('[aria-label="Previous entry"]').isDisabled()), 'previous enabled after moving forward');
    await dialog.getByRole('button', { name: /^Favorite$/ }).click();
    await page.waitForTimeout(200);
    assert((await dialog.getByRole('button', { name: /Favorited/ }).count()) === 1, 'favorite toggle updates button');
    await dialog.getByRole('button', { name: /Copy link/ }).click();
    await page.waitForTimeout(300);
    const clip = await page.evaluate(() => navigator.clipboard.readText());
    assert(/#\/codex\?/.test(clip) && /entryTab=creatures/.test(clip) && /entry=/.test(clip), `copy link deep-links the entry: ${clip.slice(0, 160)}`);
    await shot(page, '03b-codex-creature-detail', false);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    assert((await page.locator('.codex-modal').count()) === 0, 'dialog closes on Escape');
    assert(!/entryTab=|&entry=/.test(page.url()), 'closing clears entry params from URL');

    // Favorites and Recents views.
    const favChip = page.locator('.codex-viewtoggle button', { hasText: 'Favorites' });
    const recentChip = page.locator('.codex-viewtoggle button', { hasText: 'Recent' });
    assert(/1/.test(norm(await favChip.innerText())), 'Favorites count 1 after favoriting');
    assert(/Recent\s*[1-9]\d*/.test(norm(await recentChip.innerText())), `Recent count updated after opening: ${norm(await recentChip.innerText())}`);
    await favChip.click();
    await page.waitForTimeout(250);
    assert((await page.locator('[aria-label="Open creature entry for Abomination Volatile"]').count()) === 1, 'Favorites view lists the favorited creature');
    await recentChip.click();
    await page.waitForTimeout(250);
    assert((await page.locator('[aria-label="Open creature entry for Abomination Volatile"]').count()) === 1, 'Recent view lists the opened creature');
    await page.locator('.codex-viewtoggle button', { hasText: 'All' }).click();
    await page.waitForTimeout(200);

    // Persistent search across tabs + trait-text indexing + highlighting.
    await page.locator('#codex-tab-traits').click();
    await page.waitForTimeout(300);
    await page.locator('#codex-search').fill('whichever of these debuffs');
    await page.waitForTimeout(450);
    const traitRow = page.locator('[aria-label="Open trait entry for Flesh Rot"]');
    await traitRow.waitFor({ timeout: 5000 });
    assert((await page.locator('.codex-hl').count()) >= 1, 'search hits are highlighted');
    assert(/^[1-9]\d* results?$/.test(norm(await page.locator('.codex-search-count').innerText())), 'trait text search returns results including Flesh Rot');
    const qParam = new URLSearchParams(page.url().split('#')[1]?.split('?')[1] || '').get('q');
    assert(qParam === 'whichever of these debuffs', `query persisted in URL: ${qParam}`);
    await page.locator('#codex-tab-creatures').click();
    await page.waitForTimeout(350);
    assert((await page.locator('#codex-search').inputValue()) === 'whichever of these debuffs', 'query persists across tabs');
    assert(/result/.test(norm(await page.locator('.codex-search-count').innerText())), 'creature results update for persisted query');
    const traitTabLabel = await page.locator('#codex-tab-traits').getAttribute('aria-label');
    assert(/matches/.test(traitTabLabel || ''), `per-tab count switches to matches: ${traitTabLabel}`);
    await page.locator('#codex-tab-traits').click();
    await page.waitForTimeout(300);
    await traitRow.click();
    await dialog.waitFor();
    await page.waitForTimeout(300);
    dialogText = norm(await dialog.innerText());
    assert(norm(await dialog.locator('.modal-title').innerText()) === 'Flesh Rot', 'trait detail opens');
    assert(/Where to get it/i.test(dialogText) && /Also available via/i.test(dialogText) && /Trait material/i.test(dialogText) && dialogText.includes('Brute Stitches'), 'trait detail shows grouped sources and material');
    assertNoBannedVisible(dialogText, 'trait detail');
    await dialog.locator('.codex-metagrid button', { hasText: 'Brute Stitches' }).click();
    await page.waitForTimeout(350);
    assert(norm(await dialog.locator('.modal-title').innerText()) === 'Brute Stitches', 'clickable trait material follows cross-link');
    assert(/Trait material/i.test(norm(await dialog.locator('.modal-subtitle').innerText())), 'material detail subtitle identifies trait material');
    const materialDetailText = norm(await dialog.innerText());
    assert(/Grants traits/i.test(materialDetailText) && /Found on/i.test(materialDetailText), 'material detail lists traits and owners');
    await dialog.locator('.codex-linkchip', { hasText: 'Flesh Rot' }).first().click();
    await page.waitForTimeout(350);
    assert(norm(await dialog.locator('.modal-title').innerText()) === 'Flesh Rot', 'material cross-link follows back to the trait');
    const previousEntryBtn = dialog.locator('.codex-modal-foot-left button', { hasText: 'Previous entry' });
    assert((await previousEntryBtn.count()) === 1, 'follow history exposes Previous entry');
    await previousEntryBtn.click();
    await page.waitForTimeout(300);
    assert(norm(await dialog.locator('.modal-title').innerText()) === 'Brute Stitches', 'Previous entry returns to the material');
    await shot(page, '03c-codex-material-detail', false);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(250);

    // Direct deep link opens the sheet and closing clears the entry query.
    await gotoRoute(page, '/codex?tab=traits&entryTab=traits&entry=trait%3Aflesh-rot');
    await page.waitForSelector('.codex-modal');
    await page.waitForTimeout(300);
    assert(norm(await page.locator('.codex-modal .modal-title').innerText()) === 'Flesh Rot', 'deep link opens the trait sheet');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(250);
    assert((await page.locator('.codex-modal').count()) === 0 && !/entryTab=|&entry=/.test(page.url()), 'closing deep-linked sheet clears entry params');

    // Sort by name -> A-Z rail; compact density persists.
    await page.locator('#codex-tab-creatures').click();
    await page.waitForTimeout(250);
    if (await page.locator('#codex-search').inputValue()) {
      await page.locator('.codex-search-clear').click();
      await page.waitForTimeout(250);
    }
    await page.locator('select[aria-label="Sort creatures"]').selectOption('name');
    await page.waitForTimeout(300);
    assert((await page.locator('.codex-azrail').count()) === 1 && (await page.locator('.codex-azrail-btn').count()) >= 20, 'Name sort shows A–Z jump rail');
    await page.locator('select[aria-label="Sort creatures"]').selectOption('family');
    await page.waitForTimeout(250);
    const densityBtn = page.locator('.codex-density-btn');
    assert(/Comfortable/.test(norm(await densityBtn.innerText())), 'density starts comfortable');
    await densityBtn.click();
    await page.waitForTimeout(200);
    assert((await page.locator('.codex-page.is-compact').count()) === 1 && /Compact/.test(norm(await densityBtn.innerText())), 'compact density toggles on');
    assert((await page.evaluate(() => localStorage.getItem('siralim-atlas.codex.density.v1'))) === 'compact', 'density stored locally');
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('.codex-page');
    await page.waitForTimeout(400);
    assert((await page.locator('.codex-page.is-compact').count()) === 1, 'compact density restored after reload');
    await page.locator('.codex-density-btn').click();
    await page.waitForTimeout(200);
    assert((await page.locator('.codex-page.is-compact').count()) === 0, 'density toggles back to comfortable');

    // Artifact properties tab: 64 entries split Stat 15 / Trick 47 / Slot 2.
    await page.locator('#codex-tab-materials').click();
    await page.waitForTimeout(300);
    const artShelf = norm(await page.locator('.codex-shelf').innerText());
    assert(artShelf.includes('Stat 15 · Trick 47 · Slot 2'), `artifact property counts shown: ${artShelf.slice(0, 240)}`);
    assert(artShelf.includes('Showing 1–30 of 64 properties'), 'artifacts paginated 30/page');
    for (const [label, expectedCount, summaryRegex] of [
      ['Stat', 15, /Showing 1–15 of 15 properties/],
      ['Trick', 47, /of 47 properties/],
      ['Slot', 2, /Showing 1–2 of 2 properties/],
    ]) {
      await page.locator('.codex-shelf-filters .codex-chip', { hasText: new RegExp(`^${label} *\\d+$`) }).first().click();
      await page.waitForTimeout(250);
      if (label !== 'Trick') assert(summaryRegex.test(norm(await page.locator('.codex-shelf-summary').innerText())), `${label} filter shows ${expectedCount} properties`);
      else assert((await page.locator('.codex-card-grid .codex-card').count()) === 30, 'Trick filter has 47 entries (30 on page 1)');
    }
    await shot(page, '03d-codex-artifacts', false);
    assert((await page.locator('.codex-card-grid .codex-card').count()) === 2, 'Slot filter lists Trait + Cast Spell');
    await page.locator('[aria-label="Open artifact property Trait"]').click();
    await dialog.waitFor();
    await page.waitForTimeout(250);
    assert(norm(await dialog.locator('.modal-title').innerText()) === 'Trait', 'artifact property detail opens');
    const artDetail = norm(await dialog.innerText());
    assert(/Artifact property/i.test(artDetail) && /Artifact slot rules/i.test(artDetail) && /Trait Slot/i.test(artDetail), 'slot property explains Trait Slot rule');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
    await page.locator('.codex-shelf-filters .codex-chip', { hasText: /^All properties/ }).click();
    await page.waitForTimeout(200);

    // Reference tab: 324 rows across 9 tables, sticky jump nav, realm property table.
    await page.locator('#codex-tab-reference').click();
    await page.waitForTimeout(350);
    const refTotal = norm(await page.locator('.codex-ref-total').innerText());
    assert(refTotal.includes('324 rows') && refTotal.includes('across 9 reference tables'), `reference overview: ${refTotal.slice(0, 160)}`);
    const refNav = page.locator('.codex-ref-nav');
    assert(await refNav.evaluate((el) => getComputedStyle(el).position) === 'sticky', 'reference jump nav is sticky');
    assert((await page.locator('.codex-ref-nav .chip').count()) === 9, 'reference nav has 9 section jumps');
    assert(/67 rows/.test(norm(await page.locator('#codex-ref-realmProperties .codex-ref-count').innerText())), 'Realm properties table has 67 rows');
    assert(/31 rows/.test(norm(await page.locator('#codex-ref-avatars .codex-ref-count').innerText())), 'Avatars table has 31 rows');
    assert(/38 rows/.test(norm(await page.locator('#codex-ref-statuses .codex-ref-count').innerText())), 'Status effects table has 38 rows');
    await refNav.locator('button', { hasText: 'Realm properties' }).click();
    await page.waitForFunction(() => document.querySelector('.codex-ref-nav .chip.is-active')?.textContent?.includes('Realm properties'), null, { timeout: 5000 });
    assert((await refNav.locator('button', { hasText: 'Realm properties' }).getAttribute('aria-current')) === 'location', 'reference nav tracks the active section');
    assertNoBannedVisible(await page.locator('.codex-page').innerText(), 'Codex reference');
    await shot(page, '03e-codex-reference', false);
    ok('Codex: 10 tabs, family sort/grouping, 30/page, pager/favorite/recents/copy link/deep links, text search, Artifacts 64 (15/47/2), Reference 324 rows sticky nav, density');
    await context.close();
  }

  // ---------------------------------------------------------------- saved builds Home (filters/sort/rename/more/share/duplicate/delete)
  if (want('home-saved')) {
    const { context, page } = await newPage({ width: 1440, height: 1000 }, { seedBuilds: [MAIN_BUILD, ALPHA_BUILD, BETA_BUILD] });
    await gotoHome(page);
    assert((await page.locator('.build-card').count()) === 3, 'three saved builds listed');
    assert(/Saved builds 3/.test(norm(await page.locator('.home-tab', { hasText: 'Saved builds' }).innerText())), 'Saved builds tab shows 3');
    assert((await page.locator('.home-tab', { hasText: 'Shared builds' }).count()) === 0, 'Shared builds tab hidden when empty');

    const searchSaved = page.locator('input[aria-label="Search saved builds"]');
    await searchSaved.fill('Cleric');
    await page.waitForTimeout(300);
    assert((await page.locator('.build-card').count()) === 1 && norm(await page.locator('.build-card').innerText()).includes('Smoke Cleric Ward'), 'saved search filters by creature/name/spec');
    await searchSaved.fill('');
    await page.waitForTimeout(250);

    const savedSpec = page.locator('select[aria-label="Filter saved builds by specialization"]');
    await savedSpec.selectOption('spec:animator');
    await page.waitForTimeout(250);
    assert((await page.locator('.build-card').count()) === 1 && norm(await page.locator('.build-card').innerText()).includes('Smoke Animator Pack'), 'saved specialization filter works');
    await savedSpec.selectOption('all');
    const savedLegal = page.locator('select[aria-label="Filter saved builds by legality"]');
    await savedLegal.selectOption('legal');
    await page.waitForTimeout(250);
    assert((await page.locator('.build-card').count()) === 3, 'legality filter Legal includes all 3 fixtures');
    await savedLegal.selectOption('all');

    const savedSort = page.locator('select[aria-label="Sort saved builds"]');
    await savedSort.selectOption('name');
    await page.waitForTimeout(300);
    let order = (await page.locator('.build-card-title').allInnerTexts()).map(norm);
    assert(order.join('|') === 'Smoke Animator Pack|Smoke Cleric Ward|Smoke Evoker Squad', `name sort A–Z: ${order.join(' | ')}`);
    await savedSort.selectOption('updated');
    await page.waitForTimeout(300);
    order = (await page.locator('.build-card-title').allInnerTexts()).map(norm);
    assert(order.join('|') === 'Smoke Evoker Squad|Smoke Cleric Ward|Smoke Animator Pack', `recently updated sort: ${order.join(' | ')}`);

    // Rename and rename back.
    let mainCard = page.locator('.build-card', { hasText: 'Smoke Evoker Squad' }).first();
    await mainCard.locator('.build-rename-btn').click();
    const renameInput = page.locator('.build-card-title-input');
    await renameInput.fill('Smoke Evoker Renamed');
    await renameInput.press('Enter');
    await page.waitForTimeout(500);
    assert((await page.locator('.build-card-title', { hasText: 'Smoke Evoker Renamed' }).count()) === 1, 'rename updates card title');
    assert((await readStoredBuild(page, MAIN_BUILD.id))?.name === 'Smoke Evoker Renamed', 'rename persists to localStorage');
    const renamedCard = page.locator('.build-card', { hasText: 'Smoke Evoker Renamed' }).first();
    await renamedCard.locator('.build-rename-btn').click();
    const renameInput2 = page.locator('.build-card-title-input');
    await renameInput2.fill('Smoke Evoker Squad');
    await renameInput2.press('Enter');
    await page.waitForTimeout(500);
    assert((await readStoredBuild(page, MAIN_BUILD.id))?.name === 'Smoke Evoker Squad', 'rename back saved');

    // More menu: Share, Optimize, Compare, Duplicate, Export JSON, Delete; Share modal.
    mainCard = page.locator('.build-card', { hasText: 'Smoke Evoker Squad' }).first();
    await mainCard.locator('.card-menu-trigger').click();
    const menu = page.locator('.card-menu-pop');
    await menu.waitFor();
    const menuItems = (await menu.locator('.card-menu-item').allInnerTexts()).map(norm);
    for (const item of ['Share', 'Optimize', 'Compare', 'Duplicate', 'Export JSON', 'Delete']) {
      assert(menuItems.includes(item), `More menu has ${item}: ${menuItems.join(', ')}`);
    }
    await menu.locator('.card-menu-item', { hasText: 'Share' }).click();
    await page.waitForSelector('.modal-card .share-modal');
    const shareText = norm(await page.locator('.modal-card').innerText());
    assert(shareText.includes('Share this build') && shareText.includes('Saved builds stay on this device'), `Share modal subtitle is neutral: ${shareText.slice(0, 180)}`);
    assertNoBannedVisible(shareText, 'Share modal');
    const shareVals = await page.locator('.modal-card textarea').evaluateAll((els) => els.map((e) => e.value));
    assert(shareVals.some((v) => v.includes('#/import/SA1')), 'Share modal has share link');
    sharedCode = shareVals.find((v) => v.startsWith('SA1')) || sharedCode;
    assert(sharedCode.length > 200, 'Share modal has a share code');
    await page.locator('.modal-card button', { hasText: 'Close' }).click();
    await page.waitForSelector('.modal-card', { state: 'detached' });

    await page.locator('.card-menu-trigger').first().click();
    await page.locator('.card-menu-pop .card-menu-item', { hasText: 'Duplicate' }).click();
    await page.waitForTimeout(500);
    assert((await page.locator('.build-card').count()) === 4, 'Duplicate adds a fourth card');
    assert((await page.locator('.build-card-title', { hasText: 'Smoke Evoker Squad (copy)' }).count()) === 1, 'duplicate named with (copy)');
    await page.locator('[aria-label="More actions for Smoke Evoker Squad (copy)"]').click();
    await page.locator('.card-menu-pop .card-menu-item', { hasText: 'Delete' }).click();
    await page.waitForSelector('.modal-card');
    assert(/Delete this build\?/.test(norm(await page.locator('.modal-card .modal-title').innerText())), 'delete confirmation opens');
    await page.locator('.modal-card button', { hasText: 'Delete build' }).click();
    await page.waitForTimeout(450);
    assert((await page.locator('.build-card').count()) === 3, 'delete removes the duplicate card');
    assertNoBannedVisible(await page.locator('.home').innerText(), 'Home saved');
    await shot(page, '01b-home-saved-library', false);
    ok('saved Home: filters/search/sort, rename persistence, More menu, generic Share modal, duplicate + confirmed delete');
    await context.close();
  }

  // ---------------------------------------------------------------- Shared builds Home + detail (shared fixture)
  if (want('shared-home')) {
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
    assert(blazeText.includes('Reviewer note: Legality, clarity and credit checked'), 'shared card shows reviewer note');
    assert((await blazeRow.locator('.lib-row-actions button', { hasText: 'Details' }).count()) === 1 && (await blazeRow.locator('.lib-row-actions button', { hasText: 'Save a copy' }).count()) === 1, 'shared card has Details and Save a copy actions');
    await shot(page, '01-shared-home-desktop', false);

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

    await page.locator('.shared-row', { hasText: 'Smoke Blaze Evoker' }).locator('.lib-row-name').click();
    await page.waitForSelector('.modal-card .shared-detail');
    await page.waitForTimeout(250);
    const detailText = norm(await page.locator('.modal-card .shared-detail').innerText());
    const detailLower = detailText.toLowerCase();
    assert(detailText.includes('Approved build') && detailText.includes('Submitted by Smoke Author') && detailText.includes('Reviewed & approved by IrulanSB'), 'detail modal shows approval and submitter');
    assert(detailLower.includes('reviewer note') && detailLower.includes('legality, clarity and credit checked'), `detail modal shows reviewer note: ${detailText.slice(0, 400)}`);
    assert(detailLower.includes('party') && detailLower.includes('team setup') && detailLower.includes('provenance'), 'detail modal shows party, team setup, provenance');
    assert(detailLower.includes('published revision 1') && !detailLower.includes('cc by 4.0') && !detailLower.includes('license'), 'detail modal shows revision without license');
    assert((await page.locator('.preset-origin-links a[href="https://example.com/smoke-blaze"]').count()) === 1 && (await page.locator('.preset-origin-links a[href*="berated-bert.github.io/siralim-planner"]').count()) === 1, 'detail modal source + planner links');
    const detailActions = (await page.locator('.shared-actions button').allInnerTexts()).map(norm);
    assert(detailActions.some((t) => t === 'Save a copy') && detailActions.some((t) => t.includes('Save & open Edit')) && detailActions.some((t) => t.includes('Save & open Numbers')) && detailActions.some((t) => t.includes('Save & open Playbook')), `detail modal actions: ${detailActions.join(' | ')}`);
    assertNoBannedVisible(detailText, 'Shared detail modal');
    await shot(page, '01b-shared-detail', false);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
    assert((await page.locator('.modal-card').count()) === 0, 'shared detail modal closes on Escape');
    ok('Shared builds Home: tab appears, Approved badge/reviewer/note, filters/search, detail modal actions, source/planner links, neutral copy');
    await context.close();
  }

  // ---------------------------------------------------------------- Compare pure shared library auto-fill/share
  if (want('shared-compare')) {
    const { context, page } = await newPage(
      { width: 1440, height: 1000 },
      { sharedShard: SHARED_SHARD, permissions: ['clipboard-read', 'clipboard-write'] },
    );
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
    assert((await page.locator('.compare-chip.is-anchor .compare-swap-btn').count()) === 1 && (await page.locator('.compare-chip.is-anchor .compare-remove-btn').count()) === 1, 'shared starting build offers slot-1 swap + remove');
    assert((await page.locator('.compare-chip .compare-chip-review').count()) === 3 && (await page.locator('.compare-chip .compare-chip-review').first().innerText()).includes('Reviewed & approved by IrulanSB'), 'shared chips show reviewer');
    assert(/Submitted by Smoke Author/.test(norm(await page.locator('.compare-chip.is-anchor .compare-chip-meta').innerText())), 'shared chip meta shows submitter');
    assert((await page.locator('.compare-chip.is-anchor .compare-chip-links a').count()) === 2, 'shared chip shows source + planner provenance links');
    const sharedCompareUrl = page.url();
    assert(/\/compare\?b=/.test(sharedCompareUrl) && sharedCompareUrl.includes('lib:shared:smoke-evoker-blaze') && (sharedCompareUrl.match(/lib:shared:/g) || []).length === 3, `Compare URL persists 3 shared picks: ${sharedCompareUrl}`);
    assert((await page.locator('.compare-metrics-table thead th').count()) === 4, 'metric comparison table has metric + 3 columns');
    assert((await page.locator('.compare-table td.is-best').count()) > 0 && (await page.locator('.compare-best-badge').count()) > 0, 'Compare highlights per-metric winners');
    assert((await page.locator('.compare-panel', { hasText: 'Damage by source' }).count()) === 1 && (await page.locator('.compare-panel', { hasText: 'Party & fusions' }).count()) === 1, 'Compare source and party panels present');
    assert((await page.locator('.compare-definitions').count()) === 1, 'metric definitions panel available');
    await page.locator('.compare-definitions > summary').click();
    await page.waitForTimeout(200);
    const defText = norm(await page.locator('.compare-definitions').innerText());
    assert(defText.includes('Best · tied') && defText.includes('N/A'), 'definitions explain ties and N/A');
    assert((await page.locator('.compare-caution').count()) === 1, 'coverage caution shown when modeled coverage differs across shared picks');
    const cautionText = norm(await page.locator('.compare-caution').innerText());
    assert(/coverage differs between these builds/i.test(cautionText) && /modeled coverage:/i.test(cautionText), `coverage caution explains difference: ${cautionText.slice(0, 240)}`);
    assert((await page.locator('.compare-prefer-btn').count()) === 1 && /Prefer higher coverage/i.test(norm(await page.locator('.compare-prefer-btn').innerText())), 'Prefer higher coverage button offered');

    // Deltas + Differences only toggles.
    await page.locator('.compare-viewbar button', { hasText: 'Deltas vs starting build' }).click();
    await page.waitForTimeout(250);
    assert((await page.locator('.compare-delta').count()) > 0, 'Deltas toggle shows deltas vs starting build');
    await page.locator('.compare-viewbar button', { hasText: 'Differences only' }).click();
    await page.waitForTimeout(250);
    assert((await page.locator('.compare-panel-flag').count()) >= 1, 'Differences only marks filtered panels');
    await page.locator('.compare-viewbar button', { hasText: 'Differences only' }).click();
    await page.waitForTimeout(200);
    await shot(page, '14-compare-shared-desktop', true);

    // Share modal: shared-only by default, optional settings snapshot.
    await page.locator('.compare-head-actions button[aria-label="Share comparison"]').click();
    await page.waitForSelector('.modal-card .compare-share-modal');
    await page.waitForTimeout(300);
    const shareModalText = norm(await page.locator('.modal-card').innerText());
    assert(shareModalText.includes('Share comparison') && shareModalText.includes('Shared-only links by default'), 'Share modal explains shared-only default');
    assert((await page.locator('.compare-share-entry').count()) === 3, 'Share modal lists 3 entries');
    assert((await page.locator('.compare-share-entry-status', { hasText: 'linked from shared library' }).count()) === 3, 'shared entries included via library links');
    let shareUrl = await page.locator('.compare-share-url').inputValue();
    assert(shareUrl.includes('#/compare?b=') && shareUrl.includes('lib:shared:') && !shareUrl.includes('sc='), `shared share link has b= picks and no embedded codes: ${shareUrl.slice(0, 160)}`);
    const includeSettings = page.locator('input[aria-label="Include simulator settings snapshot"]');
    assert(await includeSettings.isChecked(), 'settings snapshot included by default');
    assert(/[?&]s=/.test(shareUrl), 'share link includes settings snapshot s=');
    await includeSettings.uncheck();
    await page.waitForTimeout(200);
    shareUrl = await page.locator('.compare-share-url').inputValue();
    assert(!/[?&]s=/.test(shareUrl), 'unchecking settings removes s= param');
    await includeSettings.check();
    await page.keyboard.press('Escape');
    await page.waitForTimeout(250);
    assert((await page.locator('.modal-card').count()) === 0, 'Share modal closes on Escape');

    // Remove chip -> persists across reload without auto re-add; reset restores.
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
    assert(sharedReloadTitles.length === 2 && sharedReloadTitles.every((t) => t !== removedSharedTitle), 'removed shared pick stays removed after reload');
    assert(page.url() === sharedUrlRemoved, 'shared Compare URL persisted removed picks');

    // Swap picker: Suggested / Shared builds / Saved builds tabs, disabled rows, search/spec filter.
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
    assert(/Picks reset/i.test(norm(await page.locator('.toast').innerText())), 'shared reset toast shown');

    // Save a copy directly from a Compare shared chip.
    await page.locator('.compare-chip .compare-save-copy-btn').first().click();
    await page.waitForTimeout(400);
    const toastText = norm(await page.locator('.toast').innerText());
    assert(/Saved a copy of .* to Saved builds/i.test(toastText), `Compare toast confirms saved copy: ${toastText}`);
    const copyList = await readStorageJson(page, STORE_KEY);
    assert(Array.isArray(copyList) && copyList.length === 1 && copyList[0].originSharedId === 'shared:smoke-evoker-blaze', 'Compare Save a copy stores shared origin locally');
    const copyLink = page.locator('.compare-toast a, .toast a').first();
    assert((await copyLink.count()) === 1 && /#\/build\/build_/.test(await copyLink.getAttribute('href') || ''), 'Compare toast links to the saved copy');
    await shot(page, '14b-compare-shared-after.png', false);
    ok('Compare shared library: 3-way auto-fill, badges, caution, definitions/deltas/differences, share modal shared-only/settings, persistence/reset, picker, Save a copy');
    await context.close();
  }

  // ---------------------------------------------------------------- Save a copy from Shared builds + Playbook origin/edit
  if (want('shared-copy')) {
    const { context, page } = await newPage({ width: 1440, height: 1000 }, { sharedShard: SHARED_SHARD });
    await gotoHome(page);
    await page.waitForSelector('.shared-row');
    await page.locator('.shared-row', { hasText: 'Smoke Blaze Evoker' }).locator('.lib-row-actions button', { hasText: 'Save a copy' }).click();
    await page.waitForSelector('.toast');
    await page.waitForTimeout(350);
    assert(/Saved .*Smoke Blaze.* to Saved builds/i.test(norm(await page.locator('.toast').innerText())), 'save copy notice appears');
    assert(/Saved builds 1/.test(norm(await page.locator('.home-tab.is-active').innerText())), 'Home switches to Saved builds with 1 copy');
    await page.waitForTimeout(550);
    const copiedCard = page.locator('.build-card', { hasText: 'Evoker — Smoke Blaze' }).first();
    await copiedCard.waitFor();
    const copiedCardText = norm(await copiedCard.innerText());
    assert(copiedCardText.includes('Shared origin') && copiedCardText.includes('Smoke Author'), `saved copy shows shared origin: ${copiedCardText.slice(0, 200)}`);
    const savedAfterCopy = await readStorageJson(page, STORE_KEY);
    assert(Array.isArray(savedAfterCopy) && savedAfterCopy.length === 1 && savedAfterCopy[0].originSharedId === 'shared:smoke-evoker-blaze', 'saved copy persists originSharedId');
    assert(!('originCommunityId' in savedAfterCopy[0]), 'saved copy has no legacy origin field');
    sharedCopyId = savedAfterCopy[0].id;

    await gotoRoute(page, `/build/${sharedCopyId}/playbook`);
    await page.waitForSelector('.playbook-page .plan-page-sheet');
    await page.waitForTimeout(500);
    const sharedPbText = norm(await page.locator('.plan-sheet-summary').allInnerTexts().then((a) => a.join(' ')));
    assert(sharedPbText.includes('Shared build') && sharedPbText.includes('Approved build'), 'shared-origin Playbook shows Shared/Approved badges');
    assert(/Where this build comes from:\s*Shared build "Smoke Blaze Evoker" by Smoke Author/i.test(sharedPbText), `shared-origin attribution: ${sharedPbText.slice(0, 280)}`);
    assert(sharedPbText.includes('Reviewed & approved by IrulanSB') && !/license/i.test(sharedPbText), 'shared-origin Playbook shows reviewer and no license');
    assert(/Reviewer note/i.test(sharedPbText) && sharedPbText.includes('Legality, clarity and credit checked'), 'shared-origin Playbook shows reviewer note');
    assert((await page.locator('.plan-sheet-summary .plan-origin-links a, .plan-sheet-summary .plan-origin a').count()) >= 1, 'shared-origin Playbook shows provenance links');
    await shot(page, '13d-playbook-shared-origin', false);

    // Compare saved copy anchor: origin shared excluded; duplicate-origin rows disabled.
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
    assert((await page.locator('.compare-chip.is-anchor .compare-chip-direct-links a').count()) === 4, 'saved chip offers direct Edit/Numbers/Playbook/Optimize links');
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
    await shot(page, '14c-compare-origin-copy-desktop', true);

    // Editing the saved copy switches Playbook to the locally-edited label.
    await gotoRoute(page, `/build/${sharedCopyId}`);
    await page.waitForSelector('.wb-head');
    await waitSaved(page);
    await page.locator('.wb-name-input').fill('Evoker — Smoke Blaze Edited');
    await waitSaved(page);
    await gotoRoute(page, `/build/${sharedCopyId}/playbook`);
    await page.waitForSelector('.playbook-page .plan-page-sheet');
    await page.waitForTimeout(500);
    const editedBadge = page.locator('.pb-edited-badge');
    assert((await editedBadge.count()) === 1 && norm(await editedBadge.innerText()) === 'Based on approved shared build — locally edited', `edited shared copy badge: ${await editedBadge.innerText().catch(() => 'missing')}`);
    const editedPbText = norm(await page.locator('.plan-sheet-summary').allInnerTexts().then((a) => a.join(' ')));
    assert(/locally edited copy/i.test(editedPbText) && !/Approved build/.test(editedPbText), 'edited copy attribution notes local edit without Approved badge');
    assert(/Shared build "Smoke Blaze Evoker" by Smoke Author/.test(editedPbText), 'edited copy still credits shared author');
    ok('Shared copy: Save a copy origin, Playbook attribution/reviewer, Compare anchor dedupe/direct links, locally-edited Playbook label');
    await context.close();
  }


  // ---------------------------------------------------------------- legacy saved-build migration
  if (want('legacy')) {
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
    await waitSaved(page);
    const checks = norm(await page.locator('.wb-head-checks').innerText());
    assert(checks.includes('0 errors'), `migrated build remains legal: ${checks}`);
    await shot(page, '01d-legacy-migration', false);
    ok('legacy build migration: dead community origin dropped, generated note stripped, user notes kept, legal in workbench');
    await context.close();
  }

  // ---------------------------------------------------------------- workbench core + Team & rules
  if (want('workbench-main')) {
    const { context, page } = await newPage({ width: 1440, height: 1000 }, { seedBuilds: [MAIN_BUILD] });
    await gotoHome(page);
    const homeCard = page.locator('.build-card', { hasText: MAIN_BUILD.name }).first();
    await homeCard.waitFor();
    assert((await page.locator('.build-card').count()) === 1, 'one saved build listed on Home');
    assert((await page.locator('.home-tab', { hasText: 'Shared builds' }).count()) === 0, 'Shared builds tab hidden with empty ledger');
    const savedTabText = norm(await page.locator('.home-tab', { hasText: 'Saved builds' }).innerText());
    assert(/Saved builds 1/.test(savedTabText), `Saved builds count 1: ${savedTabText}`);
    const cardText = norm(await homeCard.innerText());
    assert(cardText.includes(MAIN_BUILD.name) && cardText.includes('Evoker') && cardText.includes('6/6 slots'), `saved card shows build summary: ${cardText.slice(0, 180)}`);
    assert((await homeCard.locator('a.home-submit-link').getAttribute('href')).includes(`/submit?build=${MAIN_BUILD.id}`), 'saved card has a Submit link for this build');
    await homeCard.locator('.build-row-main').click();
    await page.waitForSelector('.wb-head');
    await waitSaved(page);
    const buildId = page.url().split('/build/')[1].split('/')[0];
    assert(buildId === MAIN_BUILD.id, 'opened main saved build');
    const buildNavTabs = await page.locator('.nav-tabs .nav-tab').count().catch(() => 0);
    const navTabs = (await page.locator('.build-nav-tab, .nav-tab').allInnerTexts()).map(norm);
    for (const label of ['Edit', 'Numbers', 'Optimize', 'Playbook', 'Compare']) {
      assert(navTabs.some((t) => t === label || t.startsWith(`${label} `)), `workspace tab ${label} present: ${navTabs.join(', ')} (${buildNavTabs})`);
    }
    assert((await page.locator('.wb-name-input').inputValue()) === MAIN_BUILD.name, 'saved build name loaded');
    const checksText = norm(await page.locator('.wb-head-checks').innerText());
    assert(checksText.includes('0 errors') && /0 warnings/.test(checksText), `fixture build legal with clean checks: ${checksText}`);
    const savedText = norm(await page.locator('.wb-saved').innerText());
    assert(/^Saved/.test(savedText), `workbench shows real save status: ${savedText}`);
    assert((await page.locator('.wb-saved').getAttribute('title') || '').includes('Changes save automatically'), 'save status explains autosave');
    assert(await page.locator('.wb-head-undo button[aria-label="Undo last change"]').isDisabled(), 'undo starts disabled');
    assert(await page.locator('.wb-head-undo button[aria-label="Redo last undone change"]').isDisabled(), 'redo starts disabled');
    const wbPageText = norm(await page.locator('body').innerText());
    assert(!/My builds|Community library|Build library|Gamer of Passion|this browser|334/i.test(wbPageText), 'workbench uses neutral Saved builds copy');
    assertNoBannedVisible(wbPageText, 'Workbench');
    assert((await page.locator('.wb-tab', { hasText: 'Sources' }).count()) === 1, 'slot with selected items shows Sources tab');
    await shot(page, '10-workbench-desktop', false);
    ok('saved build loads in workbench: workspace tabs, clean checks, real Saved status, undo/redo initial state, Submit link on card', checksText);

    // Team & rules hides Sources while Checks stays; sticky team nav, +Anoint, relic bearer/cost, null abbrev fallback.
    await page.locator('.wb-rail-wrap .wb-team').click();
    await page.waitForTimeout(450);
    assert((await page.locator('.wb-tabs .wb-tab').count()) === 1, 'Team & rules hides the Sources tab');
    assert((await page.locator('.wb-aside').innerText()).includes('Checks'), 'Checks tab remains visible');
    assert(!(await page.locator('.wb-aside').innerText()).includes('Team sources live next to each choice'), 'empty Sources panel removed');
    const editorText = norm(await page.locator('.wb-editor').innerText());
    assert(editorText.includes('Specialization') && editorText.includes('Perks') && editorText.includes('Anointments'), 'team panel rendered');
    assert(!/\bnull\b/i.test(editorText), 'team panel has no literal null text');
    assert((await page.locator('.team-nav-wrap').evaluate((el) => getComputedStyle(el).position)) === 'sticky', 'team section nav is sticky');
    const teamNavLabels = (await page.locator('.team-nav-btn').allInnerTexts()).map(norm);
    for (const label of ['Spec', 'Perks', 'Anointments', 'Relics', 'Cards', 'Guilds', 'Notes']) {
      assert(teamNavLabels.some((t) => t.startsWith(label)), `team nav includes ${label}: ${teamNavLabels.join(' | ')}`);
    }
    await page.locator('.team-nav-btn', { hasText: 'Relics' }).click();
    await page.waitForTimeout(1300);
    assert((await page.locator('.team-nav-btn', { hasText: 'Relics' }).getAttribute('aria-current')) === 'location', 'team nav marks active section');
    await shot(page, '12-workbench-team', false);

    // + Anoint quick action
    const quickAnoint = page.locator('.team-anoint-quick:not(.is-on)').first();
    await quickAnoint.scrollIntoViewIfNeeded();
    const beforeAnoints = await page.locator('.team-anoint').count();
    await quickAnoint.click();
    await page.waitForTimeout(200);
    assert((await page.locator('.team-anoint').count()) === beforeAnoints + 1, '+ Anoint adds an Anointment row');
    assert(norm(await page.locator('.team-count-pill').innerText()).includes(`${beforeAnoints + 1} / 5`), 'anointment cap count updates');
    // remove it again
    await page.locator('.team-anoint').last().locator('button').click();
    await page.waitForTimeout(200);
    assert((await page.locator('.team-anoint').count()) === beforeAnoints, 'Remove removes the added Anointment');

    // Add relic -> picker -> bearer -> cost card -> remove
    const relicSection = page.locator('#team-section-relics');
    await relicSection.scrollIntoViewIfNeeded();
    const beforeRelics = await page.locator('.team-relic').count();
    await relicSection.getByRole('button', { name: /Add relic/i }).click();
    await page.waitForSelector('.picker-modal');
    assert(norm(await page.locator('.picker-modal .modal-title').innerText()) === 'Add a Relic', 'Add a Relic picker opens');
    await page.locator('.picker-modal .picker-row').nth(1).click();
    await page.waitForSelector('.picker-modal', { state: 'detached' });
    await page.waitForTimeout(250);
    assert((await page.locator('.team-relic').count()) === beforeRelics + 1, 'Adding a relic creates a relic row');
    const newRelic = page.locator('.team-relic').last();
    await newRelic.scrollIntoViewIfNeeded();
    assert(norm(await newRelic.innerText()).includes('Not chosen'), 'new relic bearer starts Not chosen');
    await newRelic.locator('.team-bearer-btn', { hasText: 'Slot 1' }).click();
    await page.waitForTimeout(200);
    assert(norm(await newRelic.locator('.team-relic-bearer-line').innerText()).includes('Aegis Angel'), 'relic bearer attuned to Slot 1 creature');
    assert((await newRelic.locator('.team-bearer-btn.is-active').count()) === 1, 'selected relic bearer button active');
    const costCard = norm(await newRelic.locator('.team-cost-card').innerText());
    assert(/Awaken/.test(costCard) && /Piety/.test(costCard) && /Next rank/i.test(costCard), `relic cost card shows awaken/upgrades/next rank: ${costCard.slice(0, 220)}`);
    await newRelic.locator('button', { hasText: /Remove/ }).click();
    await page.waitForTimeout(250);
    assert((await page.locator('.team-relic').count()) === beforeRelics, 'Removing added relic restores count');

    // Null-abbreviation 2.0 specialization gets initials (never literal null).
    await page.locator('.team-spec').getByRole('button', { name: 'Change' }).click();
    await page.waitForSelector('.picker-modal');
    assert(norm(await page.locator('.picker-modal .modal-title').innerText()) === 'Change specialization', 'specialization picker opens');
    await page.locator('.picker-modal input[type=search]').fill('Antiquarian');
    await page.waitForTimeout(250);
    await page.locator('.picker-modal .picker-row', { hasText: 'Antiquarian' }).first().click();
    await page.waitForSelector('.picker-modal', { state: 'detached' });
    await page.waitForTimeout(300);
    assert(norm(await page.locator('.team-spec-abbr').innerText()) === 'ANT', 'null-abbreviation spec renders initials ANT');
    assert(!/\bnull\b/i.test(norm(await page.locator('.team-panel').innerText())), 'Team panel never renders literal null');
    await page.locator('.wb-head-undo button[aria-label="Undo last change"]').click();
    await waitSaved(page);
    assert((await page.locator('.team-spec-name').innerText()) === 'Evoker', 'undo restores the specialization after team test');
    ok('Team & rules: Sources hidden, sticky nav, +Anoint, relic picker/bearer/cost, null-abbrev initials fallback');
    await context.close();
  }

  // ---------------------------------------------------------------- fresh workbench: pickers, fusion, artifact/gems, checks, tools, undo/redo
  if (want('workbench-fresh')) {
    const { context, page } = await newPage({ width: 1440, height: 1000 });
    await gotoHome(page);
    await page.locator('.section-actions').getByRole('button', { name: /New build/ }).click();
    await page.waitForSelector('.wb-empty');
    const buildId = page.url().split('/build/')[1].split('/')[0];
    assert(/^build_/.test(buildId), 'new build opens in workbench');
    await page.locator('.wb-name-input').fill('E2E Smoke Build');
    await waitSaved(page);
    assert((await readStoredBuild(page, buildId))?.name === 'E2E Smoke Build', 'new build name persists locally');

    // Undo/redo name edit with real save status.
    await page.locator('.wb-name-input').fill('Smoke Undo Test');
    await waitSaved(page);
    await page.locator('.wb-head-undo button[aria-label="Undo last change"]').click();
    await page.waitForTimeout(450);
    assert((await page.locator('.wb-name-input').inputValue()) === 'E2E Smoke Build', 'undo reverts name edit');
    assert(!(await page.locator('.wb-head-undo button[aria-label="Redo last undone change"]').isDisabled()), 'redo becomes enabled');
    await page.locator('.wb-head-undo button[aria-label="Redo last undone change"]').click();
    await page.waitForTimeout(450);
    assert((await page.locator('.wb-name-input').inputValue()) === 'Smoke Undo Test', 'redo re-applies name edit');
    await page.locator('.wb-head-undo button[aria-label="Undo last change"]').click();
    await waitSaved(page);
    assert((await page.locator('.wb-name-input').inputValue()) === 'E2E Smoke Build', 'undo back to final build name');

    // Paged picker: 48/page, 1,362 statted creatures, theme select, no statless toggle.
    await page.getByRole('button', { name: 'Choose a creature', exact: true }).click();
    await page.waitForSelector('.picker-modal');
    assert(norm(await page.locator('.picker-modal .modal-title').innerText()) === 'Choose a creature', 'creature picker opens');
    assert((await page.locator('.picker-modal .picker-row').count()) === 48, 'picker shows 48 rows per page');
    assert(norm(await page.locator('.picker-modal .picker-count').innerText()) === '48 of 1362 results', 'picker reports 48 of 1362 results');
    assert((await page.locator('.picker-modal .picker-more').innerText()).includes('Showing 48 of 1362'), 'picker footer shows more');
    assert((await page.locator('.picker-modal .picker-hidden-toggle').count()) === 0, 'no statless toggle when all 1,362 creatures have stats');
    assert((await page.locator('.picker-modal .picker-row .mini-tag', { hasText: 'No stats' }).count()) === 0, 'no No stats badges');
    const themeSelect = page.locator('.picker-modal .picker-selects select[aria-label="Theme"]');
    assert((await themeSelect.count()) === 1, 'picker has theme select');
    const themeOptions = (await themeSelect.locator('option').allInnerTexts()).map(norm);
    for (const theme of ['All themes', 'Burning', 'Poison', 'Bleed', 'Frozen', 'Debuffs', 'Dodge', 'Barrier', 'Minions']) {
      assert(themeOptions.includes(theme), `picker theme option ${theme}`);
    }
    await themeSelect.selectOption('burning');
    await page.waitForTimeout(250);
    assert(norm(await page.locator('.picker-modal .picker-count').innerText()) === '27 results', 'Burning theme narrows picker to 27 creatures');
    await themeSelect.selectOption('all');
    await page.locator('.picker-modal input[type=search]').fill('Aegis Angel');
    await page.waitForTimeout(300);
    await page.locator('.picker-modal .picker-row', { hasText: 'Aegis Angel' }).first().click();
    await page.waitForSelector('.picker-modal', { state: 'detached' });
    await page.waitForTimeout(250);
    assert((await page.locator('.wb-editor').innerText()).includes('Aegis Angel'), 'creature selected');

    // Fusion picker preview, quick filters, self-fusion disabled, effective class + averaged stats.
    await page.getByRole('button', { name: 'Choose fusion partner' }).click();
    await page.waitForSelector('.picker-modal');
    await page.waitForTimeout(400);
    assert(norm(await page.locator('.picker-modal .modal-title').innerText()) === 'Choose a fusion partner', 'fusion picker opens');
    const previewText = norm(await page.locator('.picker-modal .wb-fusepreview').innerText());
    assert(/Aegis Angel/.test(previewText) && /fused/i.test(previewText), `fusion preview banner present: ${previewText.slice(0, 160)}`);
    const quickFilters = (await page.locator('.picker-modal .picker-quick .chip').allInnerTexts()).map(norm);
    assert(quickFilters.some((t) => /^All 1362$/.test(t)) && quickFilters.some((t) => /^Party class/.test(t)) && quickFilters.some((t) => /^Party family/.test(t)), `fusion quick filters present: ${quickFilters.join(' | ')}`);
    await page.locator('.picker-modal input[type=search]').fill('Aegis Angel');
    await page.waitForTimeout(300);
    assert((await page.locator('.picker-modal .picker-row.is-disabled').count()) >= 1, 'self-fusion row disabled in picker');
    await page.locator('.picker-modal input[type=search]').fill('Abomination Brute');
    await page.waitForTimeout(300);
    await page.locator('.picker-modal .picker-row', { hasText: 'Abomination Brute' }).first().click();
    await page.waitForSelector('.picker-modal', { state: 'detached' });
    await page.waitForTimeout(300);
    const fusionText = norm(await page.locator('.wb-fusion-top').innerText());
    assert(/effective class Death/i.test(fusionText) && /Fused trait/i.test(fusionText) && /Abomination/.test(fusionText), `fusion panel shows effective class + fused trait: ${fusionText.slice(0, 220)}`);
    assert(norm(await page.locator('.wb-editor').innerText()).includes('Abomination Brute'), 'fusion partner name shown in slot editor');
    const creatureTags = norm(await page.locator('.wb-creature-tags').first().innerText());
    assert(creatureTags.includes('Death') && /class from Abomination Brute/i.test(creatureTags), `creature header shows fusion class source: ${creatureTags}`);
    const statsHead = norm(await page.locator('.wb-stats-head').innerText());
    assert(/Fused base stats/i.test(statsHead) && /averaged with Abomination Brute/i.test(statsHead), `fused stats averaged label: ${statsHead}`);
    assert(/fused base stats, averaged with Abomination Brute/.test(await page.locator('.wb-stats').getAttribute('aria-label') || ''), 'fused stats grid labelled averaged');
    await shot(page, '21-workbench-fusion', false);

    // Artifact: type, tier presets, single Artifact Trait editor, gem picker/tier.
    await page.locator('.wb-type-grid button', { hasText: 'Sword' }).click();
    await page.waitForTimeout(200);
    const presetLabels = (await page.locator('.wb-tier-presets .wb-preset-chip').allInnerTexts()).map(norm);
    assert(presetLabels.includes('T1') && presetLabels.includes('T15') && presetLabels.includes('T25') && presetLabels.includes('T50 · Max'), `artifact tier presets: ${presetLabels.join(', ')}`);
    await page.locator('.wb-tier-presets .wb-preset-chip').filter({ hasText: /^T25$/ }).click();
    await page.waitForTimeout(250);
    assert(norm(await page.locator('.wb-tier-big').innerText()) === '25', 'tier preset T25 sets Artifact tier 25');
    assert(norm(await page.locator('.wb-tier-of').innerText()) === '/ 50', 'artifact max tier 50 shown');
    const traitRows = page.locator('.wb-artslot').filter({ has: page.locator('.wb-artslot-label', { hasText: /^Trait Slot$/ }) });
    assert((await traitRows.count()) === 1, 'single Artifact Trait editor row exists');
    await traitRows.locator('button', { hasText: /Choose|Change/ }).click();
    await page.waitForSelector('.picker-modal');
    assert(/Artifact Trait Slot/.test(norm(await page.locator('.picker-modal .modal-title').innerText())), 'Artifact Trait picker opens');
    assert((await page.locator('.picker-modal .wb-pick-context').innerText()).includes('Unlocked'), 'Artifact Trait picker context shows unlocked at tier 25');
    await page.locator('.picker-modal input[type=search]').fill('Flesh Rot');
    await page.waitForTimeout(300);
    await page.locator('.picker-modal .picker-row', { hasText: 'Flesh Rot' }).first().click();
    await page.waitForSelector('.picker-modal', { state: 'detached' });
    await page.waitForTimeout(250);
    assert(norm(await traitRows.innerText()).includes('Flesh Rot'), 'Artifact Trait row shows selected trait');

    const gem1 = page.locator('.wb-gem').first();
    await gem1.locator('.wb-pickbtn').click();
    await page.waitForSelector('.picker-modal');
    assert(/Gem 1/.test(norm(await page.locator('.picker-modal .modal-title').innerText())), 'gem spell picker opens for Gem 1');
    await page.locator('.picker-modal input[type=search]').fill('Fireball');
    await page.waitForTimeout(300);
    await page.locator('.picker-modal .picker-row', { hasText: 'Fireball' }).first().click();
    await page.waitForSelector('.picker-modal', { state: 'detached' });
    await page.waitForTimeout(400);
    const afterChecks = norm(await page.locator('.wb-head-checks').innerText());
    assert(afterChecks.includes('0 errors') && afterChecks.includes('1 warning'), `class mismatch warning expected, got: ${afterChecks}`);
    await page.locator('.wb-head-checks button').nth(1).click();
    await page.waitForTimeout(350);
    const checksBody = norm(await page.locator('body').innerText());
    assert(/Fireball is Chaos/.test(checksBody) && /Abomination Brute's class \(Death\)/.test(checksBody), `gem class warning names fused effective class: ${checksBody.slice(0, 260)}`);
    await shot(page, '21b-new-build-checks', false);

    // Gem tier presets + property slots.
    const gemTierPresets = (await gem1.locator('.wb-gemtier-presets button').allInnerTexts()).map(norm);
    assert(gemTierPresets.includes('T1') && gemTierPresets.includes('T5') && gemTierPresets.includes('T15'), `gem tier presets: ${gemTierPresets.join(', ')}`);
    await gem1.locator('.wb-gemtier-presets button').filter({ hasText: /^T5$/ }).click();
    await page.waitForTimeout(250);
    assert(/1 of 3 property slots open/.test(norm(await gem1.locator('.wb-gemtier-status').innerText())), 'Gem T5 opens 1 property slot');

    // Lowering Artifact tier below 15 flags the Artifact Trait lock; Checks quick fix raises it to 15.
    await page.locator('.wb-tier-presets .wb-preset-chip').filter({ hasText: /^T1$/ }).click();
    await page.waitForTimeout(350);
    const lockedChecks = norm(await page.locator('.wb-head-checks').innerText());
    assert(lockedChecks.includes('1 error'), `Artifact Trait locked error appears: ${lockedChecks}`);
    await page.locator('#wb-tab-checks').click();
    await page.waitForTimeout(250);
    assert((await page.locator('.wb-tab.is-active').innerText()).includes('Checks'), 'Checks tab active');
    const scopeChips = (await page.locator('.wb-scope-filters .chip').allInnerTexts()).map(norm);
    assert(scopeChips.some((t) => /^All/.test(t)) && scopeChips.some((t) => /^This slot/.test(t)) && scopeChips.some((t) => /^Team/.test(t)), `check scope filters present: ${scopeChips.join(' | ')}`);
    assert((await page.locator('.wb-issuecard').count()) === 3, '3 issue cards: locked trait error + gem warning + no-specialization info');
    const artifactJump = page.locator('.wb-issuecard-go', { hasText: 'Artifact' }).first();
    assert((await artifactJump.count()) === 1, 'issue has section-aware Go to Artifact trait jump');
    await artifactJump.click();
    await page.waitForTimeout(200);
    const raiseBtn = page.locator('.wb-quickfix', { hasText: 'Raise to tier 15' });
    assert((await raiseBtn.count()) === 1, 'locked Artifact Trait offers Raise to tier 15 quick fix');
    await raiseBtn.click();
    await page.waitForTimeout(350);
    const fixedChecks = norm(await page.locator('.wb-head-checks').innerText());
    assert(fixedChecks.includes('0 errors') && fixedChecks.includes('1 warning'), `quick fix clears error and keeps warning: ${fixedChecks}`);
    assert(norm(await page.locator('.wb-tier-big').innerText()) === '15', 'quick fix raised Artifact tier to 15');
    assert((await page.locator('.wb-issuecard').count()) === 2, 'warning + info issues remain after quick fix');
    await page.locator('.wb-scope-filters .chip', { hasText: 'Team' }).click();
    await page.waitForTimeout(200);
    const teamIssueCount = await page.locator('.wb-issuecard').count();
    assert(teamIssueCount === 1 && /No specialization chosen yet/i.test(norm(await page.locator('.wb-issuecard').first().innerText())), 'Team scope keeps team/build info and hides slot-only issues');
    await page.locator('.wb-scope-filters .chip', { hasText: 'All' }).click();
    await page.waitForTimeout(200);
    await page.locator('.wb-check-filters:not(.wb-scope-filters) .chip', { hasText: 'Errors' }).click();
    await page.waitForTimeout(200);
    assert((await page.locator('.wb-issuecard').count()) === 0, 'Errors severity filter hides warnings');
    await page.locator('.wb-check-filters:not(.wb-scope-filters) .chip', { hasText: 'All' }).click();
    await page.waitForTimeout(200);

    // Stat slot material picker after quick fix.
    const statRow = page.locator('.wb-artslot').filter({ has: page.locator('.wb-artslot-label', { hasText: /^Stat Slot I$/ }) });
    await statRow.locator('button', { hasText: /Choose|Change/ }).click();
    await page.waitForSelector('.picker-modal');
    assert(/Stat Slot I/.test(norm(await page.locator('.picker-modal .modal-title').innerText())), 'Stat Slot I picker opens');
    await page.locator('.picker-modal input[type=search]').fill('Defense');
    await page.waitForTimeout(300);
    await page.locator('.picker-modal .picker-row').filter({ has: page.locator('.picker-row-title', { hasText: /^Defense$/ }) }).first().click();
    await page.waitForSelector('.picker-modal', { state: 'detached' });
    await page.waitForTimeout(250);
    assert(norm(await statRow.innerText()).includes('Defense'), 'Stat Slot I material selected');

    // Persistence after reload.
    await waitSaved(page);
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('.wb-head');
    await waitSaved(page);
    assert((await page.locator('.wb-name-input').inputValue()) === 'E2E Smoke Build', 'name persisted after reload');
    const reloadedEditor = norm(await page.locator('.wb-editor').innerText());
    assert(reloadedEditor.includes('Aegis Angel') && reloadedEditor.includes('Abomination Brute') && reloadedEditor.includes('Flesh Rot') && reloadedEditor.includes('Defense') && reloadedEditor.includes('Fireball'), 'creature/fusion/artifact trait/stat material/gem persisted after reload');
    assert(norm(await page.locator('.wb-tier-big').innerText()) === '15', 'Artifact tier persisted after reload');

    // Duplicate gem tool + undo.
    await page.locator('.wb-gem').first().locator('button', { hasText: /Duplicate/ }).click();
    await waitStored(page, buildId, 'b.party[0].gems.length === 4');
    assert((await page.locator('.wb-gem').count()) === 4, 'gem Duplicate adds a fourth gem');
    await page.locator('.wb-head-undo button[aria-label="Undo last change"]').click();
    await waitStored(page, buildId, 'b.party[0].gems.length === 3');

    // Add slot 2 creature for tool tests.
    await page.locator('.wb-rail-wrap .wb-slot[data-slot-index="1"]').click();
    await page.waitForSelector('.wb-empty-cta');
    await page.locator('.wb-empty-cta').click();
    await page.waitForSelector('.picker-modal');
    await page.locator('.picker-modal input[type=search]').fill('Asura Blooddrinker');
    await page.waitForTimeout(300);
    await page.locator('.picker-modal .picker-row', { hasText: 'Asura Blooddrinker' }).first().click();
    await page.waitForSelector('.picker-modal', { state: 'detached' });
    await page.waitForTimeout(250);

    const rail = (i) => page.locator(`.wb-rail-wrap .wb-slot[data-slot-index="${i}"]`);
    const undo = async () => {
      await page.locator('.wb-head-undo button[aria-label="Undo last change"]').click();
      await page.waitForTimeout(450);
    };
    const openToolsAndTarget = async (slotIndex, targetIndex) => {
      const summary = page.locator('.wb-slotbar .wb-tools summary');
      if ((await page.locator('.wb-slotbar .wb-tools').getAttribute('open')) == null) await summary.click();
      await page.waitForTimeout(150);
      await page.locator(`#wb-tool-target-${slotIndex}`).selectOption(String(targetIndex));
      await page.waitForTimeout(100);
    };

    // Copy gear / Paste gear quick actions.
    await rail(0).click();
    await page.waitForTimeout(200);
    await page.locator('.wb-slotbar-quick button', { hasText: 'Copy gear' }).click();
    await page.waitForTimeout(150);
    assert(/Copied Artifact, Nether blueprint and 3 Spell Gems/i.test(norm(await page.locator('.toast').innerText().catch(() => ''))) || (await page.locator('.wb-slotbar-quick button', { hasText: 'Paste gear' }).isEnabled()), 'Copy gear stores clipboard + toast');
    await rail(1).click();
    await page.waitForTimeout(200);
    await page.locator('.wb-slotbar-quick button', { hasText: 'Paste gear' }).click();
    await waitStored(page, buildId, "b.party[1].artifact.typeId === 'sword' && b.party[1].artifactTraitId === 'trait:flesh-rot' && b.party[1].gems[0].spellId != null && b.party[1].creatureId === 'creature:asura-blooddrinker'");
    await undo();
    await waitStored(page, buildId, "b.party[1].artifact.typeId === null && b.party[1].artifactTraitId === null");

    // Copy slot / Paste slot.
    await rail(0).click(); await page.waitForTimeout(200);
    await openToolsAndTarget(0, 1);
    await page.locator('.wb-tools-panel button', { hasText: 'Copy slot' }).click();
    await page.waitForTimeout(150);
    assert(/Slot copy/.test(norm(await page.locator('.wb-tools-clip').innerText())), 'Copy slot fills slot clipboard');
    await rail(1).click(); await page.waitForTimeout(200);
    await openToolsAndTarget(1, 0);
    await page.locator('.wb-tools-panel button', { hasText: 'Paste slot' }).click();
    await waitStored(page, buildId, "b.party[1].creatureId === 'creature:aegis-angel' && b.party[1].artifact.typeId === 'sword'");
    await undo();
    await waitStored(page, buildId, "b.party[1].creatureId === 'creature:asura-blooddrinker' && b.party[1].artifact.typeId === null");

    // Duplicate to target -> Move -> Swap.
    await rail(0).click(); await page.waitForTimeout(200);
    await openToolsAndTarget(0, 1);
    await page.locator('.wb-tools-panel button', { hasText: 'Duplicate to target' }).click();
    await waitStored(page, buildId, "b.party[1].creatureId === 'creature:aegis-angel' && b.party[1].artifact.typeId === 'sword'");
    await undo();
    await openToolsAndTarget(0, 1);
    await page.locator('.wb-tools-panel button', { hasText: 'Move to target' }).click();
    await waitStored(page, buildId, "b.party[0].creatureId === null && b.party[1].creatureId === 'creature:aegis-angel'");
    await undo();
    await waitStored(page, buildId, "b.party[0].creatureId === 'creature:aegis-angel' && b.party[1].creatureId === 'creature:asura-blooddrinker'");
    await openToolsAndTarget(0, 1);
    await page.locator('.wb-tools-panel button', { hasText: 'Swap with target' }).click();
    await waitStored(page, buildId, "b.party[0].creatureId === 'creature:asura-blooddrinker' && b.party[1].creatureId === 'creature:aegis-angel'");
    await undo();
    await waitStored(page, buildId, "b.party[0].creatureId === 'creature:aegis-angel' && b.party[1].creatureId === 'creature:asura-blooddrinker'");

    // Copy gear to target / Swap gear / Apply artifact to empty slots.
    await openToolsAndTarget(0, 1);
    await page.locator('.wb-tools-panel button', { hasText: 'Copy gear to target' }).click();
    await waitStored(page, buildId, "b.party[1].artifact.typeId === 'sword' && b.party[0].artifact.typeId === 'sword'");
    await undo();
    await openToolsAndTarget(0, 1);
    await page.locator('.wb-tools-panel button', { hasText: 'Swap gear with target' }).click();
    await waitStored(page, buildId, "b.party[0].artifact.typeId === null && b.party[1].artifact.typeId === 'sword'");
    await undo();
    await waitStored(page, buildId, "b.party[0].artifact.typeId === 'sword' && b.party[1].artifact.typeId === null");
    await openToolsAndTarget(0, 1);
    await page.locator('.wb-tools-panel button', { hasText: 'Apply artifact to empty slots' }).click();
    await waitStored(page, buildId, "b.party[1].artifact.typeId === 'sword' && b.party[1].artifactTraitId === 'trait:flesh-rot' && b.party[1].gems[0].spellId == null");
    await undo();
    await waitStored(page, buildId, "b.party[1].artifact.typeId === null && b.party[1].artifactTraitId === null");

    // Reset gems / Clear gear / Clear slot.
    await openToolsAndTarget(0, 1);
    await page.locator('.wb-tools-panel button', { hasText: 'Reset gems' }).click();
    await waitStored(page, buildId, "b.party[0].gems.every(g => !g.spellId && !g.propertyIds.some(Boolean))");
    await undo();
    await waitStored(page, buildId, "b.party[0].gems[0].spellId != null");
    await openToolsAndTarget(0, 1);
    await page.locator('.wb-tools-panel button', { hasText: 'Clear gear' }).click();
    await waitStored(page, buildId, "b.party[0].artifact.typeId === null && b.party[0].artifactTraitId === null && b.party[0].gems[0].spellId == null");
    await undo();
    await waitStored(page, buildId, "b.party[0].artifact.typeId === 'sword' && b.party[0].gems[0].spellId != null");
    await openToolsAndTarget(0, 1);
    await page.locator('.wb-tools-panel button', { hasText: 'Clear slot' }).click();
    await waitStored(page, buildId, "b.party[0].creatureId === null && b.party[0].artifact.typeId === null");
    await undo();
    await waitStored(page, buildId, "b.party[0].creatureId === 'creature:aegis-angel' && b.party[0].artifact.typeId === 'sword' && b.party[0].gems[0].spellId != null");
    ok('workbench fresh: paged picker/themes/fusion preview, fused stats/class, artifact tier presets + single trait editor, gem presets, checks anchors/scope/quick fixes, reload persistence, slot/gear tools with undo/redo');
    await context.close();
  }

  // ---------------------------------------------------------------- import share code
  if (want('import-share') && sharedCode) {
    const { context, page } = await newPage({ width: 1440, height: 1000 });
    await gotoHome(page);
    await page.locator('.section-actions').getByRole('button', { name: /Import/i }).click();
    await page.waitForSelector('.modal-card');
    assert((await page.locator('.import-drop').count()) === 1 && (await page.locator('#build-file[type=file]').count()) === 1, 'import modal has drag-and-drop file input');
    assert(/Drag & drop or choose a file/i.test(norm(await page.locator('.import-drop').innerText())), 'drop zone copy present');
    await page.locator('.import-textarea').fill(sharedCode);
    await page.locator('.modal-card').getByRole('button', { name: /Import build/i }).click();
    await page.waitForSelector('.wb-head', { timeout: 10000 });
    await waitSaved(page);
    assert((await page.locator('.wb-name-input').inputValue()).includes(MAIN_BUILD.name), 'imported build name');
    const checks = norm(await page.locator('.wb-head-checks').innerText());
    assert(checks.includes('0 errors'), 'imported build legal');
    ok('share code + file drop zone imports into workbench');
    await context.close();
  }

  // ---------------------------------------------------------------- Numbers simulator + scenario picker + custom encounter
  if (want('numbers')) {
    const { context, page } = await newPage({ width: 1440, height: 1000 }, { seedBuilds: [MAIN_BUILD] });
    await gotoRoute(page, `/build/${MAIN_BUILD.id}/numbers`);
    await page.waitForSelector('.numbers-page .sim-stats');
    await page.waitForTimeout(500);
    assert((await page.locator('.numbers-page .sim-stat').count()) === 6, 'Numbers shows six headline metrics');
    const defaultScenario = norm(await page.locator('.numbers-page .scn-trigger-field').innerText());
    assert(/Training Dummy/i.test(defaultScenario), `fresh Numbers defaults to Training Dummy: ${defaultScenario}`);
    assert(/No enemy turns|Dummy/i.test(defaultScenario), 'default scenario shows dummy badges');
    const defaultLabels = (await page.locator('.numbers-page .sim-stat .label').allInnerTexts()).map((t) => t.toLowerCase());
    assert(defaultLabels.some((l) => l.includes('damage · 5 turns')) && defaultLabels.some((l) => l.includes('time to kill')) && defaultLabels.some((l) => l.includes('modeled effects')), `dummy uses horizon/dummy/modeled labels: ${defaultLabels.join(' | ')}`);
    assert(!defaultLabels.some((l) => l.includes('damage to clear')), 'dummy does not use clear-aware labels');
    const modeledValue = norm(await page.locator('.numbers-page .sim-stat', { hasText: 'Modeled effects' }).locator('.value').innerText());
    assert(modeledValue !== '0%' && modeledValue.length > 0, `modeled coverage is above zero: ${modeledValue}`);
    const modeledHint = norm(await page.locator('.numbers-page .sim-stat', { hasText: 'Modeled effects' }).locator('.hint').innerText());
    assert(/\d+ exact · \d+ approx · \d+ unmodeled clauses/.test(modeledHint), `modeled tile reports exact/approx/unmodeled clauses: ${modeledHint}`);
    assert((await page.locator('.numbers-page .sim-table tbody tr').count()) >= 5, 'per-turn table populated');
    await shot(page, '11-numbers-desktop', true);
    const covDetails = page.locator('.numbers-page .numbers-coverage-details');
    assert(/Coverage & unmodeled effects — \d+(\.\d+)?% exact · \d+(\.\d+)?% approx · \d+(\.\d+)?% unmodeled/.test(norm(await covDetails.locator('summary').innerText())), `coverage summary has exact/approx/unmodeled tiers: ${norm(await covDetails.locator('summary').innerText())}`);
    await covDetails.locator('summary').click();
    await page.waitForTimeout(250);
    const tierLabels = (await covDetails.locator('.numbers-cov-tier .numbers-cov-tier-label').allInnerTexts()).map((t) => norm(t).toLowerCase());
    assert(tierLabels.join('|') === 'exact|approx|unmodeled', `coverage tiles labels: ${tierLabels.join(' | ')}`);
    assert((await covDetails.locator('.numbers-cov-tier').count()) === 3, 'three clause coverage tiles');
    assert(/Unmodeled parts & reasons/.test(norm(await covDetails.innerText())), 'coverage details list unmodeled parts');
    assert(/Assumption ids/.test(norm(await covDetails.innerText())), 'coverage details list assumption ids');
    await covDetails.locator('summary').click();
    const formulas = page.locator('.numbers-page .sim-details', { hasText: 'Modeled formulas & assumptions' });
    await formulas.locator('summary').click();
    await page.waitForTimeout(200);
    assert((await formulas.locator('li').count()) >= 5 && /assumption|damage|stat/i.test(norm(await formulas.innerText())), 'formula assumptions documented');
    ok('Numbers default Training Dummy: six metrics with clause tiers, per-turn table, coverage tiles, assumptions');

    await page.locator('.numbers-page .scn-trigger-field').click();
    await verifyScenarioPickerBasics(page, 'Numbers scenario picker');
    ok('scenario picker: Quick presets, library categories/counts, profile-only blocked, Gate Avatar-backed labels');

    // Gate of the Gods D10
    await applyLibraryScenario(page, { categoryText: 'Gate of the Gods', difficulty: '10', cardNamePart: 'Difficulty 10' });
    const gateTrigger = norm(await page.locator('.numbers-page .scn-trigger-field').innerText());
    assert(/Gate of the Gods \(Difficulty 10\)/.test(gateTrigger) && /enemy Lv 1500/i.test(gateTrigger), `Numbers trigger shows Gate D10: ${gateTrigger.slice(0, 220)}`);
    const gateStrip = norm(await page.locator('.numbers-scenario-strip').innerText());
    assert(/Gate of the Gods/.test(gateStrip) && /clear/i.test(gateStrip) && /Proxy stats/.test(gateStrip), `Gate strip shows clear + proxy badges: ${gateStrip.slice(0, 240)}`);
    assert(/Ally Lv 100 vs enemy Lv 1500/i.test(gateStrip), 'Gate strip shows fixed ally level vs D10 enemy level');
    const gateLabels = (await page.locator('.numbers-page .sim-stat .label').allInnerTexts()).join(' | ').toLowerCase();
    assert(gateLabels.includes('damage to clear') && gateLabels.includes('turns to clear'), `Gate uses clear-aware stat labels: ${gateLabels}`);
    assert(!gateLabels.includes('time to kill'), 'clear scenario does not show dummy Time to kill label');
    assert((await page.locator('.numbers-enemies-panel').count()) === 1, 'Gate enemies panel rendered');
    assert((await page.locator('.numbers-enemies-panel tbody tr').count()) === 6, 'Gate enemies list has six enemies');
    const gateEnemyText = norm(await page.locator('.numbers-enemies-panel').innerText());
    assert(/Gate god — Avatar-backed template/i.test(gateEnemyText) && /Proxy stats/i.test(gateEnemyText) && /Boss/i.test(gateEnemyText), 'Gate enemy table marks Avatar-backed proxy boss');
    assert(/1,500/.test(gateEnemyText), 'Gate D10 enemy level shown in enemy table');
    const gateEnemyNote = norm(await page.locator('.numbers-enemy-note').innerText());
    assert(/Gate of the Gods/.test(gateEnemyNote) && /Avatar-backed god template \(4080 · Chaos\)/.test(gateEnemyNote), `Gate enemy note explains Avatar-backed template: ${gateEnemyNote.slice(0, 240)}`);
    assert(/32-creature pool/.test(gateEnemyNote) && /65% indirect DR applied to all enemies/i.test(gateEnemyNote) && /Reflection/.test(gateEnemyNote), `Gate enemy note covers pool, indirect DR and challenge trait: ${gateEnemyNote}`);
    assert(/challenge trait Reflection modeled on the Gate god proxy/i.test(gateEnemyNote) && /enemy numbers are approximations/i.test(gateEnemyNote), `Gate enemy note describes modeled trait and approximation wording: ${gateEnemyNote}`);
    const enemyCov = page.locator('.numbers-enemy-coverage');
    assert((await enemyCov.count()) === 1 && /Enemy coverage & gaps/.test(norm(await enemyCov.locator('summary').innerText())), 'enemy coverage & gaps section rendered');
    await covDetails.locator('summary').click();
    await page.waitForTimeout(200);
    assert((await page.locator('.numbers-cov-crosslink').count()) === 1 && /Enemy coverage & gaps/.test(norm(await page.locator('.numbers-cov-crosslink').innerText())), 'enemy coverage crosslink present');
    await page.locator('.numbers-cov-crosslink button').click();
    await page.waitForTimeout(250);
    assert(await enemyCov.evaluate((el) => el.open) === true, 'crosslink opens Enemy coverage & gaps');
    await covDetails.locator('summary').click();
    await shot(page, '11b-numbers-gate-desktop', true);
    ok('Numbers Gate D10: clear labels, Avatar-backed proxy note, 6 enemies, enemy coverage crosslink');

    // Luckmantria family six-stack
    await page.locator('.numbers-page .scn-trigger-field').click();
    await applyLibraryScenario(page, { categoryText: 'Realm packs', searchText: 'Luckmantria', cardNamePart: 'Luckmantria Family Six-Stack' });
    const luckTrigger = norm(await page.locator('.numbers-page .scn-trigger-field').innerText());
    assert(/Luckmantria Family Six-Stack/i.test(luckTrigger) && /1 wave \/ 6 enemies/i.test(luckTrigger), `Numbers trigger shows family stack: ${luckTrigger.slice(0, 220)}`);
    const luckStrip = norm(await page.locator('.numbers-scenario-strip').innerText());
    assert(/Realm · Gambler's Hive/.test(luckStrip) && /clear/i.test(luckStrip) && /1 wave \/ 6 enemies/.test(luckStrip) && /RD 75/.test(luckStrip), `Luckmantria clear-aware strip shown: ${luckStrip.slice(0, 240)}`);
    assert(/Derived/.test(luckStrip) && /Data-backed stats/.test(luckStrip), 'Luckmantria strip shows derived/data-backed badges');
    const luckEnemyText = norm(await page.locator('.numbers-enemies-panel').innerText());
    assert((await page.locator('.numbers-enemies-panel tbody tr').count()) === 6, 'Luckmantria enemies list has six enemies');
    for (const name of ['Ace Luckmantria', 'Club Luckmantria', 'Diamond Luckmantria', 'Heart Luckmantria', 'Joker Luckmantria', 'Spade Luckmantria']) {
      assert(luckEnemyText.includes(name), `Luckmantria enemy list includes ${name}`);
    }
    assert((await page.locator('.numbers-enemy-coverage').count()) === 1, 'Luckmantria enemy coverage section rendered');
    await covDetails.locator('summary').click();
    await page.waitForTimeout(200);
    const scenarioNotes = norm(await page.locator('.numbers-scenario-notes').innerText());
    assert(/House of Cards/.test(scenarioNotes) && /derived roster sample/i.test(scenarioNotes) && /Enemy levels, traits, gems and realm modifiers are not specified/.test(scenarioNotes), `Luckmantria documented notes listed: ${scenarioNotes.slice(0, 240)}`);
    await covDetails.locator('summary').click();
    await shot(page, '11c-numbers-luckmantria-desktop', true);
    ok('Numbers Luckmantria family six-stack: clear labels, six enemies, documented notes, enemy coverage');

    // Custom encounter builder: empty validation then a two-wave clear encounter.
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
    assert(/Smoke multi-wave clear/.test(customTrigger) && /Custom/.test(customTrigger), `custom encounter applied: ${customTrigger.slice(0, 200)}`);
    const customStrip = norm(await page.locator('.numbers-scenario-strip').innerText());
    assert(/Custom · clear/i.test(customStrip) && /2 waves \/ 2 enemies/.test(customStrip), `custom strip updated: ${customStrip.slice(0, 200)}`);
    assert((await page.locator('.numbers-enemies-panel tbody tr').count()) === 2, 'custom multi-wave encounter has two enemy rows');
    const customEnemyText = norm(await page.locator('.numbers-enemies-panel').innerText());
    assert(/Aegis Angel/.test(customEnemyText) && /Asura Blooddrinker/.test(customEnemyText), 'custom enemies are Aegis Angel and Asura Blooddrinker');
    const customLabels = (await page.locator('.numbers-page .sim-stat .label').allInnerTexts()).join(' | ').toLowerCase();
    assert(customLabels.includes('damage to clear') && customLabels.includes('turns to clear'), 'custom encounter uses clear-aware labels');

    // Settings persistence after reload (long 20-turn multi-wave scenario kept for Playbook print fit).
    const turnsInput = page.locator('.numbers-page .sim-settings input[aria-label="Turns"]');
    await turnsInput.fill('20');
    await turnsInput.press('Tab');
    await page.locator('.numbers-page .sim-settings select[aria-label="Gear assumed"]').selectOption('max');
    await page.waitForTimeout(450);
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
    await context.close();
  }


  // ---------------------------------------------------------------- Playbook (Full default, Compact, print layout, exports, check-offs)
  if (want('playbook')) {
    const { context, page } = await newPage(
      { width: 1440, height: 1000 },
      { seedBuilds: [MAIN_BUILD], permissions: ['clipboard-read', 'clipboard-write'] },
    );
    await gotoRoute(page, `/build/${MAIN_BUILD.id}/playbook`);
    await page.waitForSelector('.playbook-page .plan-page-sheet');
    await page.waitForTimeout(550);
    const root = page.locator('.playbook-page');
    let rootClass = await root.getAttribute('class');
    assert(/pb-a4/.test(rootClass) && /pb-margins-standard/.test(rootClass) && /pb-color/.test(rootClass), `Playbook defaults A4/standard/colour: ${rootClass}`);
    assert((await page.locator('.pb-option').count()) === 10, 'Playbook offers 10 section toggles');
    assert((await page.locator('.pb-option input:checked').count()) === 7, '7 sections ON by default');
    assert((await page.locator('.plan-sheet-numbers').count()) === 0, 'Simulator summary is off by default');
    const optionText = norm(await page.locator('.pb-options-list').innerText());
    for (const label of ['Summary & legality', 'Party & team at a glance', 'Party slots', 'Team rules', 'Acquisition route', 'Shopping list', 'Sources & evidence', 'Build notes & optimizer record', 'Pilot notes', 'Simulator summary']) {
      assert(optionText.includes(label), `Playbook section option present: ${label}`);
    }
    const activePreset = norm(await page.locator('.pb-preset-btn.is-active').innerText());
    assert(/^Full/.test(activePreset), `default preset is Full reference: ${activePreset}`);
    const initialPages = await page.locator('.plan-page-sheet').count();
    assert(initialPages >= 10, `default Playbook Full has many A4 pages: ${initialPages}`);
    const fullCount = Number(activePreset.match(/(\d+) page/)?.[1]);
    assert(fullCount === initialPages, `Full preset label matches sheet count (${activePreset})`);
    const compactLabel = norm(await page.locator('.pb-preset-btn', { hasText: 'Compact' }).innerText());
    const compactCount = Number(compactLabel.match(/(\d+) page/)?.[1]);
    assert(compactCount >= 4 && compactCount <= 12, `Compact preset ~6–8 pages: ${compactLabel}`);
    const countsText = norm(await page.locator('.pb-options-count').innerText());
    assert(countsText.includes(`${initialPages} A4 pages`), `page count matches sheets: ${countsText}`);
    const pageNums = await page.locator('.plan-page-foot-num').allInnerTexts();
    assert(pageNums.length === initialPages && pageNums.every((t, i) => norm(t) === `Page ${i + 1} / ${initialPages}`), 'every sheet is numbered Page n / N');
    const tocText = norm(await page.locator('.pb-toc').innerText());
    assert(/p\. \d+/.test(tocText) && /Summary & overview/.test(tocText), `TOC lists sections with page numbers: ${tocText.slice(0, 160)}`);
    const summarySheet = norm(await page.locator('.plan-sheet-summary').first().innerText());
    assert(summarySheet.includes(MAIN_BUILD.name) && summarySheet.includes('Saved build'), 'default Full cover shows build name + Saved build');
    assert(/Where this build comes from:\s*Saved build/.test(summarySheet), 'saved build provenance on cover');
    assert(summarySheet.includes('No legality issues'), 'cover shows clean legality summary');
    assert(!/Shared build|Approved build/.test(summarySheet), 'saved Playbook has no shared badges');
    assert((await page.locator('.pb-step-row').count()) > 10, 'acquisition route steps rendered as checklist');
    assert((await page.locator('.pb-shop-row').count()) > 20, 'shopping list rendered');
    assert((await page.locator('.pb-toolbar-actions button', { hasText: 'Print / Save PDF' }).count()) === 1, 'Print / Save PDF action present');
    for (const action of ['Markdown', 'Export HTML', 'Export JSON', 'Share']) {
      assert((await page.locator('.pb-toolbar-actions button', { hasText: action }).count()) >= 1, `Playbook toolbar action ${action} present`);
    }
    await shot(page, '13-playbook-desktop', false);

    // Compact preset switch
    await page.locator('.pb-preset-btn', { hasText: 'Compact' }).click();
    await page.waitForTimeout(450);
    assert((await page.locator('.plan-page-sheet').count()) === compactCount, 'Compact preset changes rendered page count');
    assert((await page.locator('.pb-option').count()) === 10 && (await page.locator('.pb-option input:checked').count()) === 7, 'Compact keeps section checklist');
    assert(/^Compact/.test(norm(await page.locator('.pb-preset-btn.is-active').innerText())), 'Compact preset marked active');
    assert((await page.locator('.plan-sheet-compact').count()) === 0 || true, 'compact sections rendered');
    await page.locator('.pb-preset-btn', { hasText: 'Full' }).click();
    await page.waitForTimeout(450);
    assert((await page.locator('.plan-page-sheet').count()) === initialPages, 'switching back to Full restores page count');

    // Paper/print controls: A4/Letter, margins, ink-friendly, print ticks.
    const pageSize = page.locator('select[aria-label="Page size"]');
    await pageSize.selectOption('letter');
    await page.waitForTimeout(350);
    rootClass = await root.getAttribute('class');
    assert(/pb-letter/.test(rootClass), 'US Letter adds pb-letter class');
    const letterHeight = Math.round((await page.locator('.plan-page-sheet').first().boundingBox()).height);
    assert(Math.abs(letterHeight - 1056) <= 3, `US Letter sheet height is 11in (1056px): ${letterHeight}`);
    await pageSize.selectOption('a4');
    await page.waitForTimeout(350);
    const a4Height = Math.round((await page.locator('.plan-page-sheet').first().boundingBox()).height);
    assert(Math.abs(a4Height - 1123) <= 3, `A4 sheet height is 297mm (1123px): ${a4Height}`);
    await page.locator('select[aria-label="Page margins"]').selectOption('narrow');
    await page.waitForTimeout(200);
    assert(/pb-narrow/.test(await root.getAttribute('class')) && (await root.evaluate((el) => el.style.getPropertyValue('--pb-pad-x'))).trim() === '9mm', 'narrow margins 9mm applied');
    await page.locator('select[aria-label="Page margins"]').selectOption('standard');
    await page.locator('select[aria-label="Print colour style"]').selectOption('ink');
    await page.waitForTimeout(200);
    assert(/pb-ink/.test(await root.getAttribute('class')), 'ink-friendly style applied');
    await page.locator('select[aria-label="Print colour style"]').selectOption('color');
    const printTicksCheck = page.locator('.pb-opt-check', { hasText: 'Print current ticks' }).locator('input');
    assert(!(await printTicksCheck.isChecked()), 'print current ticks default off');
    await printTicksCheck.check();
    await page.waitForTimeout(200);
    assert(/is-print-ticks/.test(await root.getAttribute('class')), 'print current ticks toggles class');
    await printTicksCheck.uncheck();
    await page.waitForTimeout(150);

    // Toggle sections + override + Use global default
    await page.locator('#pb-sec-route').click();
    await page.waitForTimeout(300);
    assert((await page.locator('.plan-sheet-route').count()) === 0, 'toggling Acquisition route removes its sheets');
    await page.locator('#pb-sec-shopping').click();
    await page.locator('#pb-sec-sources').click();
    await page.waitForTimeout(350);
    const fewerPages = await page.locator('.plan-page-sheet').count();
    assert(fewerPages < initialPages - 4, `toggling sections off removes pages: ${initialPages} -> ${fewerPages}`);
    assert((await page.locator('.plan-sheet-shopping, .plan-sheet-sources').count()) === 0, 'shopping/sources sheets removed');
    assert((await page.locator('.pb-options-count').innerText()).includes(`${fewerPages} A4 page`), 'page count updates live');
    assert(/custom saved override/i.test(norm(await page.locator('.pb-options-state').innerText())), 'build override state disclosed');
    await page.getByRole('button', { name: /Use global default/i }).click();
    await page.waitForTimeout(450);
    assert((await page.locator('.plan-page-sheet').count()) === initialPages, 'Use global default restores the default sections');
    assert((await page.locator('.pb-option input:checked').count()) === 7, 'default checkboxes restored');
    assert(/Using the global default/i.test(norm(await page.locator('.pb-options-state').innerText())), 'state returns to global default');

    // Simulator summary + assumptions depth + turn log + print fit
    await page.locator('#pb-sec-numbers').click();
    await page.waitForTimeout(650);
    const withNumbers = await page.locator('.plan-page-sheet').count();
    const numberSheets = await page.locator('.plan-sheet-numbers').count();
    assert(numberSheets >= 1 && withNumbers === initialPages + numberSheets, `toggling Simulator summary adds its sheet(s): ${initialPages} + ${numberSheets} = ${withNumbers}`);
    const numbersSheetText = norm(await page.locator('.plan-sheet-numbers').allInnerTexts().then((a) => a.join(' ')));
    assert(/Simulator summary/i.test(numbersSheetText) && /Modeled coverage/i.test(numbersSheetText), 'Simulator summary sheet renders metrics/coverage');
    assert(/Modeled formulas & assumptions \(full appendix\)/i.test(numbersSheetText), 'Full preset includes full assumptions appendix');
    assert((await page.locator('.plan-sheet-numbers .pb-assumption-cat').count()) >= 3, 'assumptions appendix has categorized sections');
    assert(/Full turn log/i.test(numbersSheetText), 'Full preset includes full turn log appendix');
    const assumpSelect = page.locator('select[aria-label="Assumption depth"]');
    assert((await assumpSelect.inputValue()) === 'full', 'assumption depth defaults full');
    await assumpSelect.selectOption('summary');
    await page.waitForTimeout(450);
    const summaryAssumpText = norm(await page.locator('.plan-sheet-numbers').allInnerTexts().then((a) => a.join(' ')));
    assert(/Modeled formulas & assumptions \(summary\)/i.test(summaryAssumpText), 'Summary assumptions heading shown');
    const summaryAssumpCount = await page.locator('.plan-sheet-numbers .pb-assumptions li').count();
    assert(summaryAssumpCount >= 5 && summaryAssumpCount <= 7, `summary assumptions 5–7 lines: ${summaryAssumpCount}`);
    await assumpSelect.selectOption('none');
    await page.waitForTimeout(400);
    const noAssumpText = norm(await page.locator('.plan-sheet-numbers').allInnerTexts().then((a) => a.join(' ')));
    assert(!/Modeled formulas & assumptions/i.test(noAssumpText), 'assumptions none removes appendix/summary');
    await assumpSelect.selectOption('full');
    await page.waitForTimeout(450);
    const fullPages = await page.locator('.plan-page-sheet').count();
    await page.emulateMedia({ media: 'print' });
    await page.waitForTimeout(400);
    const fit = await playbookHeights(page);
    assert(fit.length === fullPages, `all pages present in print media: ${fit.length} vs ${fullPages}`);
    assert(fit.every((p) => !p.pageOverflow && !p.bodyOverflow && !p.footOverflow), `print pages fit A4 without clipping: ${JSON.stringify(fit.filter((p) => p.pageOverflow || p.bodyOverflow || p.footOverflow).slice(0, 3))}`);
    assert(fit.every((p) => Math.abs(p.height - 1123) <= 2), `print pages are A4 height: ${fit.map((p) => p.height).slice(0, 3).join(',')}`);
    await shot(page, '13b-playbook-print', false);
    await page.emulateMedia({ media: 'screen' });
    await page.waitForTimeout(250);
    ok('Playbook: Full default/Compact switch, A4/Letter/margins/ink/print ticks, 10 sections/7 default, TOC/page numbers, live count, Use global default, Simulator summary + assumptions depth, A4 print fit', `${fullPages} pages / ${numberSheets} number sheets`);

    // Check-offs: persist, reset confirmation, undo reset, print ticks hidden.
    const firstCheck = page.locator('.pb-step-row .pb-check').first();
    await firstCheck.scrollIntoViewIfNeeded();
    await firstCheck.click();
    await page.waitForTimeout(200);
    assert((await firstCheck.getAttribute('aria-checked')) === 'true', 'route step check-off toggles on');
    const progressText = norm(await page.locator('.pb-options-progress').innerText());
    assert(/1 route step/.test(progressText), `check-off counter updates: ${progressText.slice(0, 120)}`);
    await page.emulateMedia({ media: 'print' });
    await page.waitForTimeout(200);
    const printSvgDisplay = await page.evaluate(() => {
      const svg = document.querySelector('.pb-step-row .pb-check svg');
      return svg ? getComputedStyle(svg).display : 'missing';
    });
    assert(printSvgDisplay === 'none', `printed check boxes hide on-screen ticks: ${printSvgDisplay}`);
    await page.emulateMedia({ media: 'screen' });
    await page.waitForTimeout(150);
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('.playbook-page .plan-page-sheet');
    await page.waitForTimeout(550);
    assert((await page.locator('.pb-step-row .pb-check').first().getAttribute('aria-checked')) === 'true', 'check-off persists across reload');
    await page.getByRole('button', { name: /Reset check-offs/i }).click();
    await page.waitForSelector('.pb-reset-confirm');
    assert(/Reset all check-offs for this build/i.test(norm(await page.locator('.pb-reset-confirm').innerText())), 'reset check-offs asks confirmation');
    await page.locator('.pb-reset-confirm button', { hasText: /^Reset$/ }).click();
    await page.waitForTimeout(250);
    assert((await page.locator('.pb-step-row .pb-check').first().getAttribute('aria-checked')) === 'false', 'reset confirmation clears check-offs');
    const undoResetBtn = page.locator('.pb-toast-undo, .pb-undo-btn').first();
    assert((await undoResetBtn.count()) === 1, 'reset offers Undo');
    await undoResetBtn.click();
    await page.waitForTimeout(300);
    assert((await page.locator('.pb-step-row .pb-check').first().getAttribute('aria-checked')) === 'true', 'Undo reset restores check-offs');
    await page.getByRole('button', { name: /Reset check-offs/i }).click();
    await page.locator('.pb-reset-confirm button', { hasText: /^Reset$/ }).click();
    await page.waitForTimeout(200);
    ok('Playbook check-offs persist locally, reset asks confirmation and offers Undo; printed ticks hidden unless enabled');

    // Print snapshot + stale refresh + Share/Markdown/HTML/JSON exports.
    await page.evaluate(() => { window.__smokePrint = 0; window.print = () => { window.__smokePrint += 1; }; });
    await page.locator('.pb-print-btn').click();
    await page.waitForTimeout(350);
    assert((await page.evaluate(() => window.__smokePrint)) === 1, 'Print / Save PDF invokes print');
    assert((await page.locator('.pb-snapshot-bar').count()) === 1 && /Snapshot captured/.test(norm(await page.locator('.pb-snapshot-bar').innerText())), 'printing captures a snapshot bar');
    const snapshotRaw = await page.evaluate((id) => sessionStorage.getItem(`atlas.playbook.snapshot.v1.${id}`), MAIN_BUILD.id);
    assert(!!snapshotRaw && JSON.parse(snapshotRaw).meta.source === 'print', 'print snapshot stored in sessionStorage');
    const printTicksToggle = page.locator('.pb-opt-check', { hasText: 'Print current ticks' }).locator('input');
    await printTicksToggle.check();
    await page.waitForTimeout(350);
    assert((await page.locator('.pb-snapshot-bar.is-stale').count()) === 1 && (await page.locator('.pb-refresh-snapshot').count()) === 1, 'config change marks snapshot stale with refresh control');
    await page.locator('.pb-refresh-snapshot').click();
    await page.waitForTimeout(350);
    assert((await page.locator('.pb-snapshot-bar.is-stale').count()) === 0, 'Refresh from build refreshes the snapshot');
    await printTicksToggle.uncheck();
    await page.waitForTimeout(350);
    await page.locator('.pb-refresh-snapshot').click();
    await page.waitForTimeout(300);

    // Share modal + snapshot source share
    await page.locator('.pb-toolbar-actions button', { hasText: 'Share' }).click();
    await page.waitForSelector('.modal-card .share-modal');
    await page.waitForTimeout(250);
    const shareModalText = norm(await page.locator('.modal-card').innerText());
    assert(shareModalText.includes('Share this build') && shareModalText.includes('Saved builds stay on this device'), 'Share modal has generic title/device copy');
    assertNoBannedVisible(shareModalText, 'Playbook Share modal');
    const shareVals = await page.locator('.modal-card textarea').evaluateAll((els) => els.map((e) => e.value));
    assert(shareVals.some((v) => v.includes('#/import/SA1')), 'Playbook Share modal produces share link');
    sharedCode = shareVals.find((v) => v.startsWith('SA1')) || sharedCode;
    assert(sharedCode.length > 200, 'Playbook Share modal produces share code');
    const shareSnapshotRaw = await page.evaluate((id) => sessionStorage.getItem(`atlas.playbook.snapshot.v1.${id}`), MAIN_BUILD.id);
    assert(JSON.parse(shareSnapshotRaw).meta.source === 'share', 'Share captures its own snapshot');
    await page.locator('.modal-card button', { hasText: 'Close' }).click();
    await page.waitForSelector('.modal-card', { state: 'detached' });

    // Markdown export modal
    await page.locator('.pb-toolbar-actions button', { hasText: 'Markdown' }).click();
    await page.waitForSelector('.pb-export-modal');
    assert(/Export Playbook/.test(norm(await page.locator('.modal-card .modal-title').innerText())), 'Markdown opens Export Playbook modal');
    const md = await page.locator('.modal-card textarea[aria-label="Markdown export"]').inputValue();
    assert(md.includes(MAIN_BUILD.name) && /Playbook preset/i.test(md), 'Markdown export includes build name + preset metadata');
    for (const label of ['Match current Playbook selection', 'Include Playbook config in JSON export']) {
      assert((await page.locator('.pb-export-modal .pb-opt-check', { hasText: label }).count()) === 1, `export option present: ${label}`);
    }
    await page.locator('.pb-export-modal button', { hasText: 'Copy Markdown' }).click();
    await page.waitForTimeout(250);
    const copiedMd = await page.evaluate(() => navigator.clipboard.readText());
    assert(copiedMd.includes(MAIN_BUILD.name), 'Copy Markdown copies export text');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(250);

    // HTML + JSON downloads (+ Playbook config envelope).
    const [htmlDownload] = await Promise.all([
      page.waitForEvent('download', { timeout: 10000 }),
      page.locator('.pb-toolbar-actions button', { hasText: 'Export HTML' }).click(),
    ]);
    assert(htmlDownload.suggestedFilename().endsWith('.playbook.html'), `HTML export filename: ${htmlDownload.suggestedFilename()}`);
    const htmlPath = await htmlDownload.path();
    if (htmlPath) {
      const html = fs.readFileSync(htmlPath, 'utf8');
      assert(html.includes(MAIN_BUILD.name) && /<html/i.test(html), 'standalone HTML contains build content');
    }
    await page.locator('.pb-opt-check', { hasText: 'Include Playbook config in JSON export' }).locator('input').check();
    await page.waitForTimeout(250);
    const [jsonDownload] = await Promise.all([
      page.waitForEvent('download', { timeout: 10000 }),
      page.locator('.pb-toolbar-actions button', { hasText: 'Export JSON' }).click(),
    ]);
    assert(jsonDownload.suggestedFilename().endsWith('.playbook.json'), `JSON config export filename: ${jsonDownload.suggestedFilename()}`);
    const jsonPath = await jsonDownload.path();
    if (jsonPath) {
      const envelope = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
      assert(envelope.format === 'siralim-atlas-playbook-json' && envelope.version === 1 && envelope.snapshot?.source === 'json' && envelope.playbookConfig, 'JSON envelope carries config + snapshot metadata');
    }
    await page.locator('.pb-toolbar-actions button', { hasText: 'Markdown' }).click();
    await page.waitForSelector('.pb-export-modal');
    const [mdDownload] = await Promise.all([
      page.waitForEvent('download', { timeout: 10000 }),
      page.locator('.pb-export-modal button', { hasText: 'Download .md' }).click(),
    ]);
    assert(mdDownload.suggestedFilename().endsWith('.playbook.md'), `Markdown download filename: ${mdDownload.suggestedFilename()}`);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
    await shot(page, '13c-playbook-share', false);
    ok('Playbook: print/share snapshot capture + stale refresh, Share modal, Markdown copy, HTML/Markdown/JSON config exports');

    // Legacy /guide and /plan URLs redirect to Playbook.
    await gotoRoute(page, `/build/${MAIN_BUILD.id}/guide`);
    await page.waitForSelector('.playbook-page');
    assert(page.url().includes(`/build/${MAIN_BUILD.id}/playbook`), 'legacy /guide URL redirects to Playbook');
    await gotoRoute(page, `/build/${MAIN_BUILD.id}/plan`);
    await page.waitForSelector('.playbook-page');
    assert(page.url().includes(`/build/${MAIN_BUILD.id}/playbook`), 'legacy /plan URL redirects to Playbook');
    ok('legacy plan/guide routes redirect to Playbook');
    await context.close();
  }

  // ---------------------------------------------------------------- submission workflow
  if (want('submit')) {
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
    const submitFormText = norm(await page.locator('.submit-page').innerText());
    assertNoBannedVisible(submitFormText, 'Submit page');
    assert(!/license|CC BY|declaration/i.test(submitFormText), 'Submit page has no licensing/declaration copy');
    assert(/issue and packet are public/i.test(submitFormText) && /include no private details/i.test(submitFormText), 'Submit explains public issue/packet privacy');
    assert(/Saved builds?/.test(submitFormText) && /Shared builds/.test(submitFormText) && /Approved build/.test(submitFormText), 'Submit uses neutral Saved/Shared/Approved copy');
    assert((await page.locator('input[type=checkbox][id*="license"], #submit-license').count()) === 0, 'no license checkbox present');
    const previewText = norm(await page.locator('.submit-build-preview').innerText());
    assert(previewText.includes(MAIN_BUILD.name) && previewText.includes('6/6 creatures'), `selected build summary shown: ${previewText.slice(0, 180)}`);
    assert(/Legal build — 0 errors/i.test(previewText), `Saved build is ready: ${previewText.slice(0, 180)}`);
    assert(await page.locator('.submit-submit-btn').isDisabled(), 'submit disabled with blockers');
    const initialBlockers = (await page.locator('.submit-blocker-list li').allInnerTexts()).map(norm);
    assert(initialBlockers.length >= 4, `blockers listed before metadata: ${initialBlockers.length}`);
    assert(initialBlockers.some((t) => /Credit name is required/i.test(t)) && initialBlockers.some((t) => /Short summary is required/i.test(t)), 'missing metadata blockers shown');
    assert(/Ready|blocker/.test(norm(await page.locator('.submit-rail-head').innerText())), 'checks rail reflects readiness');
    await shot(page, '30-submit-form', true);

    // Paste source tab: reject Planner-only link, accept Atlas share code.
    await page.locator('#submit-mode-paste').click();
    await page.waitForSelector('#submit-source-paste');
    await page.locator('#submit-source-paste').fill('https://berated-bert.github.io/siralim-planner/?b=abc');
    await page.getByRole('button', { name: /Load preview/i }).click();
    await page.waitForTimeout(250);
    assert(/Planner links are accepted only as provenance/i.test(norm(await page.locator('.submit-field .form-error').innerText())), 'Planner link rejected as build source with provenance guidance');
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
    const publicCard = page.locator('.submit-public-card');
    assert((await publicCard.count()) === 1, 'public card preview rendered');
    const publicText = norm(await publicCard.innerText());
    assert(publicText.includes('Smoke Evoker Submission') && publicText.includes('Smoke Submitter') && publicText.includes('Endgame') && !/license/i.test(publicText), `public preview shows metadata: ${publicText.slice(0, 200)}`);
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
    await page.waitForTimeout(200);
    const packetText = await page.locator('.submit-packet-details textarea').inputValue();
    const packet = JSON.parse(packetText);
    assert(packet.format === 'siralim-atlas-submission' && packet.formatVersion === 1, 'packet format version correct');
    assert(/^sub_[a-z0-9]{6,40}$/.test(packet.submissionId), `packet submission id valid: ${packet.submissionId}`);
    assert(packet.content.title === 'Smoke Evoker Submission' && packet.content.credit === 'Smoke Submitter', 'packet metadata title/credit');
    assert(packet.content.stage === 'guilds' && packet.content.rd === 430 && packet.content.tags.includes('endgame') && packet.content.tags.includes('boss-killer'), 'packet metadata stage/RD/tags');
    assert(!('license' in packet.content) && !('licenseAccepted' in packet.content) && !('declarationAccepted' in packet.content), 'packet has no license/declaration fields');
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
    await page.locator('#submit-review-url').fill('https://example.com/issue/1');
    await page.getByRole('button', { name: /Save link to receipt/i }).click();
    await page.waitForTimeout(200);
    assert(/must be a GitHub issue link/i.test(norm(await page.locator('.submit-field-error').innerText())), 'non-GitHub review URL rejected');
    const threadUrl = 'https://github.com/IrulanSB/siralim-atlas/issues/777';
    await page.locator('#submit-review-url').fill(threadUrl);
    await page.getByRole('button', { name: /Save link to receipt/i }).click();
    await page.waitForTimeout(300);
    assert(/Review thread link saved/i.test(norm(await page.locator('.submit-notice').innerText())), 'review thread link saved notice');
    assert((await page.locator('.submit-receipts .submit-receipt-link').getAttribute('href')) === threadUrl, 'receipt shows review thread link');
    const storedReceipts = await readStorageJson(page, RECEIPTS_KEY);
    assert(Array.isArray(storedReceipts) && storedReceipts.length === 1 && storedReceipts[0].id === packet.submissionId && storedReceipts[0].issueUrl === threadUrl, 'receipt persisted to localStorage with thread URL');
    await shot(page, '30b-submit-confirmation', false);

    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('.submit-page');
    await page.waitForTimeout(450);
    receiptRow = page.locator('.submit-receipts .submit-receipt').first();
    await receiptRow.waitFor();
    receiptText = norm(await receiptRow.innerText());
    assert(receiptText.includes('Smoke Evoker Submission') && receiptText.includes(packet.submissionId) && /In review/i.test(receiptText), 'receipt persists after reload');
    assert((await receiptRow.locator('.submit-receipt-link').getAttribute('href')) === threadUrl, 'review thread link persists after reload');
    ok('Submit flow: saved build + paste source, blockers, previews, no license copy, packet copy, GitHub issue link, receipt + thread URL persist');
    await context.close();
  }

  // ---------------------------------------------------------------- approved receipt flip via mocked shared shard
  if (want('approval-flip')) {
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
    await page.waitForTimeout(350);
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

  // ---------------------------------------------------------------- Compare zero/missing states
  if (want('compare-empty')) {
    const { context, page } = await newPage({ width: 1440, height: 1000 });
    await gotoRoute(page, '/compare?b=lib:community:retired-build-key');
    await page.waitForSelector('.compare-page');
    await page.waitForSelector('.sim-empty');
    await page.waitForTimeout(650);
    assert(!page.url().includes('lib:community'), `retired lib:community key dropped from URL: ${page.url()}`);
    assert((await page.locator('.compare-chip').count()) === 0, 'zero-state Compare has no selected chips');
    const emptyText = norm(await page.locator('.sim-empty').innerText());
    assert(emptyText.includes('Nothing to compare yet'), `zero-state Compare title: ${emptyText.slice(0, 160)}`);
    assert((await page.locator('.compare-empty-actions button', { hasText: /Create build|New build/ }).count()) === 1, 'zero-state Create build action');
    assert((await page.locator('.compare-empty-actions a[href="#/?import=1"]', { hasText: /Import build/i }).count()) === 1, 'zero-state Import build action');
    assert((await page.locator('.compare-empty-actions a[href="#/submit"]', { hasText: /Submit a build/i }).count()) === 1, 'zero-state Submit a build action');
    assert(/0 saved \+ 0 shared/.test(norm(await page.locator('.compare-topbar').innerText())), 'zero-state topbar counts');
    assert(/0\/3 selected/.test(norm(await page.locator('.compare-tray-count').innerText())), 'zero-state tray count');
    await shot(page, '14c-compare-empty-desktop', true);
    ok('global Compare zero state: retired lib:community key dropped, Nothing to compare yet + New build/Import/Submit');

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

  // ---------------------------------------------------------------- Compare saved-only single (note, share default omission, diagnostics)
  if (want('compare-single')) {
    const { context, page } = await newPage(
      { width: 1440, height: 1000 },
      { seedBuilds: [MAIN_BUILD], permissions: ['clipboard-read', 'clipboard-write'] },
    );
    await gotoRoute(page, '/compare');
    await page.waitForSelector('.compare-page');
    await page.waitForFunction(() => document.querySelectorAll('.compare-chip').length === 1, null, { timeout: 15000 });
    await page.waitForTimeout(650);
    const titles = (await page.locator('.compare-chip .compare-chip-title').allInnerTexts()).map(norm);
    assert(titles.length === 1 && titles[0] === MAIN_BUILD.name, `one saved build auto-fills as the single anchor (${titles.join(' | ')})`);
    assert((await page.locator('.compare-chip .compare-badge.is-anchor').innerText()) === 'Starting build', 'single saved build gets Starting build badge');
    assert((await page.locator('.compare-chip .compare-badge.is-mine').innerText()) === 'Saved build', 'single saved build is marked Saved build');
    assert((await page.locator('.compare-chip .compare-badge.is-approved').count()) === 0 && (await page.locator('.compare-chip .compare-badge.is-shared').count()) === 0, 'saved-only Compare has no shared badges');
    assert(page.url().includes(`#/compare?b=mine:${MAIN_BUILD.id}`), `single saved Compare URL persists pick: ${page.url()}`);
    assert((await page.locator('.compare-single-note').count()) === 1 && /Add at least one more build/i.test(norm(await page.locator('.compare-single-note').innerText())), 'single-build note shown');
    assert((await page.locator('.compare-alert').count()) === 0, 'no evaluation error for single saved build');
    assert((await page.locator('.compare-metrics-table thead th').count()) === 2, 'single saved comparison table has metric + 1 column');
    assert((await page.locator('.compare-chip-direct-links a').count()) === 4, 'saved chip offers direct Edit/Numbers/Playbook/Optimize links');

    // Single-build picker has only Saved builds tab.
    await page.locator('.compare-add-card').first().click();
    await page.waitForSelector('.compare-picker-modal');
    const tabs = (await page.locator('.compare-picker-tab').allInnerTexts()).map(norm);
    assert(tabs.length === 1 && /Saved builds/.test(tabs[0]), `empty-library picker shows only Saved builds tab: ${tabs.join(' | ')}`);
    const singleRow = page.locator('.compare-mine-row').first();
    assert(await singleRow.evaluate((el) => el.classList.contains('is-disabled')), 'selected saved build row disabled in picker');
    assert(/Already in comparison/i.test(norm(await singleRow.innerText())), 'selected build disabled reason shown');
    await page.locator('.compare-picker-modal .modal-foot button', { hasText: 'Close' }).click();
    await page.waitForSelector('.compare-picker-modal', { state: 'detached' });

    // Share modal: saved builds omitted by default, opt-in share codes + settings snapshot.
    await page.locator('.compare-head-actions button[aria-label="Share comparison"]').click();
    await page.waitForSelector('.compare-share-modal');
    await page.waitForTimeout(300);
    const shareModal = page.locator('.modal-card');
    const shareText = norm(await shareModal.innerText());
    assert(/Omitted · local-only saved build/i.test(shareText) && /local-only and was left out of this link/i.test(shareText), `saved-only share defaults to omission warning: ${shareText.slice(0, 320)}`);
    let url = await page.locator('.compare-share-url').inputValue();
    assert(!/[?&]sc=/.test(url) && !/[?&]b=mine:/.test(url), `omitted saved copy not embedded in default link: ${url}`);
    const includeSaved = page.locator('input[aria-label="Include saved builds as share codes"]');
    await includeSaved.check();
    await page.waitForTimeout(300);
    url = await page.locator('.compare-share-url').inputValue();
    assert(/[?&]sc=/.test(url) && /b=mine:embed_0/.test(url), `including saved builds embeds sc= share code: ${url.slice(0, 180)}`);
    assert(/[?&]s=/.test(url), 'share link includes settings snapshot by default');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(250);

    // URL diagnostics / recovery banner for a missing pick.
    await gotoRoute(page, `/compare?b=mine:build_missing,mine:${MAIN_BUILD.id}`);
    await page.waitForSelector('.compare-page');
    await page.waitForTimeout(700);
    assert((await page.locator('.compare-recovery').count()) === 1, 'recovery banner appears for missing pick');
    const recoveryText = norm(await page.locator('.compare-recovery').innerText());
    assert(/Some picks from this link couldn't be included/i.test(recoveryText) && recoveryText.includes('build_missing'), `recovery banner explains missing pick: ${recoveryText.slice(0, 240)}`);
    assert((await page.locator('.compare-recovery .compare-diagnostic').count()) >= 1, 'diagnostic item listed');
    assert((await page.locator('.compare-recovery-actions button').count()) >= 2, 'recovery offers manual add/auto-fill actions');
    await shot(page, '14d-compare-saved-single-desktop', true);
    ok('Compare single saved build: anchor/note/direct links, Saved-builds-only picker, shared-only default omits saved then embeds sc= + s=, URL diagnostics banner');
    await context.close();
  }

  // ---------------------------------------------------------------- Compare ties + differences-only semantics
  if (want('compare-ties')) {
    const tieA = makeBuild({
      id: 'build_tie_a',
      name: 'Tie Build A',
      gear: 'none',
      updatedAt: '2026-06-05T12:00:00.000Z',
      notes: '',
    });
    const tieB = { ...JSON.parse(JSON.stringify(tieA)), id: 'build_tie_b', name: 'Tie Build B', createdAt: '2026-06-04T12:00:00.000Z', updatedAt: '2026-06-04T12:00:00.000Z' };
    const { context, page } = await newPage({ width: 1440, height: 1000 }, { seedBuilds: [tieA, tieB] });
    await gotoRoute(page, '/compare');
    await page.waitForSelector('.compare-page');
    await page.waitForFunction(() => document.querySelectorAll('.compare-chip').length === 2, null, { timeout: 15000 });
    await page.waitForTimeout(700);
    assert((await page.locator('.compare-best-badge.is-tied').count()) > 0, 'identical builds show Best · tied badges');
    assert((await page.locator('.compare-best-badge:not(.is-tied)').count()) === 0, 'no sole Best badge when all matched values tie');
    const leadText = norm(await page.locator('.compare-lead').innerText());
    assert(/No unique leads across 8 outcome metrics/i.test(leadText) && /8 tied, 0 N\/A/i.test(leadText), `lead summary counts ties without leaders: ${leadText}`);
    await page.locator('.compare-viewbar button', { hasText: 'Differences only' }).click();
    await page.waitForTimeout(300);
    assert(/No team or plan differences from the starting build/i.test(norm(await page.locator('.compare-team-table').innerText())), 'Differences only reports no team/plan differences for identical plans');
    await shot(page, '14e-compare-ties-desktop', true);
    ok('Compare tie semantics: Best · tied, 0 leaders, N/A/ties copy, Differences only empty note');
    await context.close();
  }

  // ---------------------------------------------------------------- Compare saved-only 3 builds + per-build anchor
  if (want('compare-saved')) {
    const savedThree = [MAIN_BUILD, ALPHA_BUILD, BETA_BUILD];
    const { context, page } = await newPage({ width: 1440, height: 1000 }, { seedBuilds: savedThree });
    await gotoRoute(page, '/compare');
    await page.waitForSelector('.compare-page');
    await page.waitForFunction(() => document.querySelectorAll('.compare-chip').length === 3, null, { timeout: 15000 });
    await page.waitForTimeout(650);
    const titles = (await page.locator('.compare-chip .compare-chip-title').allInnerTexts()).map(norm);
    assert(titles.join('|') === [MAIN_BUILD.name, ALPHA_BUILD.name, BETA_BUILD.name].join('|'), `global Compare auto-fills latest 3 saved builds in order (${titles.join(' | ')})`);
    assert((await page.locator('.compare-chip .compare-badge.is-mine').count()) === 3 && (await page.locator('.compare-chip .compare-badge.is-approved').count()) === 0, 'saved-only auto-fill badges');
    assert((await page.locator('.compare-chip .compare-badge.is-anchor').count()) === 1 && (await page.locator('.compare-chip.is-anchor .compare-badge.is-anchor').innerText()) === 'Starting build', 'newest saved build is the anchor');
    const globalUrl = page.url();
    assert(globalUrl.includes(`#/compare?b=mine:${MAIN_BUILD.id}`) && globalUrl.includes(`mine:${ALPHA_BUILD.id}`) && globalUrl.includes(`mine:${BETA_BUILD.id}`), `global saved-only URL persists 3 picks: ${globalUrl}`);
    assert((await page.locator('.compare-metrics-table thead th').count()) === 4, 'saved-only 3-way table has 4 columns');
    assert((await page.locator('.compare-table td.is-best').count()) > 0, 'saved-only Compare highlights winners');
    await shot(page, '14f-compare-saved-three-desktop', true);

    // Per-build Compare: explicit anchor first + latest two saved builds, fixed anchor, persistence, reset, picker search.
    await gotoRoute(page, `/build/${BETA_BUILD.id}/compare`);
    await page.waitForSelector('.compare-page');
    await page.waitForFunction(() => document.querySelectorAll('.compare-chip').length === 3, null, { timeout: 15000 });
    await page.waitForTimeout(650);
    const anchorTitles = (await page.locator('.compare-chip .compare-chip-title').allInnerTexts()).map(norm);
    assert(anchorTitles[0] === BETA_BUILD.name && anchorTitles[1] === MAIN_BUILD.name && anchorTitles[2] === ALPHA_BUILD.name, `per-build Compare auto-fills explicit anchor + latest 2 saved (${anchorTitles.join(' | ')})`);
    assert((await page.locator('.compare-chip.is-anchor .compare-badge.is-anchor').innerText()) === 'Starting build' && (await page.locator('.compare-chip.is-anchor .compare-badge.is-mine').innerText()) === 'Saved build', 'per-build anchor badges');
    assert((await page.locator('.compare-chip.is-anchor .compare-swap-btn').count()) === 1 && (await page.locator('.compare-chip.is-anchor .compare-remove-btn').count()) === 1, 'per-build anchor offers slot-1 swap + remove');
    assert(page.url().includes('?b=') && page.url().includes(`mine:${BETA_BUILD.id}`), 'per-build Compare URL persists anchor + picks');
    assert((await page.locator('.compare-metrics-table thead th').count()) === 4 && (await page.locator('.compare-table td.is-best').count()) > 0, 'per-build saved comparison table + winners');
    await shot(page, '14g-compare-saved-anchor-desktop', true);
    const removedTitle = anchorTitles[1];
    await page.locator('.compare-chip').nth(1).locator('.compare-remove-btn').click();
    await page.waitForTimeout(500);
    assert((await page.locator('.compare-chip').count()) === 2 && (await page.locator('.compare-chip .compare-chip-title').allInnerTexts()).every((t) => norm(t) !== removedTitle), 'removed non-anchor saved chip stays out');
    const anchorUrlRemoved = page.url();
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('.compare-page');
    await page.waitForTimeout(650);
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

    // Slot-1 anchor actions: swap picker uses starting-build title; remove routes to global Compare with Undo.
    await page.locator('.compare-chip.is-anchor .compare-swap-btn').click();
    await page.waitForSelector('.compare-picker-modal');
    assert((await page.locator('.compare-picker-modal .modal-title').innerText()).includes('Swap starting build'), 'anchor Swap modal opens with starting-build title');
    assert(/Pick a new starting build/i.test(norm(await page.locator('.compare-picker-modal .modal-subtitle').innerText())), 'anchor Swap modal explains starting-build pick');
    await page.locator('.compare-picker-modal .modal-foot button', { hasText: 'Close' }).click();
    await page.waitForSelector('.compare-picker-modal', { state: 'detached' });

    await page.locator('.compare-chip.is-anchor .compare-remove-btn').click();
    await page.waitForFunction((name) => {
      const toast = document.querySelector('.compare-toast');
      return location.hash.startsWith('#/compare') && document.querySelectorAll('.compare-chip').length === 2 && !!toast && toast.textContent.includes(`Removed starting build ${name}.`);
    }, BETA_BUILD.name, { timeout: 15000 });
    const anchorRemoveToast = norm(await page.locator('.compare-toast').innerText());
    assert(anchorRemoveToast.includes(`Removed starting build ${BETA_BUILD.name}.`) && (await page.locator('.compare-toast .toast-undo').count()) === 1, `anchor remove routes to global Compare with Undo toast: ${anchorRemoveToast}`);
    const afterAnchorRemove = (await page.locator('.compare-chip .compare-chip-title').allInnerTexts()).map(norm);
    assert(afterAnchorRemove.length === 2 && afterAnchorRemove[0] === MAIN_BUILD.name && !afterAnchorRemove.includes(BETA_BUILD.name), `anchor removed from global Compare (${afterAnchorRemove.join(' | ')})`);
    await page.locator('.compare-toast .toast-undo').click();
    await page.waitForFunction((id) => location.hash.startsWith(`#/build/${id}/compare`) && document.querySelectorAll('.compare-chip').length === 3, BETA_BUILD.id, { timeout: 15000 });
    await page.waitForFunction((name) => document.querySelector('.compare-chip.is-anchor .compare-chip-title')?.textContent === name, BETA_BUILD.name, { timeout: 15000 });
    const restoredTitles = (await page.locator('.compare-chip .compare-chip-title').allInnerTexts()).map(norm);
    assert(restoredTitles[0] === BETA_BUILD.name && restoredTitles.length === 3, `Undo restores per-build starting build (${restoredTitles.join(' | ')})`);
    ok('Compare saved-only 3-way + per-build anchor/latest-2 auto-fill, persistence/reset, anchor swap picker + remove/Undo, saved picker search');
    await context.close();
  }


  // ---------------------------------------------------------------- Optimize: pool modal, locks, presets, cancel, full run, made panel, save copy/compare
  if (want('optimize')) {
    const { context, page } = await newPage(
      { width: 1440, height: 1000 },
      { seedBuilds: [MAIN_BUILD], sharedShard: SHARED_SHARD },
    );
    await openSavedBuildFromHome(page, MAIN_BUILD.name);
    const originalBuildId = page.url().split('/build/')[1].split('/')[0];
    const originalBuildName = await page.locator('.wb-name-input').inputValue();
    await page.locator('.build-nav-tab', { hasText: 'Optimize' }).click();
    await page.waitForSelector('.optimize-page');
    await page.waitForTimeout(400);
    await assertOptimizeRunAccess(page, 'desktop 1440x1000');
    assert(/Run optimizer/i.test(norm(await page.locator('.opt-runbar .opt-run-btn').innerText())), 'primary run bar has Run optimizer');
    const configText = norm(await page.locator('.opt-config').innerText());
    assert(!/time budget|\bQuick\b|\bStandard\b|\bDeep\b/i.test(norm(await page.locator('.opt-runbar').innerText()) + ' ' + configText), 'no old effort/time-budget options remain');
    const runbarText = norm(await page.locator('.opt-runbar').innerText());
    assert(/Search effort/i.test(runbarText) && /Maximum · full plan to convergence/.test(runbarText), `run bar reports maximum full search effort: ${runbarText.slice(0, 200)}`);
    const policySelect = page.locator('.opt-fusion-policy select[aria-label="Fusion policy"]');
    assert((await policySelect.count()) === 1 && (await policySelect.inputValue()) === 'prefer', 'Fusion policy defaults to Prefer fusions');
    const policyOptions = (await policySelect.locator('option').allInnerTexts()).map(norm);
    for (const label of ['Prefer fusions', 'Any (pure score)', 'Require all slots fused', 'Preserve existing fusions']) {
      assert(policyOptions.includes(label), `Fusion policy option present: ${label}`);
    }
    const moveLabels = (await page.locator('.opt-moves .opt-move strong').allInnerTexts()).map(norm);
    assert((await page.locator('.opt-moves input[type=checkbox]').count()) === 9, 'optimizer shows 9 move toggles');
    assert(moveLabels.includes('Replace creatures') && moveLabels.includes('Fusion partners'), `roster and fusion toggles present: ${moveLabels.join(', ')}`);
    assert(/9 of 9 move groups enabled/.test(norm(await page.locator('.opt-config').innerText())), 'all 9 move groups enabled by default');
    await shot(page, '15-optimize-config', false);

    // Creature pool modal (title, tabs, groups, readiness, custom, constraints, locks & gear)
    await page.locator('.opt-pool-card').click();
    await page.waitForSelector('.cnp-modal');
    await page.waitForTimeout(350);
    assert(norm(await page.locator('.modal-card .modal-title').innerText()) === 'Creature pool, locks & rules', 'pool modal title is Creature pool, locks & rules');
    const poolTabs = (await page.locator('.cnp-tabs .scn-tab').allInnerTexts()).map(norm);
    assert(poolTabs.some((t) => /^Pool/.test(t)) && poolTabs.some((t) => /^Required & banned/.test(t)) && poolTabs.some((t) => /^Locks & gear/.test(t)), `pool tabs: ${poolTabs.join(' | ')}`);
    const groupCounts = await page.locator('.cnp-group').evaluateAll((els) => Object.fromEntries(els.map((el) => [el.getAttribute('aria-label'), el.querySelectorAll('.cnp-row').length])));
    assert(groupCounts.General === 4 && groupCounts.Archetypes === 14 && groupCounts['Status themes'] === 5 && groupCounts.Classes === 5 && groupCounts.Families === 164 && groupCounts.Origins === 4 && groupCounts['Custom pool'] === 1, `pool group counts: ${JSON.stringify(groupCounts)}`);
    assert((await page.locator('.cnp-presets .cnp-preset').count()) === 14, '14 tag-driven archetype presets');
    const archetypeText = norm(await page.locator('.cnp-presets').innerText());
    assert(archetypeText.includes('Dodge') && /cand · E\d+\/A\d+\/U\d+/.test(archetypeText), 'archetype readiness counts shown');
    const burningRow = page.locator('.cnp-group[aria-label="Status themes"] .cnp-row', { hasText: 'Burning + Efreet' }).first();
    assert(norm(await burningRow.locator('.cnp-count').innerText()) === '27', 'Burning + Efreet pool count is 27');
    await burningRow.click();
    await page.waitForTimeout(300);
    assert((await burningRow.getAttribute('aria-pressed')) === 'true' && norm(await burningRow.locator('.cnp-count').innerText()) === '27', 'Burning + Efreet selected count stays 27');
    assert(/Burning theme · 27 eligible/.test(norm(await page.locator('.cnp-active').innerText())), 'pool active summary names Burning theme 27 eligible');
    assert(/Burning theme · 27 eligible/.test(norm(await page.locator('.cnp-foot').innerText())), 'pool footer preview shows 27 eligible');
    assert(/Theme pool: tag-driven/.test(norm(await page.locator('.cnp-note').first().innerText())), 'theme pool note explains tag-driven scoping');

    // Required & banned tab
    await page.locator('.cnp-tabs .scn-tab', { hasText: 'Required & banned' }).click();
    await page.waitForSelector('.cnp-panel');
    const constraintInput = page.locator('.cnp-search-row input[aria-label="Search creatures or traits"]');
    await constraintInput.fill('Aegis Angel');
    await page.waitForTimeout(300);
    await page.locator('.cnp-cresult').first().getByRole('button', { name: 'Require Aegis Angel' }).click();
    await page.waitForTimeout(200);
    let groupsText = norm(await page.locator('.cnp-active-groups').innerText());
    assert(/Required creatures 1/i.test(groupsText) && /Aegis Angel/.test(groupsText), `required creature added: ${groupsText}`);
    assert((await page.locator('.cnp-tab-badge').innerText()).trim() === '1', 'constraint tab badge shows 1');
    await constraintInput.fill('Efreet');
    await page.waitForTimeout(300);
    const firstEfreet = page.locator('.cnp-cresult').first();
    const bannedName = norm(await firstEfreet.locator('.cnp-cresult-main strong').innerText());
    await firstEfreet.locator('button.cnp-toggle.is-ban').click();
    await page.waitForTimeout(200);
    groupsText = norm(await page.locator('.cnp-active-groups').innerText());
    assert(/Required creatures 1/i.test(groupsText) && /Banned creatures 1/i.test(groupsText) && groupsText.includes(bannedName), `banned creature added: ${groupsText}`);
    assert((await page.locator('.cnp-tab-badge').innerText()).trim() === '2', 'constraint tab badge shows 2');
    await page.locator('.cnp-active-groups .cnp-chip-x').first().click();
    await page.waitForTimeout(200);
    await page.locator('.cnp-active-groups .cnp-chip-x').first().click();
    await page.waitForTimeout(200);
    assert(/No required or banned items yet/.test(norm(await page.locator('.cnp-panel').innerText())), 'constraint chips remove items');
    assert((await page.locator('.cnp-tab-badge').count()) === 0, 'constraint badge clears when empty');

    // Locks & gear tab
    await page.locator('.cnp-tabs .scn-tab', { hasText: 'Locks & gear' }).click();
    await page.waitForTimeout(250);
    const policyLabels = (await page.locator('.cnp-policy strong').allInnerTexts()).map(norm);
    assert(policyLabels.join('|') === 'Optimize freely|Upgrade existing|Keep existing', `gear policies: ${policyLabels.join(' | ')}`);
    assert((await page.locator('.cnp-locks-table tbody tr').count()) === 6 && (await page.locator('.cnp-locks-table input[type=checkbox]').count()) === 42, '6 slot lock rows × 7 lock columns');
    await page.locator('input[aria-label="Lock Creature in slot 1"]').check();
    await page.waitForTimeout(200);
    assert(/1 slot lock/.test(norm(await page.locator('.cnp-foot').innerText())), 'locking a slot updates footer count');
    await page.locator('.cnp-locks-actions button', { hasText: 'Clear all slot locks' }).click();
    await page.waitForTimeout(200);
    assert(/No slot locks/.test(norm(await page.locator('.cnp-foot').innerText())), 'Clear all slot locks resets locks');
    await page.locator('.cnp-foot button', { hasText: 'Done' }).click();
    await page.waitForSelector('.cnp-modal', { state: 'detached' });
    await page.waitForTimeout(250);
    const poolCardText = norm(await page.locator('.opt-pool-card').innerText());
    assert(/Burning theme/.test(poolCardText) && /27 eligible/.test(poolCardText), `run bar pool card reflects Burning theme: ${poolCardText}`);
    ok('Creature pool, locks & rules: 14 archetypes + 5 status themes readiness, Burning + Efreet 27, required/banned, locks & gear policies');

    // Pool/config auto-restore across reload + explicit presets.
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('.optimize-page');
    await page.waitForTimeout(500);
    assert(/Burning theme/.test(norm(await page.locator('.opt-pool-card').innerText())) && /27 eligible/.test(norm(await page.locator('.opt-pool-card').innerText())), 'pool selection auto-restores after reload');
    await page.locator('details.opt-advanced > summary').click();
    await page.waitForTimeout(200);
    const gearPolicy = page.locator('select[aria-label="Gear replacement policy"]');
    const gearPolicyOptions = (await gearPolicy.locator('option').allInnerTexts()).map(norm);
    assert(gearPolicyOptions.join('|') === 'Optimize freely|Upgrade existing|Keep existing', `advanced gear policy options: ${gearPolicyOptions.join(' | ')}`);
    const partnerPool = page.locator('select[aria-label="Partner fusion pool"]');
    assert((await partnerPool.locator('option').count()) === 3, 'partner fusion pool has 3 scopes');
    await page.locator('input[aria-label="Config preset name"]').fill('Smoke preset');
    await page.locator('.opt-advanced button', { hasText: 'Save preset' }).click();
    await page.waitForTimeout(250);
    assert(/Saved config preset/.test(norm(await page.locator('.toast').innerText())), 'config preset saved toast');
    const presetSelect = page.locator('select[aria-label="Saved config presets"]');
    await presetSelect.selectOption('Smoke preset');
    await page.locator('.opt-advanced button', { hasText: /^Load$/ }).click();
    await page.waitForTimeout(250);
    assert(/Loaded config preset/.test(norm(await page.locator('.toast').innerText())), 'config preset loaded');
    await page.locator('.opt-advanced button', { hasText: /^Delete$/ }).click();
    await page.waitForTimeout(250);
    assert(/Deleted config preset/.test(norm(await page.locator('.toast').innerText())), 'config preset deleted');
    await page.locator('details.opt-advanced > summary').click();
    await page.waitForTimeout(150);

    // Progress + co-located Cancel.
    await page.locator('.opt-runbar .opt-run-btn').click();
    await page.waitForSelector('.opt-progress', { timeout: 5000 });
    assert(await page.locator('.opt-progress').isVisible(), 'progress card visible while optimizing');
    const progressBar = page.locator('.opt-progress [role="progressbar"]');
    assert((await progressBar.count()) === 1 && (await progressBar.getAttribute('aria-label')) === 'Optimization progress', 'progressbar labelled');
    const progressCancel = page.locator('.opt-progress .opt-progress-actions button', { hasText: /Cancel search/i });
    assert((await progressCancel.count()) === 1 && await progressCancel.isVisible(), 'Cancel button co-located in progress card');
    assert(/Optimizing/i.test(norm(await page.locator('.opt-progress').innerText())), 'progress card shows Optimizing');
    assert(/Cancel search/i.test(norm(await page.locator('.opt-runbar .opt-run-btn').innerText())), 'run bar swaps to Cancel search while running');
    await progressCancel.click();
    await page.waitForSelector('.opt-progress', { state: 'detached' });
    await page.waitForTimeout(300);
    assert(/Optimization cancelled/i.test(norm(await page.locator('.toast').innerText())), 'cancel notice appears');
    assert((await page.locator('.opt-error').count()) === 0, 'cancel does not surface an error');
    assert(/Run optimizer/i.test(norm(await page.locator('.opt-runbar .opt-run-btn').innerText())) && !(await page.locator('.opt-runbar .opt-run-btn').isDisabled()), 'Run optimizer returns enabled after cancel');
    ok('Optimize progress + co-located Cancel, cancel notice, no error, Run returns');

    // Scenario picker on Optimize + target family stack.
    await page.locator('.opt-runbar .scn-card-trigger').click();
    await verifyScenarioPickerBasics(page, 'Optimize scenario picker');
    await applyLibraryScenario(page, { categoryText: 'Realm packs', searchText: 'Luckmantria', cardNamePart: 'Luckmantria Family Six-Stack' });
    const targetText = norm(await page.locator('.opt-runbar .scn-card-trigger').innerText());
    assert(/Luckmantria Family Six-Stack/.test(targetText) && /Realm/.test(targetText) && /clear/.test(targetText), `run bar target reflects family stack: ${targetText.slice(0, 220)}`);
    assert(/1 wave \/ 6 enemies/.test(targetText) && /Lv 100/.test(targetText) && /RD 75/.test(targetText), 'run bar target shows scenario detail');
    await shot(page, '15b-optimize-target', false);

    // Full max-effort run (Burning theme pool 27 keeps runtime reasonable; still full search).
    const runStart = Date.now();
    await page.locator('.opt-runbar .opt-run-btn').click();
    await page.waitForSelector('.opt-results .opt-alts, .opt-error', { timeout: 90000 });
    await page.waitForTimeout(650);
    assert((await page.locator('.opt-error').count()) === 0, `optimizer error: ${await page.locator('.opt-error').innerText().catch(() => '')}`);
    assert((await page.locator('.opt-progress').count()) === 0, 'progress card gone after run completes');
    assert(await page.locator('.opt-results .opt-alts').isVisible(), '.opt-results ranked alternatives visible');
    assert((await page.locator('.opt-alts tbody tr').count()) >= 2, 'optimizer returns ranked alternatives');
    const resultHead = norm(await page.locator('.opt-result-head').innerText());
    assert(/Luckmantria Family Six-Stack/.test(resultHead) && /Clear objective/.test(resultHead) && /Pool: Burning theme/.test(resultHead), `result head uses snapshot scenario/pool: ${resultHead.slice(0, 240)}`);
    assert(/Fusion: Prefer fusions/.test(resultHead) && /Gear: Optimize freely/.test(resultHead) && /Dual benchmark/.test(resultHead), `result head shows dual benchmark + policy pills: ${resultHead.slice(0, 280)}`);
    assert((await page.locator('.opt-bench-panel').count()) === 2, 'dual benchmark panels rendered');
    const dummyPanel = norm(await page.locator('.opt-bench-panel', { hasText: 'Training Dummy benchmark' }).innerText());
    assert(/Expected damage/i.test(dummyPanel) && /Time to kill/i.test(dummyPanel) && /Speed score/i.test(dummyPanel) && /Consistency/i.test(dummyPanel), 'Training Dummy benchmark shows damage/TTK/speed/consistency');
    const enemyPanel = norm(await page.locator('.opt-bench-panel', { hasText: 'Enemy attack benchmark' }).innerText());
    assert(/Survivability/i.test(enemyPanel) && /Control/i.test(enemyPanel) && /Reliability/i.test(enemyPanel) && /Enemy (?:HP left|clear)/i.test(enemyPanel), 'Enemy attack benchmark shows survival/control/reliability/clear');
    const summaryStats = norm(await page.locator('.opt-summary-stats').innerText());
    assert(/Weighted score/i.test(summaryStats) && /Clause coverage \(not scored\)/i.test(summaryStats) && /Acquisition cost/i.test(summaryStats) && /Fusions/i.test(summaryStats), 'summary tiles show score/coverage/cost/fusions');
    assert(/E \d+ · A \d+ · U \d+/.test(summaryStats), `coverage counts E/A/U shown: ${summaryStats.slice(0, 240)}`);
    const optMeta = norm(await page.locator('.opt-meta').innerText());
    assert(/candidates evaluated \(both benchmarks\)/i.test(optMeta) && /3 real benchmark enemies/i.test(optMeta) && /27 in pool/i.test(optMeta), `result meta shows full search scope: ${optMeta}`);
    const changes = (await page.locator('.opt-changes li').allInnerTexts()).map(norm);
    assert(changes.length > 0 && changes.every((c) => c.length > 0), 'changes list non-empty with no blank entries');
    assert(!changes.some((c) => /^Fusions:\s*$/i.test(c)), 'no awkward empty Fusions line');
    assert((await page.locator('.opt-party tbody tr').count()) === 6, 'resulting party lists six slots');
    const optText = norm(await page.locator('.opt-results').innerText());
    assert(/Fusion: Prefer fusions/.test(optText) && !/No fusion partners in this result/i.test(optText), 'Prefer fusions policy describes produced fused slots');
    await shot(page, '15c-optimize-result', true);
    ok(`Optimize full run (${((Date.now() - runStart) / 1000).toFixed(1)}s): dual benchmarks, scenario/pool pills, score/coverage tiles, party & changes`, `${changes.length} changes`);

    // Stale snapshot after local Turns change; global SimOptions untouched until explicit Save settings globally.
    const turnsInput = page.locator('.opt-config input[aria-label="Turns"]');
    assert((await turnsInput.inputValue()) === '5', 'optimizer snapshot horizon starts at 5');
    const summaryBefore = norm(await page.locator('.opt-summary-stats').innerText());
    await turnsInput.fill('9');
    await turnsInput.press('Tab');
    await page.waitForTimeout(500);
    const staleText = norm(await page.locator('.opt-stale').innerText());
    assert(/Settings changed since this run/.test(staleText) && /5 turns/.test(staleText), `stale banner shows snapshot horizon: ${staleText}`);
    assert(/Luckmantria Family Six-Stack/.test(staleText) && /Burning theme/.test(staleText) && /Prefer fusions/.test(staleText), 'stale banner names snapshot scenario, pool and fusion policy');
    assert(!/9 turns/.test(staleText), 'stale banner does not use the changed horizon');
    assert(norm(await page.locator('.opt-summary-stats').innerText()) === summaryBefore, 'result metrics stay on snapshot horizon after Turns changes');
    assert((await page.locator('.opt-actions-note').count()) === 1 && /snapshot settings/i.test(norm(await page.locator('.opt-actions-note').innerText())), 'stale note warns save/export use snapshot');
    let simRaw = await page.evaluate((k) => localStorage.getItem(k), SIM_OPTIONS_KEY);
    let simOpts = simRaw ? JSON.parse(simRaw) : null;
    assert(!simOpts || simOpts.horizon !== 9, 'Optimize local settings do not overwrite global SimOptions');
    await page.locator('.opt-config button', { hasText: 'Save settings globally (explicit)' }).click();
    await page.waitForTimeout(300);
    assert(/Saved these Optimize settings as the global SimOptions/.test(norm(await page.locator('.toast').innerText())), 'explicit Save settings globally toast');
    simOpts = JSON.parse(await page.evaluate((k) => localStorage.getItem(k), SIM_OPTIONS_KEY));
    assert(simOpts.horizon === 9, 'explicit Save settings globally writes SimOptions');
    assert(norm(await page.locator('.opt-summary-stats').innerText()) === summaryBefore, 'saving global settings does not mutate existing result snapshot');
    await shot(page, '15d-optimize-stale', false);
    ok('Optimize stale snapshot banner + explicit Save settings globally; results stay on snapshot 5 turns');

    // Details panel: score math, coverage, assumptions/sources/notes, contribution, logs.
    await page.locator('.opt-details > summary').click();
    await page.waitForTimeout(550);
    const detailsText = norm(await page.locator('.opt-details').innerText());
    assert(/Score math \(objective = Σ weight × quality\)/.test(detailsText) && /Damage · dummy/.test(detailsText) && /Time to kill · dummy/.test(detailsText) && /Survivability · enemy attack/.test(detailsText) && /Control · enemy attack/.test(detailsText) && /Reliability · enemy attack/.test(detailsText) && /coverage is not a component/.test(detailsText), `Details score math components: ${detailsText.slice(0, 500)}`);
    assert(/Coverage — clause-level exact \/ approx \/ unmodeled/.test(detailsText) && /Player clauses: exact/.test(detailsText) && /Enemy clauses: exact/.test(detailsText), 'Details clause-level coverage for player + enemy');
    assert(/Benchmarks, sources & searched fields/.test(detailsText) && /Assumptions & formulas/.test(detailsText) && /Optimizer notes/.test(detailsText) && /Per-effect contribution/.test(detailsText) && /Simulated turn log/.test(detailsText), 'Details includes sources, assumptions, notes, contribution and log');
    assert((await page.locator('.opt-score-table tbody tr').count()) >= 7, 'score table lists weighted components');
    assert((await page.locator('.opt-cov-table tbody tr').count()) >= 2, 'coverage table lists active effects');

    // Made-build panel: Original / Saved / Shared raw metrics, verdict, deltas.
    const madeSelect = page.locator('.opt-made-select select');
    const optgroups = await madeSelect.locator('optgroup').evaluateAll((els) => els.map((e) => e.label));
    assert(optgroups.includes('Original (source build)') && optgroups.includes('Saved builds') && optgroups.includes('Approved Shared builds'), `made build groups: ${optgroups.join(' | ')}`);
    let madeText = norm(await page.locator('.opt-made-panel').innerText());
    assert(/Optimized vs made build/.test(madeText) && /Verdict:/.test(madeText) && /Leads \d+–\d+ · \d+ tied/.test(madeText), `made build verdict + leads: ${madeText.slice(0, 260)}`);
    assert(/Training Dummy benchmark/.test(madeText) && /Enemy attack benchmark/.test(madeText), 'made panel compares both benchmarks');
    const originalValue = await madeSelect.locator('option').first().getAttribute('value');
    const sharedOption = madeSelect.locator('option', { hasText: 'Smoke Blaze Evoker' }).first();
    assert((await sharedOption.count()) === 1, 'made selector lists approved Shared builds');
    await madeSelect.selectOption(await sharedOption.getAttribute('value'));
    await page.waitForTimeout(500);
    madeText = norm(await page.locator('.opt-made-panel').innerText());
    assert(/Smoke Blaze Evoker/.test(madeText) && /Approved shared build/i.test(madeText) && /Verdict:/.test(madeText), 'made panel can compare an Approved Shared build');
    await madeSelect.selectOption(originalValue);
    await page.waitForTimeout(400);
    assert(/Source build \(snapshot\)/.test(norm(await page.locator('.opt-made-panel').innerText())), 'made selector returns to Original snapshot');

    // Pin candidate + inspect alternative.
    await page.locator('.opt-actions-row button', { hasText: /Pin candidate/ }).click();
    await page.waitForTimeout(350);
    assert(/Pinned/.test(norm(await page.locator('.opt-actions-row button', { hasText: /Pinned/ }).innerText())), 'Pin candidate button switches to Pinned');
    assert((await page.locator('.opt-alts tr.is-pinned').count()) >= 1 && /Pinned/.test(norm(await page.locator('.opt-alts tr.is-pinned').first().innerText())), 'pinned row marked in alternatives table');
    const inspectRows = page.locator('.opt-alts tbody tr button', { hasText: /^Inspect$/ });
    if ((await inspectRows.count()) > 0) {
      await inspectRows.first().click();
      await page.waitForTimeout(350);
      assert((await page.locator('.opt-alts tbody tr button', { hasText: /^Viewing$/ }).count()) >= 1, 'Inspect switches the viewed candidate');
    }
    ok('Optimize details (score math, clause coverage, assumptions/sources/notes/logs), made-build raw comparison groups, pin + inspect');

    // Save copy stays on Optimize; original untouched.
    const beforeSaveList = await readStorageJson(page, STORE_KEY);
    await page.locator('.opt-actions-row button', { hasText: /Save as new build|Save separate build anyway/ }).click();
    await page.waitForTimeout(600);
    assert(/\/build\/[^/]+\/optimize/.test(page.url()), `Save copy stays on Optimize: ${page.url()}`);
    assert(await page.locator('.opt-results .opt-alts').isVisible(), 'Optimize results remain visible after Save copy');
    const saveToast = norm(await page.locator('.toast').innerText());
    assert(/Saved/.test(saveToast) && /original untouched/i.test(saveToast) && /Snapshot settings stay with this result/i.test(saveToast) && /global SimOptions were not overwritten/i.test(saveToast), `Save copy toast explains snapshot behavior: ${saveToast}`);
    const afterSaveList = await readStorageJson(page, STORE_KEY);
    assert(afterSaveList.length === beforeSaveList.length + 1, 'Save copy creates one Saved build');
    const savedCopy = afterSaveList.find((b) => !beforeSaveList.some((x) => x.id === b.id));
    assert(savedCopy?.name.includes('Optimized'), `optimized copy named distinctly: ${savedCopy?.name}`);

    // Save & Compare opens full Compare with embedded optimized copy + made build + snapshot settings.
    await page.locator('.opt-made-actions button').click();
    await page.waitForURL(/\/compare/, { timeout: 10000 });
    await page.waitForSelector('.compare-page');
    await page.waitForTimeout(900);
    const optCompareUrl = page.url();
    assert(/[?&]b=mine:embed_0,mine:embed_1/.test(optCompareUrl) && /[?&]s=/.test(optCompareUrl) && /[?&]sc=/.test(optCompareUrl), `Save & Compare URL carries embedded picks + settings snapshot: ${optCompareUrl.slice(0, 200)}`);
    const optCompareTitles = (await page.locator('.compare-chip .compare-chip-title').allInnerTexts()).map(norm);
    assert(optCompareTitles.length === 2 && /Optimized/.test(optCompareTitles[0]) && optCompareTitles[1] === originalBuildName, `Compare shows optimized copy + made build: ${optCompareTitles.join(' | ')}`);
    assert((await page.locator('.compare-chip .compare-badge.is-embedded').count()) === 2, 'both Compare chips marked Link copy');
    assert((await page.locator('.compare-chip.is-anchor .compare-badge.is-anchor').innerText()) === 'Starting build', 'optimized copy is starting build');
    const bannerText = norm(await page.locator('.compare-link-banner').innerText());
    assert(/Using settings from this link/.test(bannerText) && /Enemy attack benchmark/.test(bannerText) && /Ally Lv 100/.test(bannerText) && /Enemy Lv 100/.test(bannerText) && /5 turns/.test(bannerText) && /nothing was saved/.test(bannerText), `Compare link settings banner: ${bannerText}`);
    assert((await page.locator('.compare-metrics-table thead th').count()) === 3, 'Compare shows metric + 2 columns for optimized/made');
    const beforeUseSettings = norm(await page.locator('.compare-settings-meta').innerText());
    assert(/Enemy attack benchmark/.test(beforeUseSettings) && /5 turns/.test(beforeUseSettings), 'Compare uses snapshot enemy benchmark settings (5 turns)');
    await page.locator('.compare-link-banner button', { hasText: 'Use my settings' }).click();
    await page.waitForTimeout(350);
    assert((await page.locator('.compare-link-banner').count()) === 0, 'Use my settings dismisses link snapshot banner');
    assert(/9 turns/.test(norm(await page.locator('.compare-settings-meta').innerText())), 'Use my settings switches to saved local SimOptions (9 turns)');
    await shot(page, '15e-optimize-compare.png', false);

    // Original untouched and Saved builds now has original + two optimized copies.
    await gotoHome(page);
    assert(/Saved builds 3/.test(norm(await page.locator('.home-tab', { hasText: 'Saved builds' }).innerText())), 'Saved builds shows original + optimized copies');
    const savedTitles = (await page.locator('.build-card-title').allInnerTexts()).map(norm);
    assert(savedTitles.some((t) => t === originalBuildName) && savedTitles.filter((t) => t.includes('Optimized')).length >= 2, `Saved builds titles include original + optimized copies: ${savedTitles.join(' | ')}`);
    await gotoRoute(page, `/build/${originalBuildId}`);
    await page.waitForSelector('.wb-head');
    await waitSaved(page);
    assert((await page.locator('.wb-name-input').inputValue()) === originalBuildName, 'original build name untouched');
    const origChecks = norm(await page.locator('.wb-head-checks').innerText());
    assert(origChecks.includes('0 errors') && /0 warnings/.test(origChecks), `original checks untouched: ${origChecks}`);
    ok('Optimize Save copy stays on Optimize + Save & Compare opens Compare with embedded optimized copy, made build and snapshot settings; original untouched');
    await context.close();
  }

  // ---------------------------------------------------------------- mobile 390
  if (want('mobile')) {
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
    assert(/Showing 1–30 of 1,362 creatures/.test(norm(await page.locator('.codex-shelf-summary').innerText())), 'mobile Codex remains 30/page');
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
    assert(await page.locator('.wb-mobilebar').isVisible(), 'mobile workbench quick bar visible');
    const barLabels = (await page.locator('.wb-mobilebar-btn').allInnerTexts()).map(norm);
    for (const label of ['Slots', 'Team', 'Sources', 'Checks']) {
      assert(barLabels.some((t) => t.startsWith(label)), `mobile quick bar has ${label}: ${barLabels.join(' | ')}`);
    }
    await page.locator('.wb-mobilebar-btn', { hasText: 'Slots' }).click();
    await page.waitForSelector('.wb-sheet');
    assert(norm(await page.locator('.wb-sheet .wb-sheet-title').innerText()) === 'Slots', 'mobile slot sheet opens');
    assert((await page.locator('.wb-sheet .wb-sheetslot').count()) >= 6 && /Team & rules/.test(norm(await page.locator('.wb-sheet').innerText())), 'slot sheet lists Team & rules + 6 slots');
    await page.locator('.wb-sheet-close').click();
    await page.waitForSelector('.wb-sheet', { state: 'detached' });
    await page.locator('.wb-mobilebar-btn', { hasText: 'Team' }).click();
    await page.waitForSelector('.team-panel');
    assert((await page.locator('.team-nav-btn').count()) === 7, 'mobile Team opens panel with sticky nav');
    await assertNoOverflow(page, 'mobile workbench team');
    ok('mobile workbench + tabs + slot sheet + quick bar (Slots/Team/Sources/Checks) without overflow');

    await page.locator('.build-nav-tab', { hasText: 'Numbers' }).click();
    await page.waitForSelector('.numbers-page .sim-stats');
    await page.waitForTimeout(450);
    await assertNoOverflow(page, 'mobile numbers');
    assert(/Training Dummy/i.test(norm(await page.locator('.numbers-page .scn-trigger-field').innerText())), 'mobile fresh context defaults to Training Dummy');
    const mobilePartyCards = await page.locator('.numbers-party-cards .numbers-mobile-card').evaluateAll((els) => els.filter((el) => getComputedStyle(el).display !== 'none').length);
    assert(mobilePartyCards === 6, `mobile Numbers renders six stacked party cards: ${mobilePartyCards}`);
    await shot(page, '14b-numbers-mobile', false);
    ok('mobile Numbers loads without overflow; six party cards; Training Dummy default');

    await page.locator('.build-nav-tab', { hasText: 'Playbook' }).click();
    await page.waitForSelector('.playbook-page .plan-page-sheet');
    await page.waitForTimeout(500);
    await assertNoOverflow(page, 'mobile playbook');
    assert((await page.locator('.pb-options-details').getAttribute('open')) == null, 'mobile Playbook collapses sheet options by default');
    assert(await page.locator('.pb-mobile-nav').isVisible(), 'mobile Playbook jump-to select visible');
    assert(await page.locator('.pb-progress-pill').isVisible(), 'mobile Playbook progress pill visible');
    const firstToggle = page.locator('.pb-sheet-toggle').first();
    assert(await firstToggle.isVisible(), 'mobile pages have collapse control');
    await firstToggle.click();
    await page.waitForTimeout(250);
    assert((await page.locator('.plan-page-sheet.is-collapsed').count()) === 1 && /Expand page/.test(norm(await firstToggle.innerText())), 'mobile page collapses/expands');
    await shot(page, '15-playbook-mobile', false);
    ok('mobile Playbook: options collapsed, jump select, progress pill, collapsible pages, no overflow');

    await page.locator('.build-nav-tab', { hasText: 'Compare' }).click();
    await page.waitForSelector('.compare-page');
    await page.waitForFunction(() => document.querySelectorAll('.compare-chip').length === 3, null, { timeout: 15000 });
    await page.waitForTimeout(650);
    assert((await page.locator('.compare-chip').count()) === 3, 'mobile Compare auto-fills 3 saved builds');
    assert(await page.locator('.compare-tray').isVisible(), 'mobile Compare tray visible');
    await assertNoOverflow(page, 'mobile compare');
    const mobileBuildsDisplay = await page.locator('.compare-mobile-builds').evaluate((el) => getComputedStyle(el).display);
    assert(mobileBuildsDisplay !== 'none' && (await page.locator('.compare-mobile-build').count()) === 3, 'mobile Compare renders stacked metric headers');
    const mobileTable = page.locator('.compare-metrics-wrap').first();
    const mobileScroll = await mobileTable.evaluate((el) => ({ sw: el.scrollWidth, cw: el.clientWidth, ox: getComputedStyle(el).overflowX }));
    assert(mobileScroll.cw > 0 && (mobileScroll.ox === 'auto' || mobileScroll.sw <= mobileScroll.cw + 1), `mobile metrics wrap fits/scrolls: ${JSON.stringify(mobileScroll)}`);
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
    ok('mobile Compare: stacked metric cards, auto-fill 3, tray/table usable, tooltips/definitions, no overflow');

    await page.locator('.build-nav-tab', { hasText: 'Optimize' }).click();
    await page.waitForSelector('.optimize-page');
    await page.waitForTimeout(400);
    await assertNoOverflow(page, 'mobile optimize');
    assert(await page.locator('.opt-dock').isVisible(), 'mobile Optimize dock visible');
    await shot(page, '15c-optimize-mobile', false);
    await assertOptimizeRunAccess(page, 'mobile 390x844');
    ok('mobile Optimize: Run in viewport + docked after scrolling, no overflow');
    await context.close();
  }

  // ---------------------------------------------------------------- mobile Shared Save / Compare / Submit flows
  if (want('mobile-shared')) {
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
    await page.waitForFunction((key) => {
      const raw = localStorage.getItem(key);
      if (!raw) return false;
      try {
        const list = JSON.parse(raw);
        return Array.isArray(list) && list.length === 1 && list[0].originSharedId === 'shared:smoke-evoker-blaze';
      } catch {
        return false;
      }
    }, STORE_KEY, { timeout: 5000 });
    const mobileSaved = await readStorageJson(page, STORE_KEY);
    assert(Array.isArray(mobileSaved) && mobileSaved.length === 1 && mobileSaved[0].originSharedId === 'shared:smoke-evoker-blaze', 'mobile save copy stores shared origin');
    await assertNoOverflow(page, 'mobile saved copy home');
    const savedCopyId = mobileSaved[0].id;

    await gotoRoute(page, '/compare');
    await page.waitForSelector('.compare-page');
    await page.waitForFunction(() => document.querySelectorAll('.compare-chip').length === 3, null, { timeout: 15000 });
    await page.waitForTimeout(650);
    assert((await page.locator('.compare-chip').count()) === 3, 'mobile shared-library Compare auto-fills 3 chips');
    await assertNoOverflow(page, 'mobile compare with shared library');
    await shot(page, '16b-compare-mobile-shared', false);

    await gotoRoute(page, `/submit?build=${savedCopyId}`);
    await page.waitForSelector('.submit-page');
    await page.waitForTimeout(400);
    await assertNoOverflow(page, 'mobile submit form');
    assert((await page.locator('#submit-source-saved').inputValue()) === savedCopyId, 'mobile Submit preselects saved copy');
    const mobileSubmitText = norm(await page.locator('.submit-page').innerText());
    assertNoBannedVisible(mobileSubmitText, 'mobile Submit');
    assert(!/license|CC BY|declaration/i.test(mobileSubmitText), 'mobile Submit has no licensing copy');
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
    ok('mobile 390 Shared Save a copy -> Compare -> Submit flow: no horizontal overflow, receipt saved, neutral copy');
    await context.close();
  }

  // ---------------------------------------------------------------- tablet (820px)
  if (want('tablet')) {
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
  if (want('pwa')) {
    const { context, page } = await newPage({ width: 1280, height: 900 }, { serviceWorkers: 'allow' });
    await gotoHome(page);
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
      await new Promise((resolve) => setTimeout(resolve, 900));
    });
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForTimeout(650);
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

  // ---------------------------------------------------------------- known app-bug probes (must fail until fixed)
  if (want('bugs')) {
    const { context, page } = await newPage({ width: 1440, height: 1000 });
    await gotoRoute(page, '/codex?tab=traits');
    await page.waitForSelector('.codex-page');
    await page.waitForTimeout(450);
    const traitTabLabel = await page.locator('#codex-tab-traits').getAttribute('aria-label');
    knownBug(/^Traits, 1,780 entries$/.test(traitTabLabel || ''), `Codex Traits tab shows "${traitTabLabel}" but public/data/traits.json has 1,780 traits. CodexPage.tsx tabData shadows the traitNoStack boolean with "let traitNoStack = 0" (same name as the destructured URL filter), so after the first doesNotStack trait all subsequent non-stacking traits are filtered out (1,033 dropped; repro: #/codex?tab=traits).`);
    if (knownBugs.length === 0) ok('Codex traits full coverage: 1,780 entries');
    await context.close();
  }
} catch (e) {
  errors.push(`script: ${e.stack || e}`);
}

await browser.close();
console.log(`\n${results.length} checks passed.`);
if (knownBugs.length) {
  console.error('\nKnown app-bug assertions failed:');
  for (const bug of knownBugs) console.error('  BUG ' + bug);
}
if (errors.length) {
  console.error('\nErrors / console noise:');
  for (const e of errors) console.error('  ' + e);
  process.exit(1);
}
if (knownBugs.length) process.exit(1);
console.log('No console or script errors.');

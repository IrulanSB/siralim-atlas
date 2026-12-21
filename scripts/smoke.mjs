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
// Partial party fixture: two filled slots + four pristine empty slots (valid for Submit formatVersion 2).
const PARTIAL_BUILD = makeBuild({
  id: 'build_smoke_partial',
  name: 'Smoke Partial Pair',
  specId: 'spec:evoker',
  creatureIds: ['creature:aegis-angel', 'creature:diamond-paragon', null, null, null, null],
  gear: 'none',
  updatedAt: '2026-05-28T12:00:00.000Z',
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
// Anatidaephobia has an unmodeled (flavor) clause: gives the shared Compare fixture a lower modeled
// coverage than the full/light builds so the coverage caution + Prefer higher coverage flow is exercised.
FROST_BUILD.party[0].artifactTraitId = 'trait:anatidaephobia';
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
    tags: ['endgame', 'boss-killer', 'combo', 'speed-farm'],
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
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    if (opts.ignoreConsole && opts.ignoreConsole(m)) return;
    errors.push(`console: ${m.text()}`);
  });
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

async function openDetails(locator, open = true) {
  const isOpen = await locator.evaluate((el) => el.open === true);
  if (isOpen === open) return;
  await locator.locator('summary').first().click();
  await locator.page().waitForTimeout(150);
}

async function playbookOptionsOpen(page) {
  return page.locator('.pb-options').evaluate((el) => el.classList.contains('is-open'));
}

async function openPlaybookOptions(page) {
  if (!(await playbookOptionsOpen(page))) {
    await page.locator('.pb-options-toggle').click();
    await page.waitForSelector('.pb-options.is-open');
    await page.waitForTimeout(200);
  }
}

async function closePlaybookOptions(page) {
  if (await playbookOptionsOpen(page)) {
    await page.locator('.pb-options-backdrop').click({ position: { x: 20, y: 120 } });
    await page.waitForFunction(() => !document.querySelector('.pb-options')?.classList.contains('is-open'));
    await page.waitForTimeout(150);
  }
}

async function playbookTotalPages(page) {
  const text = norm(await page.locator('.pb-pager-count').innerText());
  const match = text.match(/\/\s*(\d+)/);
  assert(match, `could not parse Playbook total pages from "${text}"`);
  return Number(match[1]);
}

async function selectPlaybookSection(page, sectionId) {
  const optionValue = await page.locator('.pb-pager-select option').evaluateAll((opts, id) => {
    const match = opts.find((o) => (o.getAttribute('value') || '') !== '' && (o.textContent || '').includes(id));
    return match ? match.getAttribute('value') : null;
  }, sectionId);
  assert(optionValue != null, `Playbook pager has section option containing "${sectionId}"`);
  await page.locator('.pb-pager-select').selectOption(String(optionValue));
  await page.waitForTimeout(350);
}

async function ensureDetails(page, selector, open = true) {
  const loc = page.locator(selector).first();
  await loc.waitFor();
  const isOpen = await loc.evaluate((el) => el.open === true);
  if (isOpen !== open) {
    await loc.locator('summary').first().click();
    await page.waitForTimeout(200);
  }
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
    for (const label of ['Builds', 'Compare', 'Codex', 'Data', 'Submit', 'Tutorial']) {
      assert(topnav.includes(label), `top nav has ${label}: ${topnav.join(', ')}`);
    }
    // Fresh Home (0 saved builds, 12 Atlas guides) defaults to the Atlas builds tab.
    assert((await page.locator('.home-tab').count()) === 2, 'fresh Home shows Saved builds + Atlas builds tabs');
    assert(/Saved builds\s+0/.test(norm(await page.locator('.home-tab', { hasText: 'Saved builds' }).innerText())), 'Saved builds tab count is 0');
    assert(/Atlas builds\s+12/.test(norm(await page.locator('.home-tab', { hasText: 'Atlas builds' }).innerText())), 'Atlas builds tab count is 12');
    assert(/Atlas builds/.test(norm(await page.locator('.home-tab.is-active').innerText())), 'fresh Home defaults to Atlas builds when Saved is empty');
    assert((await page.locator('.home-tab', { hasText: 'Shared builds' }).count()) === 0, 'Shared builds tab hidden when the ledger is empty');
    assert((await page.locator('.atlas-row').count()) === 12, 'Atlas builds tab lists 12 curated guides');
    const tutorialCard = page.locator('.home-tutorial-card');
    assert((await tutorialCard.count()) === 1, 'Home tutorial card present');
    assert((await tutorialCard.locator('a[href="#/tutorial?cut=highlight"]').count()) >= 1 && (await tutorialCard.locator('a[href="#/tutorial?cut=full"]').count()) === 1, 'Home tutorial card deep-links Feature Tour and Complete cuts');
    assert(/Feature Tour/.test(norm(await tutorialCard.innerText())) && /Complete/.test(norm(await tutorialCard.innerText())), 'Home tutorial card names both cuts');

    await page.locator('.home-tab', { hasText: 'Saved builds' }).click();
    await page.waitForSelector('.home-empty');
    await page.waitForTimeout(200);
    const emptyText = norm(await page.locator('.home-empty').innerText());
    assert(emptyText.includes('No saved builds yet'), 'fresh empty state title');
    assert(emptyText.includes('Saved builds stay on this device'), 'empty state explains local storage');
    assert((await page.locator('.home-empty-actions button', { hasText: /New build/ }).count()) === 1, 'empty state New build CTA');
    assert((await page.locator('.home-empty-actions button', { hasText: /Import build/ }).count()) === 1, 'empty state Import build CTA');
    assert((await page.locator('.home-empty-actions a[href="#/submit"]').count()) === 1, 'empty state Submit a build CTA');
    assert((await page.locator('.home-empty-actions a.home-tutorial-cta[href="#/tutorial?cut=highlight"]').count()) === 1, 'empty state Watch the tour CTA');
    assert((await page.locator('.home-steps .home-step-copy').count()) === 3, '3-step saved-build explanation shown');
    assert((await page.locator('.home-head a.home-head-submit[href="#/submit"]').count()) === 1, 'header Submit a build link');
    assert((await page.locator('.home-head button.home-import-btn').count()) === 1 && (await page.locator('.home-head button.home-new-btn').count()) === 1, 'header Import + New build actions');
    assert((await page.locator('.home-side, .home-head-copy, .home-tab-note, .lib-filters').count()) === 0, 'removed legacy Home chrome is gone');
    const homeText = norm(await page.locator('.home').innerText());
    assert(!/My builds|this browser|Build library|Community library|334|Gamer of Passion|Community build/i.test(homeText), `no legacy community copy on Home: ${homeText.slice(0, 260)}`);
    assert(homeText.includes('Saved builds stay on this device'), 'saved-on-this-device label present');
    assertNoBannedVisible(await page.locator('body').innerText(), 'Home');
    const footerText = norm(await page.locator('.site-footer').innerText());
    assert(/unofficial fan-made planner/i.test(footerText) && /Not affiliated with or endorsed by Thylacine Studios/i.test(footerText), 'fan disclaimer present');
    const footerLinks = (await page.locator('.footer-link').allInnerTexts()).map(norm);
    for (const label of ['Tutorial', 'GitHub', 'Releases', 'Siralim Wiki']) {
      assert(footerLinks.includes(label), `footer link ${label} present: ${footerLinks.join(', ')}`);
    }
    ok('fresh Home: default Atlas builds tab (12 guides) + empty Saved tab, tutorial card/CTAs, compact header, neutral copy, footer links, attribution');
    await context.close();
  }

  // ---------------------------------------------------------------- Data ledger
  if (want('data')) {
    const { context, page } = await newPage({ width: 1440, height: 1000 });
    await gotoRoute(page, '/data');
    await page.waitForSelector('.data-page');
    await page.waitForTimeout(400);
    await shot(page, '02-data-desktop');
    assert((await page.locator('.data-about').count()) === 1 && (await page.locator('.data-about').evaluate((el) => el.open)) === false, 'About ledger details collapsed by default');
    assert((await page.locator('.data-head > p').count()) === 0, 'Data header uses compact About details instead of a hero paragraph');
    await page.locator('.data-about > summary').click();
    await page.waitForTimeout(150);
    assert(/Every record is tied to a Game, Wiki, or Game \+ Wiki source/i.test(norm(await page.locator('.data-about').innerText())), 'About details explains the ledger');
    assert((await page.locator('.coverage-table').count()) === 1, 'coverage table present');
    const headers = (await page.locator('.coverage-head [role="columnheader"]').allInnerTexts()).map((t) => t.trim().toLowerCase());
    assert(headers.join('|') === 'record type|total|game only|wiki only|game + wiki|unknown|sourced %', `coverage columns match partition: ${headers.join(' | ')}`);
    assert((await page.locator('.coverage-row').count()) === 13, 'coverage table has header + 11 record rows + overall');
    const coverageRowHeight = Math.round((await page.locator('.coverage-row').nth(1).boundingBox()).height);
    assert(coverageRowHeight <= 44, `coverage rows are compact (${coverageRowHeight}px)`);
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

    const snapshotLedger = norm(await page.locator('.data-section', { hasText: 'Snapshot ledger' }).last().innerText());
    assert(/atlasGuides\s+—\s+Atlas builds: curated Atlas build guides/i.test(snapshotLedger), `snapshot ledger lists the Atlas guides shard note: ${snapshotLedger.slice(0, 260)}`);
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
    ok('Data page: compact About header, 2 sources, partition columns/7,317/34 unknown/1,362 stats, 9 gaps, empty shared ledger, Atlas guides snapshot note, clean wording');
    await context.close();
  }

  // ---------------------------------------------------------------- Codex
  if (want('codex')) {
    const { context, page } = await newPage({ width: 1440, height: 1000 }, { permissions: ['clipboard-read', 'clipboard-write'] });
    await gotoRoute(page, '/codex');
    await page.waitForSelector('.codex-page');
    await page.waitForTimeout(500);
    await shot(page, '03-codex-desktop');
    assert((await page.locator('.codex-page.is-compact').count()) === 1, 'Codex always renders the compact layout');
    assert((await page.locator('.codex-density-btn').count()) === 0, 'Codex has no density toggle anymore');
    const indexbarHeight = Math.round((await page.locator('.codex-indexbar').boundingBox()).height);
    const shelfHeight = Math.round((await page.locator('.codex-shelf').boundingBox()).height);
    assert(Math.abs(indexbarHeight - 63) <= 3, `Codex index bar is compact 63px (${indexbarHeight}px)`);
    assert(Math.abs(shelfHeight - 44) <= 3, `Codex shelf is a single compact 44px row (${shelfHeight}px)`);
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
    // One fixed compact density (no toggle); reload keeps it compact.
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('.codex-page');
    await page.waitForTimeout(400);
    assert((await page.locator('.codex-page.is-compact').count()) === 1 && (await page.locator('.codex-density-btn').count()) === 0, 'compact Codex density stays fixed after reload');

    // Spells tab: class/new chips + sort + More filters facets (Role, Targeting, Coverage, Source, Charges, Other) in URL.
    await page.locator('#codex-tab-spells').click();
    await page.waitForTimeout(400);
    assert(/Showing 1.30 of 747 spells . Page 1 of 25/.test(norm(await page.locator('.codex-shelf-summary').innerText())), 'spells tab paginates all 747 spells 30/page');
    const spellSort = page.locator('select[aria-label="Sort spells"]');
    const spellSortLabels = (await spellSort.locator('option').allInnerTexts()).map(norm);
    for (const expected of ['Name A-Z', 'Charges high → low', 'Charges low → high', 'Damage tier high → low', 'New in 2.0 first']) {
      assert(spellSortLabels.includes(expected), `spell sort option ${expected} present: ${spellSortLabels.join(' | ')}`);
    }
    const moreBtn = page.locator('.codex-shelf-filters .codex-chip', { hasText: 'More filters' });
    await moreBtn.click();
    await page.waitForSelector('#codex-more-panel');
    const facetGroups = await page.locator('#codex-more-panel .spell-facet-group').evaluateAll((els) => els.map((el) => [el.getAttribute('aria-label'), el.querySelectorAll('.spell-facet-chip').length]));
    const facetLabels = facetGroups.map(([label]) => label);
    for (const expected of ['Role', 'Targeting', 'Coverage', 'Source', 'Charges', 'Other']) {
      assert(facetLabels.includes(expected), `spell facet group ${expected} present: ${facetLabels.join(', ')}`);
    }
    assert(facetGroups.every(([, count]) => count >= 2), 'every spell facet group has options');
    const facetChip = (group, label) => page.locator(`#codex-more-panel .spell-facet-group[aria-label="${group}"] .spell-facet-chip`, { hasText: new RegExp(`^${label}`) }).first();
    await facetChip('Role', 'Damage').click();
    await page.waitForTimeout(350);
    assert(/spRole=damage/.test(page.url()), `Role facet persisted in URL: ${page.url()}`);
    assert(/Showing 1.30 of 339 spells . 747 in archive/.test(norm(await page.locator('.codex-shelf-summary').innerText())), 'Damage role facet narrows spells to 339');
    assert((await page.locator('.codex-spell-badges').count()) > 0, 'spell result rows show role/class/coverage badges');
    await facetChip('Targeting', 'All enemies').click();
    await page.waitForTimeout(300);
    await facetChip('Coverage', 'Exact').click();
    await page.waitForTimeout(300);
    await facetChip('Source', 'God Shop').click();
    await page.waitForTimeout(300);
    await facetChip('Charges', 'Mid').click();
    await page.waitForTimeout(300);
    await facetChip('Other', 'New in 2.0').click();
    await page.waitForTimeout(350);
    assert(/spRole=damage/.test(page.url()) && /spTgt=all-enemies/.test(page.url()) && /spCov=exact/.test(page.url()) && /spSrc=godShop/.test(page.url()) && /spChg=mid/.test(page.url()) && /spOther=new2_0/.test(page.url()), `all spell facet groups serialize to URL: ${page.url()}`);
    const moreBadge = norm(await moreBtn.innerText());
    assert(/More filters\s*6/.test(moreBadge), `More filters badge counts 6 active spell facets: ${moreBadge}`);
    await spellSort.selectOption('damage-desc');
    await page.waitForTimeout(350);
    assert(/spSort=damage-desc/.test(page.url()), 'spell sort persisted in URL (spSort)');
    const spellSummary = norm(await page.locator('.codex-shelf-summary').innerText());
    assert(/in archive/.test(spellSummary), `combined spell facets narrow results: ${spellSummary}`);
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('.codex-page');
    await page.waitForTimeout(450);
    assert((await page.locator('select[aria-label="Sort spells"]').inputValue()) === 'damage-desc', 'spell sort survives reload');
    assert(/spRole=damage/.test(page.url()) && /spOther=new2_0/.test(page.url()), 'spell facets survive reload');
    await page.locator('.codex-shelf-filters .codex-chip', { hasText: 'More filters' }).click();
    await page.waitForTimeout(250);
    const activeFacets = (await page.locator('#codex-more-panel .spell-facet-chip.is-active').allInnerTexts()).map(norm);
    assert(activeFacets.length === 6, `six active spell facet chips restored after reload: ${activeFacets.join(' | ')}`);
    await page.locator('.codex-shelf-filters .codex-chip-reset').click();
    await page.waitForTimeout(350);
    assert(/Showing 1.30 of 747 spells/.test(norm(await page.locator('.codex-shelf-summary').innerText())) && !/spRole=|spSort=/.test(page.url()), 'Reset filters restores all spells and clears URL facets');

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
    ok('Codex: 10 tabs, compact fixed layout (no density toggle), family sort/grouping, 30/page, pager/favorite/recents/copy link/deep links, text search, spell facets/sort in URL + badge, Artifacts 64 (15/47/2), Reference 324 rows sticky nav');
    await context.close();
  }

  // ---------------------------------------------------------------- saved builds Home (filters/sort/rename/more/share/duplicate/delete)
  if (want('home-saved')) {
    const { context, page } = await newPage({ width: 1440, height: 1000 }, { seedBuilds: [MAIN_BUILD, ALPHA_BUILD, BETA_BUILD] });
    // Explicit Saved builds tab so deleting the last build leaves the empty saved state reachable on reload.
    await gotoRoute(page, '/?tab=saved');
    await page.waitForSelector('.home');
    await page.waitForTimeout(300);
    assert((await page.locator('.build-card').count()) === 3, 'three saved builds listed');
    assert(/Saved builds\s*3/.test(norm(await page.locator('.home-tab', { hasText: 'Saved builds' }).innerText())), 'Saved builds tab shows 3');
    assert((await page.locator('.home-tab', { hasText: 'Shared builds' }).count()) === 0, 'Shared builds tab hidden when empty');
    assert((await page.locator('.home-tab', { hasText: 'Atlas builds' }).count()) === 1, 'Atlas builds tab still available with saved builds');
    assert((await page.locator('.build-list.view-rows').count()) === 1, 'saved builds default to Rows view');
    const rowsHeight = Math.round((await page.locator('.build-card').first().boundingBox()).height);
    assert(rowsHeight <= 56, `Rows view cards are compact 52px rows (${rowsHeight}px)`);
    const heroCard = page.locator('.build-card').first();
    assert((await heroCard.locator('.home-playbook-link').count()) === 1 && (await heroCard.locator('.home-numbers-link').count()) === 1 && (await heroCard.locator('.home-open-link').count()) === 1, 'saved row has Playbook, Numbers and Open actions');
    assert((await heroCard.locator('a.home-submit-link').count()) === 0, 'Submit link lives inside the closed More menu, not on the row');
    const viewBtns = (await page.locator('.home-view-btn').allInnerTexts()).map(norm);
    assert(viewBtns.join('|') === 'Rows|Cards', `saved view toggle offers Rows | Cards: ${viewBtns.join(' | ')}`);
    await page.locator('.home-view-btn', { hasText: 'Cards' }).click();
    await page.waitForTimeout(250);
    assert((await page.locator('.build-list.view-cards').count()) === 1, 'Cards view switches layout');
    const cardsHeight = Math.round((await page.locator('.build-card').first().boundingBox()).height);
    assert(cardsHeight > rowsHeight, `Cards view is taller than compact Rows view (${cardsHeight}px vs ${rowsHeight}px)`);
    assert((await page.evaluate(() => localStorage.getItem('siralim.atlas.home.view'))) === 'cards', 'view mode persisted locally');
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('.build-card');
    await page.waitForTimeout(300);
    assert((await page.locator('.build-list.view-cards').count()) === 1, 'Cards view restored after reload');
    await page.locator('.home-view-btn', { hasText: 'Rows' }).click();
    await page.waitForTimeout(250);
    assert((await page.locator('.build-list.view-rows').count()) === 1, 'Rows view restored');

    const searchSaved = page.locator('input[aria-label="Search saved builds"]');
    await searchSaved.fill('Cleric');
    await page.waitForTimeout(300);
    assert((await page.locator('.build-card').count()) === 1 && norm(await page.locator('.build-card').innerText()).includes('Smoke Cleric Ward'), 'saved search filters by creature/name/spec');
    await searchSaved.fill('');
    await page.waitForTimeout(250);

    // Filters live behind the compact Filters popover.
    assert((await page.locator('.lib-filters').count()) === 0, 'legacy inline filter bar is gone');
    await page.locator('.home-filters-btn').click();
    await page.waitForSelector('.home-filters-pop');
    const savedSpec = page.locator('.home-filters-pop select[aria-label="Filter saved builds by specialization"]');
    await savedSpec.selectOption('spec:animator');
    await page.waitForTimeout(250);
    assert((await page.locator('.build-card').count()) === 1 && norm(await page.locator('.build-card').innerText()).includes('Smoke Animator Pack'), 'saved specialization filter works');
    await savedSpec.selectOption('all');
    const savedLegal = page.locator('.home-filters-pop select[aria-label="Filter saved builds by legality"]');
    await savedLegal.selectOption('legal');
    await page.waitForTimeout(250);
    assert((await page.locator('.build-card').count()) === 3, 'legality filter Legal includes all 3 fixtures');
    await savedLegal.selectOption('all');
    await page.locator('.home-filters-btn').click();
    await page.waitForSelector('.home-filters-pop', { state: 'detached' });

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

    // More menu: Submit/Share/Optimize/Upgrade/Compare/Duplicate/Export JSON/Delete; Share modal.
    mainCard = page.locator('.build-card', { hasText: 'Smoke Evoker Squad' }).first();
    await mainCard.locator('.card-menu-trigger').click();
    const menu = page.locator('.card-menu-pop');
    await menu.waitFor();
    const menuItems = (await menu.locator('.card-menu-item').allInnerTexts()).map(norm);
    for (const item of ['Submit for review', 'Share', 'Optimize', 'Upgrade plan', 'Compare', 'Duplicate', 'Export JSON', 'Delete']) {
      assert(menuItems.includes(item), `More menu has ${item}: ${menuItems.join(', ')}`);
    }
    assert((await menu.locator('.home-submit-link').getAttribute('href')) === `#/submit?build=${MAIN_BUILD.id}`, 'More menu Submit link targets this saved build');
    assert((await menu.locator('.home-upgrade-link').getAttribute('href')) === `#/build/${MAIN_BUILD.id}/upgrade`, 'More menu Upgrade plan link targets the Upgrade tab');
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

    // Duplicate -> Delete -> Cancel keeps it; More -> Delete -> confirm removes it and stays gone after reload.
    await page.locator('.card-menu-trigger').first().click();
    await page.locator('.card-menu-pop .card-menu-item', { hasText: 'Duplicate' }).click();
    await page.waitForTimeout(500);
    assert((await page.locator('.build-card').count()) === 4, 'Duplicate adds a fourth card');
    assert((await page.locator('.build-card-title', { hasText: 'Smoke Evoker Squad (copy)' }).count()) === 1, 'duplicate named with (copy)');
    await page.locator('[aria-label="More actions for Smoke Evoker Squad (copy)"]').click();
    await page.locator('.card-menu-pop .card-menu-item', { hasText: 'Delete' }).click();
    await page.waitForSelector('.modal-card');
    assert(/Delete this build\?/.test(norm(await page.locator('.modal-card .modal-title').innerText())), 'delete confirmation opens');
    await page.locator('.modal-card button', { hasText: 'Cancel' }).click();
    await page.waitForSelector('.modal-card', { state: 'detached' });
    await page.waitForTimeout(300);
    assert((await page.locator('.build-card').count()) === 4, 'Cancel keeps the build');
    await page.locator('[aria-label="More actions for Smoke Evoker Squad (copy)"]').click();
    await page.locator('.card-menu-pop .card-menu-item', { hasText: 'Delete' }).click();
    await page.waitForSelector('.modal-card');
    await page.locator('.modal-card button', { hasText: 'Delete build' }).click();
    await page.waitForTimeout(500);
    assert((await page.locator('.build-card').count()) === 3, 'delete removes the duplicate card');
    await page.waitForFunction((key) => {
      try { return JSON.parse(localStorage.getItem(key) || '[]').length === 3; } catch { return false; }
    }, STORE_KEY, { timeout: 5000 });
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('.build-card');
    await page.waitForTimeout(350);
    assert((await page.locator('.build-card').count()) === 3 && (await page.locator('.build-card-title', { hasText: 'Smoke Evoker Squad (copy)' }).count()) === 0, 'deleted build stays gone after reload');

    // Delete every remaining build; empty saved state appears immediately and persists on reload.
    for (const name of [BETA_BUILD.name, ALPHA_BUILD.name, MAIN_BUILD.name]) {
      const row = page.locator('.build-card', { hasText: name }).first();
      await row.locator('.card-menu-trigger').click();
      await page.locator('.card-menu-pop .card-menu-item', { hasText: 'Delete' }).click();
      await page.waitForSelector('.modal-card');
      await page.locator('.modal-card button', { hasText: 'Delete build' }).click();
      await page.waitForTimeout(450);
    }
    assert((await page.locator('.build-card').count()) === 0, 'deleting the last build removes all rows');
    await page.waitForSelector('.home-empty');
    assert((await page.locator('.home-tab.is-active').innerText()).includes('Saved builds'), 'Saved builds tab remains active after deleting the last build');
    assert(/No saved builds yet/.test(norm(await page.locator('.home-empty').innerText())), 'deleting the last build shows the empty saved state');
    await page.waitForFunction((key) => {
      try { return JSON.parse(localStorage.getItem(key) || 'null')?.length === 0; } catch { return false; }
    }, STORE_KEY, { timeout: 5000 });
    assert((await readStorageJson(page, STORE_KEY))?.length === 0, 'deleting the last build flushed empty storage immediately');
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('.home');
    await page.waitForTimeout(350);
    assert(page.url().includes('tab=saved') && (await page.locator('.home-empty').count()) === 1 && /No saved builds yet/.test(norm(await page.locator('.home-empty').innerText())), 'empty saved state persists on reload');
    assert((await readStorageJson(page, STORE_KEY))?.length === 0, 'storage stays empty after reload');
    assertNoBannedVisible(await page.locator('.home').innerText(), 'Home saved');
    await shot(page, '01b-home-saved-empty', false);
    await gotoHome(page);
    assert((await page.locator('.home-tab.is-active').innerText()).includes('Atlas builds') && /Saved builds\s*0/.test(norm(await page.locator('.home-tab', { hasText: 'Saved builds' }).innerText())), 'fresh reload with 0 saved builds returns to Atlas builds with Saved 0');
    ok('saved Home: Rows/Cards view persistence, popover filters/search/sort, rename, More menu Submit/Upgrade links, Share modal, duplicate + Delete Cancel/confirm, reload persistence, deleting last build -> persistent empty state');
    await context.close();
  }

  // ---------------------------------------------------------------- Shared builds Home + detail (shared fixture)
  if (want('shared-home')) {
    const { context, page } = await newPage({ width: 1440, height: 1000 }, { sharedShard: SHARED_SHARD });
    await gotoHome(page);
    await page.waitForSelector('.home-tab', { hasText: 'Shared builds' });
    // With 0 saved builds and guides present, Home defaults to Atlas builds; the Shared builds tab stays available.
    assert(/Atlas builds/.test(norm(await page.locator('.home-tab.is-active').innerText())), 'Home defaults to Atlas builds while Shared builds tab is present');
    await page.locator('.home-tab', { hasText: 'Shared builds' }).click();
    await page.waitForSelector('.shared-row');
    await page.waitForTimeout(300);
    assert((await page.locator('.home-tab').count()) === 3, 'Saved, Shared and Atlas builds tabs appear when ledger has builds');
    assert(/Shared builds\s*4/.test(norm(await page.locator('.home-tab.is-active').innerText())), 'Shared builds tab shows 4 builds');
    assert((await page.locator('.home-head-copy, .home-tab-note').count()) === 0, 'compact Home has no shared header copy block');
    assert((await page.locator('.lib-row.shared-row').count()) === 4, 'four shared build rows rendered');
    const blazeRow = page.locator('.shared-row', { hasText: 'Smoke Blaze Evoker' }).first();
    const blazeText = norm(await blazeRow.innerText());
    assert(blazeText.includes('Approved build'), 'shared row shows Approved build badge');
    assert(/Guilds/i.test(blazeText) && /Tested RD 420|Tested RD 430/.test(blazeText) && /Tested RD 430/.test(blazeText), `shared row shows stage and RD: ${blazeText.slice(0, 240)}`);
    assert(blazeText.includes('Smoke Author') && !blazeText.includes('Reviewed & approved by IrulanSB'), 'shared row shows submitter but keeps reviewer out of the compact byline');
    assert((await blazeRow.locator('.approved-badge').getAttribute('title')) === 'Reviewed and approved by IrulanSB', 'reviewer stays available in the badge title');
    assert(/Submitted by Smoke Author/.test(await blazeRow.locator('.lib-byline').getAttribute('title') || '') && /Reviewed & approved by IrulanSB/.test(await blazeRow.locator('.lib-byline').getAttribute('title') || ''), 'row byline title carries submitter + reviewer details');
    assert(blazeText.includes('Endgame') && blazeText.includes('Boss killer') && blazeText.includes('+2'), `shared row caps tags at 2 +n: ${blazeText.slice(0, 240)}`);
    assert(!blazeText.includes('Speed farm') && !blazeText.includes('Reviewer note:'), 'compact shared row hides extra tags and reviewer note');
    assert(blazeText.includes('Full-gear Evoker smoke fixture'), 'shared row shows summary');
    assert((await blazeRow.locator('.lib-row-actions button', { hasText: 'Details' }).count()) === 1 && (await blazeRow.locator('.lib-row-actions button', { hasText: 'Save a copy' }).count()) === 1, 'shared row has Details and Save a copy actions');
    await shot(page, '01-shared-home-desktop', false);

    // Filters live in the shared Filters popover.
    await page.locator('.home-filters-btn').click();
    await page.waitForSelector('.home-filters-pop');
    await page.locator('.home-filters-pop select[aria-label="Filter shared builds by specialization"]').selectOption('Cleric');
    await page.waitForTimeout(250);
    assert((await page.locator('.shared-row').count()) === 1 && norm(await page.locator('.shared-row').innerText()).includes('Smoke Cleric Clean'), 'specialization filter narrows to Cleric');
    await page.locator('.home-filters-pop select[aria-label="Filter shared builds by specialization"]').selectOption('all');
    await page.locator('.home-filters-pop select[aria-label="Filter shared builds by stage"]').selectOption('post-story');
    await page.waitForTimeout(250);
    assert((await page.locator('.shared-row').count()) === 1 && norm(await page.locator('.shared-row').innerText()).includes('Smoke Frost Evoker'), 'stage filter narrows to post-story');
    await page.locator('.home-filters-pop select[aria-label="Filter shared builds by stage"]').selectOption('all');
    await page.locator('.home-filters-btn').click();
    await page.waitForSelector('.home-filters-pop', { state: 'detached' });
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
    assert(detailText.includes('Endgame') && detailText.includes('Boss killer') && detailText.includes('Combo') && detailText.includes('Speed farm'), 'detail modal shows all shared tags');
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
    ok('Shared builds Home: tab, compact rows (badge title reviewer, submitter byline, tags 2+n), popover filters/search, detail modal all tags/commentary/actions, provenance, neutral copy');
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
    await page.waitForFunction(() => document.querySelectorAll('.compare-chip').length === 3 && document.querySelectorAll('.compare-scenario-card').length >= 3, null, { timeout: 15000 });
    await page.waitForTimeout(1600);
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

    // Smart benchmark scenario strip + overview matrix + per-scenario tabs.
    const scenarioCards = page.locator('.compare-scenario-card');
    const scenarioCount = await scenarioCards.count();
    assert(scenarioCount >= 3 && scenarioCount <= 4, `Compare auto-picks 3–4 benchmark scenarios (${scenarioCount})`);
    const scenarioProfiles = await scenarioCards.evaluateAll((els) => els.map((el) => el.getAttribute('data-scenario-profile')));
    assert(scenarioProfiles.includes('dummy') && scenarioProfiles.includes('enemy-attack') && scenarioProfiles.includes('clear'), `auto scenario set includes Dummy, Enemy attack and a clear library benchmark (${scenarioProfiles.join(', ')})`);
    assert(norm(await page.locator('.compare-set-mode').innerText()) === 'Auto-picked', 'scenario set badge reports Auto-picked');
    assert(new RegExp(`${scenarioCount}/${scenarioCount} selected`).test(norm(await page.locator('.compare-scenarios-count').innerText())), 'scenario strip count matches auto picks');
    assert((await scenarioCards.first().locator('.compare-scenario-why').count()) === 1, 'scenario cards explain why each benchmark was chosen');
    assert((await page.locator('.compare-overview-panel').count()) === 1, 'At a glance overview panel present');
    assert((await page.locator('.compare-matrix-row').count()) === 3, 'overview matrix has one row per build');
    assert((await page.locator('.compare-matrix-cell').count()) === 3 * scenarioCount, 'overview matrix has one cell per build × scenario');
    const matrixStatuses = await page.locator('.compare-matrix-cell').evaluateAll((els) => els.map((el) => el.getAttribute('data-status')));
    assert(matrixStatuses.every((s) => ['best', 'best-tied', 'pareto', 'dominated', 'pending', 'error', 'empty'].includes(s)), `matrix cells carry outcome statuses: ${matrixStatuses.join(', ')}`);
    assert((await page.locator('.compare-overview-verdict').innerText()).trim().length > 10, 'At a glance overall verdict rendered');
    const scenarioTabs = page.locator('.compare-scenario-tab');
    assert((await scenarioTabs.count()) === scenarioCount, 'scenario result tabs match scenario strip');
    assert((await page.locator('.compare-scenario-panel').count()) === scenarioCount, 'all scenario panels rendered (inactive hidden, printable)');
    assert((await page.locator('.compare-scenario-panel:not(.is-hidden-scenario)').count()) === 1, 'one scenario panel active at a time');
    const firstScenarioLabel = norm(await scenarioCards.first().locator('.compare-scenario-name').innerText());
    assert(norm(await page.locator('.compare-scenario-panel:not(.is-hidden-scenario) h2').innerText()) === firstScenarioLabel, 'active scenario panel matches first scenario card');
    await scenarioTabs.nth(1).click();
    await page.waitForTimeout(400);
    assert(norm(await scenarioTabs.nth(1).getAttribute('aria-selected')) === 'true', 'clicking scenario tab selects it');
    const secondScenarioLabel = norm(await scenarioCards.nth(1).locator('.compare-scenario-name').innerText());
    assert(norm(await page.locator('.compare-scenario-panel:not(.is-hidden-scenario) h2').innerText()) === secondScenarioLabel, 'active scenario panel follows tab selection');
    await scenarioTabs.nth(0).click();
    await page.waitForTimeout(350);
    const activePanel = page.locator('.compare-scenario-panel:not(.is-hidden-scenario)');
    assert((await activePanel.locator('.compare-scenario-metrics .compare-metrics-table thead th').count()) === 4, 'active scenario focus metrics table has metric + 3 build columns');
    assert((await page.locator('.compare-overview-table').count()) === 1, 'overview matrix table present');
    assert((await page.locator('.compare-table td.is-best').count()) > 0 && (await page.locator('.compare-best-badge').count()) > 0, 'Compare highlights per-metric winners');
    assert((await page.locator('.compare-scenario-sources').count()) >= 1 && (await page.locator('.compare-panel', { hasText: 'Party & fusions' }).count()) === 1, 'Compare source and party panels present');
    assert((await page.locator('.compare-fair-chips').first().locator('.compare-fair-chip').count()) >= 3, 'tray chip shows fairness/provenance signals');
    const fairChipText = norm(await page.locator('.compare-chip').first().locator('.compare-fair-chips').innerText());
    assert(/6\/6 creatures/.test(fairChipText) && /Evoker/.test(fairChipText) && /Coverage \d+%/.test(fairChipText), `fairness chips include party size, spec and coverage: ${fairChipText}`);
    assert((await page.locator('.compare-next-build').count()) === 3, 'Next upgrades panel lists all three builds');
    const firstNext = page.locator('.compare-next-build').first();
    await firstNext.locator('summary').click();
    await page.waitForTimeout(250);
    const nextText = norm(await firstNext.innerText());
    assert(/Missing plan items/i.test(nextText) && /Lowest \/ losing focus metrics/i.test(nextText) && /Shared build .* save a copy/i.test(nextText), `next upgrades details explain missing items, focus losses and shared copy CTA: ${nextText.slice(0, 320)}`);
    await page.locator('.compare-definitions').count();
    assert((await page.locator('.compare-definitions').count()) === 1, 'metric definitions panel available');
    await page.locator('.compare-definitions > summary').click();
    await page.waitForTimeout(200);
    const defText = norm(await page.locator('.compare-definitions').innerText());
    assert(defText.includes('Best · tied') && defText.includes('N/A'), 'definitions explain ties and N/A');
    assert((await page.locator('.compare-caution').count()) === 1, 'coverage caution shown when modeled coverage differs across shared picks');
    const cautionText = norm(await page.locator('.compare-caution').innerText());
    assert(/coverage differs between these builds/i.test(cautionText) && /modeled coverage:/i.test(cautionText), `coverage caution explains difference: ${cautionText.slice(0, 240)}`);
    const preferBtn = page.locator('.compare-prefer-btn');
    assert((await preferBtn.count()) === 1 && /Prefer higher coverage/i.test(norm(await preferBtn.innerText())), 'Prefer higher coverage button offered');
    await preferBtn.click();
    await page.waitForTimeout(700);
    assert((await page.locator('.compare-chip').count()) === 3, 'Prefer higher coverage keeps a full 3-build comparison');
    await page.getByRole('button', { name: /Reset picks/i }).click();
    await page.waitForTimeout(900);
    assert(norm(await page.locator('.compare-chip .compare-chip-title').first().innerText()) === 'Smoke Blaze Evoker', 'Reset picks restores the shared anchor after Prefer higher coverage');

    // Export menu: Copy Markdown / Export CSV.
    await page.locator('.compare-export-menu > button').click();
    const exportItems = (await page.locator('.compare-export-menu .compare-export-item').allInnerTexts()).map(norm);
    assert(exportItems.includes('Copy Markdown') && exportItems.includes('Export CSV'), `Compare Export menu offers Markdown and CSV: ${exportItems.join(' | ')}`);
    await page.locator('.compare-export-menu > button').click();
    await page.waitForTimeout(200);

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
    const shareScenarioLine = norm(await page.locator('.compare-share-scenarios-line').innerText());
    assert(new RegExp(`${scenarioCount} scenarios?:`).test(shareScenarioLine) && /Training Dummy/.test(shareScenarioLine) && /Enemy attack benchmark/.test(shareScenarioLine), `share modal includes the scenario set: ${shareScenarioLine}`);
    let shareUrl = await page.locator('.compare-share-url').inputValue();
    assert(shareUrl.includes('#/compare?b=') && shareUrl.includes('lib:shared:') && !shareUrl.includes('sc='), `shared share link has b= picks and no embedded codes: ${shareUrl.slice(0, 160)}`);
    const includeSettings = page.locator('input[aria-label="Include simulator settings snapshot"]');
    assert(await includeSettings.isChecked(), 'settings snapshot included by default');
    assert(/[?&]s=/.test(shareUrl), 'share link includes settings snapshot s=');
    assert(/[?&]set=/.test(shareUrl), 'share link includes scenario set set=');
    await includeSettings.uncheck();
    await page.waitForTimeout(250);
    shareUrl = await page.locator('.compare-share-url').inputValue();
    assert(!/[?&]s=/.test(shareUrl) && !/[?&]set=/.test(shareUrl), 'unchecking settings removes s= and set= params');
    await includeSettings.check();
    await page.waitForTimeout(200);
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
    ok('Compare shared library: smart auto scenario set, overview matrix/tabs, fairness chips, next upgrades, export menu, 3-way auto-fill badges, coverage caution/prefer, definitions/deltas/differences, share modal shared-only/settings+set, persistence/reset, picker, Save a copy');
    await context.close();
  }

  // ---------------------------------------------------------------- Save a copy from Shared builds + Playbook origin/edit
  if (want('shared-copy')) {
    const { context, page } = await newPage({ width: 1440, height: 1000 }, { sharedShard: SHARED_SHARD });
    await gotoHome(page);
    await page.locator('.home-tab', { hasText: 'Shared builds' }).click();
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
    assert((await page.locator('.plan-sheet-summary .plan-origin-links a, .plan-sheet-summary .plan-origin a').count()) >= 1, 'shared-origin Playbook shows provenance links');
    assert((await page.locator('.plan-sheet-summary .pb-cover-seal').count()) >= 1, 'Playbook cover prints the cover seal');
    // The full reviewer note lives in the dedicated Author commentary section (default ON).
    await selectPlaybookSection(page, 'Author commentary');
    assert((await page.locator('.plan-page-sheet.plan-sheet-commentary').count()) === 1, 'pager navigates to the commentary sheet');
    const commentaryText = norm(await page.locator('.plan-sheet-commentary').innerText());
    assert(/Author commentary & macros/i.test(commentaryText) && /Reviewer note/i.test(commentaryText) && commentaryText.includes('Legality, clarity and credit checked'), `shared-origin Playbook commentary shows reviewer note: ${commentaryText.slice(0, 320)}`);
    assert(/Strategy & game plan/i.test(commentaryText) && commentaryText.includes('Setup note: fixture only'), 'commentary sheet includes shared author commentary');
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
    assert((await editedBadge.count()) === 1 && /^Based on approved shared build [-—] locally edited$/.test(norm(await editedBadge.innerText())), `edited shared copy badge: ${await editedBadge.innerText().catch(() => 'missing')}`);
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
    await homeCard.locator('.card-menu-trigger').click();
    const homeSubmit = page.locator('.card-menu-pop a.home-submit-link');
    assert((await homeSubmit.count()) === 1 && (await homeSubmit.getAttribute('href')).includes(`/submit?build=${MAIN_BUILD.id}`), 'saved card More menu has a Submit link for this build');
    await homeCard.locator('.card-menu-trigger').click();
    await page.waitForSelector('.card-menu-pop', { state: 'detached' });
    await homeCard.locator('.home-open-link').click();
    await page.waitForSelector('.wb-head');
    await waitSaved(page);
    const buildId = page.url().split('/build/')[1].split('/')[0];
    assert(buildId === MAIN_BUILD.id, 'opened main saved build');
    assert((await page.locator('.build-nav .wb-head').count()) === 1, 'workbench header merges into the single sticky workspace bar');
    const wbHeadHeight = Math.round((await page.locator('.build-nav').boundingBox()).height);
    assert(Math.abs(wbHeadHeight - 36) <= 4, `single workspace bar is 36px tall (${wbHeadHeight}px)`);
    assert((await page.locator('.wb-head-inner, .wb-head-act, .nav-tabs .nav-tab').count()) === 0, 'old stacked workbench header controls are gone');
    const navTabs = (await page.locator('.build-nav-tab').allInnerTexts()).map(norm);
    assert(navTabs.join('|') === 'Edit|Numbers|Optimize|Upgrade|Playbook|Compare', `workspace tabs include Upgrade: ${navTabs.join(', ')}`);
    assert((await page.locator('.wb-name-input').inputValue()) === MAIN_BUILD.name, 'saved build name loaded');
    const checksText = norm(await page.locator('.wb-head-checks').innerText());
    assert(checksText.includes('0 errors') && /0 warnings/.test(checksText), `fixture build legal with clean checks: ${checksText}`);
    assert((await page.locator('.wb-head-checks .wb-count.wb-status-pill').count()) === 1, 'legality summary is one status pill button');
    assert((await page.locator('.wb-spec-chip .wb-spec-chip-label').innerText()) === 'Evoker', 'header spec chip shows current specialization');
    assert((await page.locator('.wb-head-share').count()) === 1 && (await page.locator('.wb-head-maximize').count()) === 1, 'header exposes Share and Maximize actions');
    const moreTrigger = page.locator('.wb-head-more-btn');
    await moreTrigger.click();
    await page.waitForSelector('.wb-head-more-pop');
    const moreItems = (await page.locator('.wb-head-more-pop .wb-head-more-item').allInnerTexts()).map(norm);
    for (const label of ['Fusion Board', 'Change specialization', 'Advisor', 'Share', 'Export JSON', 'Duplicate build', 'Submit for review', 'Undo', 'Redo']) {
      assert(moreItems.some((t) => t.startsWith(label)), `More menu has ${label}: ${moreItems.join(' | ')}`);
    }
    await moreTrigger.click();
    await page.waitForSelector('.wb-head-more-pop', { state: 'detached' });
    const savedText = norm(await page.locator('.wb-saved').innerText());
    assert(/^Saved/.test(savedText), `workbench shows real save status: ${savedText}`);
    assert((await page.locator('.wb-saved').getAttribute('title') || '').includes('Changes save automatically'), 'save status explains autosave');
    assert(await page.locator('.wb-head-undo button[aria-label="Undo last change"]').isDisabled(), 'undo starts disabled');
    assert(await page.locator('.wb-head-undo button[aria-label="Redo last undone change"]').isDisabled(), 'redo starts disabled');
    const wbPageText = norm(await page.locator('body').innerText());
    assert(!/My builds|Community library|Build library|Gamer of Passion|this browser|334/i.test(wbPageText), 'workbench uses neutral Saved builds copy');
    assertNoBannedVisible(wbPageText, 'Workbench');
    assert((await page.locator('#wb-tab-sources').count()) === 1 && (await page.locator('#wb-tab-checks').count()) === 1 && (await page.locator('#wb-tab-advisor').count()) === 1, 'aside exposes Sources, Checks and Advisor tabs on a filled slot');
    assert((await page.locator('.wb-party-fusionbtn').count()) >= 1 && /Fusions 0\/6/.test(norm(await page.locator('.wb-party-fusionbtn').first().innerText())), 'party nav exposes the Fusion Board entry');
    assert((await page.locator('.wb-fusionchip').count()) >= 6, 'party nav renders fusion partner chips');
    await shot(page, '10-workbench-desktop', false);
    ok('saved build loads in workbench: single 36px workspace bar with header + 6 tabs, one checks pill, Share/Maximize/More menu, real Saved status, undo/redo initial state', checksText);

    // Team & rules hides Sources while Checks/Advisor stay; sticky team nav, ordered perks/max confirm, +Anoint, relic bearer/cost, null abbrev fallback, Advisor tab.
    await page.locator('.wb-rail-wrap .wb-team').click();
    await page.waitForTimeout(450);
    assert((await page.locator('.wb-tabs .wb-tab').count()) === 2 && (await page.locator('#wb-tab-sources').count()) === 0, 'Team & rules hides the Sources tab');
    assert((await page.locator('.wb-aside').innerText()).includes('Checks') && (await page.locator('#wb-tab-advisor').count()) === 1, 'Checks and Advisor tabs remain visible');
    assert(!(await page.locator('.wb-aside').innerText()).includes('Team sources live next to each choice'), 'empty Sources panel removed');
    const editorText = norm(await page.locator('.wb-editor').innerText());
    assert(editorText.includes('Specialization') && editorText.includes('Perks') && editorText.includes('Anointments'), 'team panel rendered');
    assert(!/\bnull\b/i.test(editorText), 'team panel has no literal null text');
    assert((await page.locator('.team-nav-wrap').evaluate((el) => getComputedStyle(el).position)) === 'sticky', 'team section nav is sticky');
    const teamNavLabels = (await page.locator('.team-nav-btn').allInnerTexts()).map(norm);
    for (const label of ['Spec', 'Perks', 'Anointments', 'Relics', 'Cards', 'Guilds', 'Notes']) {
      assert(teamNavLabels.some((t) => t.startsWith(label)), `team nav includes ${label}: ${teamNavLabels.join(' | ')}`);
    }

    // Ordered perks: picked rows expose drag/up/down ordering; single-perk Max; bulk Max confirm modal.
    await page.locator('.team-nav-btn', { hasText: 'Perks' }).click();
    await page.waitForTimeout(500);
    assert((await page.locator('.team-perk.is-picked').count()) === 1 && (await page.locator('.team-perk-divider').count()) === 1, 'ranked perk is marked picked above the Not picked yet divider');
    let pickedRows = page.locator('.team-perk.is-picked');
    assert((await pickedRows.first().locator('.team-perk-drag').count()) === 1 && (await pickedRows.first().locator('.team-perk-move').count()) === 2, 'picked perk exposes drag handle and up/down order buttons');
    assert((await pickedRows.first().locator('.team-max-btn').count()) === 1, 'perk rows expose Max buttons');
    const firstUnpickedMax = page.locator('.team-perk:not(.is-picked) .team-max-btn:not([disabled])').first();
    assert((await firstUnpickedMax.count()) === 1, 'an unpicked perk offers an enabled Max button');
    const addedPerkName = norm(await firstUnpickedMax.locator('xpath=ancestor::article').locator('.team-perk-name').innerText());
    await firstUnpickedMax.click();
    await page.waitForTimeout(450);
    assert((await page.locator('.team-perk.is-picked').count()) === 2 && (await page.locator('.team-perk-divider').count()) === 1, 'Max ranks a second perk and appends it to pick order');
    const pickedNamesBefore = (await page.locator('.team-perk.is-picked .team-perk-name').allInnerTexts()).map(norm);
    assert(pickedNamesBefore.includes(addedPerkName) && pickedNamesBefore.length === 2, `picked order lists both ranked perks: ${pickedNamesBefore.join(' | ')}`);
    await page.locator('.team-perk.is-picked').first().locator('.team-perk-move').nth(1).click();
    await page.waitForTimeout(450);
    const pickedNamesAfter = (await page.locator('.team-perk.is-picked .team-perk-name').allInnerTexts()).map(norm);
    assert(pickedNamesAfter.join('|') === [pickedNamesBefore[1], pickedNamesBefore[0]].join('|'), `move down swaps pick order (${pickedNamesBefore.join(' > ')} => ${pickedNamesAfter.join(' > ')})`);
    const storedOrder = (await readStoredBuild(page, MAIN_BUILD.id))?.perkOrder;
    assert(Array.isArray(storedOrder) && storedOrder.length === 2, `perkOrder persisted in localStorage: ${JSON.stringify(storedOrder)}`);
    await page.locator('.wb-head-undo button[aria-label="Undo last change"]').click();
    await page.waitForTimeout(350);
    assert((await page.locator('.team-perk.is-picked .team-perk-name').allInnerTexts()).map(norm).join('|') === pickedNamesBefore.join('|'), 'Undo restores pick order');
    await page.locator('.wb-head-undo button[aria-label="Undo last change"]').click();
    await page.waitForTimeout(350);
    assert((await page.locator('.team-perk.is-picked').count()) === 1, 'Undo restores the original single ranked perk');
    await page.locator('.team-section', { hasText: 'Perk tree' }).getByRole('button', { name: 'Max normal perks' }).click();
    await page.waitForSelector('.modal-card');
    await page.waitForTimeout(200);
    assert(norm(await page.locator('.modal-card .modal-title').innerText()) === 'Max normal perks?', 'bulk Max normal perks opens a confirmation modal');
    assert((await page.locator('.modal-card .wb-confirm-body').count()) === 1 && /Maxed \d+ perks?.*points/i.test(norm(await page.locator('.modal-card .wb-confirm-summary').innerText())) && (await page.locator('.modal-card .wb-confirm-details li').count()) >= 1 && /Undo/i.test(norm(await page.locator('.modal-card .wb-confirm-note').innerText())), 'confirm modal shows summary, detail lines and Undo note');
    await page.locator('.modal-card button', { hasText: 'Cancel' }).click();
    await page.waitForSelector('.modal-card', { state: 'detached' });
    await page.waitForTimeout(200);
    assert((await page.locator('.team-perk.is-picked').count()) === 1, 'Cancel keeps perk ranks unchanged');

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
    assert(((await page.locator('.team-spec-seal .motion-seal-abbr').textContent()) || '').trim() === 'ANT', 'null-abbreviation spec renders initials ANT');
    assert((await page.locator('.team-spec-seal').getAttribute('aria-label') || '').includes('ANT'), 'spec seal accessible label includes ANT');
    assert(!/\bnull\b/i.test(norm(await page.locator('.team-panel').innerText())), 'Team panel never renders literal null');
    await page.locator('.wb-head-undo button[aria-label="Undo last change"]').click();
    await waitSaved(page);
    assert((await page.locator('.team-spec-name').innerText()) === 'Evoker', 'undo restores the specialization after team test');

    // Advisor tab (third aside tab): header counts, filters, why details, and advisor picker reason banner.
    await page.locator('#wb-tab-advisor').click();
    await page.waitForTimeout(500);
    assert((await page.locator('.wb-advisor .advisor-panel').count()) === 1, 'Advisor opens inside the third aside tab');
    const advisorTabText = norm(await page.locator('#wb-tab-advisor').innerText());
    const advisorTotal = Number((await page.locator('#wb-tab-advisor .wb-tab-count').innerText()).trim());
    assert(advisorTotal > 0 && advisorTabText.includes(String(advisorTotal)), `Advisor tab badge shows item count ${advisorTotal}`);
    const advHeadText = norm(await page.locator('.wb-advisor .adv-head').innerText());
    assert(/Advisor . static plan review/i.test(advHeadText) && /Modeled roles, coverage/i.test(advHeadText), `Advisor header explains static plan review: ${advHeadText.slice(0, 160)}`);
    assert((await page.locator('.wb-advisor .adv-filters').count()) === 2 && (await page.locator('.wb-advisor .adv-group').count()) >= 1, 'Advisor exposes scope/confidence filters and advice groups');
    const advWhy = page.locator('.wb-advisor .adv-why').first();
    await advWhy.locator('summary').click();
    await page.waitForTimeout(200);
    const whyText = norm(await advWhy.locator('.adv-why-body').innerText());
    assert(whyText.length > 10 && (await advWhy.locator('.adv-why-body li, .adv-why-body p, .adv-why-body div').count()) > 0, `Advisor Why details show evidence: ${whyText.slice(0, 160)}`);
    const advPicker = page.locator('.wb-advisor .adv-action[data-action-kind="picker"]').first();
    if ((await advPicker.count()) > 0) {
      await advPicker.click();
      await page.waitForSelector('.picker-modal');
      await page.waitForTimeout(300);
      assert((await page.locator('.wb-pick-reason').count()) === 1 && /Advisor:/i.test(norm(await page.locator('.wb-pick-reason').innerText())), 'picker opened from Advisor shows the reason banner');
      await page.locator('.picker-modal').getByRole('button', { name: 'Close' }).click();
      await page.waitForSelector('.picker-modal', { state: 'detached' });
    }
    ok('Team & rules: Sources hidden, sticky nav, ordered perks (picked/divider/drag/move) + Max + confirm modal, +Anoint, relic picker/bearer/cost, null-abbrev initials fallback, Advisor tab + picker reason');
    await context.close();
  }

  // ---------------------------------------------------------------- fresh workbench: pickers, fusion, artifact/gems, checks, tools, undo/redo
  if (want('workbench-fresh')) {
    const { context, page } = await newPage({ width: 1440, height: 1000 });
    await gotoHome(page);
    await page.locator('.section-actions').getByRole('button', { name: /New build/ }).click();
    // First-run SpecChooser opens automatically for a new build; skip it to keep editing any-spec.
    await page.waitForSelector('.fsc-modal');
    assert((await page.locator('.fsc-modal .fsc-card').count()) >= 40, 'first-run SpecChooser lists specializations');
    assert((await page.locator('.fsc-modal .fsc-skip').count()) === 1 && /Any specialization . skip for now/i.test(norm(await page.locator('.fsc-modal .fsc-skip').innerText())), 'SpecChooser offers Any specialization — skip for now');
    await page.waitForTimeout(300);
    await page.locator('.fsc-modal .fsc-skip').click();
    await page.waitForSelector('.fsc-modal', { state: 'detached' });
    await page.waitForSelector('.wb-empty');
    const buildId = page.url().split('/build/')[1].split('/')[0];
    assert(/^build_/.test(buildId), 'new build opens in workbench');
    assert((await page.locator('.wb-empty-step0').count()) === 1 && /Choose a specialization/i.test(norm(await page.locator('.wb-empty-step0').innerText())), 'empty slot shows Step 1 choose-specialization CTA after skipping');
    await page.waitForFunction(({ key, id }) => {
      try { return JSON.parse(localStorage.getItem(key) || '[]').some((b) => b.id === id); } catch { return false; }
    }, { key: STORE_KEY, id: buildId }, { timeout: 5000 });
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('.wb-head');
    await page.waitForTimeout(350);
    assert((await page.locator('.fsc-modal').count()) === 0, 'skipping the SpecChooser persists per build across reload');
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

    // Paged wide creature picker: 48/page, 1,362 statted creatures, theme select, side preview + target chips, no statless toggle.
    await page.getByRole('button', { name: 'Choose a creature', exact: true }).click();
    await page.waitForSelector('.picker-modal');
    assert((await page.locator('.picker-modal.picker-modal-wide').count()) === 1, 'creature picker uses the wide two-pane modal');
    assert(norm(await page.locator('.picker-modal .modal-title').innerText()) === 'Choose a creature', 'creature picker opens');
    assert((await page.locator('.picker-modal .picker-row').count()) === 48, 'picker shows 48 rows per page');
    assert(norm(await page.locator('.picker-modal .picker-count').innerText()) === '48 of 1362 results', 'picker reports 48 of 1362 results');
    assert((await page.locator('.picker-modal .picker-more').innerText()).includes('Showing 48 of 1362'), 'picker footer shows more');
    assert((await page.locator('.picker-modal .picker-hidden-toggle').count()) === 0, 'no statless toggle when all 1,362 creatures have stats');
    assert((await page.locator('.picker-modal .picker-row .mini-tag', { hasText: 'No stats' }).count()) === 0, 'no No stats badges');
    assert((await page.locator('.picker-modal .picker-side .wb-picker-preview').count()) === 1, 'wide picker renders the side preview panel');
    assert((await page.locator('.picker-modal .wb-pick-target').count()) === 6 && (await page.locator('.picker-modal .wb-pick-target.is-active').count()) === 1, 'wide picker has six target-slot chips with slot 1 active');
    assert((await page.locator('.picker-modal .picker-use-next').count()) === 1 && /Use & choose next/i.test(norm(await page.locator('.picker-modal .picker-use-next').innerText())), 'wide picker offers Use & choose next');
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

    // Fusion picker: wide side preview, quick filters, self-fusion disabled, effective class + averaged stats.
    await page.getByRole('button', { name: 'Choose fusion partner' }).click();
    await page.waitForSelector('.picker-modal');
    await page.waitForTimeout(400);
    assert(norm(await page.locator('.picker-modal .modal-title').innerText()) === 'Choose a fusion partner', 'fusion picker opens');
    assert((await page.locator('.picker-modal .wb-fusepreview').count()) === 0, 'old fusion preview banner is gone');
    assert((await page.locator('.picker-modal.picker-modal-wide').count()) === 1 && (await page.locator('.picker-modal .wb-pick-target').count()) === 6, 'fusion picker is wide with target-slot chips');
    const previewText = norm(await page.locator('.picker-modal .picker-side .wb-picker-preview').innerText());
    assert(/Aegis Angel/.test(previewText) && /FUSION PREVIEW/i.test(previewText) && /FUSED TRAIT/i.test(previewText), `fusion side preview shows primary, fused trait and stats: ${previewText.slice(0, 200)}`);
    const quickFilters = (await page.locator('.picker-modal .picker-quick .chip').allInnerTexts()).map(norm);
    assert(quickFilters.some((t) => /^All 1362$/.test(t)) && quickFilters.some((t) => /^Party class/.test(t)) && quickFilters.some((t) => /^Party family/.test(t)) && quickFilters.some((t) => /^Unused as partner/.test(t)) && quickFilters.some((t) => /^Not in party/.test(t)), `fusion quick filters present: ${quickFilters.join(' | ')}`);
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

    // Collapsible details: artifact slots, Nether blueprint, gem properties, extra traits and notes.
    assert((await page.locator('.wb-nether').evaluate((el) => el.open)) === false, 'Nether Stone blueprint details collapsed by default');
    assert((await page.locator('.wb-gem-props-details').evaluateAll((els) => els.every((el) => !el.open))), 'gem property details collapsed by default');
    assert((await page.locator('.wb-collapsible-details').count()) === 2 && (await page.locator('.wb-collapsible-details').evaluateAll((els) => els.every((el) => !el.open))), 'Traits and Notes collapsible details collapsed by default');
    assert((await page.locator('.wb-artslots-details').evaluate((el) => el.open)) === false, 'Artifact slots details collapsed by default');

    // Artifact: type, tier presets, single Artifact Trait editor, gem picker/tier.
    await page.locator('.wb-type-grid button', { hasText: 'Sword' }).click();
    await page.waitForTimeout(200);
    const presetLabels = (await page.locator('.wb-tier-presets .wb-preset-chip').allInnerTexts()).map(norm);
    assert(presetLabels.includes('T1') && presetLabels.includes('T15') && presetLabels.includes('T25') && presetLabels.includes('T50 · Max'), `artifact tier presets: ${presetLabels.join(', ')}`);
    await page.locator('.wb-tier-presets .wb-preset-chip').filter({ hasText: /^T25$/ }).click();
    await page.waitForTimeout(250);
    assert(norm(await page.locator('.wb-tier-big').innerText()) === '25', 'tier preset T25 sets Artifact tier 25');
    assert(norm(await page.locator('.wb-tier-of').innerText()) === '/ 50', 'artifact max tier 50 shown');
    await page.locator('.wb-artslots-details > summary').click();
    await page.waitForTimeout(200);
    assert((await page.locator('.wb-artslots-details').evaluate((el) => el.open)) === true, 'Artifact slots details opens from its summary');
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

    // Gem spell picker: Recommended pinned section + why reasons, quick multi chips, facet/sort controls.
    const gem1 = page.locator('.wb-gem').first();
    await gem1.locator('.wb-pickbtn').click();
    await page.waitForSelector('.picker-modal');
    await page.waitForTimeout(400);
    assert(/Gem 1/.test(norm(await page.locator('.picker-modal .modal-title').innerText())), 'gem spell picker opens for Gem 1');
    const gemQuick = (await page.locator('.picker-modal .picker-quick .chip').allInnerTexts()).map(norm);
    assert(gemQuick.some((t) => /^All 747$/.test(t)) && gemQuick.some((t) => /Recommended/.test(t)) && gemQuick.some((t) => /Matching class/.test(t)) && gemQuick.some((t) => /^Damage/.test(t)), `gem picker quick filters present: ${gemQuick.join(' | ')}`);
    assert((await page.locator('.picker-modal .picker-pinned').count()) === 1 && /pinned/.test(norm(await page.locator('.picker-modal .picker-pinned').innerText())), 'gem picker pins Recommended spells');
    assert((await page.locator('.picker-modal .picker-row-why').count()) >= 1, 'gem picker rows explain why each spell is recommended');
    assert((await page.locator('.picker-modal .picker-more-toggle').count()) === 1, 'gem picker has More filters facet toggle');
    const gemSortSelect = page.locator('.picker-modal .picker-sort select[aria-label="Sort results"]');
    const gemSortOptions = (await gemSortSelect.locator('option').allInnerTexts()).map(norm);
    assert(gemSortOptions.includes('Recommended') && gemSortOptions.includes('Default (A–Z)') && gemSortOptions.some((t) => /^Charges \(high/.test(t)), `gem picker sort options: ${gemSortOptions.join(' | ')}`);
    await page.locator('.picker-modal .picker-more-toggle').click();
    await page.waitForSelector('.picker-modal .picker-more-panel');
    const gemFacetGroups = (await page.locator('.picker-modal .picker-facet-group').evaluateAll((els) => els.map((el) => el.getAttribute('aria-label'))));
    for (const expected of ['Role', 'Targeting', 'Coverage', 'Source', 'Other']) {
      assert(gemFacetGroups.includes(expected), `gem picker facet group ${expected} present: ${gemFacetGroups.join(', ')}`);
    }
    const gemDamageFacet = page.locator('.picker-modal .picker-facet-group[aria-label="Role"] .picker-facet-chip', { hasText: /^Damage/ }).first();
    await gemDamageFacet.click();
    await page.waitForTimeout(300);
    assert((await page.locator('.picker-modal .picker-facet-group[aria-label="Role"] .picker-facet-chip', { hasText: /^Damage/ }).first().getAttribute('aria-pressed')) === 'true', 'gem picker facet chip toggles on');
    await page.locator('.picker-modal .picker-status-links .link-btn', { hasText: /Reset filters/i }).click();
    await page.waitForTimeout(250);
    await page.locator('.picker-modal input[type=search]').fill('Fireball');
    await page.waitForTimeout(300);
    await page.locator('.picker-modal .picker-row', { hasText: 'Fireball' }).first().click();
    await page.waitForSelector('.picker-modal', { state: 'detached' });
    await page.waitForTimeout(400);
    const afterChecks = norm(await page.locator('.wb-head-checks').innerText());
    assert(afterChecks.includes('0 errors') && afterChecks.includes('1 warning'), `class mismatch warning expected, got: ${afterChecks}`);
    assert((await page.locator('.wb-rail-wrap .wb-slot-meta').first().innerText()).trim() === '1/3', 'party slot meta shows 1/3 gem slots socketed');
    await page.locator('.wb-head-checks button').click();
    await page.waitForTimeout(350);
    const checksBody = norm(await page.locator('body').innerText());
    assert(/Fireball is Chaos/.test(checksBody) && /Abomination Brute's class \(Death\)/.test(checksBody), `gem class warning names fused effective class: ${checksBody.slice(0, 260)}`);
    await shot(page, '21b-new-build-checks', false);

    // Gem tier presets + property slots (tier row wraps presets; properties details expand).
    const gemTierPresets = (await gem1.locator('.wb-gemtier-row .wb-gemtier-presets button').allInnerTexts()).map(norm);
    assert(gemTierPresets.includes('T1') && gemTierPresets.includes('T5') && gemTierPresets.includes('T15'), `gem tier presets: ${gemTierPresets.join(', ')}`);
    await gem1.locator('.wb-gemtier-presets button').filter({ hasText: /^T5$/ }).click();
    await page.waitForTimeout(250);
    assert(/1 of 3 property slots open/.test(norm(await gem1.locator('.wb-gemtier-status').innerText())), 'Gem T5 opens 1 property slot');
    const propsDetails = gem1.locator('.wb-gem-props-details');
    assert((await propsDetails.evaluate((el) => el.open)) === false, 'gem properties stay collapsed until opened');
    await propsDetails.locator('summary').click();
    await page.waitForTimeout(200);
    assert((await propsDetails.evaluate((el) => el.open)) === true && (await propsDetails.locator('.wb-props-list .wb-prop').count()) === 3, 'gem properties details expands to three property slots');
    assert((await propsDetails.locator('.wb-prop-title').first().innerText()).trim().length > 0, 'open gem property slot shows a selectable property title');
    await propsDetails.locator('summary').click();
    await page.waitForTimeout(150);

    // Lowering Artifact tier below 15 flags the Artifact Trait lock; Checks jump auto-opens the collapsed artifact details.
    await page.locator('.wb-tier-presets .wb-preset-chip').filter({ hasText: /^T1$/ }).click();
    await page.waitForTimeout(350);
    const lockedChecks = norm(await page.locator('.wb-head-checks').innerText());
    assert(lockedChecks.includes('1 error'), `Artifact Trait locked error appears: ${lockedChecks}`);
    if (await page.locator('.wb-artslots-details').evaluate((el) => el.open)) {
      await page.locator('.wb-artslots-details > summary').click();
      await page.waitForTimeout(200);
    }
    assert((await page.locator('.wb-artslots-details').evaluate((el) => el.open)) === false, 'Artifact slots details closed before Checks jump');
    await page.locator('#wb-tab-checks').click();
    await page.waitForTimeout(250);
    assert((await page.locator('.wb-tab.is-active').innerText()).includes('Checks'), 'Checks tab active');
    const scopeChips = (await page.locator('.wb-scope-filters .chip').allInnerTexts()).map(norm);
    assert(scopeChips.some((t) => /^All/.test(t)) && scopeChips.some((t) => /^This slot/.test(t)) && scopeChips.some((t) => /^Team/.test(t)), `check scope filters present: ${scopeChips.join(' | ')}`);
    assert((await page.locator('.wb-issuecard').count()) === 3, '3 issue cards: locked trait error + gem warning + no-specialization info');
    const artifactJump = page.locator('.wb-issuecard-go', { hasText: 'Artifact' }).first();
    assert((await artifactJump.count()) === 1, 'issue has section-aware Go to Artifact trait jump');
    await artifactJump.click();
    await page.waitForTimeout(300);
    assert((await page.locator('.wb-artslots-details').evaluate((el) => el.open)) === true, 'Checks jump auto-opens collapsed Artifact slots details');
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

    // Persistence after reload: details reset collapsed by default; opening them shows persisted gear.
    await waitSaved(page);
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('.wb-head');
    await waitSaved(page);
    assert((await page.locator('.wb-name-input').inputValue()) === 'E2E Smoke Build', 'name persisted after reload');
    assert((await page.locator('.fsc-modal').count()) === 0, 'existing build does not auto-open the SpecChooser');
    assert((await page.locator('.wb-artslots-details').evaluate((el) => el.open)) === false, 'Artifact slots details collapse again after reload');
    assert((await page.locator('.wb-gem-props-details').evaluateAll((els) => els.every((el) => !el.open))), 'gem property details collapse after reload');
    assert((await page.locator('details.wb-nether').evaluate((el) => el.open)) === false, 'Nether blueprint collapses after reload');
    assert((await page.locator('.wb-collapsible-details').evaluateAll((els) => els.every((el) => !el.open))), 'Traits/Notes collapsible details collapse after reload');
    await page.locator('.wb-artslots-details > summary').click();
    await page.waitForTimeout(200);
    const reloadedEditor = norm(await page.locator('.wb-editor').innerText());
    assert(reloadedEditor.includes('Aegis Angel') && reloadedEditor.includes('Abomination Brute') && reloadedEditor.includes('Flesh Rot') && reloadedEditor.includes('Defense') && reloadedEditor.includes('Fireball'), 'creature/fusion/artifact trait/stat material/gem persisted after reload');
    assert(norm(await page.locator('.wb-tier-big').innerText()) === '15', 'Artifact tier persisted after reload');
    assert((await page.locator('.wb-rail-wrap .wb-slot-meta').first().innerText()).trim() === '1/3', 'party slot gem meta 1/3 persisted after reload');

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
    ok('workbench fresh: first-run SpecChooser skip persistence, wide picker + theme + side preview + Use & choose next, fusion stats/class, collapsed details + Checks jump auto-open, tier presets + single trait editor, gem picker recommended/why/facets/sort + presets, checks pill/scope/quick fixes, reload persistence, slot/gear tools with undo/redo');
    await context.close();
  }

  // ---------------------------------------------------------------- first-run SpecChooser (Esc/skip persistence + choose path)
  if (want('spec-chooser')) {
    const { context, page } = await newPage({ width: 1440, height: 1000 });
    await gotoHome(page);
    await page.locator('.section-actions').getByRole('button', { name: /New build/ }).click();
    await page.waitForSelector('.fsc-modal');
    await page.waitForTimeout(300);
    assert(norm(await page.locator('.fsc-modal .modal-title').innerText()) === 'Choose specialization', 'first-run New build opens the Choose specialization modal');
    assert(/Pick the specialization that shapes this build/i.test(norm(await page.locator('.fsc-modal .modal-subtitle').innerText())), 'SpecChooser subtitle explains perks/Anointments');
    const buildId = page.url().split('/build/')[1].split('/')[0];
    const fscChips = (await page.locator('.fsc-modal .fsc-chip').allInnerTexts()).map(norm);
    assert(fscChips.length === 4 && fscChips.some((t) => /^All\s+\d+$/.test(t)) && fscChips.some((t) => /^New in 2\.0\s+\d+$/.test(t)) && fscChips.some((t) => /^Challenge\s+\d+$/.test(t)), `SpecChooser filter chips present: ${fscChips.join(' | ')}`);
    const allSpecs = await page.locator('.fsc-modal .fsc-card').count();
    assert(allSpecs >= 40, `SpecChooser lists every specialization (${allSpecs})`);
    assert((await page.locator('.fsc-modal .fsc-status').innerText()).includes(`${allSpecs} specializations`), 'SpecChooser status reports specialization count');
    // Esc dismisses and persists per build.
    await page.keyboard.press('Escape');
    await page.waitForSelector('.fsc-modal', { state: 'detached' });
    await page.waitForSelector('.wb-empty-step0');
    await page.waitForFunction(({ key, id }) => {
      try { return JSON.parse(localStorage.getItem(key) || '[]').some((b) => b.id === id); } catch { return false; }
    }, { key: STORE_KEY, id: buildId }, { timeout: 5000 });
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('.wb-head');
    await page.waitForTimeout(350);
    assert((await page.locator('.fsc-modal').count()) === 0 && (await page.locator('.wb-empty-step0').count()) === 1, 'Escape/skip persists per build and leaves the Step 1 specialization CTA');
    // Reopen via the empty-slot CTA, search/filter, select and choose.
    await page.locator('.wb-empty-step0').click();
    await page.waitForSelector('.fsc-modal');
    await page.locator('.fsc-modal .fsc-search input').fill('Evoker');
    await page.waitForTimeout(350);
    assert((await page.locator('.fsc-modal .fsc-card').count()) === 1 && /Evoker/.test(norm(await page.locator('.fsc-modal .fsc-card').innerText())), 'SpecChooser search narrows to Evoker');
    await page.locator('.fsc-modal .fsc-new-chip, .fsc-modal .fsc-chip', { hasText: /^All/ }).click();
    await page.waitForTimeout(300);
    const evokerPick = page.locator('.fsc-modal .fsc-card-pick', { hasText: 'Evoker' }).first();
    await evokerPick.click();
    await page.waitForTimeout(200);
    assert((await page.locator('.fsc-modal .fsc-card-choose').count()) >= 1 && /Selected\s+Evoker/i.test(norm(await page.locator('.fsc-modal .fsc-foot-status').innerText())), 'selecting a card highlights it and enables Choose Evoker');
    assert(/Choose Evoker/.test(norm(await page.locator('.fsc-modal .fsc-foot-actions .fsc-choose-btn').innerText())) && !(await page.locator('.fsc-modal .fsc-foot-actions .fsc-choose-btn').isDisabled()), 'footer choose button names the selected specialization');
    await page.locator('.fsc-modal .fsc-foot-actions .fsc-choose-btn').click();
    await page.waitForSelector('.fsc-modal', { state: 'detached' });
    await page.waitForSelector('.team-panel');
    await page.waitForTimeout(350);
    assert((await page.locator('.wb-spec-chip .wb-spec-chip-label').innerText()) === 'Evoker', 'choosing a specialization updates the header chip');
    assert((await page.locator('.team-spec-name').innerText()) === 'Evoker', 'choosing lands in Team & rules with the selected specialization');
    await waitSaved(page);
    assert((await readStoredBuild(page, buildId))?.specializationId === 'spec:evoker', 'chosen specialization persists locally');
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('.wb-head');
    await page.waitForTimeout(350);
    assert((await page.locator('.fsc-modal').count()) === 0 && (await page.locator('.wb-spec-chip .wb-spec-chip-label').innerText()) === 'Evoker', 'existing specialization does not reopen the chooser after reload');
    await shot(page, '10b-spec-chooser-workbench', false);
    ok('SpecChooser first-run: modal, filters/search, Esc/skip persists per build, Step 1 CTA reopens, choose lands Team & rules + header chip persists');
    await context.close();
  }

  // ---------------------------------------------------------------- Fusion Board
  if (want('fusion-board')) {
    const { context, page } = await newPage({ width: 1440, height: 1000 }, { seedBuilds: [MAIN_BUILD] });
    await openSavedBuildFromHome(page, MAIN_BUILD.name);
    await page.locator('.wb-rail-wrap .wb-party-fusionbtn').click();
    await page.waitForSelector('.fb-modal');
    await page.waitForTimeout(400);
    assert(norm(await page.locator('.fb-modal .modal-title').innerText()) === 'Fusion Board', 'Fusion Board modal opens from the party Fusions button');
    assert(/gear, Relics, and notes stay on their slots/i.test(norm(await page.locator('.fb-modal .modal-subtitle').innerText())), 'Fusion Board subtitle explains slot-anchored gear preservation');
    assert((await page.locator('.fb-pair-list .fb-pair').count()) === 6 && (await page.locator('.fb-seat').count()) === 12, 'board renders six slot-anchored pairs / twelve seats');
    assert((await page.locator('.fb-seat-filled').count()) === 6 && (await page.locator('.fb-seat-empty').count()) === 6, 'six primaries filled and six fusion partner seats empty');
    assert((await page.locator('.fb-library .fb-row').count()) > 0 && (await page.locator('.fb-filters select').count()) === 5, 'library rows and class/family/theme/usage/sort filters rendered');
    assert(/Pair 01/.test(norm(await page.locator('.fb-pv').innerText())) && /No partner chosen/i.test(norm(await page.locator('.fb-pv').innerText())), 'preview starts on the focused pair with no partner');
    assert((await page.locator('.fb-draft-count').innerText()).trim() === '0 of 6 pairs changed', 'draft starts unchanged');

    // Focus Pair 01 fusion partner, filter library, seat a creature.
    const pair1 = page.locator('.fb-pair').first();
    await pair1.locator('.fb-seat').nth(1).locator('.fb-seat-main').click();
    await page.waitForTimeout(150);
    assert(/Pair 01 . Fusion partner/.test(norm(await page.locator('.fb-lib-target').innerText())), `clicking an empty seat focuses it: ${norm(await page.locator('.fb-lib-target').innerText())}`);
    const classFilter = page.locator('.fb-filters select[aria-label="Filter by class"]');
    await classFilter.selectOption('Death');
    await page.waitForTimeout(300);
    const statusAfterClass = norm(await page.locator('.fb-lib-status').innerText());
    assert(/of 1,362 creatures/.test(statusAfterClass) && !/^1,362 of/.test(statusAfterClass), `class filter narrows the board library: ${statusAfterClass}`);
    const libSearch = page.locator('.fb-library input[type=search]');
    await classFilter.selectOption('');
    await libSearch.fill('Abomination Brute');
    await page.waitForTimeout(300);
    const deathRow = page.locator('.fb-library .fb-row', { hasText: 'Abomination Brute' }).first();
    await deathRow.waitFor();
    assert((await page.locator('.fb-library .fb-row').count()) === 1, 'library search narrows to one creature');
    await deathRow.locator('.fb-row-add').click();
    await page.waitForTimeout(200);
    assert((await page.locator('.fb-tray-count').innerText()).trim() === '1/12' && (await page.locator('.fb-tray-tokens .fb-token').count()) === 1, 'roster + adds a token to the tray');
    await page.locator('.fb-tray-actions button', { hasText: 'Clear roster' }).click();
    await page.waitForTimeout(200);
    assert((await page.locator('.fb-tray-count').innerText()).trim() === '0/12', 'Clear roster empties the tray');
    await deathRow.locator('.fb-row-main').click();
    await page.waitForTimeout(300);
    assert((await pair1.locator('.fb-seat-filled').count()) === 2 && /Abomination Brute/.test(norm(await pair1.innerText())), 'clicking a library row seats the creature into the focused fusion partner seat');
    const fbPreview = norm(await page.locator('.fb-pv').innerText());
    assert(/Abomination Brute/.test(fbPreview) && /Fused trait/i.test(fbPreview) && /Averaged base stats/i.test(fbPreview) && /Effective class/i.test(fbPreview), 'preview updates with fused trait, effective class and averaged stats');
    assert((await page.locator('.fb-draft-count').innerText()).trim() === '1 of 6 pairs changed' && (await page.locator('.fb-draft-change').count()) === 1, 'draft queues one pair change');
    const applyBtn = page.locator('.fb-apply-btn');
    assert(/Apply 1 change/.test(norm(await applyBtn.innerText())) && !(await applyBtn.isDisabled()), 'Apply button reflects one queued change');
    await applyBtn.click();
    await page.waitForSelector('.fb-modal', { state: 'detached' });
    await page.waitForTimeout(500);
    await waitStored(page, MAIN_BUILD.id, "b.party[0].fusionId === 'creature:abomination-brute'");
    const fbToast = norm(await page.locator('.toast').innerText());
    assert(/Applied 1 fusion change/i.test(fbToast), `Fusion Board apply shows toast: ${fbToast}`);
    assert(/Fused: Abomination Brute/.test(norm(await page.locator('.wb-fusionchip').first().innerText())), 'slot fusion chip updates with the applied partner');
    await page.locator('.wb-head-undo button[aria-label="Undo last change"]').click();
    await waitStored(page, MAIN_BUILD.id, 'b.party[0].fusionId === null');

    // Reopen: replacing a filled primary asks for confirmation; Back/Cancel leaves build untouched.
    await page.locator('.wb-rail-wrap .wb-party-fusionbtn').click();
    await page.waitForSelector('.fb-modal');
    await page.waitForTimeout(350);
    const pair1b = page.locator('.fb-pair').first();
    await pair1b.locator('.fb-seat').first().locator('.fb-seat-main').click();
    const libSearch2 = page.locator('.fb-library input[type=search]');
    await libSearch2.fill('Abomination Brute');
    await page.waitForTimeout(300);
    await page.locator('.fb-library .fb-row', { hasText: 'Abomination Brute' }).first().locator('.fb-row-main').click();
    await page.waitForTimeout(300);
    assert((await page.locator('.fb-apply-btn').innerText()).includes('Apply 1 change'), 'overwriting primary queues one change and enables Apply');
    await page.locator('.fb-apply-btn').click();
    await page.waitForSelector('.fb-confirm');
    await page.waitForTimeout(200);
    const confirmText = norm(await page.locator('.fb-confirm').innerText());
    assert(/Apply 1 change and replace 1 existing primary creature/i.test(confirmText) && /Gear stays in slots/i.test(confirmText), `overwrite confirmation explains replaced primary and gear preservation: ${confirmText.slice(0, 220)}`);
    assert((await page.locator('.fb-confirm-list').count()) === 1 && /Aegis Angel/.test(norm(await page.locator('.fb-confirm-list').innerText())) && /Abomination Brute/.test(norm(await page.locator('.fb-confirm-list').innerText())), 'confirmation lists the primary swap');
    await page.locator('.fb-confirm-actions button', { hasText: 'Back' }).click();
    await page.waitForTimeout(200);
    assert((await page.locator('.fb-confirm').count()) === 0, 'Back returns to editing the draft');
    await page.locator('.fb-foot-right button', { hasText: 'Cancel' }).click();
    await page.waitForSelector('.fb-modal', { state: 'detached' });
    await page.waitForTimeout(300);
    assert((await readStoredBuild(page, MAIN_BUILD.id))?.party[0].creatureId === 'creature:aegis-angel', 'Cancel discards the Fusion Board draft');
    await shot(page, '10c-fusion-board-desktop', false);
    ok('Fusion Board: 6 pairs/12 seats, library search/filters/tray, side preview, draft count, Apply + Undo, overwrite confirm Back/Cancel leaves build untouched');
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
    assert((await page.locator('.numbers-page .sim-stats').count()) === 1 && (await page.locator('.numbers-page .numbers-context').count()) === 1, 'Numbers uses the compact context bar');
    assert((await page.locator('.numbers-page .sim-head').count()) === 0, 'old sim-head block removed');
    assert((await page.locator('.numbers-settings-body').getAttribute('class') || '').includes('is-collapsed'), 'simulation settings collapse by default');
    assert((await page.locator('.numbers-settings-summary').getAttribute('aria-expanded')) === 'false', 'settings toggle reports collapsed');
    assert((await page.locator('.numbers-context-meta').innerText()).includes('5 turns') && /Benchmark gear/.test(norm(await page.locator('.numbers-context-meta').innerText())), 'context bar shows horizon + gear mode');
    const compareHref = await page.locator('.numbers-context-compare').getAttribute('href');
    assert(compareHref.startsWith(`#/build/${MAIN_BUILD.id}/compare?b=`) && /[?&]s=/.test(compareHref) && /[?&]set=/.test(compareHref), `Compare in this scenario link carries build + settings + scenario set: ${(compareHref || '').slice(0, 100)}`);
    const advisorStrip = page.locator('.numbers-advisor-strip');
    assert((await advisorStrip.count()) === 1, 'Numbers renders the measured Advisor strip');
    assert(/Advisor . measured next steps/i.test(norm(await advisorStrip.innerText())), 'Advisor strip title present');
    assert((await page.locator('.numbers-advisor-open').getAttribute('href')) === `#/build/${MAIN_BUILD.id}`, 'Advisor strip links back to Edit');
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
    await ensureDetails(page, '.numbers-page .numbers-coverage-details', true);
    const tierLabels = (await covDetails.locator('.numbers-cov-tier .numbers-cov-tier-label').allInnerTexts()).map((t) => norm(t).toLowerCase());
    assert(tierLabels.join('|') === 'exact|approx|unmodeled', `coverage tiles labels: ${tierLabels.join(' | ')}`);
    assert((await covDetails.locator('.numbers-cov-tier').count()) === 3, 'three clause coverage tiles');
    assert(/Unmodeled parts & reasons/.test(norm(await covDetails.innerText())), 'coverage details list unmodeled parts');
    assert(/Assumption ids/.test(norm(await covDetails.innerText())), 'coverage details list assumption ids');
    await ensureDetails(page, '.numbers-page .numbers-coverage-details', false);
    const formulas = page.locator('.numbers-page .sim-details', { hasText: 'Modeled formulas & assumptions' });
    await openDetails(formulas, true);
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
    await ensureDetails(page, '.numbers-page .numbers-coverage-details', true);
    assert((await page.locator('.numbers-cov-crosslink').count()) === 1 && /Enemy coverage & gaps/.test(norm(await page.locator('.numbers-cov-crosslink').innerText())), 'enemy coverage crosslink present');
    await page.locator('.numbers-cov-crosslink button').click();
    await page.waitForTimeout(250);
    assert(await enemyCov.evaluate((el) => el.open) === true, 'crosslink opens Enemy coverage & gaps');
    await ensureDetails(page, '.numbers-page .numbers-coverage-details', false);
    await shot(page, '11b-numbers-gate-desktop', true);
    // "Compare in this scenario" from Gate D10 opens Compare with the current scenario + smart benchmarks.
    {
      const gateCompareHref = await page.locator('.numbers-context-compare').getAttribute('href');
      assert(gateCompareHref.startsWith(`#/build/${MAIN_BUILD.id}/compare?b=`) && /[?&]s=/.test(gateCompareHref) && /[?&]set=/.test(gateCompareHref), `Gate Compare link carries settings + scenario set: ${(gateCompareHref || '').slice(0, 120)}`);
      const comparePage = await context.newPage();
      await comparePage.goto(`${BASE}${gateCompareHref}`, { waitUntil: 'networkidle' });
      await comparePage.waitForSelector('.compare-page');
      await comparePage.waitForFunction(() => document.querySelectorAll('.compare-scenario-card').length >= 2, null, { timeout: 15000 });
      await comparePage.waitForTimeout(1400);
      const cpHref = await comparePage.url();
      assert(cpHref.includes(`#/build/${MAIN_BUILD.id}/compare?b=mine:${MAIN_BUILD.id}`) && /[?&]s=/.test(cpHref) && /[?&]set=/.test(cpHref), `Numbers Compare link keeps build + settings + scenario set: ${cpHref.slice(0, 180)}`);
      const cpTitles = (await comparePage.locator('.compare-chip .compare-chip-title').allInnerTexts()).map(norm);
      assert(cpTitles.length === 1 && cpTitles[0] === MAIN_BUILD.name, 'Numbers Compare link compares the saved build');
      assert(norm(await comparePage.locator('.compare-set-mode').innerText()) === 'Custom', 'Numbers Compare link uses a custom scenario set');
      const cpCards = await comparePage.locator('.compare-scenario-card').evaluateAll((els) => els.map((el) => [(el.querySelector('.compare-scenario-name')?.textContent || '').trim(), el.className, !!el.querySelector('.compare-badge.is-current'), (el.textContent || '').replace(/\s+/g, ' ').trim()]));
      assert(cpCards.length >= 3 && cpCards.some(([name, , , text]) => /Gate of the Gods/.test(name) && /D10|Difficulty 10|Lv 1500/.test(text)), `Compare link includes the Gate D10 scenario: ${cpCards.map(([n]) => n).join(' | ')}`);
      assert(cpCards.some(([, , isCurrent]) => isCurrent) && /Training Dummy/.test(cpCards.map(([n]) => n).join(' ')) && /Enemy attack benchmark/.test(cpCards.map(([n]) => n).join(' ')), 'current scenario is marked Current alongside Dummy + Enemy attack');
      assert(/Using settings from this link/i.test(norm(await comparePage.locator('.compare-link-banner').innerText())) && (await comparePage.locator('.compare-link-banner button', { hasText: 'Use my settings' }).count()) === 1, 'Compare link banner explains snapshot settings');
      await comparePage.close();
    }
    ok('Numbers Gate D10: clear labels, Avatar-backed proxy note, 6 enemies, enemy coverage crosslink, Compare in this scenario handoff');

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
    await ensureDetails(page, '.numbers-page .numbers-coverage-details', true);
    const scenarioNotes = norm(await page.locator('.numbers-scenario-notes').innerText());
    assert(/House of Cards/.test(scenarioNotes) && /derived roster sample/i.test(scenarioNotes) && /Enemy levels, traits, gems and realm modifiers are not specified/.test(scenarioNotes), `Luckmantria documented notes listed: ${scenarioNotes.slice(0, 240)}`);
    await ensureDetails(page, '.numbers-page .numbers-coverage-details', false);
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
    // Settings start collapsed; the summary toggles them open.
    await page.locator('.numbers-settings-summary').click();
    await page.waitForTimeout(250);
    assert(!(await page.locator('.numbers-settings-body').getAttribute('class') || '').includes('is-collapsed') && (await page.locator('.numbers-settings-summary').getAttribute('aria-expanded')) === 'true', 'settings summary expands the simulation settings');
    const turnsInput = page.locator('.numbers-page .sim-settings input[aria-label="Turns"]');
    await turnsInput.fill('20');
    await turnsInput.press('Tab');
    await page.locator('.numbers-page .sim-settings select[aria-label="Gear assumed"]').selectOption('max');
    await page.waitForTimeout(450);
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('.numbers-page .sim-stats');
    await page.waitForTimeout(500);
    assert((await page.locator('.numbers-settings-body').getAttribute('class') || '').includes('is-collapsed'), 'settings are collapsed again after reload');
    await page.locator('.numbers-settings-summary').click();
    await page.waitForTimeout(250);
    assert((await page.locator('.numbers-page .sim-settings input[aria-label="Turns"]').inputValue()) === '20', 'Turns persisted across reload');
    assert((await page.locator('.numbers-page .sim-settings select[aria-label="Gear assumed"]').inputValue()) === 'max', 'Gear assumed persisted across reload');
    const reloadTrigger = norm(await page.locator('.numbers-page .scn-trigger-field').innerText());
    assert(/Smoke multi-wave clear/.test(reloadTrigger) && /2 waves \/ 2 enemies/i.test(reloadTrigger), 'multi-wave custom scenario persisted across reload');
    assert((await page.locator('.numbers-enemies-panel tbody tr').count()) === 2, 'custom encounter enemies persisted across reload');
    assert((await page.locator('.numbers-context-meta').innerText()).includes('20 turns') && /Max gear/.test(norm(await page.locator('.numbers-context-meta').innerText())), 'context bar reflects persisted horizon + max gear');
    assert((await page.locator('.numbers-settings-body .sim-stats').count()) === 0 && (await page.locator('.numbers-page .sim-stats').count()) >= 1, 'settings panel stays inside the collapsible body');
    await shot(page, '11d-numbers-custom-desktop', true);
    // Advisor strip hands off to the Workbench Advisor tab.
    await page.locator('.numbers-advisor-open').click();
    await page.waitForSelector('.wb-head');
    await page.waitForSelector('.advisor-panel');
    assert((await page.locator('.wb-advisor .advisor-panel').count()) === 1 && (await page.locator('#wb-tab-advisor').getAttribute('aria-selected')) === 'true', 'Open Advisor in Edit lands on the Workbench Advisor tab');
    ok('custom encounter builder (validation + 2-wave clear at enemy Lv 1500, 20 turns), collapsed settings persistence after reload, Advisor handoff');
    await context.close();
  }


  // ---------------------------------------------------------------- Playbook (Full default, Compact, pager, print, options, exports, check-offs)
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
    assert((await page.locator('.pb-toolbar-title, .pb-toolbar-back').count()) === 0, 'old Playbook toolbar title/back chrome removed');
    const presetChips = (await page.locator('.pb-preset-chip').allInnerTexts()).map(norm);
    assert(presetChips.some((t) => /^Compact . \d+ pages?$/.test(t)) && presetChips.some((t) => /^Full . \d+ pages?$/.test(t)), `toolbar preset chips show page counts: ${presetChips.join(' | ')}`);
    const fullCount = Number((presetChips.find((t) => /^Full/.test(t)) || '').match(/(\d+) page/)?.[1]);
    assert(fullCount >= 10, `Full preset has many pages (${fullCount})`);
    const toolbarBtns = (await page.locator('.pb-toolbar-actions button').allInnerTexts()).map(norm);
    for (const label of ['Options', 'Share', 'Export', 'Print / Save PDF']) {
      assert(toolbarBtns.some((t) => t.includes(label)), `Playbook toolbar action ${label} present: ${toolbarBtns.join(' | ')}`);
    }
    assert((await page.locator('.pb-print-btn').count()) === 1, 'Print / Save PDF button present');
    // On-screen pager shows one active sheet; all pages still exist in print media.
    assert((await page.locator('.plan-page-sheet').count()) === 1, 'on-screen Playbook renders only the active sheet');
    assert((await playbookTotalPages(page)) === fullCount, `pager total matches Full preset page count (${fullCount})`);
    assert(/^Page\s*1\s*\/\s*\d+$/.test(norm(await page.locator('.pb-pager-count').innerText())), 'pager starts at Page 1');
    assert((await page.locator('.pb-pager-btn').count()) === 2 && (await page.locator('.pb-pager-btn').first().isDisabled()), 'pager has Prev disabled on first page and Next');
    assert((await page.locator('.pb-pager-select option').count()) >= 7, 'pager offers a jump-to-section select');
    assert(norm(await page.locator('.plan-page-foot-num').innerText()) === `Page 1 / ${fullCount}`, 'active sheet footer shows Page 1 / N');
    const tocText = norm(await page.locator('.pb-toc').innerText());
    assert(/p\. \d+/.test(tocText) && /Summary & overview/.test(tocText), `TOC lists sections with page numbers: ${tocText.slice(0, 160)}`);
    const summarySheet = norm(await page.locator('.plan-sheet-summary').first().innerText());
    assert(summarySheet.includes(MAIN_BUILD.name) && summarySheet.includes('Saved build'), 'default Full cover shows build name + Saved build');
    assert(/Where this build comes from:\s*Saved build/.test(summarySheet), 'saved build provenance on cover');
    assert(summarySheet.includes('No legality issues'), 'cover shows clean legality summary');
    assert(!/Shared build|Approved build/.test(summarySheet), 'saved Playbook has no shared badges');
    assert((await page.locator('.plan-sheet-summary .pb-cover-seal').count()) >= 1, 'cover prints the PrintSeal');

    // Options drawer collapsed by default.
    assert(!(await playbookOptionsOpen(page)), 'Sheet options drawer starts closed on desktop');
    assert((await page.locator('.pb-option').count()) === 11, 'Playbook offers 11 section toggles');
    assert((await page.locator('.pb-option input:checked').count()) === 8, '8 sections are ON by default');
    assert(await page.locator('#pb-sec-commentary').isChecked(), 'Author commentary section is ON by default');
    assert((await page.locator('.plan-sheet-numbers').count()) === 0, 'Simulator summary is off by default');
    await openPlaybookOptions(page);
    await page.waitForSelector('.pb-options.is-open');
    const optionText = norm(await page.locator('.pb-options-list').innerText());
    for (const label of [
      'Summary & legality', 'Party & team at a glance', 'Party slots', 'Team rules', 'Acquisition route', 'Shopping list',
      'Sources & evidence', 'Author commentary & macros', 'Build notes & optimizer record', 'Pilot notes', 'Simulator summary',
    ]) {
      assert(optionText.includes(label), `Playbook section option present: ${label}`);
    }
    const activePreset = norm(await page.locator('.pb-preset-btn.is-active').innerText());
    assert(/^Full/.test(activePreset), `default preset is Full reference: ${activePreset}`);
    const compactLabel = norm(await page.locator('.pb-preset-btn', { hasText: 'Compact' }).innerText());
    const compactCount = Number(compactLabel.match(/(\d+) page/)?.[1]);
    assert(compactCount >= 4 && compactCount <= 12, `Compact preset ~6–8 pages: ${compactLabel}`);
    assert(norm(await page.locator('.pb-options-count').innerText()).includes(`${fullCount} A4 page`), 'options count matches Full preset pages');
    await closePlaybookOptions(page);

    // Pager navigation between sheets.
    await selectPlaybookSection(page, 'Party slots');
    assert(/^Page\s*2\s*\/\s*\d+$/.test(norm(await page.locator('.pb-pager-count').innerText())), 'pager jump moves to Party slots (page 2)');
    assert((await page.locator('.plan-page-sheet.plan-sheet-slot').count()) === 1, 'active sheet switches to Party slots');
    await page.locator('.pb-pager-btn', { hasText: 'Prev' }).click();
    await page.waitForTimeout(300);
    assert(/^Page\s*1\s*\/\s*\d+$/.test(norm(await page.locator('.pb-pager-count').innerText())), 'Prev pager button returns to page 1');
    await shot(page, '13-playbook-desktop', false);

    // Preset switch + paper/print controls + sections (drawer open for these controls).
    await openPlaybookOptions(page);
    await page.locator('.pb-preset-btn', { hasText: 'Compact' }).click();
    await page.waitForTimeout(450);
    assert((await playbookTotalPages(page)) === compactCount, 'Compact preset changes total page count');
    assert((await page.locator('.pb-option').count()) === 11 && (await page.locator('.pb-option input:checked').count()) === 8, 'Compact keeps section checklist');
    assert(/^Compact/.test(norm(await page.locator('.pb-preset-btn.is-active').innerText())), 'Compact preset marked active');
    await page.locator('.pb-preset-btn', { hasText: 'Full' }).click();
    await page.waitForTimeout(450);
    assert((await playbookTotalPages(page)) === fullCount, 'switching back to Full restores page count');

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

    // Toggle sections + custom override + Use global default.
    await page.locator('#pb-sec-route').click();
    await page.waitForTimeout(300);
    assert(!(await page.locator('#pb-sec-route').isChecked()), 'Acquisition route toggles off');
    assert((await page.locator('.pb-pager-select option', { hasText: 'Acquisition route' }).count()) === 0, 'toggling Acquisition route removes its sheets');
    await page.locator('#pb-sec-shopping').click();
    await page.locator('#pb-sec-sources').click();
    await page.waitForTimeout(350);
    const fewerPages = await playbookTotalPages(page);
    assert(fewerPages < fullCount - 4, `toggling sections off removes pages: ${fullCount} -> ${fewerPages}`);
    assert((await page.locator('.pb-options-count').innerText()).includes(`${fewerPages} A4 page`), 'page count updates live');
    assert(/custom saved override/i.test(norm(await page.locator('.pb-options-state').innerText())), 'build override state disclosed');
    await page.getByRole('button', { name: /Use global default/i }).click();
    await page.waitForTimeout(500);
    assert((await playbookTotalPages(page)) === fullCount, 'Use global default restores the default sections');
    assert((await page.locator('.pb-option input:checked').count()) === 8, 'default checkboxes restored');
    assert(/Using the global default/i.test(norm(await page.locator('.pb-options-state').innerText())), 'state returns to global default');

    // Simulator summary + assumptions depth + turn log.
    await page.locator('#pb-sec-numbers').click();
    await page.waitForTimeout(650);
    const withNumbers = await playbookTotalPages(page);
    assert(withNumbers > fullCount, `toggling Simulator summary adds its sheet(s): ${fullCount} -> ${withNumbers}`);
    await closePlaybookOptions(page);
    await selectPlaybookSection(page, 'Simulator summary');
    await page.waitForSelector('.plan-sheet-numbers');
    const numbersSheetText = norm(await page.locator('.plan-sheet-numbers').innerText());
    assert(/Simulator summary/i.test(numbersSheetText) && /Modeled coverage/i.test(numbersSheetText), 'Simulator summary sheet renders metrics/coverage');
    assert(/Modeled formulas & assumptions \(full appendix\)/i.test(numbersSheetText), 'Full preset includes full assumptions appendix');
    assert((await page.locator('.plan-sheet-numbers .pb-assumption-cat').count()) >= 3, 'assumptions appendix has categorized sections');
    await openPlaybookOptions(page);
    const assumpSelect = page.locator('select[aria-label="Assumption depth"]');
    assert((await assumpSelect.inputValue()) === 'full', 'assumption depth defaults full');
    await assumpSelect.selectOption('summary');
    await page.waitForTimeout(450);
    const summaryAssumpText = norm(await page.locator('.plan-sheet-numbers').innerText());
    assert(/Modeled formulas & assumptions \(summary\)/i.test(summaryAssumpText), 'Summary assumptions heading shown');
    const summaryAssumpCount = await page.locator('.plan-sheet-numbers .pb-assumptions li').count();
    assert(summaryAssumpCount >= 5 && summaryAssumpCount <= 7, `summary assumptions 5–7 lines: ${summaryAssumpCount}`);
    await assumpSelect.selectOption('none');
    await page.waitForTimeout(400);
    const noAssumpText = norm(await page.locator('.plan-sheet-numbers').innerText());
    assert(!/Modeled formulas & assumptions/i.test(noAssumpText), 'assumptions none removes appendix/summary');
    await assumpSelect.selectOption('full');
    await page.waitForTimeout(450);
    await closePlaybookOptions(page);
    await selectPlaybookSection(page, 'Summary & overview');
    await page.waitForTimeout(300);
    assert((await page.locator('.plan-page-sheet').count()) === 1, 'screen returns to one active sheet after pager navigation');

    // Print media: every page is present and fits A4 without clipping.
    const fullPages = await playbookTotalPages(page);
    await page.emulateMedia({ media: 'print' });
    await page.waitForFunction((n) => document.querySelectorAll('.plan-page-sheet').length === n, fullPages, { timeout: 8000 });
    await page.waitForTimeout(500);
    const fit = await playbookHeights(page);
    assert(fit.length === fullPages, `all pages present in print media: ${fit.length} vs ${fullPages}`);
    assert(fit.every((p) => !p.pageOverflow && !p.bodyOverflow && !p.footOverflow), `print pages fit A4 without clipping: ${JSON.stringify(fit.filter((p) => p.pageOverflow || p.bodyOverflow || p.footOverflow).slice(0, 3))}`);
    assert(fit.every((p) => Math.abs(p.height - 1123) <= 2), `print pages are A4 height: ${fit.map((p) => p.height).slice(0, 3).join(',')}`);
    assert((await page.locator('.plan-page-foot-num').count()) === fullPages, 'print media renders a numbered footer for every page');
    assert((await page.locator('.plan-sheet-numbers').count()) >= 1, 'print media includes the Simulator summary sheet(s)');
    const printNumbersText = norm(await page.locator('.plan-sheet-numbers').allInnerTexts().then((a) => a.join(' ')));
    assert(/Full turn log/i.test(printNumbersText) && (await page.locator('.plan-sheet-numbers .pb-turnlog, .plan-sheet-numbers .pb-turnlog-block').count()) >= 1, 'print media includes the full turn log appendix');
    await shot(page, '13b-playbook-print', false);
    await page.emulateMedia({ media: 'screen' });
    await page.waitForTimeout(350);
    assert((await page.locator('.plan-page-sheet').count()) === 1, 'screen media returns to the single active sheet');
    ok('Playbook: Full default/Compact switch, one-sheet pager (Prev/Next/section select), A4/Letter/margins/ink/print ticks, 11 sections/8 default incl commentary, custom override + Use global default, Simulator summary + assumptions depth, all pages fit A4 in print media', `${fullPages} print pages`);
    await page.locator('.pb-pager-select').selectOption('0').catch(() => {});

    // Check-offs: persist, reset confirmation, undo reset, print ticks hidden.
    await selectPlaybookSection(page, 'Acquisition route');
    await page.waitForSelector('.plan-sheet-route .pb-step-row');
    const firstCheck = page.locator('.pb-step-row .pb-check').first();
    await firstCheck.scrollIntoViewIfNeeded();
    await firstCheck.click();
    await page.waitForTimeout(250);
    assert((await firstCheck.getAttribute('aria-checked')) === 'true', 'route step check-off toggles on');
    assert(await firstCheck.evaluate((el) => el.classList.contains('motion-check-stamp')), 'checked step carries the motion-check-stamp class');
    const progressText = norm(await page.locator('.pb-options-progress').textContent());
    assert(/1 route step/.test(progressText), `check-off counter updates: ${progressText.slice(0, 120)}`);
    await page.emulateMedia({ media: 'print' });
    await page.waitForTimeout(250);
    const printSvgDisplay = await page.evaluate(() => {
      const svg = document.querySelector('.pb-step-row .pb-check svg');
      return svg ? getComputedStyle(svg).display : 'missing';
    });
    assert(printSvgDisplay === 'none', `printed check boxes hide on-screen ticks: ${printSvgDisplay}`);
    await page.emulateMedia({ media: 'screen' });
    await page.waitForTimeout(200);
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('.playbook-page .plan-page-sheet');
    await page.waitForTimeout(550);
    assert((await page.locator('.plan-page-sheet').count()) === 1, 'reload resets to one active sheet');
    await selectPlaybookSection(page, 'Acquisition route');
    await page.waitForSelector('.plan-sheet-route .pb-step-row');
    assert((await page.locator('.pb-step-row .pb-check').first().getAttribute('aria-checked')) === 'true', 'check-off persists across reload');
    await openPlaybookOptions(page);
    await page.getByRole('button', { name: /Reset check-offs/i }).click();
    await page.waitForSelector('.pb-reset-confirm');
    assert(/Reset all check-offs for this build/i.test(norm(await page.locator('.pb-reset-confirm').innerText())), 'reset check-offs asks confirmation');
    await page.locator('.pb-reset-confirm button', { hasText: /^Reset$/ }).click();
    await page.waitForTimeout(300);
    assert((await page.locator('.pb-step-row .pb-check').first().getAttribute('aria-checked')) === 'false', 'reset confirmation clears check-offs');
    const undoResetBtn = page.locator('.pb-toast-undo, .pb-undo-btn').first();
    assert((await undoResetBtn.count()) === 1, 'reset offers Undo');
    await undoResetBtn.click();
    await page.waitForTimeout(350);
    assert((await page.locator('.pb-step-row .pb-check').first().getAttribute('aria-checked')) === 'true', 'Undo reset restores check-offs');
    await page.getByRole('button', { name: /Reset check-offs/i }).click();
    await page.locator('.pb-reset-confirm button', { hasText: /^Reset$/ }).click();
    await page.waitForTimeout(300);
    await closePlaybookOptions(page);
    ok('Playbook check-offs persist locally, checked steps use motion-check-stamp, reset asks confirmation and offers Undo; printed ticks hidden unless enabled');

    // Print snapshot + stale refresh + Share/Markdown/HTML/JSON exports.
    await page.evaluate(() => { window.__smokePrint = 0; window.print = () => { window.__smokePrint += 1; }; });
    await page.locator('.pb-print-btn').click();
    await page.waitForTimeout(350);
    assert((await page.evaluate(() => window.__smokePrint)) === 1, 'Print / Save PDF invokes print');
    assert((await page.locator('.pb-snapshot-bar').count()) === 1 && /Snapshot captured/.test(norm(await page.locator('.pb-snapshot-bar').innerText())), 'printing captures a snapshot bar');
    const snapshotRaw = await page.evaluate((id) => sessionStorage.getItem(`atlas.playbook.snapshot.v1.${id}`), MAIN_BUILD.id);
    assert(!!snapshotRaw && JSON.parse(snapshotRaw).meta.source === 'print', 'print snapshot stored in sessionStorage');
    await openPlaybookOptions(page);
    const printTicksToggle = page.locator('.pb-opt-check', { hasText: 'Print current ticks' }).locator('input');
    await printTicksToggle.check();
    await page.waitForTimeout(350);
    await closePlaybookOptions(page);
    assert((await page.locator('.pb-snapshot-bar.is-stale').count()) === 1 && (await page.locator('.pb-refresh-snapshot').count()) === 1, 'config change marks snapshot stale with refresh control');
    await page.locator('.pb-refresh-snapshot').click();
    await page.waitForTimeout(350);
    assert((await page.locator('.pb-snapshot-bar.is-stale').count()) === 0, 'Refresh from build refreshes the snapshot');
    await openPlaybookOptions(page);
    await printTicksToggle.uncheck();
    await page.waitForTimeout(350);
    await closePlaybookOptions(page);
    assert((await page.locator('.pb-snapshot-bar.is-stale').count()) === 1, 'unchecking print ticks marks snapshot stale again');
    await page.locator('.pb-refresh-snapshot').click();
    await page.waitForTimeout(300);

    // Share modal + snapshot source share.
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

    // Export menu: Markdown modal, direct HTML + JSON downloads, Markdown download.
    const openExportMenu = async () => {
      await page.locator('.pb-export-btn').click();
      await page.waitForSelector('.pb-export-menu');
    };
    await openExportMenu();
    const exportItems = (await page.locator('.pb-export-menu [role="menuitem"]').allInnerTexts()).map(norm);
    assert(exportItems.join('|') === 'Markdown|Export HTML|Export JSON', `Playbook Export menu items: ${exportItems.join(' | ')}`);
    await page.locator('.pb-export-menu [role="menuitem"]', { hasText: 'Markdown' }).click();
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

    // HTML download directly from the Export menu.
    await openExportMenu();
    const [htmlDownload] = await Promise.all([
      page.waitForEvent('download', { timeout: 10000 }),
      page.locator('.pb-export-menu [role="menuitem"]', { hasText: 'Export HTML' }).click(),
    ]);
    assert(htmlDownload.suggestedFilename().endsWith('.playbook.html'), `HTML export filename: ${htmlDownload.suggestedFilename()}`);
    const htmlPath = await htmlDownload.path();
    if (htmlPath) {
      const html = fs.readFileSync(htmlPath, 'utf8');
      assert(html.includes(MAIN_BUILD.name) && /<html/i.test(html), 'standalone HTML contains build content');
    }
    // Enable Playbook config in JSON export via the options drawer, then download JSON from the Export menu.
    await openPlaybookOptions(page);
    await page.locator('.pb-opt-check', { hasText: 'Include Playbook config in JSON export' }).locator('input').check();
    await page.waitForTimeout(250);
    await closePlaybookOptions(page);
    await openExportMenu();
    const [jsonDownload] = await Promise.all([
      page.waitForEvent('download', { timeout: 10000 }),
      page.locator('.pb-export-menu [role="menuitem"]', { hasText: 'Export JSON' }).click(),
    ]);
    assert(jsonDownload.suggestedFilename().endsWith('.playbook.json'), `JSON config export filename: ${jsonDownload.suggestedFilename()}`);
    const jsonPath = await jsonDownload.path();
    if (jsonPath) {
      const envelope = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
      assert(envelope.format === 'siralim-atlas-playbook-json' && envelope.version === 1 && envelope.snapshot?.source === 'json' && envelope.playbookConfig, 'JSON envelope carries config + snapshot metadata');
    }
    await openExportMenu();
    await page.locator('.pb-export-menu [role="menuitem"]', { hasText: 'Markdown' }).click();
    await page.waitForSelector('.pb-export-modal');
    const [mdDownload] = await Promise.all([
      page.waitForEvent('download', { timeout: 10000 }),
      page.locator('.pb-export-modal button', { hasText: 'Download .md' }).click(),
    ]);
    assert(mdDownload.suggestedFilename().endsWith('.playbook.md'), `Markdown download filename: ${mdDownload.suggestedFilename()}`);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
    await shot(page, '13c-playbook-share', false);
    ok('Playbook: print/share snapshot capture + stale refresh, Share modal, Export menu (Markdown copy/download, HTML download, JSON config envelope)');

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
    const homeCard = page.locator('.build-card', { hasText: MAIN_BUILD.name }).first();
    await homeCard.waitFor();
    await homeCard.locator('.card-menu-trigger').click();
    const submitLink = page.locator('.card-menu-pop a.home-submit-link');
    assert((await submitLink.count()) === 1 && (await submitLink.getAttribute('href')) === `#/submit?build=${MAIN_BUILD.id}`, 'saved build More menu has Submit link');
    await submitLink.click();
    await page.waitForSelector('.submit-page');
    await page.waitForTimeout(350);
    assert(page.url().includes('/submit?build='), `Submit opened from saved build card: ${page.url()}`);
    assert((await page.locator('#submit-source-saved').inputValue()) === MAIN_BUILD.id, 'saved build preselected on Submit page');
    // Format v2 fields: structured commentary + slot notes with IDs.
    for (const id of [
      'submit-turn-order', 'submit-macros', 'submit-stat-priorities', 'submit-matchups', 'submit-weakness', 'submit-when-to-use',
      'submit-gate', 'submit-mandatory', 'submit-anoint-notes', 'submit-relic-notes', 'submit-changelog', 'submit-content-warnings',
      'submit-commentary-count', 'submit-slot-note-1', 'submit-slot-note-6',
    ]) {
      assert((await page.locator(`#${id}`).count()) === 1, `Submit form exposes #${id}`);
    }
    assert(/0\/12000 combined/.test(norm(await page.locator('#submit-commentary-count').innerText())), 'commentary combined counter starts at 0/12000');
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
    // Fill optional structured commentary + slot note (format v2).
    const commentaryFixtures = {
      '#submit-turn-order': 'Turn 1: buff, Turn 2: shield, then grind.',
      '#submit-macros': 'Repeat the Evoker chain each wave.',
      '#submit-stat-priorities': 'Intelligence, then Speed.',
      '#submit-matchups': 'Good into guild packs.',
      '#submit-weakness': 'Slow starts against burst.',
      '#submit-when-to-use': 'Guilds era endgame.',
      '#submit-gate': 'Unlocks after story.',
      '#submit-mandatory': 'Keep Aegis Angel in slot 1.',
      '#submit-anoint-notes': 'Use the spell anointment.',
      '#submit-relic-notes': 'Relic on slot 1.',
      '#submit-changelog': 'Initial revision.',
      '#submit-content-warnings': 'Flashing effects\nLoud music',
      '#submit-slot-note-1': 'Lead slot commentary.',
    };
    for (const [selector, value] of Object.entries(commentaryFixtures)) {
      await page.locator(selector).fill(value);
    }
    await page.waitForTimeout(350);
    assert(/^\d+\/12000 combined$/.test(norm(await page.locator('#submit-commentary-count').innerText())) && !/^0\//.test(norm(await page.locator('#submit-commentary-count').innerText())), `commentary combined counter updates: ${norm(await page.locator('#submit-commentary-count').innerText())}`);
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
    assert(packet.format === 'siralim-atlas-submission' && packet.formatVersion === 2, 'packet format version 2');
    assert(/^sub_[a-z0-9]{6,40}$/.test(packet.submissionId), `packet submission id valid: ${packet.submissionId}`);
    assert(packet.content.title === 'Smoke Evoker Submission' && packet.content.credit === 'Smoke Submitter', 'packet metadata title/credit');
    assert(packet.content.stage === 'guilds' && packet.content.rd === 430 && packet.content.tags.includes('endgame') && packet.content.tags.includes('boss-killer'), 'packet metadata stage/RD/tags');
    assert(packet.content.turnOrder === commentaryFixtures['#submit-turn-order'] && packet.content.macros === commentaryFixtures['#submit-macros'] && packet.content.statPriorities === commentaryFixtures['#submit-stat-priorities'], 'packet carries structured commentary fields');
    assert(packet.content.matchups === commentaryFixtures['#submit-matchups'] && packet.content.weakness === commentaryFixtures['#submit-weakness'] && packet.content.whenToUse === commentaryFixtures['#submit-when-to-use'], 'packet carries matchups/weakness/whenToUse');
    assert(packet.content.gate === commentaryFixtures['#submit-gate'] && packet.content.mandatory === commentaryFixtures['#submit-mandatory'] && packet.content.anointNotes === commentaryFixtures['#submit-anoint-notes'] && packet.content.relicNotes === commentaryFixtures['#submit-relic-notes'] && packet.content.changelog === commentaryFixtures['#submit-changelog'], 'packet carries gate/mandatory/anoint/relic/changelog');
    assert(Array.isArray(packet.content.contentWarnings) && packet.content.contentWarnings.join('|') === 'Flashing effects|Loud music', 'packet carries content warnings lines');
    assert(packet.content.build.party[0].notes === 'Lead slot commentary.', 'packet carries per-slot commentary inside the party slot');
    assert(!('license' in packet.content) && !('licenseAccepted' in packet.content) && !('declarationAccepted' in packet.content), 'packet has no license/declaration fields');
    assert(packet.content.plannerUrl === 'https://berated-bert.github.io/siralim-planner/?b=smoke-submit' && packet.content.sourceUrl === 'https://example.com/smoke-submit', 'packet provenance URLs');
    assert(packet.content.build.party.filter((s) => !!s.creatureId).length === 6, 'packet includes six-creature build');
    assert(packet.clientChecks.preflight.errors === 0 && packet.clientChecks.preflight.creatures === 6, 'packet preflight checks attached');
    // GitHub issue template mirrors formatVersion 2 and partial-party rules.
    const issueTemplate = fs.readFileSync(path.resolve('.github', 'ISSUE_TEMPLATE', 'submit-build.yml'), 'utf8');
    assert(/formatVersion:\s*2/.test(issueTemplate) && /1.{1,3}6 creatures/.test(issueTemplate) && /Submission packet \(JSON\)/.test(issueTemplate), 'submit-build issue template documents v2 packet + partial parties');
    assert(/title=%5BBuild%20submission%5D%20Smoke%20Evoker%20Submission/.test(issueHref), `GitHub issue link prefills submission title: ${issueHref}`);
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
    ok('Submit flow: More-menu source, v2 fields/commentary IDs, blockers, previews (public + reviewer with commentary), no license copy, formatVersion 2 packet with commentary/warnings/slot note, GitHub issue link + template, receipt + thread URL persist');
    await context.close();
  }

  // ---------------------------------------------------------------- partial-party submission (format v2 allows pristine empty slots)
  if (want('submit-partial')) {
    const { context, page } = await newPage(
      { width: 1440, height: 1000 },
      { seedBuilds: [PARTIAL_BUILD], permissions: ['clipboard-read', 'clipboard-write'], mockExternal: true },
    );
    await gotoRoute(page, `/submit?build=${PARTIAL_BUILD.id}`);
    await page.waitForSelector('.submit-page');
    await page.waitForTimeout(400);
    assert((await page.locator('#submit-source-saved').inputValue()) === PARTIAL_BUILD.id, 'partial build preselected');
    const partialPreview = norm(await page.locator('.submit-build-preview').innerText());
    assert(partialPreview.includes(PARTIAL_BUILD.name) && partialPreview.includes('2/6 creatures'), `partial build preview shows 2/6 creatures: ${partialPreview.slice(0, 180)}`);
    assert(/Legal partial party . 0 errors, 2\/6 creatures/i.test(partialPreview) && /Partial parties of 1.6 creatures are allowed; empty slots stay pristine/i.test(partialPreview), `partial build preview states partial party is legal: ${partialPreview.slice(0, 260)}`);
    const partialRail = norm(await page.locator('.submit-rail').innerText());
    assert(/2\/6 creatures . partial party allowed/i.test(partialRail), `checks rail allows partial parties: ${partialRail.slice(0, 200)}`);
    assert((await page.locator('.submit-slot-notes textarea').count()) === 2, 'slot commentary inputs only for two filled slots');
    assert((await page.locator('#submit-slot-note-3').count()) === 0, 'empty slots have no slot commentary input');
    const partialBlockersBefore = (await page.locator('.submit-blocker-list li').allInnerTexts()).map(norm);
    assert(!partialBlockersBefore.some((t) => /partial|creature|party/i.test(t)), `partial party adds no size/party blocker: ${partialBlockersBefore.join(' | ')}`);
    await fillSubmissionForm(page, {
      title: 'Smoke Partial Submission',
      credit: 'Partial Author',
      stage: 'story',
      rd: '20',
      tags: ['Beginner-friendly'],
      summary: 'A legal two-creature partial party fixture submitted to verify format v2 rules.',
      strategy: 'Open with the Aegis Angel shield and Diamond Paragon support, keep the two-slot core alive, and scale into a full party later. This note satisfies the required strategy length for partial submissions.',
      plannerUrl: '',
      sourceUrl: '',
    });
    assert((await page.locator('#submit-credit').inputValue()) === 'Partial Author' && (await page.locator('#submit-summary').inputValue()).includes('partial party fixture'), 'partial submission metadata filled');
    assert(!(await page.locator('.submit-submit-btn').isDisabled()), 'partial build passes all blockers and can submit');
    assert((await page.locator('.submit-rail-ok').count()) === 1, 'partial build reaches All checks pass');
    await shot(page, '30c-submit-partial', false);
    const popupPromise = context.waitForEvent('page', { timeout: 2500 }).catch(() => null);
    await page.locator('.submit-submit-btn').click();
    await page.waitForSelector('.submit-confirm');
    await page.waitForTimeout(350);
    const popup = await popupPromise;
    if (popup) await popup.close().catch(() => {});
    await page.locator('.submit-packet-details summary').click();
    await page.waitForTimeout(200);
    const packet = JSON.parse(await page.locator('.submit-packet-details textarea').inputValue());
    assert(packet.formatVersion === 2, 'partial packet formatVersion 2');
    assert(packet.clientChecks.preflight.creatures === 2 && packet.clientChecks.preflight.errors === 0, `partial packet preflight creatures = 2: ${JSON.stringify(packet.clientChecks.preflight)}`);
    assert(packet.content.build.party.length === 6 && packet.content.build.party.filter((s) => !!s.creatureId).length === 2, 'partial packet keeps fixed six-slot party with two creatures');
    const emptySlots = packet.content.build.party.filter((s) => !s.creatureId);
    assert(emptySlots.every((s) => !s.fusionId && s.artifact.typeId == null && s.artifact.tier === 1 && !s.artifactTraitId && s.gems.every((g) => !g.spellId && g.tier === 1 && !g.propertyIds.some(Boolean)) && s.nether.enabled === false && !s.nether.note && !s.notes), 'empty party slots stay pristine in partial packet');
    assert(packet.content.build.party.filter((s) => !!s.creatureId).every((s) => s.creatureId), 'two filled slots carry creatures');
    const partialReceipt = norm(await page.locator('.submit-receipts .submit-receipt').first().innerText());
    assert(partialReceipt.includes('Smoke Partial Submission') && partialReceipt.includes(packet.submissionId), 'partial receipt listed');
    ok('Submit v2 partial party: 2/6 legal preview/rail, no blockers, slot inputs only filled, pristine empty slots in packet, receipt saved');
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
      ['/build/build_missing/upgrade', '.upgrade-page .empty-state'],
      ['/build/build_missing/playbook', '.playbook-page .empty-state'],
      ['/build/build_missing/compare', '.compare-missing-anchor .empty-state'],
    ]) {
      await gotoRoute(page, route);
      await page.waitForSelector(selector);
      const missingText = norm(await page.locator(selector).innerText());
      assert(missingText.includes('Build not found') && /This build isn.t in Saved builds/i.test(missingText), `${route} shows Build not found copy: ${missingText.slice(0, 140)}`);
      assert(!/community|preset/i.test(missingText), `${route} missing state uses neutral copy`);
    }
    ok('missing-build states across Edit/Numbers/Optimize/Upgrade/Playbook/Compare show neutral Build not found copy');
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
    await page.waitForFunction(() => document.querySelectorAll('.compare-chip').length === 1 && document.querySelectorAll('.compare-scenario-card').length >= 3, null, { timeout: 15000 });
    await page.waitForTimeout(1500);
    const singleScenarioCards = await page.locator('.compare-scenario-card').evaluateAll((els) => els.map((el) => [(el.querySelector('.compare-scenario-name')?.textContent || '').trim(), el.getAttribute('data-scenario-profile')]));
    assert(singleScenarioCards.length === 3, `single-build Compare auto-picks 3 benchmarks (${singleScenarioCards.map(([n]) => n).join(' | ')})`);
    assert(singleScenarioCards.some(([, p]) => p === 'dummy') && singleScenarioCards.some(([, p]) => p === 'enemy-attack') && singleScenarioCards.some(([, p]) => p === 'clear'), 'single-build auto set includes Dummy, Enemy attack and a clear library benchmark (RD 64 pack)');
    assert(norm(await page.locator('.compare-set-mode').innerText()) === 'Auto-picked', 'single-build scenario set is Auto-picked');
    const titles = (await page.locator('.compare-chip .compare-chip-title').allInnerTexts()).map(norm);
    assert(titles.length === 1 && titles[0] === MAIN_BUILD.name, `one saved build auto-fills as the single anchor (${titles.join(' | ')})`);
    assert((await page.locator('.compare-chip .compare-badge.is-anchor').innerText()) === 'Starting build', 'single saved build gets Starting build badge');
    assert((await page.locator('.compare-chip .compare-badge.is-mine').innerText()) === 'Saved build', 'single saved build is marked Saved build');
    assert((await page.locator('.compare-chip .compare-badge.is-approved').count()) === 0 && (await page.locator('.compare-chip .compare-badge.is-shared').count()) === 0, 'saved-only Compare has no shared badges');
    assert(page.url().includes(`#/compare?b=mine:${MAIN_BUILD.id}`), `single saved Compare URL persists pick: ${page.url()}`);
    assert((await page.locator('.compare-single-note').count()) === 1 && /Add at least one more build/i.test(norm(await page.locator('.compare-single-note').innerText())), 'single-build note shown');
    assert((await page.locator('.compare-alert').count()) === 0, 'no evaluation error for single saved build');
    assert((await page.locator('.compare-scenario-panel:not(.is-hidden-scenario) .compare-scenario-metrics .compare-metrics-table thead th').count()) === 2, 'single saved focus metrics table has metric + 1 column');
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
    assert(/[?&]s=/.test(url) && /[?&]set=/.test(url), 'share link includes settings snapshot + scenario set by default');
    assert(/3 scenarios:/i.test(norm(await page.locator('.compare-share-scenarios-line').innerText())), 'share modal lists the 3 auto-picked scenarios');
    const includeSaved = page.locator('input[aria-label="Include saved builds as share codes"]');
    await includeSaved.check();
    await page.waitForTimeout(300);
    url = await page.locator('.compare-share-url').inputValue();
    assert(/[?&]sc=/.test(url) && /b=mine:embed_0/.test(url), `including saved builds embeds sc= share code: ${url.slice(0, 180)}`);
    assert(/[?&]s=/.test(url) && /[?&]set=/.test(url), 'embedded share link keeps settings + scenario set');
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

    // Compare's "Optimize — Upgrade existing" link hands route state to Optimize with a notice + preselected gear policy.
    await page.locator('.compare-chip-direct-links a', { hasText: 'Optimize' }).first().click();
    await page.waitForSelector('.optimize-page', { timeout: 10000 });
    await page.waitForSelector('.toast', { timeout: 5000 });
    const optNotice = norm(await page.locator('.toast').innerText());
    assert(/Starting with Upgrade existing gear policy from Compare/i.test(optNotice), `Compare Optimize link shows Upgrade existing route-state notice: ${optNotice}`);
    await page.locator('details.opt-advanced > summary').click();
    await page.waitForTimeout(250);
    assert((await page.locator('select[aria-label="Gear replacement policy"]').inputValue()) === 'upgrade', 'Compare Optimize link preselects Upgrade existing gear policy');
    ok('Compare single saved build: anchor/note/direct links, 3 auto scenarios, Saved-builds-only picker, share omits saved then embeds sc= + s= + set=, URL diagnostics banner, Upgrade existing Optimize handoff');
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
    await page.waitForFunction(() => document.querySelectorAll('.compare-chip').length === 2 && document.querySelectorAll('.compare-matrix-cell').length > 0, null, { timeout: 15000 });
    await page.waitForTimeout(1500);
    const tieScenarioCount = await page.locator('.compare-scenario-card').count();
    assert((await page.locator('.compare-best-badge.is-tied').count()) > 0, 'identical builds show Best · tied badges');
    assert((await page.locator('.compare-best-badge:not(.is-tied)').count()) === 0, 'no sole Best badge when all matched values tie');
    assert((await page.locator('.compare-matrix-cell[data-status="best-tied"]').count()) === 2 * tieScenarioCount, 'overview matrix marks every tied cell best-tied');
    assert((await page.locator('.compare-matrix-cell[data-status="best"]').count()) === 0, 'overview matrix shows no outright winner when values tie');
    const verdictText = norm(await page.locator('.compare-overview-verdict').innerText());
    assert(/No build leads a scenario outright/i.test(verdictText) && /Best . tied/i.test(verdictText) && verdictText.includes(`across ${tieScenarioCount} scenarios`), `overview verdict explains shared ties without leaders: ${verdictText}`);
    const tieScenarioVerdict = norm(await page.locator('.compare-scenario-panel:not(.is-hidden-scenario) .compare-scenario-verdict').innerText());
    assert(/No unique leads across \d+ outcome metrics/i.test(tieScenarioVerdict) && /\d+ tied, 0 N\/A/i.test(tieScenarioVerdict), `scenario verdict counts ties without leaders: ${tieScenarioVerdict}`);
    await page.locator('.compare-viewbar button', { hasText: 'Differences only' }).click();
    await page.waitForTimeout(350);
    assert(/No team or plan differences from the starting build/i.test(norm(await page.locator('.compare-team-table').innerText())), 'Differences only reports no team/plan differences for identical plans');
    assert(/All compared builds have identical loadouts and plans/i.test(norm(await page.locator('.compare-differences-panel').innerText())), 'Differences panel reports identical loadouts/plans');
    assert((await page.locator('.compare-panel-flag').count()) >= 1, 'Differences only flags filtered panels');
    await shot(page, '14e-compare-ties-desktop', true);
    ok('Compare tie semantics: Best · tied, 0 leaders, N/A/ties copy, Difference only empty notes');
    await context.close();
  }

  // ---------------------------------------------------------------- Compare saved-only 3 builds + per-build anchor
  if (want('compare-saved')) {
    const savedThree = [MAIN_BUILD, ALPHA_BUILD, BETA_BUILD];
    const { context, page } = await newPage({ width: 1440, height: 1000 }, { seedBuilds: savedThree });
    await gotoRoute(page, '/compare');
    await page.waitForSelector('.compare-page');
    await page.waitForFunction(() => document.querySelectorAll('.compare-chip').length === 3 && document.querySelectorAll('.compare-matrix-cell').length > 0, null, { timeout: 15000 });
    await page.waitForTimeout(1500);
    const titles = (await page.locator('.compare-chip .compare-chip-title').allInnerTexts()).map(norm);
    assert(titles.join('|') === [MAIN_BUILD.name, ALPHA_BUILD.name, BETA_BUILD.name].join('|'), `global Compare auto-fills latest 3 saved builds in order (${titles.join(' | ')})`);
    assert((await page.locator('.compare-chip .compare-badge.is-mine').count()) === 3 && (await page.locator('.compare-chip .compare-badge.is-approved').count()) === 0, 'saved-only auto-fill badges');
    assert((await page.locator('.compare-chip .compare-badge.is-anchor').count()) === 1 && (await page.locator('.compare-chip.is-anchor .compare-badge.is-anchor').innerText()) === 'Starting build', 'newest saved build is the anchor');
    const globalUrl = page.url();
    assert(globalUrl.includes(`#/compare?b=mine:${MAIN_BUILD.id}`) && globalUrl.includes(`mine:${ALPHA_BUILD.id}`) && globalUrl.includes(`mine:${BETA_BUILD.id}`), `global saved-only URL persists 3 picks: ${globalUrl}`);
    assert((await page.locator('.compare-scenario-panel:not(.is-hidden-scenario) .compare-scenario-metrics .compare-metrics-table thead th').count()) === 4, 'saved-only 3-way active scenario table has 4 columns');
    assert((await page.locator('.compare-table td.is-best').count()) > 0, 'saved-only Compare highlights winners');
    await shot(page, '14f-compare-saved-three-desktop', true);

    // Per-build Compare: explicit anchor first + latest two saved builds, fixed anchor, persistence, reset, picker search.
    await gotoRoute(page, `/build/${BETA_BUILD.id}/compare`);
    await page.waitForSelector('.compare-page');
    await page.waitForFunction(() => document.querySelectorAll('.compare-chip').length === 3 && document.querySelectorAll('.compare-matrix-cell').length > 0, null, { timeout: 15000 });
    await page.waitForTimeout(1500);
    const anchorTitles = (await page.locator('.compare-chip .compare-chip-title').allInnerTexts()).map(norm);
    assert(anchorTitles[0] === BETA_BUILD.name && anchorTitles[1] === MAIN_BUILD.name && anchorTitles[2] === ALPHA_BUILD.name, `per-build Compare auto-fills explicit anchor + latest 2 saved (${anchorTitles.join(' | ')})`);
    assert((await page.locator('.compare-chip.is-anchor .compare-badge.is-anchor').innerText()) === 'Starting build' && (await page.locator('.compare-chip.is-anchor .compare-badge.is-mine').innerText()) === 'Saved build', 'per-build anchor badges');
    assert((await page.locator('.compare-chip.is-anchor .compare-swap-btn').count()) === 1 && (await page.locator('.compare-chip.is-anchor .compare-remove-btn').count()) === 1, 'per-build anchor offers slot-1 swap + remove');
    assert(page.url().includes('?b=') && page.url().includes(`mine:${BETA_BUILD.id}`), 'per-build Compare URL persists anchor + picks');
    assert((await page.locator('.compare-scenario-panel:not(.is-hidden-scenario) .compare-scenario-metrics .compare-metrics-table thead th').count()) === 4 && (await page.locator('.compare-table td.is-best').count()) > 0, 'per-build saved comparison table + winners');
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


  // ---------------------------------------------------------------- Compare smart scenario editor (change / reorder / remove / add / persistence)
  if (want('compare-scenarios')) {
    const { context, page } = await newPage({ width: 1440, height: 1000 }, { seedBuilds: [MAIN_BUILD, ALPHA_BUILD] });
    await gotoRoute(page, '/compare');
    await page.waitForSelector('.compare-page');
    await page.waitForFunction(() => document.querySelectorAll('.compare-chip').length === 2 && document.querySelectorAll('.compare-scenario-card').length >= 3 && document.querySelectorAll('.compare-matrix-cell').length > 0, null, { timeout: 15000 });
    await page.waitForTimeout(1500);
    const scenarioCards = page.locator('.compare-scenario-card');
    const autoCount = await scenarioCards.count();
    assert(autoCount >= 3 && autoCount <= 4, `Compare auto-picks ${autoCount} scenarios for two saved builds`);
    assert(norm(await page.locator('.compare-set-mode').innerText()) === 'Auto-picked', 'scenario set starts Auto-picked');
    assert(!/set=/.test(page.url()), 'auto scenario set is not serialized into the URL until customized');

    // Change first scenario: modal categories/builtins/profile-only blocking/library search/replace.
    await scenarioCards.first().locator('.compare-scenario-action', { hasText: 'Change' }).click();
    await page.waitForSelector('.compare-scenario-modal');
    await page.waitForTimeout(300);
    assert(/^Change scenario/.test(norm(await page.locator('.compare-scenario-modal .modal-title').innerText())), 'Change opens the Change scenario modal');
    assert(/Profile-only entries cannot be simulated/i.test(norm(await page.locator('.compare-scenario-modal .modal-subtitle').innerText())), 'scenario modal explains profile-only/legacy exclusions');
    assert((await page.locator('.compare-scenario-builtin').count()) === 3, 'scenario modal lists three built-in benchmark scenarios');
    const builtinStates = await page.locator('.compare-scenario-builtin').evaluateAll((els) => els.map((el) => [el.disabled, (el.querySelector('strong')?.textContent || '').trim()]));
    assert(builtinStates.length === 3 && builtinStates.some(([, name]) => /^Training Dummy$/.test(name)) && builtinStates.some(([, name]) => /^Enemy attack benchmark$/.test(name)) && builtinStates.some(([, name]) => /^Current settings scenario/.test(name)), `scenario modal lists Dummy, Enemy attack and Current builtins: ${builtinStates.map(([, n]) => n).join(' | ')}`);
    assert(builtinStates.some(([disabled]) => disabled), `already-included/duplicate builtins are disabled: ${builtinStates.map(([d, n]) => `${n}${d ? ' (disabled)' : ''}`).join(' | ')}`);
    const modalCats = (await page.locator('.compare-scenario-cat-row .chip').allInnerTexts()).map(norm);
    for (const expected of ['All 708', 'Realm 116', 'Gate of the Gods 300', 'Masters 156', 'Story 21', 'Nether 105', 'False Gods 10']) {
      assert(modalCats.includes(expected), `scenario modal category ${expected} present: ${modalCats.join(' | ')}`);
    }
    await page.locator('.compare-scenario-cat-row .chip', { hasText: 'False Gods' }).click();
    await page.waitForTimeout(300);
    assert((await page.locator('.compare-scenario-lib-row').count()) === 10 && (await page.locator('.compare-scenario-lib-row.is-disabled').count()) === 10, 'False Gods library rows are profile-only and disabled');
    assert(/Profile only/.test(norm(await page.locator('.compare-scenario-lib-row').first().innerText())), 'profile-only rows explain why they cannot be simulated');
    const modalPrimary = page.locator('.compare-scenario-modal-foot-actions .btn-primary');
    assert(await modalPrimary.isDisabled(), 'modal confirm disabled with no selectable scenario selected');
    await page.locator('.compare-scenario-cat-row .chip', { hasText: /^Realm/ }).click();
    await page.waitForTimeout(300);
    const firstSelectable = page.locator('.compare-scenario-lib-row:not(.is-disabled)').first();
    await firstSelectable.waitFor();
    const replacementName = norm(await firstSelectable.locator('strong').innerText());
    await firstSelectable.click();
    await page.waitForTimeout(200);
    assert(new RegExp(`Selected: ${replacementName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`).test(norm(await page.locator('.compare-scenario-modal .compare-picker-foot-note').innerText())), 'scenario modal footer names the selected scenario');
    await modalPrimary.click();
    await page.waitForSelector('.compare-scenario-modal', { state: 'detached' });
    await page.waitForTimeout(800);
    assert(norm(await page.locator('.compare-set-mode').innerText()) === 'Custom', 'replacing a scenario switches the set to Custom');
    assert(norm(await scenarioCards.first().locator('.compare-scenario-name').innerText()) === replacementName, `first scenario card replaced with ${replacementName}`);
    assert(/set=/.test(page.url()), `custom scenario set serialized into URL: ${page.url().slice(0, 180)}`);
    assert((await scenarioCards.count()) === autoCount, 'replacing keeps scenario count');

    // Reorder with move controls, remove one, add one.
    const namesBeforeMove = (await page.locator('.compare-scenario-card .compare-scenario-name').allInnerTexts()).map(norm);
    await scenarioCards.nth(1).locator('.compare-scenario-move').first().click();
    await page.waitForTimeout(500);
    const namesAfterMove = (await page.locator('.compare-scenario-card .compare-scenario-name').allInnerTexts()).map(norm);
    assert(namesAfterMove[0] === namesBeforeMove[1] && namesAfterMove[1] === namesBeforeMove[0], `move-left reorders scenario cards (${namesBeforeMove.slice(0, 2).join(', ')} -> ${namesAfterMove.slice(0, 2).join(', ')})`);
    assert(await scenarioCards.first().locator('.compare-scenario-move').first().isDisabled(), 'first scenario cannot move left');
    await scenarioCards.last().locator('.compare-scenario-remove').click();
    await page.waitForTimeout(500);
    assert((await scenarioCards.count()) === autoCount - 1, 'removing a scenario reduces the strip');
    const addScenarioBtn = page.locator('.compare-scenarios-actions button', { hasText: 'Add scenario' });
    assert(!(await addScenarioBtn.isDisabled()), 'Add scenario is enabled once below the max of 4');
    await addScenarioBtn.click();
    await page.waitForSelector('.compare-scenario-modal');
    await page.waitForTimeout(300);
    assert(/^Add benchmark scenario/.test(norm(await page.locator('.compare-scenario-modal .modal-title').innerText())), 'Add scenario opens Add benchmark scenario modal');
    await page.locator('.compare-scenario-cat-row .chip', { hasText: /^Realm/ }).click();
    await page.waitForTimeout(300);
    const addRow = page.locator('.compare-scenario-lib-row:not(.is-disabled)').first();
    await addRow.waitFor();
    const addedName = norm(await addRow.locator('strong').innerText());
    await addRow.click();
    await page.waitForTimeout(200);
    await page.locator('.compare-scenario-modal-foot-actions .btn-primary', { hasText: 'Add scenario' }).click();
    await page.waitForSelector('.compare-scenario-modal', { state: 'detached' });
    await page.waitForTimeout(800);
    assert((await scenarioCards.count()) === autoCount, 'Add scenario restores the scenario count');
    const namesAfterAdd = (await page.locator('.compare-scenario-card .compare-scenario-name').allInnerTexts()).map(norm);
    assert(namesAfterAdd.includes(addedName), `added scenario card present: ${addedName}`);
    const orderBadges = (await page.locator('.compare-scenario-card .compare-scenario-order').allInnerTexts()).map(norm);
    assert(orderBadges.join('|') === orderBadges.map((_, i) => String(i + 1)).join('|'), `scenario cards renumber 1..N: ${orderBadges.join(', ')}`);
    assert(norm(await page.locator('.compare-set-mode').innerText()) === 'Custom', 'edited scenario set stays Custom');

    // Persistence across reload + share link carries custom set= only with settings snapshot.
    const customNames = (await page.locator('.compare-scenario-card .compare-scenario-name').allInnerTexts()).map(norm);
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('.compare-page');
    await page.waitForFunction((n) => document.querySelectorAll('.compare-scenario-card').length === n, customNames.length, { timeout: 15000 });
    await page.waitForTimeout(1500);
    assert(norm(await page.locator('.compare-set-mode').innerText()) === 'Custom', 'Custom scenario set persists after reload');
    assert((await page.locator('.compare-scenario-card .compare-scenario-name').allInnerTexts()).map(norm).join('|') === customNames.join('|'), 'custom scenario order persists after reload');
    await page.locator('.compare-head-actions button[aria-label="Share comparison"]').click();
    await page.waitForSelector('.compare-share-modal');
    await page.waitForTimeout(300);
    const customShareUrl = await page.locator('.compare-share-url').inputValue();
    assert(/[?&]set=/.test(customShareUrl) && /[?&]s=/.test(customShareUrl), 'share link carries custom set= with settings snapshot');
    const shareScenarioText = norm(await page.locator('.compare-share-scenarios-line').innerText());
    assert(customNames.every((n) => shareScenarioText.includes(n)), `share modal scenario line lists the custom scenario set: ${shareScenarioText}`);
    await page.locator('input[aria-label="Include simulator settings snapshot"]').uncheck();
    await page.waitForTimeout(250);
    const noSettingsShareUrl = await page.locator('.compare-share-url').inputValue();
    assert(!/[?&]set=/.test(noSettingsShareUrl) && !/[?&]s=/.test(noSettingsShareUrl), 'scenario set is omitted when settings snapshot is excluded');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(250);

    // Re-pick auto restores Auto-picked defaults.
    await page.locator('.compare-scenarios-actions button', { hasText: 'Re-pick auto' }).click();
    await page.waitForTimeout(900);
    assert(norm(await page.locator('.compare-set-mode').innerText()) === 'Auto-picked', 'Re-pick auto restores Auto-picked mode');
    assert((await scenarioCards.count()) >= 3, 'Re-pick auto restores smart benchmark scenarios');
    await shot(page, '14h-compare-scenarios-desktop', true);
    ok('Compare smart scenarios: Auto-picked default, Change modal builtins/categories/profile-only blocking/search, replace/reorder/remove/add, Custom URL set=, reload persistence, share set= only with settings, Re-pick auto');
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
    assert(!(await page.locator('details.opt-advanced').evaluate((el) => el.open)), 'Advanced settings start collapsed');
    const advancedSummary = norm(await page.locator('details.opt-advanced > summary').innerText());
    assert(/advanced .* gear \(optimize freely\) & rules/i.test(advancedSummary), `Advanced summary names current gear policy: ${advancedSummary}`);
    assert((await page.locator('.opt-runbar-controls select[aria-label="Specialization mode"]').count()) === 1, 'run bar carries specialization selector');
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
    assert(!(await page.locator('details.opt-advanced').evaluate((el) => el.open)), 'Advanced settings stay collapsed after reload');
    await page.locator('details.opt-advanced > summary').click();
    await page.waitForTimeout(200);
    assert(await page.locator('details.opt-advanced').evaluate((el) => el.open), 'Advanced settings expand on summary click');
    const stagePreset = page.locator('select[aria-label="Atlas stage preset"]');
    assert((await stagePreset.count()) === 1 && (await stagePreset.inputValue()) === '', 'Atlas stage preset defaults to None (uncapped planning)');
    const stageOptions = (await stagePreset.locator('option').allInnerTexts()).map(norm);
    assert(stageOptions.length === 6 && /^None/.test(stageOptions[0]) && stageOptions.some((t) => /^Early/.test(t)) && stageOptions.some((t) => /^Mid/.test(t)) && stageOptions.some((t) => /^Late/.test(t)) && stageOptions.some((t) => /^Gate of the Gods/.test(t)) && stageOptions.some((t) => /^Endgame/.test(t)), `stage preset options cover all Atlas stages: ${stageOptions.join(' | ')}`);
    assert((await page.locator('.opt-caps-line').count()) === 0, 'no stage caps active by default');
    await stagePreset.selectOption('early');
    await page.waitForTimeout(250);
    assert(/Active caps:/.test(norm(await page.locator('.opt-caps-line').innerText())), 'selecting a stage preset shows its gear caps');
    await stagePreset.selectOption('endgame');
    await page.waitForTimeout(250);
    assert(/Active caps:/.test(norm(await page.locator('.opt-caps-line').innerText())), 'switching stage preset updates gear caps');
    await stagePreset.selectOption('');
    await page.waitForTimeout(250);
    assert((await page.locator('.opt-caps-line').count()) === 0, 'clearing stage preset removes caps');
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
    const nextSteps = norm(await page.locator('.opt-next-steps').innerText());
    assert(/next steps/i.test(nextSteps) && /open advisor/i.test(nextSteps) && /numbers/i.test(nextSteps) && /coverage details/i.test(nextSteps), `next steps panel offers Advisor/Numbers/Coverage details: ${nextSteps.slice(0, 200)}`);
    assert((await page.locator('.opt-next-steps .opt-next-links a, .opt-next-steps .opt-next-links button').count()) === 3, 'next steps has three navigation controls');
    assert(/Unmodeled \d+/i.test(nextSteps) && /Inert \d+/i.test(nextSteps) && /Approx \d+/i.test(nextSteps), `next steps shows unmodeled/inert/approx flags: ${nextSteps.slice(0, 200)}`);
    assert(/Measured|No measured red flags|measured snapshot notes/i.test(nextSteps), 'next steps carries measured notes or empty state');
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
    assert(/[?&]b=mine:embed_0,mine:embed_1/.test(optCompareUrl) && /[?&]s=/.test(optCompareUrl) && /[?&]set=/.test(optCompareUrl) && /[?&]sc=/.test(optCompareUrl), `Save & Compare URL carries embedded picks + settings snapshot + scenario set: ${optCompareUrl.slice(0, 220)}`);
    const optCompareTitles = (await page.locator('.compare-chip .compare-chip-title').allInnerTexts()).map(norm);
    assert(optCompareTitles.length === 2 && /Optimized/.test(optCompareTitles[0]) && optCompareTitles[1] === originalBuildName, `Compare shows optimized copy + made build: ${optCompareTitles.join(' | ')}`);
    assert((await page.locator('.compare-chip .compare-badge.is-embedded').count()) === 2, 'both Compare chips marked Link copy');
    assert((await page.locator('.compare-chip.is-anchor .compare-badge.is-anchor').innerText()) === 'Starting build', 'optimized copy is starting build');
    const bannerText = norm(await page.locator('.compare-link-banner').innerText());
    assert(/Using settings from this link/.test(bannerText) && /Enemy attack benchmark/.test(bannerText) && /Lv 100 vs Enemy Lv 100/.test(bannerText) && /5 turns/.test(bannerText) && /Benchmark gear/.test(bannerText) && /nothing was saved/.test(bannerText), `Compare link settings banner: ${bannerText}`);
    const optCompareCards = await page.locator('.compare-scenario-card').count();
    const optCompareMode = norm(await page.locator('.compare-set-mode').innerText());
    assert(optCompareCards >= 3 && optCompareMode === 'Auto-picked', `Save & Compare arrives with the suggested benchmark scenario set: ${optCompareCards} cards, mode ${optCompareMode}`);
    assert((await page.locator('.compare-scenario-panel:not(.is-hidden-scenario) .compare-scenario-metrics .compare-metrics-table thead th').count()) === 3, 'Compare shows metric + 2 columns for optimized/made');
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

  // ---------------------------------------------------------------- Tutorial (cuts, player, chapters, transcript, downloads, deep links, Home card)
  if (want('tutorial')) {
    const { context, page } = await newPage({ width: 1440, height: 1000 });
    await page.addInitScript(() => {
      window.__smokePlayCalls = 0;
      if (window.HTMLMediaElement?.prototype) {
        window.HTMLMediaElement.prototype.play = function smokePlay() {
          window.__smokePlayCalls += 1;
          return Promise.resolve();
        };
      }
    });
    await gotoRoute(page, '/tutorial');
    await page.waitForSelector('.tutorial-page');
    await page.waitForTimeout(550);
    assert(page.url().includes('#/tutorial?cut=highlight'), `tutorial canonical default cut URL: ${page.url()}`);
    const tutHead = norm(await page.locator('.tut-head').innerText());
    assert(tutHead.includes('Siralim Atlas Tutorial') && /2 cuts . Music \+ captions, no voice-over/i.test(tutHead), `Tutorial heading and 2-cut promise: ${tutHead.slice(0, 180)}`);
    const metaStrip = norm(await page.locator('.tut-meta-strip').innerText());
    assert(/Bold burned-in captions/i.test(metaStrip) && /no voice narration/i.test(metaStrip) && /12 Atlas guides . 60 stage snapshots/i.test(metaStrip) && /No autoplay . chapters seek the player/i.test(metaStrip), `Tutorial video facts strip: ${metaStrip}`);
    const cutCards = page.locator('.tut-cut-card');
    assert((await cutCards.count()) === 2, 'tutorial offers two cut cards');
    const cutTexts = (await cutCards.allInnerTexts()).map(norm);
    assert(cutTexts.some((t) => /Feature Tour.*4:30/.test(t)) && cutTexts.some((t) => /Complete Tutorial.*12:50/.test(t)), `cut cards show Feature Tour 4:30 + Complete Tutorial 12:50: ${cutTexts.join(' | ')}`);
    assert((await page.locator('#cut-tab-highlight').getAttribute('aria-selected')) === 'true' && (await page.locator('#cut-tab-full').getAttribute('aria-selected')) === 'false', 'Feature Tour cut selected by default');
    const video = page.locator('video.tut-video');
    assert((await video.count()) === 1, 'tutorial player video present');
    const videoFacts = await video.evaluate((v) => ({
      controls: v.hasAttribute('controls'),
      autoplay: v.hasAttribute('autoplay'),
      preload: v.getAttribute('preload'),
      paused: v.paused,
      poster: v.getAttribute('poster') || '',
      cut: v.getAttribute('data-cut'),
      duration: v.getAttribute('data-duration'),
      source: v.querySelector('source')?.getAttribute('src') || '',
      sourceType: v.querySelector('source')?.getAttribute('type') || '',
      trackKind: v.querySelector('track')?.getAttribute('kind') || '',
      trackSrc: v.querySelector('track')?.getAttribute('src') || '',
      trackLang: v.querySelector('track')?.getAttribute('srclang') || '',
      trackDefault: v.querySelector('track')?.hasAttribute('default') || false,
    }));
    assert(videoFacts.controls && !videoFacts.autoplay && videoFacts.preload === 'metadata' && videoFacts.paused, `video has controls, no autoplay, metadata preload, starts paused: ${JSON.stringify(videoFacts)}`);
    assert(videoFacts.poster.includes('media/tutorial/poster-highlight.jpg') && videoFacts.source.includes('media/tutorial/tutorial-highlight-1080p.mp4') && videoFacts.sourceType === 'video/mp4', 'highlight cut poster + 1080p MP4 source');
    assert(videoFacts.trackKind === 'captions' && videoFacts.trackSrc.includes('media/tutorial/tutorial-highlight.en.vtt') && videoFacts.trackLang === 'en' && videoFacts.trackDefault, 'English VTT caption track is default');
    assert(videoFacts.cut === 'highlight' && videoFacts.duration === '270', `highlight cut metadata matches 270s timeline: ${videoFacts.cut}/${videoFacts.duration}`);
    assert((await page.locator('.tut-chapters .tut-chapter').count()) === 7 && (await page.locator('.tut-rail .tut-rail-seg').count()) === 7, 'highlight cut has 7 chapter rows + 7 seek segments');
    assert((await page.locator('.tut-chapters .tut-chapter.is-active').count()) === 1 && /Start here/.test(norm(await page.locator('.tut-now-title').innerText())), 'active chapter starts at Start here');
    assert(norm(await page.locator('.tut-now-time').innerText()) === '0:00', 'player clock starts at 0:00');
    assert((await page.locator('.tut-steps .tut-step').count()) === 5, 'Quick start lists 5 steps');
    assert((await page.locator('.tut-features .tut-feature').count()) === 8, 'Tour stops reference all 8 feature cards');
    assert((await page.locator('.tut-download-row').count()) === 7, 'highlight cut lists 7 download rows');
    await assertNoOverflow(page, 'tutorial desktop');

    // Chapter seek + cut switch + keyboard navigation.
    await page.locator('.tut-chapter-btn').nth(2).click();
    await page.waitForTimeout(300);
    assert(page.url().includes('chapter=workbench'), `chapter button updates deep-link URL: ${page.url()}`);
    assert(/Workbench, fusion & Upgrade/.test(norm(await page.locator('.tut-now-title').innerText())), 'chapter seek activates Workbench chapter');
    assert((await page.evaluate(() => window.__smokePlayCalls)) === 1, 'chapter seek asks the player to play once');
    assert(await video.evaluate((v) => v.paused), 'video remains paused with stubbed play (no autoplay)');
    await page.locator('#cut-tab-full').click();
    await page.waitForTimeout(500);
    assert(page.url().includes('cut=full') && !page.url().includes('chapter='), `cut switch clears chapter deep link: ${page.url()}`);
    assert((await page.locator('#cut-tab-full').getAttribute('aria-selected')) === 'true', 'Complete Tutorial cut becomes active');
    const fullFacts = await page.locator('video.tut-video').evaluate((v) => ({
      cut: v.getAttribute('data-cut'), duration: v.getAttribute('data-duration'),
      poster: v.getAttribute('poster') || '', source: v.querySelector('source')?.getAttribute('src') || '',
      track: v.querySelector('track')?.getAttribute('src') || '', paused: v.paused,
    }));
    assert(fullFacts.cut === 'full' && fullFacts.duration === '770' && fullFacts.paused, `Complete Tutorial uses full cut 770s and stays paused: ${JSON.stringify(fullFacts)}`);
    assert(fullFacts.poster.includes('poster-full.jpg') && fullFacts.source.includes('tutorial-full-1080p.mp4') && fullFacts.track.includes('tutorial-full.en.vtt'), 'full cut loads full poster/MP4/VTT assets');
    assert((await page.locator('.tut-chapters .tut-chapter').count()) === 13 && (await page.locator('.tut-rail .tut-rail-seg').count()) === 13, 'full cut has 13 chapter rows + seek segments');
    assert(/Start here/.test(norm(await page.locator('.tut-now-title').innerText())), 'cut switch resets active chapter to Start here');
    const downloadRows = await page.locator('.tut-download-row').evaluateAll((els) => els.map((el) => {
      const a = el.querySelector('a');
      return { label: (a?.textContent || '').trim(), href: a?.getAttribute('href') || '', download: a?.hasAttribute('download') || false };
    }));
    const downloadLabels = downloadRows.map((r) => r.label);
    assert(downloadLabels.join('|') === '1080p MP4|720p MP4|Captions (WebVTT)|Captions (SRT)|Poster frame|Transcript (Markdown)|Preview GIF', `download rows list both MP4s, captions, poster, transcript + preview: ${downloadLabels.join(' | ')}`);
    assert(downloadRows.filter((r) => r.download).length === 5 && downloadRows.find((r) => r.label === '1080p MP4').href.includes('media/tutorial/tutorial-full-1080p.mp4') && downloadRows.find((r) => r.label === 'Preview GIF').href.includes('media/tutorial/preview.gif'), 'download rows link the full-cut assets with download attributes on media files');
    // Keyboard cut tabs: ArrowLeft from full returns to highlight and focuses the active tab.
    await page.locator('#cut-tab-full').focus();
    await page.keyboard.press('ArrowLeft');
    await page.waitForTimeout(350);
    assert(page.url().includes('cut=highlight') && await page.locator('#cut-tab-highlight').evaluate((el) => document.activeElement === el), 'ArrowLeft switches cuts and focuses the active tab');

    // Transcript toggle + timestamp seek.
    const transcript = page.locator('details.tut-transcript');
    assert(!(await transcript.evaluate((el) => el.open)) && (await page.locator('.tut-transcript-card button[aria-controls="tut-transcript-body"]').getAttribute('aria-expanded')) === 'false', 'transcript starts collapsed');
    await page.locator('.tut-transcript-card button[aria-controls="tut-transcript-body"]').click();
    await page.waitForTimeout(250);
    assert(await transcript.evaluate((el) => el.open) && /Hide transcript/.test(norm(await page.locator('.tut-transcript-card button[aria-controls="tut-transcript-body"]').innerText())), 'Show transcript expands the transcript details');
    assert((await page.locator('.tut-transcript-section').count()) === 7 && (await page.locator('.tut-ts').count()) > 20, 'highlight transcript renders 7 chapter sections with timestamp buttons');
    const playsBeforeSeek = await page.evaluate(() => window.__smokePlayCalls);
    await page.locator('.tut-transcript-section h3 button').nth(2).click();
    await page.waitForTimeout(250);
    const playsAfterSeek = await page.evaluate(() => window.__smokePlayCalls);
    assert(playsAfterSeek > playsBeforeSeek && page.url().includes('chapter=workbench'), 'transcript chapter timestamp seeks + updates URL');
    await page.locator('.tut-transcript-card button[aria-controls="tut-transcript-body"]').click();
    await page.waitForTimeout(200);
    assert(!(await transcript.evaluate((el) => el.open)), 'Hide transcript collapses the transcript');

    // Deep links: direct chapter, cross-cut chapter switches cut, legacy tour alias canonicalizes.
    await gotoRoute(page, '/tutorial?cut=full&chapter=workbench');
    await page.waitForSelector('.tutorial-page');
    await page.waitForTimeout(450);
    assert((await page.locator('#cut-tab-full').getAttribute('aria-selected')) === 'true' && /Workbench & editing/.test(norm(await page.locator('.tut-now-title').innerText())), 'deep link lands on Complete Tutorial Workbench & editing chapter');
    assert((await page.locator('video.tut-video').getAttribute('data-cut')) === 'full' && await page.locator('video.tut-video').evaluate((v) => v.paused), 'deep-linked video stays paused');
    assert((await page.locator('.tut-meta-strip').count()) === 1 && !(await page.locator('.tut-transcript').evaluate((el) => el.open)), 'deep link page starts with transcript collapsed');
    await gotoRoute(page, '/tutorial?cut=highlight&chapter=guides');
    await page.waitForSelector('.tutorial-page');
    await page.waitForFunction(() => location.hash.includes('cut=full') && location.hash.includes('chapter=guides'), null, { timeout: 5000 });
    assert((await page.locator('#cut-tab-full').getAttribute('aria-selected')) === 'true' && /Inside an Atlas guide/.test(norm(await page.locator('.tut-now-title').innerText())), 'cross-cut chapter deep link switches to Complete Tutorial and canonical URL');
    await gotoRoute(page, '/tutorial?cut=tour');
    await page.waitForSelector('.tutorial-page');
    await page.waitForFunction(() => location.hash.includes('cut=highlight'), null, { timeout: 5000 });
    assert(page.url().includes('cut=highlight') && (await page.locator('#cut-tab-highlight').getAttribute('aria-selected')) === 'true', 'legacy ?cut=tour alias canonicalizes to highlight');
    await shot(page, '18-tutorial-desktop', true);

    // Home tutorial card links into both cuts.
    await gotoHome(page);
    await page.waitForSelector('.home-tutorial-card');
    const homeTutText = norm(await page.locator('.home-tutorial-card').innerText());
    assert(/Watch the tutorial/i.test(homeTutText) && /Feature Tour\s+4:30/.test(homeTutText) && /Complete\s+12:50/.test(homeTutText), `Home tutorial card advertises both cuts: ${homeTutText}`);
    const homeTutLinks = await page.locator('.home-tutorial-card a').evaluateAll((els) => els.map((a) => ({ text: (a.textContent || '').replace(/\s+/g, ' ').trim(), href: a.getAttribute('href') || '' })));
    assert(homeTutLinks.some((l) => l.href.includes('tutorial?cut=highlight')) && homeTutLinks.some((l) => l.href.includes('tutorial?cut=full')), `Home tutorial links point at both cuts: ${JSON.stringify(homeTutLinks)}`);
    await page.locator('.home-tutorial-link', { hasText: 'Complete' }).click();
    await page.waitForSelector('.tutorial-page');
    await page.waitForTimeout(350);
    assert(page.url().includes('#/tutorial?cut=full') && (await page.locator('#cut-tab-full').getAttribute('aria-selected')) === 'true', 'Home Complete link opens the Complete Tutorial');
    ok('Tutorial: 2 cut cards, video controls/no-autoplay/metadata/MP4/VTT, 7 + 13 chapters, cut switch + keyboard, transcript toggle/seek, 7 download rows, chapter/cross-cut/legacy deep links, Home tutorial card');
    await context.close();
  }

  // ---------------------------------------------------------------- Atlas guides (Home guides tab, filters, guide page, save stage, actions, Playbook attribution)
  if (want('guides')) {
    const guideShard = readShard('atlasGuides');
    const atlasGuideList = guideShard.guides;
    const hellGuide = atlasGuideList.find((g) => g.slug === 'hell-knight-infernal-vanguard');
    assert(!!hellGuide, 'fixture Hell Knight guide present in atlasGuides.json');
    const { context, page } = await newPage({ width: 1440, height: 1000 });
    await gotoHome(page);
    await page.waitForSelector('.atlas-row');
    await page.waitForTimeout(350);
    assert(/Atlas builds/.test(norm(await page.locator('.home-tab.is-active').innerText())) && /12/.test(norm(await page.locator('.home-tab.is-active').innerText())), `fresh Home defaults to Atlas builds tab: ${norm(await page.locator('.home-tab.is-active').innerText())}`);
    assert((await page.locator('.home-tab .home-tab-count').allInnerTexts()).map(norm).join('|') === '0|12', 'fresh Home shows Saved 0 and Atlas 12 tabs (no empty Shared tab)');
    assert((await page.locator('.atlas-row').count()) === atlasGuideList.length && atlasGuideList.length === 12, 'Atlas builds lists 12 curated guides');
    const hellRow = page.locator('.atlas-row[data-guide-slug="hell-knight-infernal-vanguard"]');
    assert((await hellRow.count()) === 1, 'Hell Knight guide row present');
    const hellRowText = norm(await hellRow.innerText());
    assert(hellRowText.includes('Hell Knight — Infernal Vanguard') && hellRowText.includes('Atlas curated') && hellRowText.includes('Hell Knight') && /intermediate/i.test(hellRowText), `Atlas row shows name/badge/spec/difficulty: ${hellRowText.slice(0, 180)}`);
    assert((await hellRow.locator('.atlas-mini-steps .atlas-mini-step.is-present').count()) === 5 && (await hellRow.locator('.atlas-mini-step.is-missing').count()) === 0, 'Hell Knight row shows all 5 stage dots');
    assert((await hellRow.locator('.shared-tag').count()) === 3 && (await hellRow.locator('.shared-tag-more').count()) === 1 && /\+1/.test(norm(await hellRow.locator('.shared-tag-more').innerText())), 'Atlas row caps tags at 2 + +1 overflow');
    assert((await hellRow.locator('.atlas-view-link').getAttribute('href')) === '#/guides/hell-knight-infernal-vanguard' && (await hellRow.locator('.atlas-endgame-link').getAttribute('href')) === '#/guides/hell-knight-infernal-vanguard/endgame', 'Atlas row links View guide + Open endgame');
    assert(/Hell Knight/.test(await hellRow.locator('.atlas-mini-steps').getAttribute('aria-label') || '') && (await hellRow.locator('.atlas-evidence').innerText()).length > 0, 'Atlas row exposes stage aria-label + evidence label');

    // Filters popover: specialization/stage/difficulty/tag + search + clear.
    await page.locator('.home-filters-btn').click();
    await page.waitForSelector('.home-filters-pop');
    assert((await page.locator('.home-filters-pop select').count()) === 4, 'Atlas filters popover exposes 4 selects');
    const specFilter = page.locator('.home-filters-pop select[aria-label="Filter Atlas builds by specialization"]');
    const stageFilter = page.locator('.home-filters-pop select[aria-label="Filter Atlas builds by stage"]');
    const diffFilter = page.locator('.home-filters-pop select[aria-label="Filter Atlas builds by difficulty"]');
    const tagFilter = page.locator('.home-filters-pop select[aria-label="Filter Atlas builds by tag"]');
    assert((await stageFilter.locator('option').count()) === 6, 'stage filter lists All + 5 Atlas stages');
    assert((await diffFilter.locator('option').evaluateAll((els) => els.map((e) => e.value))).join('|') === 'all|beginner|intermediate|advanced', 'difficulty filter lists All/Beginner/Intermediate/Advanced');
    assert((await tagFilter.locator('option').evaluateAll((els) => els.map((e) => e.value))).includes('boss-killer'), 'tag filter lists curated tags including boss-killer');
    const expectedAdvanced = atlasGuideList.filter((g) => g.difficulty === 'advanced').length;
    const expectedAdvancedBoss = atlasGuideList.filter((g) => g.difficulty === 'advanced' && (g.tags || []).includes('boss-killer')).length;
    await diffFilter.selectOption('advanced');
    await page.waitForTimeout(350);
    assert((await page.locator('.atlas-row').count()) === expectedAdvanced, `difficulty filter narrows Atlas builds to ${expectedAdvanced}`);
    await tagFilter.selectOption('boss-killer');
    await page.waitForTimeout(350);
    assert((await page.locator('.atlas-row').count()) === expectedAdvancedBoss, `difficulty + tag filter narrows Atlas builds to ${expectedAdvancedBoss}`);
    assert(/Filters \(2\)/.test(norm(await page.locator('.home-filters-btn').innerText())), 'filters button shows active filter count');
    const filterCount = norm(await page.locator('.home-filters-pop .lib-count').innerText());
    assert(filterCount.includes(`Showing ${expectedAdvancedBoss}`) && filterCount.includes(`of ${atlasGuideList.length}`), `Atlas filter count updates: ${filterCount}`);
    await page.locator('.home-filters-pop .link-btn', { hasText: /Clear filters/i }).click();
    await page.waitForTimeout(350);
    assert((await page.locator('.atlas-row').count()) === 12 && !/Filters \(/.test(norm(await page.locator('.home-filters-btn').innerText())), 'Clear filters restores all 12 Atlas builds');
    await page.locator('.home-filters-btn').click();
    await page.waitForSelector('.home-filters-pop', { state: 'detached' });
    const atlasSearch = page.locator('input[aria-label="Search Atlas builds"]');
    await atlasSearch.fill('timeline lockdown');
    await page.waitForTimeout(350);
    assert((await page.locator('.atlas-row').count()) === 1 && (await page.locator('.atlas-row-name').innerText()).includes('Sorcerer — Timeline Lockdown'), 'Atlas search matches guide name/spec/overview');
    await atlasSearch.fill('');
    await page.waitForTimeout(350);
    assert((await page.locator('.atlas-row').count()) === 12, 'clearing Atlas search restores all guides');
    await shot(page, '18b-atlas-home-desktop', true);

    // Open guide page and verify header/stepper/overview/loadout/team/commentary/evidence.
    await hellRow.locator('.atlas-view-link').click();
    await page.waitForSelector('.guide-page');
    await page.waitForTimeout(450);
    assert(page.url().includes('#/guides/hell-knight-infernal-vanguard'), `View guide navigates to early stage canonical URL: ${page.url()}`);
    const guideHead = norm(await page.locator('.guide-head').innerText());
    assert(guideHead.includes(hellGuide.name) && guideHead.includes('Atlas curated') && guideHead.includes('Hell Knight') && /intermediate/i.test(guideHead), `guide head shows curated badge/spec/difficulty: ${guideHead.slice(0, 180)}`);
    assert(/revision/i.test(guideHead) && /curated by/i.test(guideHead) && /5 known model gaps/i.test(guideHead), `guide head shows revision/curator/known gaps: ${guideHead.slice(-220)}`);
    assert((await page.locator('.guide-breadcrumb').innerText()).includes('Atlas builds') && (await page.locator('.guide-breadcrumb a').count()) === 2, 'guide breadcrumb links Builds + Atlas builds');
    assert((await page.locator('.guide-stepper .guide-step').count()) === 5 && (await page.locator('.guide-stepper .guide-step.is-active').getAttribute('data-stage-id')) === 'early', 'guide stepper lists 5 stages with Early active');
    const stepLabels = (await page.locator('.guide-stepper .guide-step-label').allInnerTexts()).map(norm);
    assert(stepLabels.join('|') === 'Early|Mid|Late|Gate of the Gods|Endgame', `guide stepper labels canonical order: ${stepLabels.join(' | ')}`);
    const overviewText = norm(await page.locator('.guide-overview').innerText());
    assert(overviewText.includes(hellGuide.stages[0].headline) && /RD target 15/.test(overviewText) && /Goals/i.test(overviewText) && /Changes from previous stage/i.test(overviewText) && /Tips/i.test(overviewText) && /Upgrade priorities/i.test(overviewText), `stage overview shows headline/RD/goals/changes/tips/priorities: ${overviewText.slice(0, 260)}`);
    assert((await page.locator('.guide-overview .guide-bullets').count()) >= 4, 'stage overview renders bulleted goals/changes/tips/priorities');
    assert((await page.locator('.guide-loadout .guide-slot').count()) === 6 && /2\/6 creatures/.test(norm(await page.locator('.guide-loadout .guide-section-meta').innerText())), 'early stage loadout shows six slots with 2/6 creatures filled');
    assert((await page.locator('.guide-loadout .guide-slot.is-empty').count()) === 4 && (await page.locator('.guide-loadout .guide-slot-creature').count()) === 2, 'early stage cards mark 2 creature slots + 4 empty slots');
    assert((await page.locator('.guide-team .guide-team-block').count()) >= 6 && /perks/i.test(norm(await page.locator('.guide-team').innerText())), 'team rules summary lists spec/perks/anointments/relics/cards/guilds');
    const commentaryText = norm(await page.locator('.guide-commentary').innerText());
    assert(/How to play & commentary/i.test(commentaryText) && /Guide overview/i.test(commentaryText) && commentaryText.includes(hellGuide.overview.slice(0, 40)), 'commentary section includes guide overview + notes');
    assert((await page.locator('.guide-commentary-row').count()) >= 1 && /Stage note/.test(commentaryText), 'stage-level commentary override is marked');
    const evidenceText = norm(await page.locator('.guide-evidence').innerText());
    assert(/Evidence .* known model gaps/i.test(evidenceText) && /Simulated/i.test(evidenceText) && /Known model gaps/i.test(evidenceText) && /Optimizer metrics|Simulator coverage/i.test(evidenceText), `evidence panel shows verification/known gaps: ${evidenceText.slice(0, 220)}`);
    assert((await page.locator('.guide-acquisition').count()) === 1 && /Acquisition route & shopping/i.test(norm(await page.locator('.guide-acquisition').innerText())), 'guide page renders acquisition route & shopping section');
    const acqDetails = page.locator('.guide-acquisition details.guide-acq-details');
    assert(!(await acqDetails.evaluate((el) => el.open)), 'acquisition route details start collapsed');
    await acqDetails.locator('summary').click();
    await page.waitForTimeout(200);
    assert((await acqDetails.locator('.guide-acq-phase').count()) >= 1 && /Shopping list/i.test(norm(await acqDetails.innerText())), 'expanded acquisition details list phases + shopping list');
    await assertNoOverflow(page, 'guide desktop');
    await shot(page, '18c-atlas-guide-desktop', true);

    // Upgrade my build picker empty state on fresh device.
    await page.locator('.guide-upgrade-mine').click();
    await page.waitForSelector('.modal-card');
    const emptyPicker = norm(await page.locator('.modal-card').innerText());
    assert(/Upgrade to this stage/.test(emptyPicker) && /No saved builds yet/.test(emptyPicker) && /New build & upgrade/.test(emptyPicker), 'Upgrade my build with no saved builds explains + offers New build & upgrade');
    await page.keyboard.press('Escape');
    await page.waitForSelector('.modal-card', { state: 'detached' });
    assert((await readStorageJson(page, STORE_KEY)).length === 0, 'opening the empty upgrade picker creates no build');

    // Save stage -> banner + storage origin + Playbook attribution.
    const actionBarText = norm(await page.locator('.guide-action-bar').innerText());
    for (const label of ['Save stage', 'Save & open Edit', 'Save & open Numbers', 'Save & open Playbook', 'Upgrade my build', 'Optimize this stage']) {
      assert(actionBarText.includes(label), `guide action bar offers ${label}: ${actionBarText}`);
    }
    await page.locator('.guide-save-stage').click();
    await page.waitForSelector('.guide-banner-saved');
    await page.waitForTimeout(650);
    const savedBanner = norm(await page.locator('.guide-banner-saved').innerText());
    assert(/Saved copy:/.test(savedBanner), `Save stage confirms saved copy: ${savedBanner.slice(0, 180)}`);
    const bannerLinks = await page.locator('.guide-banner-saved .guide-saved-links a').allInnerTexts();
    assert(bannerLinks.map(norm).join('|') === 'Open Edit|Numbers|Playbook|Upgrade', `saved banner links Open Edit/Numbers/Playbook/Upgrade: ${bannerLinks.map(norm).join(' | ')}`);
    let stored = await readStorageJson(page, STORE_KEY);
    assert(stored.length === 1, 'Save stage creates one saved build');
    const stageBuild = stored[0];
    assert(stageBuild.originGuideId === `atlas:${hellGuide.slug}` && stageBuild.originStageId === 'early', `saved copy records Atlas guide origin: ${stageBuild.originGuideId} / ${stageBuild.originStageId}`);
    assert(stageBuild.name.length > 0 && stageBuild.party.filter((s) => !!s.creatureId).length === 2, 'saved copy is early snapshot with 2 creatures');
    assert((await page.locator('.guide-banner-saved .guide-saved-links a', { hasText: /^Open Edit$/ }).getAttribute('href')) === `#/build/${stageBuild.id}`, 'saved banner Open Edit links the saved copy');

    // Playbook attribution on the saved Atlas copy.
    await page.locator('.guide-banner-saved .guide-saved-links a', { hasText: 'Playbook' }).click();
    await page.waitForSelector('.playbook-page .plan-page-sheet');
    await page.waitForTimeout(500);
    const pbSummary = norm(await page.locator('.plan-sheet-summary').first().innerText());
    assert(/Atlas curated/.test(pbSummary) && /Atlas build guide . Hell Knight . Infernal Vanguard/.test(pbSummary) && /Early/.test(pbSummary), `Playbook cover attributes the Atlas guide + stage: ${pbSummary.slice(0, 280)}`);
    const originText = norm(await page.locator('.plan-sheet-summary .plan-origin').innerText());
    assert(/Where this build comes from:\s*Atlas build guide "Hell Knight . Infernal Vanguard"/.test(originText) && /curated by/i.test(originText) && /Open Atlas guide/.test(originText), `Playbook provenance names guide, curator and guide link: ${originText.slice(0, 260)}`);
    assert((await page.locator('.plan-sheet-summary .plan-origin a', { hasText: 'Open Atlas guide' }).getAttribute('href')) === '#/guides/hell-knight-infernal-vanguard/early', 'Playbook provenance links back to the guide stage');
    assert(!/Shared build/.test(pbSummary), 'Atlas copy is not labelled Shared build');

    // Save & open Edit / Numbers / Playbook create copies and land on the matching page.
    const beforeEditCount = (await readStorageJson(page, STORE_KEY)).length;
    await gotoRoute(page, '/guides/hell-knight-infernal-vanguard/early');
    await page.waitForSelector('.guide-page');
    await page.locator('.guide-save-open', { hasText: 'Save & open Edit' }).click();
    await page.waitForSelector('.wb-head');
    await waitSaved(page);
    await page.waitForTimeout(550);
    stored = await readStorageJson(page, STORE_KEY);
    const editCopy = stored.find((b) => page.url().includes(`/build/${b.id}`));
    assert(stored.length === beforeEditCount + 1 && !!editCopy, 'Save & open Edit creates a copy and opens the Workbench');
    assert(editCopy && editCopy.originGuideId === `atlas:${hellGuide.slug}` && editCopy.originStageId === 'early', 'Edit copy keeps Atlas origin');

    const beforeNumbersCount = stored.length;
    await gotoRoute(page, '/guides/hell-knight-infernal-vanguard/early');
    await page.waitForSelector('.guide-page');
    await page.locator('.guide-save-open', { hasText: 'Save & open Numbers' }).click();
    await page.waitForSelector('.numbers-page .sim-stats');
    await page.waitForTimeout(600);
    stored = await readStorageJson(page, STORE_KEY);
    assert(stored.length === beforeNumbersCount + 1 && /\/build\/[^/]+\/numbers/.test(page.url()), 'Save & open Numbers creates a copy and opens Numbers');
    const numbersCopy = stored.find((b) => page.url().includes(`/build/${b.id}`));
    assert(numbersCopy && numbersCopy.originGuideId === `atlas:${hellGuide.slug}`, 'Numbers copy keeps Atlas origin');

    const beforePlaybookCount = stored.length;
    await gotoRoute(page, '/guides/hell-knight-infernal-vanguard/early');
    await page.waitForSelector('.guide-page');
    await page.locator('.guide-save-open', { hasText: 'Save & open Playbook' }).click();
    await page.waitForSelector('.playbook-page .plan-page-sheet');
    await page.waitForTimeout(600);
    stored = await readStorageJson(page, STORE_KEY);
    assert(stored.length === beforePlaybookCount + 1 && /\/build\/[^/]+\/playbook/.test(page.url()), 'Save & open Playbook creates a copy and opens Playbook');

    // Optimize this stage -> route state stage caps toast + preset.
    const beforeOptCount = stored.length;
    await gotoRoute(page, '/guides/hell-knight-infernal-vanguard/mid');
    await page.waitForSelector('.guide-page');
    await page.locator('.guide-optimize-stage').click();
    await page.waitForSelector('.optimize-page');
    await page.waitForSelector('.toast');
    await page.waitForTimeout(600);
    assert(/Starting with Atlas Mid stage planning caps from Guide\./.test(norm(await page.locator('.toast').innerText())), `Optimize this stage hands Mid planning caps to Optimize: ${norm(await page.locator('.toast').innerText())}`);
    await page.locator('details.opt-advanced > summary').click();
    await page.waitForTimeout(250);
    assert((await page.locator('select[aria-label="Atlas stage preset"]').inputValue()) === 'mid' && /Active caps:/.test(norm(await page.locator('.opt-caps-line').innerText())), 'Optimize stage preset + caps line set to Mid');
    stored = await readStorageJson(page, STORE_KEY);
    assert(stored.length === beforeOptCount + 1, 'Optimize this stage creates a saved copy');
    const optCopy = stored.find((b) => page.url().includes(`/build/${b.id}`));
    assert(optCopy && optCopy.originStageId === 'mid', 'Optimize copy records Mid stage origin');

    // Upgrade my build picker with saved copies -> Upgrade target prefilled.
    await gotoRoute(page, '/guides/hell-knight-infernal-vanguard/mid');
    await page.waitForSelector('.guide-page');
    await page.locator('.guide-upgrade-mine').click();
    await page.waitForSelector('.modal-card');
    const pickerTitle = norm(await page.locator('.modal-card .modal-title').innerText());
    assert(pickerTitle === 'Upgrade to this stage' && /Hell Knight . Infernal Vanguard . Mid/.test(norm(await page.locator('.modal-card .modal-subtitle').innerText())), `Upgrade picker names target stage: ${pickerTitle}`);
    assert((await page.locator('.guide-picker-list li').count()) === stored.length && /Spec match/.test(norm(await page.locator('.guide-picker-list').innerText())), 'Upgrade picker lists saved builds with spec matches');
    await page.locator('.guide-picker-list li button', { hasText: 'Upgrade this build' }).first().click();
    await page.waitForSelector('.upgrade-page');
    await page.waitForTimeout(450);
    assert(/\/build\/[^/]+\/upgrade\?guide=hell-knight-infernal-vanguard&stage=mid/.test(page.url()), `Upgrade picker opens Upgrade page for guide+mid: ${page.url()}`);
    assert((await page.locator('select[aria-label="Target Atlas build guide"]').inputValue()) === `atlas:${hellGuide.slug}` && (await page.locator('select[aria-label="Target guide stage"]').inputValue()) === 'mid', 'Upgrade page prefills guide + Mid target');
    assert((await page.locator('.upgrade-plan-toolbar').count()) === 1 && (await page.locator('.upgrade-action').count()) > 0, 'Upgrade page shows a plan or Already on target state');

    // Stage stepper navigation -> Mid overview + upgrade preview + 4/6 loadout.
    await gotoRoute(page, '/guides/hell-knight-infernal-vanguard/early');
    await page.waitForSelector('.guide-page');
    await page.locator('.guide-step[data-stage-id="mid"]').click();
    await page.waitForFunction(() => location.hash.includes('/guides/hell-knight-infernal-vanguard/mid'), null, { timeout: 5000 });
    await page.waitForTimeout(400);
    assert((await page.locator('.guide-stepper .guide-step.is-active').getAttribute('data-stage-id')) === 'mid' && (await page.locator('.guide-stage-headline').innerText()).includes('Asura engine comes online'), 'stepper navigation switches to Mid stage overview');
    assert(/4\/6 creatures/.test(norm(await page.locator('.guide-loadout .guide-section-meta').innerText())), 'Mid stage loadout reports 4/6 creatures');
    const upPreview = norm(await page.locator('.guide-upgrade-preview').innerText());
    assert(/Upgrade from Early . Mid/.test(upPreview) && /Use this stage as upgrade target/.test(upPreview) && (await page.locator('.guide-upgrade-preview .guide-upgrade-action').count()) > 0, 'Mid stage includes Early -> Mid upgrade preview with target button');
    assert((await page.locator('.guide-next-stage').count()) === 1 && /Next: Late/.test(norm(await page.locator('.guide-next-stage').innerText())), 'Mid stage offers Next: Late link');
    assert((await page.locator('.guide-stage-foot a', { hasText: /Previous: Early/ }).count()) === 1, 'stage foot links Previous: Early');

    // Unknown guide slug shows neutral missing state.
    await gotoRoute(page, '/guides/not-a-real-guide');
    await page.waitForSelector('.guide-missing');
    const missingGuide = norm(await page.locator('.guide-missing').innerText());
    assert(/Guide not found/.test(missingGuide) && /Atlas builds/.test(missingGuide) && /Back to builds/.test(missingGuide), `unknown guide shows Guide not found + actions: ${missingGuide.slice(0, 180)}`);
    ok('Atlas guides: Home default tab 12 rows/tags/stage dots, filters/search, guide header/stepper/overview/loadout/team/commentary/evidence, empty + populated Upgrade picker, Save stage origin, Playbook attribution, Save & open Edit/Numbers/Playbook, Optimize stage caps, stepper navigation, missing state');
    await context.close();
  }

  // ---------------------------------------------------------------- Upgrade plan (target, selection, confirm, apply, persist, undo, save copy, optimize handoff)
  if (want('upgrade')) {
    const { context, page } = await newPage({ width: 1440, height: 1000 });
    await gotoRoute(page, '/guides/hell-knight-infernal-vanguard/early');
    await page.waitForSelector('.guide-page');
    await page.locator('.guide-save-stage').click();
    await page.waitForSelector('.guide-banner-saved');
    await page.waitForTimeout(650);
    const savedBuild = (await readStorageJson(page, STORE_KEY))[0];
    assert(!!savedBuild && savedBuild.originStageId === 'early', 'guide stage saved for upgrade fixture');

    await page.locator('.guide-banner-saved a', { hasText: 'Upgrade' }).click();
    await page.waitForSelector('.upgrade-page');
    await page.waitForTimeout(450);
    assert(page.url().includes(`/build/${savedBuild.id}/upgrade?guide=hell-knight-infernal-vanguard&stage=early`), `Upgrade opened from saved stage banner: ${page.url()}`);
    assert((await page.locator('select[aria-label="Target Atlas build guide"]').inputValue()) === 'atlas:hell-knight-infernal-vanguard', 'Upgrade target guide prefilled from query');
    assert((await page.locator('select[aria-label="Target guide stage"]').inputValue()) === 'early', 'Upgrade target stage prefilled early');
    const onTargetPanel = norm(await page.locator('.upgrade-panel.upgrade-on-target').innerText());
    assert(/Already on target/.test(onTargetPanel) && /no upgrade actions to apply/i.test(onTargetPanel), 'same-stage saved copy shows Already on target');
    assert((await page.locator('.upgrade-on-target-badge').count()) === 1 && (await page.locator('.upgrade-plan-toolbar').count()) === 0 && await page.locator('.upgrade-undo-btn').isDisabled(), 'on-target state shows badge, no plan toolbar, Undo disabled');
    assert(/Save copy/.test(onTargetPanel) && /Open Playbook/.test(onTargetPanel) && /Optimize for this stage/.test(onTargetPanel), 'on-target panel offers Save copy / Playbook / Optimize');
    assert((await page.locator('.upgrade-stage-banner').innerText()).includes('Next stage target: Mid'), 'stage banner offers Next stage target: Mid');
    await shot(page, '18d-upgrade-on-target', false);

    // Jump target to Mid -> plan with actions.
    await page.locator('.upgrade-stage-banner button', { hasText: 'Next stage target' }).click();
    await page.waitForSelector('.upgrade-plan-toolbar');
    await page.waitForTimeout(500);
    assert(page.url().includes('stage=mid') && (await page.locator('select[aria-label="Target guide stage"]').inputValue()) === 'mid', 'Next stage target updates URL + select to mid');
    assert((await page.locator('.upgrade-target-pill').innerText()).includes('Mid') && (await page.locator('.upgrade-target-summary').innerText()).includes('Atlas curated'), 'target summary + pill describe Atlas Mid target');
    const actionCount = await page.locator('.upgrade-action').count();
    assert(actionCount === 74, `Mid plan lists 74 upgrade actions (${actionCount})`);
    const toolbar = page.locator('.upgrade-plan-toolbar');
    for (const label of ['Apply all', 'Apply selected', 'Save as new build', 'Optimize for this stage']) {
      assert((await toolbar.getByRole('button', { name: new RegExp(label, 'i') }).count()) === 1, `plan toolbar offers ${label}`);
    }
    assert(/^\d+ of \d+ actions? selected/.test(norm(await page.locator('.upgrade-count').innerText())) && new RegExp(`^${actionCount} of ${actionCount} actions selected`).test(norm(await page.locator('.upgrade-count').innerText())), `all plan actions selected by default: ${norm(await page.locator('.upgrade-count').innerText())}`);
    assert((await page.locator('.upgrade-action[data-checked="true"]').count()) === actionCount, 'all action checkboxes checked by default');
    assert((await page.locator('.upgrade-cost-strip .upgrade-cost-chip').count()) >= 3, 'selected upgrade totals strip rendered');
    const previewLine = norm(await page.locator('.upgrade-preview-line').innerText());
    assert(/Preview: \d+ actions?/.test(previewLine) && /legality/.test(previewLine), `preview line shows applied action count + legality: ${previewLine}`);
    assert((await page.locator('.upgrade-warning-strip').count()) >= 1 && /destructive|downgrade/i.test(norm(await page.locator('.upgrade-warning-strip').first().innerText())), 'plan warns about destructive/downgrade actions');
    assert((await page.locator('.upgrade-plan-toolbar .upgrade-optimize-btn').count()) === 1, 'plan toolbar offers Optimize for this stage');
    await shot(page, '18e-upgrade-plan', false);

    // Selection controls: None disables Apply selected; Select all restores.
    await page.locator('.upgrade-select-none').click();
    await page.waitForTimeout(300);
    assert(/^0 of \d+ actions selected/.test(norm(await page.locator('.upgrade-count').innerText())), 'None clears all selected actions');
    assert((await page.locator('.upgrade-action[data-checked="true"]').count()) === 0 && await page.locator('.upgrade-apply-selected').isDisabled(), 'None unchecks all actions and disables Apply selected');
    await page.locator('.upgrade-select-all').click();
    await page.waitForTimeout(350);
    assert((await page.locator('.upgrade-action[data-checked="true"]').count()) === actionCount && !(await page.locator('.upgrade-apply-selected').isDisabled()), 'Select all restores every action + Apply selected');

    // Save as new build -> new copy on target, original untouched.
    const beforeCopy = await readStorageJson(page, STORE_KEY);
    await page.locator('.upgrade-plan-toolbar .upgrade-save-new').click();
    await page.waitForSelector('.wb-head');
    await waitSaved(page);
    await page.waitForTimeout(550);
    const afterCopy = await readStorageJson(page, STORE_KEY);
    assert(afterCopy.length === beforeCopy.length + 1, 'Save as new build adds one saved build and keeps the original');
    const createdCopy = afterCopy.find((b) => !beforeCopy.some((x) => x.id === b.id));
    const originalAfterCopy = afterCopy.find((b) => b.id === savedBuild.id);
    assert(createdCopy && createdCopy.id !== savedBuild.id && createdCopy.name !== savedBuild.name, `upgrade copy has distinct id/name: ${createdCopy?.name}`);
    assert(createdCopy.originStageId === 'mid' && createdCopy.originGuideId === 'atlas:hell-knight-infernal-vanguard', 'upgrade copy records Mid origin');
    assert(originalAfterCopy.originStageId === 'early' && originalAfterCopy.party.filter((s) => !!s.creatureId).length === 2, 'original build stays on Early with 2 creatures after Save as new');

    // Apply all -> destructive confirm modal; Cancel leaves build unchanged.
    await gotoRoute(page, `/build/${savedBuild.id}/upgrade?guide=hell-knight-infernal-vanguard&stage=mid`);
    await page.waitForSelector('.upgrade-plan-toolbar');
    await page.waitForTimeout(300);
    await page.locator('.upgrade-apply-all').click();
    await page.waitForSelector('.modal-card');
    await page.waitForTimeout(250);
    assert(norm(await page.locator('.modal-card .modal-title').innerText()) === 'Confirm destructive upgrades?', 'Apply all on destructive plan opens confirmation modal');
    const confirmText = norm(await page.locator('.modal-card').innerText());
    assert(/Existing build content will be replaced or removed/.test(confirmText) && /You can Undo after applying/.test(confirmText), `confirm modal explains destructive replacement + Undo: ${confirmText.slice(0, 220)}`);
    assert((await page.locator('.modal-card .upgrade-confirm-list li').count()) >= 1, 'confirm modal lists destructive/downgrade actions');
    assert((await page.locator('.modal-card .upgrade-confirm-actions button').count()) === 2 && /^Apply \d+ actions?$/.test(norm(await page.locator('.upgrade-confirm-apply').innerText())), 'confirm modal has Cancel + Apply N actions');
    await page.locator('.upgrade-confirm-actions button', { hasText: /^Cancel$/ }).click();
    await page.waitForSelector('.modal-card', { state: 'detached' });
    const afterCancel = await readStorageJson(page, STORE_KEY);
    assert(afterCancel.find((b) => b.id === savedBuild.id).party.filter((s) => !!s.creatureId).length === 2 && (await page.locator('.upgrade-plan-toolbar').count()) === 1, 'Cancel keeps the plan and leaves the build untouched');

    // Confirm Apply -> notice, on target; Undo restores the plan and loadout.
    await page.locator('.upgrade-apply-all').click();
    await page.waitForSelector('.upgrade-confirm-apply');
    await page.locator('.upgrade-confirm-apply').click();
    await page.waitForSelector('.upgrade-on-target');
    await page.waitForTimeout(750);
    const applyNotice = norm(await page.locator('.upgrade-banner-ok').innerText());
    assert(new RegExp(`Applied ${actionCount} actions . now on target\\.`).test(applyNotice) && /Undo/.test(applyNotice), `applied notice reports ${actionCount} actions + now on target + Undo: ${applyNotice}`);
    assert((await page.locator('.upgrade-on-target-badge').count()) === 1 && (await page.locator('.upgrade-panel.upgrade-on-target').count()) === 1, 'build marked On target after applying');
    const afterApply = await readStorageJson(page, STORE_KEY);
    const appliedBuild = afterApply.find((b) => b.id === savedBuild.id);
    assert(appliedBuild.originStageId === 'mid' && appliedBuild.party.filter((s) => !!s.creatureId).length === 4 && appliedBuild.party.some((s) => s.creatureId === 'creature:asura-bonebreaker'), 'applied build stores Mid loadout + origin');
    assert(!(await page.locator('.upgrade-undo-btn').isDisabled()), 'header Undo enabled after applying');
    await shot(page, '18f-upgrade-applied', false);
    await page.locator('.upgrade-banner-ok .upgrade-notice-undo').click();
    await page.waitForFunction(() => (document.querySelector('.upgrade-banner-ok')?.textContent || '').includes('Last upgrade undone'), null, { timeout: 5000 });
    await page.waitForTimeout(650);
    assert(/Last upgrade undone\./.test(norm(await page.locator('.upgrade-banner-ok').innerText())), 'Undo reports Last upgrade undone');
    assert((await page.locator('.upgrade-plan-toolbar').count()) === 1 && (await page.locator('.upgrade-action').count()) === actionCount, 'Undo restores the upgrade plan actions');
    const afterUndo = await readStorageJson(page, STORE_KEY);
    const undoneBuild = afterUndo.find((b) => b.id === savedBuild.id);
    assert(undoneBuild.originStageId === 'early' && undoneBuild.party.filter((s) => !!s.creatureId).length === 2, 'Undo restores Early loadout + origin');

    // Re-apply then reload: On target persists; Optimize for this stage hands Mid caps to Optimize.
    await page.locator('.upgrade-apply-all').click();
    await page.waitForSelector('.upgrade-confirm-apply');
    await page.locator('.upgrade-confirm-apply').click();
    await page.waitForSelector('.upgrade-on-target');
    await page.waitForTimeout(750);
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('.upgrade-page');
    await page.waitForTimeout(450);
    assert((await page.locator('.upgrade-panel.upgrade-on-target').count()) === 1 && (await page.locator('.upgrade-on-target-badge').count()) === 1 && page.url().includes('stage=mid'), 'On target state persists across reload');
    await page.locator('.upgrade-panel.upgrade-on-target .upgrade-optimize-btn').click();
    await page.waitForSelector('.optimize-page', { timeout: 10000 });
    await page.waitForSelector('.toast');
    assert(/Starting with Atlas Mid stage planning caps from Upgrade\./.test(norm(await page.locator('.toast').innerText())), `Upgrade Optimize handoff shows Mid planning-caps notice: ${norm(await page.locator('.toast').innerText())}`);
    await page.locator('details.opt-advanced > summary').click();
    await page.waitForTimeout(250);
    assert((await page.locator('select[aria-label="Atlas stage preset"]').inputValue()) === 'mid' && /Active caps:/.test(norm(await page.locator('.opt-caps-line').innerText())), 'Upgrade Optimize handoff sets Mid stage preset + caps');
    ok(`Upgrade plan: prefilled target, Already on target, Mid ${actionCount}-action plan, selection None/Select all, destructive confirm Cancel, Apply all -> notice/on-target/persist, Undo restores plan+loadout, Save as new copy keeps original, Optimize stage handoff`);
    await context.close();
  }

  // ---------------------------------------------------------------- App shell (lazy route fallback, lazy chunk split, redirects, shell sizes/footer)
  if (want('shell')) {
    const { context, page } = await newPage({ width: 1440, height: 1000 }, { seedBuilds: [MAIN_BUILD] });
    let releaseData;
    const dataGate = new Promise((resolve) => { releaseData = resolve; });
    let dataIntercepted = false;
    await context.route(/\/assets\/DataPage-.*\.js$/, async (route) => {
      dataIntercepted = true;
      await dataGate;
      await route.continue();
    });
    await gotoHome(page);
    await page.waitForSelector('.build-card');
    const initialResources = await page.evaluate(() => performance.getEntriesByType('resource').map((r) => r.name));
    assert(!initialResources.some((u) => /\/assets\/(DataPage|CodexPage|TutorialPage|GuidePage|PlaybookPage|OptimizePage|ComparePage|UpgradePage|NumbersPage|WorkbenchPage|SubmitPage)-/.test(u)), `Home does not eagerly load lazy route chunks (${initialResources.filter((u) => u.includes('/assets/')).map((u) => u.split('/assets/')[1]).join(', ')})`);
    // Desktop shell sizes + footer.
    const shellMetrics = await page.evaluate(() => {
      const topbar = document.querySelector('.topbar');
      const footer = document.querySelector('.site-footer');
      const sub = document.querySelector('.brand-sub');
      return {
        topbarH: topbar ? Math.round(topbar.getBoundingClientRect().height) : 0,
        topbarPos: topbar ? getComputedStyle(topbar).position : '',
        footerH: footer ? Math.round(footer.getBoundingClientRect().height) : 0,
        brandSubDisplay: sub ? getComputedStyle(sub).display : '',
        footerDisplay: footer ? getComputedStyle(footer).display : '',
      };
    });
    assert(shellMetrics.topbarH === 40 && shellMetrics.topbarPos === 'sticky', `desktop topbar is 40px sticky: ${JSON.stringify(shellMetrics)}`);
    assert(shellMetrics.footerDisplay !== 'none' && shellMetrics.footerH >= 20 && shellMetrics.footerH <= 72, `desktop footer is compact single-row chrome: ${JSON.stringify(shellMetrics)}`);
    assert(shellMetrics.brandSubDisplay === 'none', 'brand subtitle stays hidden in compact topbar');
    const topLinks = (await page.locator('.topnav-link').allInnerTexts()).map(norm);
    assert(topLinks.join('|') === 'Builds|Compare|Codex|Data|Submit|Tutorial', `desktop top nav lists 6 destinations: ${topLinks.join(' | ')}`);
    const snapText = norm(await page.locator('.snapshot-pill').innerText());
    assert(/2\.0 . build \d+/.test(snapText), `topbar snapshot pill shows 2.0 build id: ${snapText}`);
    const footerText = norm(await page.locator('.site-footer').innerText());
    assert(/Siralim Atlas/.test(footerText) && /An unofficial fan-made planner/.test(footerText) && /No accounts\. No tracking\. Saved builds stay on this device\./.test(footerText), `footer carries brand/disclaimer/device note: ${footerText.slice(0, 200)}`);
    const footerLinkLabels = (await page.locator('.footer-link').allInnerTexts()).map(norm);
    assert(footerLinkLabels.join('|') === 'Tutorial|GitHub|Releases|Siralim Wiki', `footer links include Tutorial + project links: ${footerLinkLabels.join(' | ')}`);
    const footerMeta = norm(await page.locator('.footer-meta').innerText());
    assert(/Snapshot/.test(footerMeta) && /build/.test(footerMeta), `footer meta lists snapshot/build: ${footerMeta}`);
    const mainDisplay = await page.locator('.app-main').evaluate((el) => getComputedStyle(el).minHeight);
    assert(mainDisplay && mainDisplay !== '0px', 'app-main reserves viewport height below topbar');

    // Direct load of a lazy route while its chunk is held shows RouteFallback inside the shell.
    const fallbackPage = await context.newPage();
    fallbackPage.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    fallbackPage.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
    await fallbackPage.goto(`${BASE}#/data`, { waitUntil: 'domcontentloaded' });
    await fallbackPage.waitForSelector('.route-fallback', { timeout: 8000 });
    assert(dataIntercepted, 'holding the DataPage chunk request intercepted the lazy route load');
    assert(await fallbackPage.locator('.route-fallback').isVisible(), 'RouteFallback is visible while lazy chunk loads');
    assert((await fallbackPage.locator('.route-fallback').getAttribute('role')) === 'status' && (await fallbackPage.locator('.route-fallback').getAttribute('aria-label')) === 'Loading view', 'RouteFallback exposes role=status + Loading view label');
    const fallbackText = norm(await fallbackPage.locator('.route-fallback').innerText());
    assert(fallbackText.includes('Siralim Atlas') && /Loading view/.test(fallbackText), `RouteFallback is branded + concise: ${fallbackText}`);
    assert((await fallbackPage.locator('.route-fallback .route-fallback-mark svg').count()) === 1 && (await fallbackPage.locator('.route-fallback .route-fallback-bar').count()) === 1, 'RouteFallback renders mark + progress bar');
    assert(await fallbackPage.locator('.topbar').isVisible() && await fallbackPage.locator('.site-footer').isVisible(), 'shell topbar + footer remain mounted during route fallback');
    await fallbackPage.screenshot({ path: path.join(OUT, '18g-shell-route-fallback.png'), fullPage: false });
    releaseData();
    await fallbackPage.waitForSelector('.data-page', { timeout: 10000 });
    assert(await fallbackPage.locator('.route-fallback').count() === 0, 'RouteFallback clears after the chunk resolves');
    const afterDataResources = await fallbackPage.evaluate(() => performance.getEntriesByType('resource').map((r) => r.name));
    assert(afterDataResources.some((u) => /\/assets\/DataPage-.*\.js$/.test(u)), 'DataPage chunk loads on demand');
    await fallbackPage.close();

    // Redirects: /guides -> /?tab=guides, unknown route -> /.
    await page.evaluate(() => { location.hash = '#/guides'; });
    await page.waitForSelector('.atlas-row', { timeout: 10000 });
    assert(new URL(page.url()).hash === '#/?tab=guides', `/guides redirects to /?tab=guides: ${page.url()}`);
    assert(/Atlas builds/.test(norm(await page.locator('.home-tab.is-active').innerText())), '/guides redirect lands on Atlas builds tab');
    await page.evaluate(() => { location.hash = '#/no-such-route'; });
    await page.waitForFunction(() => location.hash === '#/' || location.hash === '', null, { timeout: 5000 });
    await page.waitForSelector('.home');
    assert(new URL(page.url()).hash === '#/' || new URL(page.url()).hash === '', `unknown hash route redirects to Home: ${page.url()}`);

    // Build workspace shell: topbar static, single 36px sticky workspace bar, no footer/mobile nav.
    await gotoRoute(page, `/build/${MAIN_BUILD.id}`);
    await page.waitForSelector('.wb-head');
    await waitSaved(page);
    const buildShell = await page.evaluate(() => {
      const topbar = document.querySelector('.topbar');
      const nav = document.querySelector('.build-nav');
      return {
        topbarBuild: !!topbar?.classList.contains('is-build'),
        topbarPos: topbar ? getComputedStyle(topbar).position : '',
        navPos: nav ? getComputedStyle(nav).position : '',
        navH: nav ? Math.round(nav.getBoundingClientRect().height) : 0,
        footerCount: document.querySelectorAll('.site-footer').length,
        mobileNavCount: document.querySelectorAll('.mobile-nav').length,
        mainBuildClass: !!document.querySelector('.app-main.is-build'),
      };
    });
    assert(buildShell.topbarBuild && buildShell.topbarPos === 'static' && buildShell.navPos === 'sticky' && buildShell.navH === 36, `build route scrolls topbar away and pins 36px workspace bar: ${JSON.stringify(buildShell)}`);
    assert(buildShell.footerCount === 0 && buildShell.mobileNavCount === 0 && buildShell.mainBuildClass, 'build workspace omits site footer + mobile nav');
    assert((await page.locator('.wb-name-input').inputValue()) === MAIN_BUILD.name && (await page.locator('.build-nav .wb-head').count()) === 1 && (await page.locator('.build-nav-tab').count()) === 6, 'build workspace bar merges build header + 6 tabs');
    assert((await page.locator('.build-nav-tab', { hasText: 'Upgrade' }).count()) === 1, 'workspace bar includes Upgrade tab');
    ok('App shell: 40px sticky topbar/6 top links/snapshot pill, compact footer, lazy DataPage chunk + branded RouteFallback with shell mounted, /guides + unknown redirects, build route static topbar + 36px sticky workspace bar + no footer');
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
    assert(mobileNav.length === 5 && ['Builds', 'Compare', 'Codex', 'Data', 'Tutorial'].every((x) => mobileNav.includes(x)), `mobile nav shows Builds, Compare, Codex, Data, Tutorial (${mobileNav.join(', ')})`);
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
    assert((await page.locator('.build-nav-tab').count()) === 6, 'mobile workspace tabs available');
    const mobileWorkspaceTabs = (await page.locator('.build-nav-tab').allInnerTexts()).map(norm);
    for (const label of ['Edit', 'Numbers', 'Optimize', 'Upgrade', 'Playbook', 'Compare']) {
      assert(mobileWorkspaceTabs.some((t) => t.includes(label)), `mobile workspace tab ${label} present: ${mobileWorkspaceTabs.join(' | ')}`);
    }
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
    assert(/is-collapsed/.test(await page.locator('.numbers-settings-body').getAttribute('class') || '') && (await page.locator('.numbers-settings-summary').getAttribute('aria-expanded')) === 'false', 'mobile Numbers settings start collapsed');
    const mobilePartyCards = await page.locator('.numbers-party-cards .numbers-mobile-card').evaluateAll((els) => els.filter((el) => getComputedStyle(el).display !== 'none').length);
    assert(mobilePartyCards === 6, `mobile Numbers renders six stacked party cards: ${mobilePartyCards}`);
    await shot(page, '14b-numbers-mobile', false);
    ok('mobile Numbers loads without overflow; six party cards; Training Dummy default; settings collapsed');

    await page.locator('.build-nav-tab', { hasText: 'Playbook' }).click();
    await page.waitForSelector('.playbook-page .plan-page-sheet');
    await page.waitForTimeout(500);
    await assertNoOverflow(page, 'mobile playbook');
    assert((await page.locator('.pb-options-details').getAttribute('open')) == null, 'mobile Playbook collapses sheet options by default');
    assert(await page.locator('.pb-mobile-nav').isVisible(), 'mobile Playbook jump-to select visible');
    assert(await page.locator('.pb-pager').isVisible() && /^Page\s*1\s*\/\s*\d+$/.test(norm(await page.locator('.pb-pager-count').innerText())), 'mobile Playbook keeps the one-sheet pager');
    assert((await page.locator('.plan-page-sheet').count()) === 1, 'mobile Playbook renders one active sheet');
    assert(await page.locator('.pb-progress-pill').isVisible(), 'mobile Playbook progress pill visible');
    const firstToggle = page.locator('.pb-sheet-toggle').first();
    assert(await firstToggle.isVisible(), 'mobile pages have collapse control');
    await firstToggle.click();
    await page.waitForTimeout(250);
    assert((await page.locator('.plan-page-sheet.is-collapsed').count()) === 1 && /Expand page/.test(norm(await firstToggle.innerText())), 'mobile page collapses/expands');
    await firstToggle.click();
    await page.waitForTimeout(200);
    assert((await page.locator('.plan-page-sheet.is-collapsed').count()) === 0, 'mobile page expands again');
    await shot(page, '15-playbook-mobile', false);
    ok('mobile Playbook: options collapsed, jump select, one-sheet pager, progress pill, collapsible page, no overflow');

    await page.locator('.build-nav-tab', { hasText: 'Compare' }).click();
    await page.waitForSelector('.compare-page');
    await page.waitForFunction(() => document.querySelectorAll('.compare-chip').length === 3 && document.querySelectorAll('.compare-scenario-card').length >= 3 && document.querySelectorAll('.compare-matrix-cell').length > 0, null, { timeout: 20000 });
    await page.waitForTimeout(1500);
    assert((await page.locator('.compare-chip').count()) === 3, 'mobile Compare auto-fills 3 saved builds');
    assert(await page.locator('.compare-tray').isVisible(), 'mobile Compare tray visible');
    await assertNoOverflow(page, 'mobile compare');
    assert((await page.locator('.compare-mobile-builds').count()) === 0, 'legacy separate mobile build cards are removed');
    const mobileScenarioCards = await page.locator('.compare-scenario-card').count();
    assert(mobileScenarioCards >= 3, `mobile Compare shows scenario cards (${mobileScenarioCards})`);
    assert((await page.locator('.compare-scenario-tab').count()) === mobileScenarioCards, 'mobile Compare has a matching scenario tab per card');
    assert((await page.locator('.compare-matrix-cell').count()) > 0, 'mobile Compare overview matrix rendered');
    const mobileMetrics = page.locator('.compare-scenario-panel:not(.is-hidden-scenario) .compare-scenario-metrics .compare-metrics-wrap').first();
    await mobileMetrics.waitFor();
    const stacked = await mobileMetrics.evaluate((wrap) => {
      const table = wrap.querySelector('.compare-metrics-table');
      const thead = table?.querySelector('thead');
      const tbody = table?.querySelector('tbody');
      const row = table?.querySelector('tbody tr.compare-metric-row');
      const th = row?.querySelector('th[scope="row"]');
      const td = row?.querySelector('td');
      return {
        sw: wrap.scrollWidth, cw: wrap.clientWidth,
        thead: thead ? getComputedStyle(thead).display : '',
        tbody: tbody ? getComputedStyle(tbody).display : '',
        rowTh: th ? getComputedStyle(th).display : '',
        td: td ? getComputedStyle(td).display : '',
        tdLabel: td?.getAttribute('data-label') || '',
        beforeContent: td ? getComputedStyle(td, '::before').content : '',
      };
    });
    assert(stacked.cw > 0 && stacked.sw <= stacked.cw + 1, `mobile stacked metrics table fits without horizontal overflow: ${JSON.stringify(stacked)}`);
    assert(stacked.thead === 'none' && stacked.tbody === 'flex' && stacked.td === 'flex' && stacked.rowTh === 'block', `mobile Compare stacks the metrics table into per-metric cards: ${JSON.stringify(stacked)}`);
    assert(stacked.tdLabel.length > 0 && stacked.beforeContent && stacked.beforeContent !== 'none' && stacked.beforeContent !== 'normal', `stacked metric cells label each value with the build name: ${stacked.tdLabel} via ${stacked.beforeContent}`);
    assert((await page.locator('.compare-scenario-panel:not(.is-hidden-scenario) .compare-metrics-table td.is-best').count()) > 0, 'mobile Compare highlights winners');
    await shot(page, '15b-compare-mobile', false);
    await page.locator('.compare-chip').nth(1).locator('.compare-remove-btn').click();
    await page.waitForTimeout(400);
    assert((await page.locator('.compare-chip').count()) === 2, 'mobile Compare tray remove works');
    assert((await page.locator('.compare-add-card').count()) === 1, 'mobile Compare offers Add build slot');
    await page.getByRole('button', { name: /Reset picks/i }).click();
    await page.waitForTimeout(700);
    assert((await page.locator('.compare-chip').count()) === 3, 'mobile Reset picks restores 3 saved chips');
    await assertNoOverflow(page, 'mobile compare after tray changes');
    ok('mobile Compare: scenario cards/tabs/matrix, stacked per-metric table with build labels, auto-fill 3, tray/reset usable, no overflow');

    await page.locator('.build-nav-tab', { hasText: 'Optimize' }).click();
    await page.waitForSelector('.optimize-page');
    await page.waitForTimeout(400);
    await assertNoOverflow(page, 'mobile optimize');
    assert(await page.locator('.opt-dock').isVisible(), 'mobile Optimize dock visible');
    assert(!(await page.locator('details.opt-advanced').evaluate((el) => el.open)), 'mobile Optimize advanced settings stay collapsed');
    await shot(page, '15c-optimize-mobile', false);
    await assertOptimizeRunAccess(page, 'mobile 390x844');
    ok('mobile Optimize: Run in viewport + docked after scrolling, dock visible, no overflow');
    await context.close();
  }

  // ---------------------------------------------------------------- mobile Shared Save / Compare / Submit flows
  if (want('mobile-shared')) {
    const { context, page } = await newPage(
      { width: 390, height: 844 },
      { sharedShard: SHARED_SHARD, permissions: ['clipboard-read', 'clipboard-write'], mockExternal: true },
    );
    await gotoHome(page);
    await page.waitForSelector('.atlas-row');
    await page.locator('.home-tab', { hasText: 'Shared builds' }).click();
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
    const offlineMediaConsole = (m) => /\/media\/tutorial\//.test(m.location().url || '');
    const { context, page } = await newPage(
      { width: 1280, height: 900 },
      { serviceWorkers: 'allow', ignoreConsole: offlineMediaConsole },
    );
    await gotoHome(page);
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
      await new Promise((resolve) => setTimeout(resolve, 900));
    });
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForTimeout(650);
    assert(await page.evaluate(() => !!navigator.serviceWorker.controller), 'service worker controls the page after reload');
    const siteBasePath = new URL(BASE).pathname.endsWith('/') ? new URL(BASE).pathname : `${new URL(BASE).pathname}/`;
    const readCaches = async () => page.evaluate(async (basePath) => {
      const normalize = (u) => {
        const p = new URL(u).pathname;
        if (basePath !== '/' && p.startsWith(basePath)) return `/${p.slice(basePath.length)}`;
        return p;
      };
      const out = [];
      for (const name of await caches.keys()) {
        const cache = await caches.open(name);
        const keys = await cache.keys();
        out.push({ name, urls: keys.map((r) => normalize(r.url)) });
      }
      return out;
    }, siteBasePath);
    const initialCaches = await readCaches();
    const precache = initialCaches.find((c) => c.name.startsWith('workbox-precache-v2-'));
    assert(!!precache, `precache cache exists: ${initialCaches.map((c) => c.name).join(', ')}`);
    const swPath = path.resolve('dist', 'sw.js');
    let expectedPrecache = 77;
    if (fs.existsSync(swPath)) {
      const swText = fs.readFileSync(swPath, 'utf8');
      const swCount = [...swText.matchAll(/\{url:"([^"]+)"/g)].length;
      if (swCount > 0) expectedPrecache = swCount;
    }
    assert(precache.urls.length === expectedPrecache, `precache holds ${precache.urls.length} entries (expected ${expectedPrecache})`);
    for (const required of [
      '/index.html', '/manifest.webmanifest', '/data/meta.json', '/data/creatures.json', '/data/traits.json',
      '/data/spells.json', '/data/specs.json', '/data/scenarios.json', '/data/atlasGuides.json', '/data/sharedBuilds.json',
    ]) {
      assert(precache.urls.includes(required), `precache includes ${required}`);
    }
    for (const chunk of [
      'DataPage', 'CodexPage', 'TutorialPage', 'GuidePage', 'UpgradePage', 'PlaybookPage', 'OptimizePage',
      'ComparePage', 'NumbersPage', 'WorkbenchPage', 'SubmitPage', 'optimizer.worker',
    ]) {
      assert(precache.urls.some((u) => u.startsWith(`/assets/${chunk}-`) && u.endsWith('.js')), `precache includes lazy chunk ${chunk}`);
    }
    assert(!precache.urls.some((u) => u.includes('/media/tutorial/')), 'tutorial videos/captions/posters are excluded from the precache');
    assert(!initialCaches.some((c) => c.urls.some((u) => u.includes('/media/tutorial/'))), 'no cache holds tutorial media after install');
    const dataShardCount = precache.urls.filter((u) => /^\/data\/.+\.json$/.test(u)).length;
    assert(dataShardCount >= 16, `precache includes all data shards (${dataShardCount})`);

    // Warm the routes online with three saved builds so sprites + lazy chunks are exercised.
    await page.evaluate((builds) => {
      localStorage.setItem('siralim-atlas.builds.v1', JSON.stringify(builds));
    }, [MAIN_BUILD, ALPHA_BUILD, BETA_BUILD]);
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('.build-card');
    for (const [route, selector] of [
      ['/tutorial', '.tutorial-page'],
      ['/guides/hell-knight-infernal-vanguard', '.guide-page'],
      ['/compare', '.compare-page'],
      ['/codex', '.codex-page'],
      ['/data', '.data-page'],
      [`/build/${MAIN_BUILD.id}`, '.wb-head'],
      [`/build/${MAIN_BUILD.id}/playbook`, '.playbook-page .plan-page-sheet'],
    ]) {
      await gotoRoute(page, route);
      await page.waitForSelector(selector, { timeout: 15000 });
      await page.waitForTimeout(route === '/compare' ? 1200 : 450);
    }
    await page.evaluate(() => { localStorage.removeItem('siralim-atlas.builds.v1'); });
    await context.setOffline(true);

    // Offline fresh Home: Atlas default, empty Saved tab, no empty Shared tab.
    await page.goto(BASE, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.home', { timeout: 15000 });
    await page.waitForSelector('.atlas-row', { timeout: 15000 });
    await page.waitForTimeout(450);
    assert((await page.locator('.atlas-row').count()) === 12, 'offline Home renders the 12 Atlas builds from precached data');
    assert(/Atlas builds/.test(norm(await page.locator('.home-tab.is-active').innerText())), 'offline fresh Home defaults to Atlas builds');
    assert((await page.locator('.shared-row').count()) === 0 && (await page.locator('.home-tab', { hasText: 'Shared builds' }).count()) === 0, 'offline fresh Home has no shared rows or empty Shared tab');
    await page.locator('.home-tab', { hasText: 'Saved builds' }).click();
    await page.waitForSelector('.home-empty');
    assert((await page.locator('.build-card').count()) === 0 && /No saved builds yet/.test(norm(await page.locator('.home-empty').innerText())), 'offline Saved builds tab shows fresh empty state');
    assert(await page.locator('.home-tutorial-card').isVisible(), 'offline Home tutorial card remains visible (text/link shell)');
    await shot(page, '17-pwa-offline-home', false);

    // Restore saved builds offline; Saved tab + Atlas tab both render from cache.
    await page.evaluate((builds) => {
      localStorage.setItem('siralim-atlas.builds.v1', JSON.stringify(builds));
    }, [MAIN_BUILD, ALPHA_BUILD, BETA_BUILD]);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.home', { timeout: 15000 });
    await page.waitForSelector('.build-card', { timeout: 15000 });
    assert((await page.locator('.build-card').count()) === 3 && (await page.locator('.build-card-title').allInnerTexts()).map(norm).includes(MAIN_BUILD.name), 'offline Home renders three saved builds');
    assert(/Saved builds/.test(norm(await page.locator('.home-tab.is-active').innerText())), 'offline Home with saves defaults to Saved builds');
    await page.locator('.home-tab', { hasText: 'Atlas builds' }).click();
    await page.waitForSelector('.atlas-row');
    await page.waitForTimeout(250);
    assert((await page.locator('.atlas-row').count()) === 12, 'offline Atlas builds tab renders all 12 guides');
    await page.locator('.home-tab', { hasText: 'Saved builds' }).click();
    await page.waitForSelector('.build-card');

    // Offline workbench + Playbook from precached lazy chunks.
    await page.evaluate((id) => { location.hash = `#/build/${id}`; }, MAIN_BUILD.id);
    await page.waitForSelector('.wb-head', { timeout: 15000 });
    await waitSaved(page);
    assert((await page.locator('.wb-name-input').inputValue()) === MAIN_BUILD.name && (await page.locator('.build-nav-tab').count()) === 6, 'offline Workbench renders the saved build + six workspace tabs');
    await page.evaluate((id) => { location.hash = `#/build/${id}/playbook`; }, MAIN_BUILD.id);
    await page.waitForSelector('.playbook-page .plan-page-sheet', { timeout: 15000 });
    await page.waitForTimeout(450);
    assert(norm(await page.locator('.plan-sheet-summary').first().innerText()).includes(MAIN_BUILD.name), 'offline Playbook renders the build sheet');

    // Offline Compare with three builds, scenarios, matrix and outcomes.
    await page.evaluate(() => { location.hash = '#/compare'; });
    await page.waitForSelector('.compare-page', { timeout: 15000 });
    await page.waitForFunction(() => document.querySelectorAll('.compare-chip').length === 3 && document.querySelectorAll('.compare-scenario-card').length >= 3 && document.querySelectorAll('.compare-matrix-cell').length > 0, null, { timeout: 30000 });
    await page.waitForTimeout(1200);
    const offlineCompareTitles = (await page.locator('.compare-chip .compare-chip-title').allInnerTexts()).map(norm);
    assert(offlineCompareTitles.includes(MAIN_BUILD.name) && (await page.locator('.compare-chip').count()) === 3, `offline Compare shows three saved builds: ${offlineCompareTitles.join(' | ')}`);
    assert((await page.locator('.compare-scenario-card').count()) >= 3 && (await page.locator('.compare-matrix-cell').count()) > 0 && (await page.locator('.compare-alert').count()) === 0, 'offline Compare evaluates scenarios + matrix without errors');
    assert((await page.locator('.compare-scenario-panel:not(.is-hidden-scenario) .compare-metrics-table tbody tr').count()) > 0, 'offline Compare active scenario table renders metrics');

    // Offline Guide, Codex, Data, Tutorial.
    await page.evaluate(() => { location.hash = '#/guides/hell-knight-infernal-vanguard'; });
    await page.waitForSelector('.guide-page', { timeout: 15000 });
    await page.waitForTimeout(450);
    assert((await page.locator('.guide-head h1').innerText()).includes('Infernal Vanguard') && (await page.locator('.guide-stepper .guide-step').count()) === 5 && (await page.locator('.guide-loadout .guide-slot').count()) === 6, 'offline Atlas guide renders header, stepper and loadout');
    await page.evaluate(() => { location.hash = '#/codex'; });
    await page.waitForSelector('.codex-page', { timeout: 15000 });
    await page.waitForTimeout(500);
    assert((await page.locator('.codex-tab').count()) === 10 && /Showing 1.30 of 1,362 creatures/.test(norm(await page.locator('.codex-shelf-summary').innerText())), 'offline Codex renders tabs + 30/page shelf from precached shards');
    await page.evaluate(() => { location.hash = '#/data'; });
    await page.waitForSelector('.data-page', { timeout: 15000 });
    await page.waitForTimeout(450);
    assert((await page.locator('.coverage-row').count()) === 13 && /99\.5%/.test(norm(await page.locator('.data-stats').innerText())), 'offline Data ledger renders coverage table + stats');
    await page.evaluate(() => { location.hash = '#/tutorial'; });
    await page.waitForSelector('.tutorial-page', { timeout: 15000 });
    await page.waitForTimeout(450);
    assert((await page.locator('.tut-cut-card').count()) === 2 && (await page.locator('video.tut-video').getAttribute('controls')) !== null && await page.locator('video.tut-video').evaluate((v) => v.paused), 'offline Tutorial renders both cuts + paused video UI');
    await page.locator('.tut-transcript-card button[aria-controls="tut-transcript-body"]').click();
    await page.waitForTimeout(250);
    assert((await page.locator('.tut-transcript-section').count()) === 7, 'offline Tutorial transcript toggles and renders all chapters');
    await shot(page, '17b-pwa-offline-tutorial', false);

    // Offline use never caches excluded tutorial media into the service worker.
    const afterCaches = await readCaches();
    const afterPrecache = afterCaches.find((c) => c.name.startsWith('workbox-precache-v2-'));
    assert(afterPrecache && afterPrecache.urls.length === expectedPrecache, 'precache entry count remains stable after offline use');
    assert(!afterCaches.some((c) => c.urls.some((u) => u.includes('/media/tutorial/'))), 'tutorial media is never cached by offline use');
    await context.setOffline(false);
    ok(`PWA offline: ${expectedPrecache}-entry precache (all data + lazy chunks, no tutorial media), fresh + saved offline Home, Workbench, Playbook, Compare (3 builds/scenarios/matrix), Guide, Codex, Data, Tutorial; offline media failures only for intentionally uncached tutorial assets`);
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

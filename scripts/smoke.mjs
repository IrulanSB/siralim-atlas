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

const BANNED_VISIBLE = /\b(?:official|verified|verify|patch[- ]?notes?|patch[- ]?2\.0|license|licence|licensed|CC BY|unlicensed|GPL)\b/i;
const BANNED_VISIBLE_LOOSE = /\b(?:official|verified|verify)\b|patch[- ]?(?:notes?|2\.0)|CC BY|\bunlicensed\b|\bGPL\b|\blicen[cs]e\b/i;

function assertNoBannedVisible(text, label) {
  const match = norm(text).match(BANNED_VISIBLE_LOOSE);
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

async function ensureDetails(page, selector, open = true) {
  const loc = page.locator(selector).first();
  await loc.waitFor();
  const isOpen = await loc.evaluate((el) => el.open === true);
  if (isOpen !== open) {
    await loc.locator('summary').first().click();
    await page.waitForTimeout(200);
  }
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
    const backdrop = page.locator('.pb-options-backdrop');
    if (await backdrop.isVisible().catch(() => false)) {
      await backdrop.click({ position: { x: 20, y: 120 } });
    } else {
      await page.locator('.pb-options-toggle').click();
    }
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

async function selectPlaybookSection(page, sectionLabel) {
  const optionValue = await page.locator('.pb-pager-select option').evaluateAll((opts, label) => {
    const match = opts.find((o) => (o.getAttribute('value') || '') !== '' && (o.textContent || '').includes(label));
    return match ? match.getAttribute('value') : null;
  }, sectionLabel);
  assert(optionValue != null, `Playbook pager has section option containing "${sectionLabel}"`);
  await page.locator('.pb-pager-select').selectOption(String(optionValue));
  await page.waitForTimeout(350);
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
  await card.locator('.home-open-link').click();
  await page.waitForSelector('.wb-head');
  await waitSaved(page);
}

async function assertNoOverflow(page, label) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert(overflow <= 1, `${label}: horizontal overflow ${overflow}px`);
}

async function assertNoHorizontalScroll(locator, label) {
  const metrics = await locator.evaluate((el) => ({
    sw: el.scrollWidth,
    cw: el.clientWidth,
  }));
  assert(metrics.sw <= metrics.cw + 2, `${label}: inner horizontal overflow ${metrics.sw - metrics.cw}px`);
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
  const vp = page.viewportSize();
  if (vp.width <= 680) {
    const dock = page.locator('.opt-dock');
    assert((await dock.count()) === 1 && await dock.isVisible(), `${label}: stacked Optimize dock is present`);
    assert((await page.locator('.opt-runbar-action').count()) === 0, `${label}: inline run-bar action is hidden in stacked mode`);
    const dockBtn = page.locator('.opt-dock .opt-dock-run');
    assert((await dockBtn.count()) === 1 && /Run optimizer/i.test(norm(await dockBtn.innerText())), `${label}: dock carries the Run optimizer button`);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(150);
    assert(await inViewport(page, dockBtn), `${label}: dock Run optimizer is in the viewport at top`);
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await page.waitForTimeout(350);
    assert(await inViewport(page, dockBtn), `${label}: dock keeps Run optimizer visible while scrolled to the bottom`);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(150);
    return;
  }
  const runBtn = page.locator('.opt-runbar .opt-run-btn');
  await runBtn.waitFor({ state: 'visible' });
  assert((await runBtn.count()) === 1, `${label}: one primary run-bar button`);
  assert((await page.locator('.opt-dock').count()) === 0, `${label}: no stacked dock on wider viewports`);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(150);
  assert(await inViewport(page, runBtn), `${label}: Run optimizer is in the viewport at the top`);
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await page.waitForTimeout(350);
  await runBtn.scrollIntoViewIfNeeded();
  await page.waitForTimeout(250);
  assert(await inViewport(page, runBtn), `${label}: Run optimizer stays reachable after scrolling`);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(150);
}

async function setAccordion(scope, title, open = true) {
  const head = scope.locator('.obs-acc-head', { hasText: title }).first();
  await head.waitFor();
  const expanded = (await head.getAttribute('aria-expanded')) === 'true';
  if (expanded !== open) {
    await head.click();
    await scope.page().waitForTimeout(280);
  }
  assert(((await head.getAttribute('aria-expanded')) === 'true') === open, `accordion "${title}" should be ${open ? 'open' : 'closed'}`);
}

async function iconImagesLoaded(scope, min = 1) {
  return scope.evaluate(async (root, minCount) => {
    const imgs = Array.from(root.querySelectorAll('img.gi-img'));
    for (const img of imgs) {
      img.loading = 'eager';
      if (!img.complete) {
        await new Promise((resolve) => {
          const done = () => resolve();
          img.addEventListener('load', done, { once: true });
          img.addEventListener('error', done, { once: true });
          window.setTimeout(done, 1200);
        });
      }
    }
    const loaded = imgs.filter((img) => img.complete && img.naturalWidth > 0).length;
    return { total: imgs.length, loaded, ok: loaded >= minCount };
  }, min);
}

async function verifyScenarioPickerBasics(page, label) {
  await page.waitForSelector('.scn-modal');
  const modalText = norm(await page.locator('.scn-modal').innerText());
  assert(/Pick the enemy encounter to simulate/i.test(modalText), `${label}: picker subtitle explains scope`);
  const tabs = (await page.locator('.scn-modal .scn-tabs .scn-tab').allInnerTexts()).map(norm);
  assert(tabs.some((t) => t === 'Quick presets'), `${label}: Quick presets tab present (${tabs.join(' | ')})`);
  assert(tabs.some((t) => /^Scenario library 708$/.test(t)), `${label}: Scenario library shows 708 scenarios (${tabs.join(' | ')})`);
  assert(tabs.some((t) => t === 'Custom encounter'), `${label}: Custom encounter tab present`);

  await page.locator('.scn-modal .scn-tabs .scn-tab', { hasText: 'Quick presets' }).click();
  await page.waitForSelector('.scn-modal .scn-presets .scn-preset-card');
  assert((await page.locator('.scn-modal .scn-presets .scn-preset-card').count()) === 3, `${label}: 3 quick presets`);
  const presetCards = page.locator('.scn-modal .scn-presets .scn-preset-card');
  const presetText = norm(await page.locator('.scn-modal .scn-presets').innerText());
  assert(/Training dummy/i.test(presetText) && /Default/.test(presetText) && /Legacy/.test(presetText), `${label}: quick presets include default and legacy labels`);
  if ((await page.locator('.scn-modal .scn-preset-card.is-selected').count()) === 0) {
    await presetCards.first().click();
    await page.waitForTimeout(250);
  }
  const selectedPreset = page.locator('.scn-modal .scn-preset-card.is-selected .scn-preset-name');
  assert((await selectedPreset.count()) === 1 && /Training dummy/i.test(await selectedPreset.innerText()), `${label}: Training dummy preset can be selected and is marked selected`);
  assert(/Training Dummy/i.test(norm(await page.locator('.scn-modal .scn-foot-preview').innerText())), `${label}: Training dummy preset updates the footer preview`);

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
  assert(/^300 scenarios/.test(gateStatus) && /30 gods/.test(gateStatus) && /D1/.test(gateStatus), `${label}: Gate filter shows 300 scenarios / 30 gods (${gateStatus})`);
  const gateCard = norm(await page.locator('.scn-modal .scn-list .scn-card').first().innerText());
  assert(/Proxy stats/i.test(gateCard) && /Avatar-backed/i.test(gateCard), `${label}: Gate card shows proxy + Avatar-backed labels (${gateCard.slice(0, 220)})`);
  const gateExtra = norm(await page.locator('.scn-modal .scn-gate-extra').innerText());
  assert(/65% indirect damage reduction/i.test(gateExtra) && /applied to all Gate enemies/i.test(gateExtra), `${label}: Gate extra rule shown as applied`);
  assert((await page.locator('.scn-modal .scn-list .scn-card').count()) >= 10, `${label}: Gate scenarios listed`);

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
  // ---------------------------------------------------------------- fresh Home (empty saved state over Atlas default)
  if (want('home-empty')) {
    const { context, page } = await newPage({ width: 1440, height: 1000 });
    await gotoHome(page);
    await shot(page, '01-home-desktop');
    ok('home loads', await page.title());
    const topnav = (await page.locator('.topnav-link').allInnerTexts()).map(norm);
    for (const label of ['Builds', 'Compare', 'Codex', 'Data', 'Submit', 'Tutorial']) {
      assert(topnav.includes(label), `top nav has ${label}: ${topnav.join(', ')}`);
    }
    // Obsidian shell tools in the 40px topbar.
    const topbarH = Math.round((await page.locator('.topbar').boundingBox()).height);
    assert(topbarH === 40, `topbar is 40px tall (${topbarH}px)`);
    const paletteBtn = page.locator('.topbar-tool.cmdk-trigger');
    assert((await paletteBtn.getAttribute('aria-label')) === 'Search and jump (Ctrl+K)', 'topbar exposes command palette button');
    assert((await paletteBtn.locator('.kbd').allInnerTexts()).map(norm).join(' ') === 'Ctrl K', 'palette button shows Ctrl K hint');
    assert((await page.locator('.topbar-settings').getAttribute('aria-label')) === 'Settings', 'topbar exposes Settings gear');

    // Fresh Home (0 saved builds, 12 Atlas guides, 0 shared builds) defaults to the Atlas builds tab.
    assert((await page.locator('.home-tab').count()) === 2, 'fresh Home shows Saved builds + Atlas builds tabs');
    assert(/Saved builds\s+0/.test(norm(await page.locator('.home-tab', { hasText: 'Saved builds' }).innerText())), 'Saved builds tab count is 0');
    assert(/Atlas builds\s+12/.test(norm(await page.locator('.home-tab', { hasText: 'Atlas builds' }).innerText())), 'Atlas builds tab count is 12');
    assert(/Atlas builds/.test(norm(await page.locator('.home-tab.is-active').innerText())), 'fresh Home defaults to Atlas builds when Saved is empty');
    assert((await page.locator('.home-tab', { hasText: 'Shared builds' }).count()) === 0, 'Shared builds tab hidden when the ledger is empty');
    assert((await page.locator('.atlas-row').count()) === 12, 'Atlas builds tab lists 12 curated guides');
    assert((await page.locator('.home-tutorial-card').count()) === 0, 'legacy Home tutorial card is removed');
    assert((await page.locator('input[aria-label="Search Atlas builds"]').count()) === 1, 'Atlas tab renders search field');

    await page.locator('.home-tab', { hasText: 'Saved builds' }).click();
    await page.waitForSelector('.home-empty');
    await page.waitForTimeout(250);
    const emptyText = norm(await page.locator('.home-empty').innerText());
    assert(emptyText.includes('No saved builds yet'), 'fresh empty state title');
    assert(emptyText.includes('Saved builds stay on this device'), 'empty state explains local storage');
    assert(/Start blank, import a build, or copy a stage from Atlas builds/i.test(emptyText), 'empty state explains the three next steps');
    assert((await page.locator('.home-empty .obs-diorama').count()) === 1 && (await page.locator('.home-empty .obs-diorama-title').innerText()) === 'No saved builds yet', 'empty state uses the EmptyDiorama');
    assert((await page.locator('.home-empty .obs-diorama-slot').count()) === 6, 'empty diorama shows six rune slots');
    assert((await page.locator('.home-empty-actions button', { hasText: /New build/ }).count()) === 1, 'empty state New build CTA');
    assert((await page.locator('.home-empty-actions button', { hasText: /Import build/ }).count()) === 1, 'empty state Import build CTA');
    assert((await page.locator('.home-empty-actions button', { hasText: /Atlas builds/ }).count()) === 1, 'empty state Atlas builds CTA');
    assert((await page.locator('.home-empty-actions a, .home-tutorial-cta, .home-tutorial-link, .home-steps').count()) === 0, 'removed tutorial CTA + step copy are gone');
    assert((await page.locator('.home-head-actions .home-import-btn').count()) === 1 && (await page.locator('.home-head-actions a.home-head-submit[href="#/submit"]').count()) === 1 && (await page.locator('.home-head-actions button.home-new-btn').count()) === 1, 'header exposes Import, Submit and New build');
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
    ok('fresh Home: 40px topbar + palette/settings tools, Atlas default (12 guides), empty Saved EmptyDiorama (New/Import/Atlas CTAs, no tutorial card), neutral copy, footer links + disclaimer');
    await context.close();
  }

  // ---------------------------------------------------------------- Data ledger (Overview + Data explorer)
  if (want('data')) {
    const { context, page } = await newPage({ width: 1440, height: 1000 });
    await gotoRoute(page, '/data');
    await page.waitForSelector('.data-page');
    await page.waitForTimeout(450);
    await shot(page, '02-data-desktop');
    assert((await page.locator('.data-about').count()) === 1 && (await page.locator('.data-about').evaluate((el) => el.open)) === false, 'About ledger details collapsed by default');
    assert((await page.locator('.data-head > p').count()) === 0, 'Data header uses compact About details instead of a hero paragraph');
    await page.locator('.data-about > summary').click();
    await page.waitForTimeout(150);
    assert(/Every record is tied to a Game, Wiki, or Game \+ Wiki source/i.test(norm(await page.locator('.data-about').innerText())), 'About details explains the ledger');
    const dataTabs = (await page.locator('.data-toolbar .obs-tab').allInnerTexts()).map(norm);
    assert(dataTabs.length === 2 && dataTabs[0] === 'Overview' && /^Data explorer\s+7,317$/.test(dataTabs[1]), `Data has Overview + Data explorer tabs (${dataTabs.join(' | ')})`);
    assert(/Snapshot 2026-12-19/.test(norm(await page.locator('.data-toolbar-meta').innerText())), 'Data toolbar shows snapshot metadata');
    assert((await page.locator('.coverage-table').count()) === 1, 'coverage table present');
    const headers = (await page.locator('.coverage-head [role="columnheader"]').allInnerTexts()).map((t) => t.trim().toLowerCase());
    assert(headers.join('|') === 'record type|total|game only|wiki only|game + wiki|unknown|sourced %', `coverage columns match partition: ${headers.join(' | ')}`);
    assert((await page.locator('.coverage-row').count()) === 13, 'coverage table has header + 11 record rows + overall');
    const coverageRowHeight = Math.round((await page.locator('.coverage-row').nth(1).boundingBox()).height);
    assert(coverageRowHeight <= 48, `coverage rows are compact (${coverageRowHeight}px)`);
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
    assert((await page.locator('.data-stats .obs-tile').count()) >= 6, 'trust dashboard renders stat tiles');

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
    assertNoBannedVisible(await page.locator('.data-overview').innerText(), 'Data page');
    ok('Data Overview: compact About, 2 sources, partition columns/7,317/34 unknown/1,362 stats, 9 gaps, empty shared ledger, Atlas guides snapshot note, icon tiles, clean wording');

    // Data explorer tab: categories, search highlight, source filter, show more, detail drawer.
    await page.locator('#data-view-tab-explorer').click();
    await page.waitForSelector('.data-explorer');
    await page.waitForTimeout(450);
    const catLabels = (await page.locator('.data-cat-btn').allInnerTexts()).map(norm);
    for (const expected of ['All indexed 7,317', 'Creatures 1,362', 'Traits 1,780', 'Materials 1,738', 'Spells 747', 'Scenarios 708', 'Reference 354']) {
      assert(catLabels.includes(expected), `explorer category "${expected}" present: ${catLabels.join(' | ')}`);
    }
    const explorerNote = norm(await page.locator('.data-explorer-note').innerText());
    assert(explorerNote.includes('7,317 indexed records = 6,609 catalog records + 708 scenarios'), `explorer note explains 7,317 = 6,609 catalog + 708 scenarios: ${explorerNote}`);
    assert(/Reference tables sit outside the indexed ledger/i.test(explorerNote), 'explorer note separates Reference from the ledger');
    const sourceChips = (await page.locator('.data-source-chips .data-src-chip').allInnerTexts()).map(norm);
    for (const expected of ['All sources 7,317', 'Game 235', 'Wiki 5,868', 'Game + Wiki 1,180', 'Unknown 34']) {
      assert(sourceChips.includes(expected), `explorer source chip "${expected}" present: ${sourceChips.join(' | ')}`);
    }
    assert((await page.locator('.data-explorer-table tbody tr').count()) === 50, 'explorer paginates 50 rows per page');
    const summaryAll = norm(await page.locator('.data-explorer-summary').innerText());
    assert(/Showing 1–50 of 7,317 all indexed records/i.test(summaryAll), `explorer summary reports range + total: ${summaryAll}`);
    assert((await page.locator('.data-explorer-more button').innerText()).includes('Show 50 more'), 'explorer offers Show 50 more');
    await page.locator('.data-explorer-more button').click();
    await page.waitForTimeout(300);
    assert((await page.locator('.data-explorer-table tbody tr').count()) === 100, 'Show more loads the next 50 explorer rows');

    await page.locator('#data-explorer-search').fill('burning');
    await page.waitForTimeout(500);
    assert((await page.locator('.data-explorer-row').count()) > 0, 'explorer search finds burning records');
    assert((await page.locator('.data-explorer-results .obs-hl').count()) >= 1, 'explorer search highlights matched text with obs-hl marks');
    const searchSummary = norm(await page.locator('.data-explorer-summary').innerText());
    assert(/Showing \d+–\d+ of [\d,]+ .* for “burning”/i.test(searchSummary), `explorer summary names the query: ${searchSummary}`);
    const explorerIcons = await iconImagesLoaded(page.locator('.data-explorer-results'), 1);
    assert(explorerIcons.ok, `explorer result rows render extracted icons: ${JSON.stringify(explorerIcons)}`);
    await page.locator('.data-explorer-clear').click();
    await page.waitForTimeout(300);

    await page.locator('.data-src-chip', { hasText: /^Unknown/ }).click();
    await page.waitForTimeout(400);
    const unknownRows = await page.locator('.data-explorer-row').count();
    assert(unknownRows === 34, `source filter Unknown lists 34 records (${unknownRows})`);
    const unknownSources = (await page.locator('.data-ex-source-cell').allInnerTexts()).map(norm);
    assert(unknownSources.every((t) => t.toLowerCase() === 'unknown'), 'Unknown filter only lists Unknown-source rows');
    assert(/· Unknown$/.test(norm(await page.locator('.data-explorer-summary').innerText())), 'summary reports Unknown filter');
    await page.locator('.data-src-chip', { hasText: /^All sources/ }).click();
    await page.waitForTimeout(300);

    // Detail drawer.
    await page.locator('.data-cat-btn', { hasText: /^Creatures/ }).click();
    await page.waitForTimeout(350);
    const firstRowBtn = page.locator('.data-ex-name-btn').first();
    const firstName = norm(await firstRowBtn.locator('.data-ex-name').innerText());
    await firstRowBtn.click();
    await page.waitForSelector('.data-drawer');
    await page.waitForTimeout(250);
    assert((await page.locator('.data-drawer').getAttribute('role')) === 'dialog', 'explorer detail opens as a dialog drawer');
    assert(norm(await page.locator('#data-drawer-title').innerText()) === firstName, `drawer title matches clicked record (${firstName})`);
    const drawerText = norm(await page.locator('.data-drawer').innerText());
    assert(/Record fields|Sources & acquisition/i.test(drawerText), 'drawer shows fields and sources sections');
    assert((await page.locator('.data-drawer .data-drawer-raw').count()) === 1 && (await page.locator('.data-drawer .data-drawer-raw').evaluate((el) => el.open)) === false, 'raw JSON stays collapsed in drawer');
    assert((await page.locator('.data-drawer .obs-hl, .data-drawer .obs-trait-text').count()) >= 1 || drawerText.length > 80, 'drawer renders record text');
    await page.locator('.data-drawer .data-drawer-raw summary').click();
    await page.waitForTimeout(150);
    const rawText = await page.locator('.data-drawer .data-json-pre').innerText();
    assert(rawText.trim().startsWith('{') && rawText.includes(firstName.split(' ')[0]), 'raw record JSON renders in drawer');
    await page.locator('.data-drawer-close').click();
    await page.waitForSelector('.data-drawer', { state: 'detached' });
    await page.waitForTimeout(200);

    // Scenarios + Reference categories.
    await page.locator('.data-cat-btn', { hasText: /^Scenarios/ }).click();
    await page.waitForTimeout(400);
    const scenSummary = norm(await page.locator('.data-explorer-summary').innerText());
    assert(/Showing 1–50 of 708 scenarios/i.test(scenSummary), `scenario category lists 708 scenarios: ${scenSummary}`);
    await page.locator('.data-cat-btn', { hasText: /^Reference/ }).click();
    await page.waitForTimeout(400);
    const refNote = norm(await page.locator('.data-explorer-note').innerText());
    assert(refNote.includes('354 reference rows') && refNote.includes('not part of the 7,317 indexed coverage count'), `Reference category is separate from the 7,317 ledger: ${refNote}`);
    assert(/Showing 1–50 of 354 reference tables/i.test(norm(await page.locator('.data-explorer-summary').innerText())), 'Reference explorer paginates 354 rows');
    assertNoBannedVisible(await page.locator('.data-explorer').innerText(), 'Data explorer');
    await shot(page, '02b-data-explorer-desktop');
    ok('Data explorer: 13 categories (All 7,317 = 6,609 + 708, Reference 354 separate), 50-row paging + Show more, search highlight, source filter Unknown 34, detail drawer + raw JSON, icons');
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
    assert(tabLabels.some((t) => /^Traits 1,780$/.test(t)), 'traits tab count 1,780');
    assert(tabLabels.some((t) => /^Spells 747$/.test(t)), 'spells tab count 747');
    assert(tabLabels.some((t) => /^Artifacts 64$/.test(t)), 'artifacts tab count 64');
    assert(tabLabels.some((t) => /^Reference 324$/.test(t)), 'reference tab count 324');
    assertNoBannedVisible(await page.locator('.codex-page').innerText(), 'Codex creatures');

    const sortSelect = page.locator('select[aria-label="Sort creatures"]');
    assert((await sortSelect.inputValue()) === 'family', 'creatures default sort is Family A–Z');
    const sortLabels = (await sortSelect.locator('option').allInnerTexts()).map(norm);
    for (const expected of ['Family A–Z', 'Name A–Z', 'Total stats ↓', 'Health ↓', 'Attack ↓', 'Intelligence ↓', 'Defense ↓', 'Speed ↓', 'Realm depth ↑']) {
      assert(sortLabels.includes(expected), `sort option ${expected} present: ${sortLabels.join(' | ')}`);
    }
    assert((await page.locator('.codex-grouphead').count()) >= 3, 'creature family group headers rendered');
    assert(/ABOMINATION FAMILY/i.test(norm(await page.locator('.codex-grouphead').first().innerText())), 'first family group is Abomination');
    assert(/Showing 1–30 of 1,362 creatures · Page 1 of 46/.test(norm(await page.locator('.codex-shelf-summary').innerText())), 'creature pagination summary (30/page)');

    // Compact rows show extracted icons (class/stat) that load from sprites/icons.
    const firstCreatureRow = page.locator('.codex-creature-row').first();
    assert((await firstCreatureRow.locator('.codex-mini-stats .gi-stat').count()) === 5, 'creature row lists 5 stat icons');
    assert((await firstCreatureRow.locator('.codex-classbadge .gi-class').count()) === 1, 'creature row shows class icon badge');
    const rowIcons = await iconImagesLoaded(firstCreatureRow, 6);
    assert(rowIcons.ok, `Codex creature row icons load from sprites/icons: ${JSON.stringify(rowIcons)}`);
    assert(/^\.?\/?sprites\/icons\//.test(await firstCreatureRow.locator('.gi-class img.gi-img').getAttribute('src') || ''), 'GameIcon img points at sprites/icons');

    // Trait hover preview: full trait text + source/material chips, Escape closes.
    const fleshTrait = readShard('traits').find((t) => t.name === 'Flesh Rot');
    const traitTrigger = firstCreatureRow.locator('.codex-trait-trigger');
    assert((await traitTrigger.getAttribute('aria-label')) === 'Trait preview for Flesh Rot on Abomination Brute', 'first row trait trigger labels Flesh Rot on Abomination Brute');
    await traitTrigger.hover();
    const previewCard = page.locator('.codex-trait-preview');
    await previewCard.waitFor({ timeout: 4000 });
    await page.waitForTimeout(200);
    const previewText = norm(await previewCard.locator('.codex-preview-text').innerText());
    assert(previewText === norm(fleshTrait.text), `hover preview renders the full (unclamped) trait text: ${previewText.slice(0, 160)}`);
    const previewAll = norm(await previewCard.innerText());
    assert(previewAll.includes('Abomination Brute') && /Abomination family/.test(previewAll), 'hover preview names the owning creature + family');
    assert(previewCard.locator('.codex-preview-material').innerText().then((t) => t.includes('Brute Stitches')), 'hover preview shows trait material chip');
    assert((await previewCard.locator('.codex-source-chip, .codex-preview-meta').count()) >= 1, 'hover preview shows source chips');
    assert((await page.locator('.codex-trait-preview').getAttribute('role')) === 'dialog', 'trait preview is a dialog');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(250);
    assert((await page.locator('.codex-trait-preview').count()) === 0, 'Escape closes the trait preview');
    // Keyboard focus also opens the preview.
    await firstCreatureRow.locator('.codex-creature-open').focus();
    await page.keyboard.press('Tab');
    await page.waitForSelector('.codex-trait-preview', { timeout: 3000 });
    assert(norm(await page.locator('.codex-trait-preview .codex-preview-text').innerText()) === norm(fleshTrait.text), 'keyboard focus on trait trigger opens the preview immediately');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);

    // Creature detail: stats bars, class average, pager, favorite, copy link, URL/Back close.
    await firstCreatureRow.locator('.codex-creature-open').click();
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
    await page.waitForTimeout(500);
    const traitRow = page.locator('[aria-label="Open trait entry for Flesh Rot"]');
    await traitRow.waitFor({ timeout: 5000 });
    assert((await page.locator('.codex-hl').count()) >= 1, 'search hits are highlighted');
    assert(/^[1-9]\d* (?:results?|matches?)$/i.test(norm(await page.locator('.codex-search-count').innerText())), `trait text search returns results including Flesh Rot: ${norm(await page.locator('.codex-search-count').innerText())}`);
    const qParam = new URLSearchParams(page.url().split('#')[1]?.split('?')[1] || '').get('q');
    assert(qParam === 'whichever of these debuffs', `query persisted in URL: ${qParam}`);
    await page.locator('#codex-tab-creatures').click();
    await page.waitForTimeout(350);
    assert((await page.locator('#codex-search').inputValue()) === 'whichever of these debuffs', 'query persists across tabs');
    assert(/result|match/i.test(norm(await page.locator('.codex-search-count').innerText())), 'creature results update for persisted query');
    const traitTabLabel = await page.locator('#codex-tab-traits').getAttribute('aria-label');
    assert(/matches/.test(traitTabLabel || ''), `per-tab count switches to matches: ${traitTabLabel}`);
    await page.locator('#codex-tab-traits').click();
    await page.waitForTimeout(300);
    await traitRow.click();
    await dialog.waitFor();
    await page.waitForTimeout(300);
    dialogText = norm(await dialog.innerText());
    assert(norm(await dialog.locator('.modal-title').innerText()) === 'Flesh Rot', 'trait detail opens');
    assert(/Available as/i.test(dialogText) && /Trait material/i.test(dialogText) && dialogText.includes('Brute Stitches'), 'trait detail shows slots and material');
    assert(/Where to get it/i.test(dialogText) && /Also available via/i.test(dialogText), 'trait detail shows grouped sources');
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

    // Sort by name -> A-Z rail; compact density persists after reload.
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
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('.codex-page');
    await page.waitForTimeout(400);
    assert((await page.locator('.codex-page.is-compact').count()) === 1 && (await page.locator('.codex-density-btn').count()) === 0, 'compact Codex density stays fixed after reload');

    // Spells tab: sort + More filters facets (Role, Targeting, Coverage, Source, Charges, Other) in URL.
    await page.locator('#codex-tab-spells').click();
    await page.waitForTimeout(400);
    assert(/Showing 1–30 of 747 spells . Page 1 of 25/.test(norm(await page.locator('.codex-shelf-summary').innerText())), 'spells tab paginates all 747 spells 30/page');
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
    assert(/Showing 1–30 of 339 spells . 747 in archive/.test(norm(await page.locator('.codex-shelf-summary').innerText())), `Damage role facet narrows spells to 339: ${norm(await page.locator('.codex-shelf-summary').innerText())}`);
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
    assert(/Showing 1–30 of 747 spells/.test(norm(await page.locator('.codex-shelf-summary').innerText())) && !/spRole=|spSort=/.test(page.url()), 'Reset filters restores all spells and clears URL facets');

    // Artifact properties tab: 64 entries split Stat 15 / Trick 47 / Slot 2.
    await page.locator('#codex-tab-materials').click();
    await page.waitForTimeout(300);
    const artShelf = norm(await page.locator('.codex-shelf').innerText());
    assert(artShelf.includes('Stat 15 · Trick 47 · Slot 2'), `artifact property counts shown: ${artShelf.slice(0, 240)}`);
    assert(artShelf.includes('Showing 1–30 of 64 properties'), 'artifacts paginated 30/page');
    for (const [label, summaryRegex] of [
      ['Stat', /Showing 1–15 of 15 properties/],
      ['Trick', /of 47 properties/],
      ['Slot', /Showing 1–2 of 2 properties/],
    ]) {
      await page.locator('.codex-shelf-filters .codex-chip', { hasText: new RegExp(`^${label} *\\d+$`) }).first().click();
      await page.waitForTimeout(250);
      if (label !== 'Trick') assert(summaryRegex.test(norm(await page.locator('.codex-shelf-summary').innerText())), `${label} filter shows expected properties`);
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

    // Reference tab: 324 rows across 9 tables, sticky jump nav, status icons loaded.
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
    const refStatus = page.locator('#codex-ref-statuses');
    await refStatus.scrollIntoViewIfNeeded();
    await page.waitForTimeout(600);
    assert((await refStatus.locator('.codex-status-item').count()) === 38, '38 reference status rows render');
    assert((await refStatus.locator('.codex-status-item .codex-status-glyph .gi-status img.gi-img').count()) === 38, 'reference status rows use extracted GameIcon images');
    const refIcons = await refStatus.evaluate(async (root) => {
      const imgs = Array.from(root.querySelectorAll('.codex-status-item .codex-status-glyph img.gi-img'));
      for (const img of imgs) img.loading = 'eager';
      await new Promise((r) => setTimeout(r, 900));
      const visible = imgs.filter((img) => { const b = img.getBoundingClientRect(); return b.width > 0 && b.height > 0; });
      return {
        total: imgs.length,
        loaded: imgs.filter((i) => i.complete && i.naturalWidth > 0).length,
        visible: visible.length,
        visibleLoaded: visible.filter((i) => i.complete && i.naturalWidth > 0).length,
        src: imgs[0]?.getAttribute('src') || '',
      };
    });
    assert(/sprites\/icons\/status(?:es)?\//.test(refIcons.src), `reference status src points at extracted icons: ${refIcons.src}`);
    assert(refIcons.visibleLoaded >= 1 && refIcons.visibleLoaded === refIcons.visible, `visible reference status icons load (naturalWidth>0): ${JSON.stringify(refIcons)}`);
    await refNav.locator('button', { hasText: 'Realm properties' }).click();
    await page.waitForFunction(() => document.querySelector('.codex-ref-nav .chip.is-active')?.textContent?.includes('Realm properties'), null, { timeout: 5000 });
    assert((await refNav.locator('button', { hasText: 'Realm properties' }).getAttribute('aria-current')) === 'location', 'reference nav tracks the active section');
    assertNoBannedVisible(await page.locator('.codex-page').innerText(), 'Codex reference');
    await shot(page, '03e-codex-reference', false);
    ok('Codex: 10 tabs, compact 63/44 layout (no density toggle), icons + loaded sprites/icons images, trait hover/focus preview (full text/material/source, Esc), family sort/grouping, 30/page, pager/favorite/recents/copy link/deep links, text search, spell facets/sort in URL, Artifacts 64, Reference 324 rows sticky nav + loaded status icons');
    await context.close();
  }

  // ---------------------------------------------------------------- saved builds Home (Cards default/Rows, search/filters/sort, rename/more/share/duplicate/delete)
  if (want('home-saved')) {
    const { context, page } = await newPage({ width: 1440, height: 1000 }, { seedBuilds: [MAIN_BUILD, ALPHA_BUILD, BETA_BUILD] });
    await gotoRoute(page, '/?tab=saved');
    await page.waitForSelector('.home');
    await page.waitForTimeout(300);
    assert((await page.locator('.build-card').count()) === 3, 'three saved builds listed');
    assert(/Saved builds\s*3/.test(norm(await page.locator('.home-tab', { hasText: 'Saved builds' }).innerText())), 'Saved builds tab shows 3');
    assert((await page.locator('.home-tab', { hasText: 'Shared builds' }).count()) === 0, 'Shared builds tab hidden when empty');
    assert((await page.locator('.home-tab', { hasText: 'Atlas builds' }).count()) === 1, 'Atlas builds tab still available with saved builds');

    // Saved cards are the default: two-column grid with party tiles and card actions.
    assert((await page.locator('.build-list.view-cards.h-cards').count()) === 1, 'saved builds default to Cards view');
    assert((await page.locator('.h-saved-card').count()) === 3, 'saved cards use the h-saved-card layout');
    const gridCols = await page.locator('.h-cards').evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(' ').filter((x) => x !== '0px').length);
    assert(gridCols === 2, `Saved cards render a 2-column grid at desktop (${gridCols} columns)`);
    const heroCard = page.locator('.build-card').first();
    const heroCardText = norm(await heroCard.innerText());
    assert(heroCardText.includes(MAIN_BUILD.name) && heroCardText.includes('Legal') && heroCardText.includes('6/6 slots') && heroCardText.includes('Evoker'), `saved card shows title/legality/slots/spec: ${heroCardText.slice(0, 200)}`);
    assert((await heroCard.locator('.h-tile .sprite').count()) === 6, 'saved card shows six party tiles');
    assert((await heroCard.locator('.home-open-link').count()) === 1 && (await heroCard.locator('.home-playbook-link').count()) === 1 && (await heroCard.locator('.home-numbers-link').count()) === 1, 'saved card has Open, Playbook and Numbers actions');
    assert((await heroCard.locator('a.home-submit-link').count()) === 0, 'Submit link lives inside the closed More menu, not on the card');
    const viewBtns = (await page.locator('.home-view-btn').allInnerTexts()).map(norm);
    assert(viewBtns.join('|') === 'Cards|Rows', `saved view toggle offers Cards | Rows: ${viewBtns.join(' | ')}`);

    await page.locator('.home-view-btn', { hasText: 'Rows' }).click();
    await page.waitForTimeout(300);
    assert((await page.locator('.build-list.view-rows.h-rows').count()) === 1 && (await page.locator('.h-saved-row').count()) === 3, 'Rows view switches to roomy saved rows');
    const rowsHeight = Math.round((await page.locator('.h-saved-row').first().boundingBox()).height);
    assert(rowsHeight >= 68 && rowsHeight <= 150, `Rows view rows stay roomy (~90px): ${rowsHeight}px`);
    assert((await page.locator('.h-saved-row').first().locator('.h-tile .sprite').count()) === 6, 'Rows view keeps party tiles');
    assert((await page.evaluate(() => localStorage.getItem('siralim.atlas.home.view'))) === 'rows', 'Rows view mode persisted locally');
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('.build-card');
    await page.waitForTimeout(300);
    assert((await page.locator('.build-list.view-rows.h-rows').count()) === 1, 'Rows view restored after reload');
    await page.locator('.home-view-btn', { hasText: 'Cards' }).click();
    await page.waitForTimeout(300);
    assert((await page.locator('.build-list.view-cards.h-cards').count()) === 1, 'Cards view switches back');
    const cardsHeight = Math.round((await page.locator('.h-saved-card').first().boundingBox()).height);
    assert(cardsHeight > rowsHeight, `Cards view is taller than Rows view (${cardsHeight}px vs ${rowsHeight}px)`);
    assert((await page.evaluate(() => localStorage.getItem('siralim.atlas.home.view'))) === 'cards', 'Cards view persisted locally');
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('.build-card');
    await page.waitForTimeout(300);
    assert((await page.locator('.build-list.view-cards.h-cards').count()) === 1, 'Cards view restored after reload');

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
    await page.locator('[aria-label="More actions for Smoke Evoker Squad"]').click();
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
    assert((await page.locator('.build-card').count()) === 0, 'deleting the last build removes all cards');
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
    ok('saved Home: Cards (2-col) default + Rows toggle persistence, search/popover filters/sort, rename, More menu Submit/Upgrade links, Share modal, duplicate + Delete Cancel/confirm, reload persistence, deleting last build -> persistent EmptyDiorama empty state');
    await context.close();
  }

  // ---------------------------------------------------------------- Shared builds Home + detail (shared fixture)
  if (want('shared-home')) {
    const { context, page } = await newPage({ width: 1440, height: 1000 }, { sharedShard: SHARED_SHARD });
    await gotoHome(page);
    await page.waitForSelector('.home-tab', { hasText: 'Shared builds' });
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
    assert(/Guilds/i.test(blazeText) && /Tested RD 430/.test(blazeText), `shared row shows stage and RD: ${blazeText.slice(0, 240)}`);
    assert(blazeText.includes('Smoke Author') && !blazeText.includes('Reviewed & approved by IrulanSB'), 'shared row shows submitter but keeps reviewer out of the compact byline');
    assert((await blazeRow.locator('.approved-badge').getAttribute('title')) === 'Reviewed and approved by IrulanSB', 'reviewer stays available in the badge title');
    assert(/Submitted by Smoke Author/.test(await blazeRow.locator('.lib-byline').getAttribute('title') || '') && /Reviewed and approved by IrulanSB/.test(await blazeRow.locator('.lib-byline').getAttribute('title') || ''), 'row byline title carries submitter + reviewer details');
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

  // ---------------------------------------------------------------- Compare pure shared-library auto-fill + arena board (shared fixture)
  if (want('shared-compare')) {
    const { context, page } = await newPage(
      { width: 1440, height: 1000 },
      { sharedShard: SHARED_SHARD, permissions: ['clipboard-read', 'clipboard-write'] },
    );
    await gotoRoute(page, '/compare');
    await page.waitForSelector('.compare-page');
    await page.waitForFunction(() => document.querySelectorAll('.compare-chip').length === 3 && document.querySelectorAll('.compare-arena-col').length >= 3, null, { timeout: 20000 });
    await page.waitForTimeout(1400);
    const sharedTitles = (await page.locator('.compare-chip .compare-chip-title').allInnerTexts()).map(norm);
    assert(sharedTitles.length === 3 && sharedTitles[0] === 'Smoke Blaze Evoker', `global Compare auto-fills clean shared anchor + suggestions (${sharedTitles.join(' | ')})`);
    assert(sharedTitles.includes('Smoke Ember Evoker') && sharedTitles.includes('Smoke Frost Evoker'), 'shared suggestions are relevant Evoker builds');
    assert((await page.locator('.compare-chip .compare-badge.is-approved').count()) === 3, 'all auto-filled shared chips carry Approved build badge');
    assert((await page.locator('.compare-chip .compare-badge.is-shared').count()) === 3, 'all auto-filled shared chips carry Shared build badge');
    assert((await page.locator('.compare-chip .compare-badge.is-mine').count()) === 0, 'no Saved build chips in pure shared auto-fill');
    assert((await page.locator('.compare-chip.is-anchor .compare-badge.is-anchor').innerText()).includes('Starting build'), 'fixed starting-build badge on shared anchor');
    assert((await page.locator('.compare-chip.is-anchor .compare-swap-btn').count()) === 1 && (await page.locator('.compare-chip.is-anchor .compare-remove-btn').count()) === 1, 'shared starting build offers swap + remove controls');
    assert((await page.locator('.compare-chip .compare-chip-review').count()) === 3 && (await page.locator('.compare-chip .compare-chip-review').first().innerText()).includes('Reviewed & approved by IrulanSB'), 'shared chips show reviewer');
    assert(/Submitted by Smoke Author/.test(norm(await page.locator('.compare-chip.is-anchor .compare-chip-meta').innerText())), 'shared chip meta shows submitter');
    const anchorLinks = page.locator('.compare-chip.is-anchor .compare-chip-links a');
    assert((await anchorLinks.count()) >= 2, 'shared chip shows source + planner provenance links');
    assert((await anchorLinks.evaluateAll((els) => els.map((a) => a.getAttribute('href')))).some((h) => h?.includes('example.com/smoke-blaze')), 'shared chip includes source URL');
    assert((await anchorLinks.evaluateAll((els) => els.map((a) => a.getAttribute('href')))).some((h) => h?.includes('siralim-planner')), 'shared chip includes planner URL');
    const sharedCompareUrl = page.url();
    assert(/\/compare\?b=/.test(sharedCompareUrl) && sharedCompareUrl.includes('lib:shared:smoke-evoker-blaze') && (sharedCompareUrl.match(/lib:shared:/g) || []).length === 3, `Compare URL persists 3 shared picks: ${sharedCompareUrl}`);

    // Scenario strip: auto-picked benchmark tabs with glider + arena board.
    const tabs = page.locator('.compare-scenario-tab');
    const scenarioCount = await tabs.count();
    assert(scenarioCount >= 3 && scenarioCount <= 4, `Compare auto-picks 3–4 benchmark scenarios (${scenarioCount})`);
    assert((await page.locator('.compare-scenario-glider').count()) === 1, 'scenario tab strip has gliding indicator');
    assert(norm(await page.locator('.compare-set-mode').innerText()) === 'Auto-picked', 'scenario set badge reports Auto-picked');
    assert(new RegExp(`${scenarioCount}/${scenarioCount} selected`).test(norm(await page.locator('.compare-scenarios-count').innerText())), 'scenario strip count matches auto picks');
    const tabLabels = (await tabs.locator('.compare-scenario-tab-name').allInnerTexts()).map(norm);
    assert(tabLabels.some((t) => /Training Dummy/i.test(t)) && tabLabels.some((t) => /Enemy attack benchmark/i.test(t)), `auto set includes Dummy + Enemy attack (${tabLabels.join(' | ')})`);
    assert(tabLabels.some((t) => /Gate of the Gods|Luckmantria|representative pack|Amalgam/i.test(t)), `auto set includes scenario-library benchmark(s): ${tabLabels.join(' | ')}`);
    const arenaHeadingText = async () => norm(await page.locator('.compare-arena-head h2').innerText());
    assert((await arenaHeadingText()) === tabLabels[0], `active arena board heading matches first tab (${await arenaHeadingText()})`);
    const firstProfile = await page.locator('.compare-arena-section').getAttribute('data-scenario-profile');
    assert(firstProfile === 'dummy', `first auto scenario profile is dummy (${firstProfile})`);
    await tabs.nth(1).click();
    await page.waitForTimeout(450);
    assert((await tabs.nth(1).getAttribute('aria-selected')) === 'true', 'clicking second scenario tab selects it');
    assert((await arenaHeadingText()) === tabLabels[1], `arena board follows tab selection: ${await arenaHeadingText()}`);
    assert((await page.locator('.compare-arena-section').getAttribute('data-scenario-profile')) === 'enemy-attack', 'second tab shows enemy-attack benchmark board');
    await tabs.nth(0).click();
    await page.waitForTimeout(400);

    // Arena board columns + toggles.
    const arenaCols = page.locator('.compare-arena-col');
    assert((await arenaCols.count()) === 3, 'arena board renders one column per contender');
    assert((await arenaCols.first().locator('.compare-arena-col-head .gi-spec').count()) === 1, 'arena column header shows spec GameIcon');
    const firstStatus = await arenaCols.first().getAttribute('data-status');
    assert(['best', 'best-tied', 'pareto', 'dominated'].includes(firstStatus || ''), `arena column carries outcome status (${firstStatus})`);
    assert((await page.locator('.compare-arena-col.is-best, .compare-arena-col.is-tied-best').count()) >= 1, 'arena board marks best/tied column');
    assert((await page.locator('.compare-verdict-panel .compare-winner-headline').innerText()).length > 4, 'verdict hero headline rendered');
    assert((await page.locator('.compare-why-card').count()) >= 4, 'Why insight cards rendered');
    const rawToggle = page.locator('.compare-raw-toggle');
    await rawToggle.click();
    await page.waitForTimeout(200);
    assert((await rawToggle.getAttribute('aria-pressed')) === 'true' && /Exact numbers on/.test(norm(await rawToggle.innerText())), 'Raw numbers toggle switches to exact numbers');
    const rawVal = norm(await page.locator('.compare-arena-col').first().locator('.arena-metric-value').first().innerText());
    await rawToggle.click();
    await page.waitForTimeout(200);
    assert((await rawToggle.getAttribute('aria-pressed')) === 'false', 'Raw numbers toggles back off');
    assert(rawVal.length > 0 && /\d/.test(rawVal), `arena raw metric value shown (${rawVal})`);
    const deltaToggle = page.locator('.compare-delta-toggle');
    await deltaToggle.click();
    await page.waitForTimeout(200);
    assert((await deltaToggle.getAttribute('aria-pressed')) === 'true', 'vs start delta toggle turns on');
    const allMetricsAcc = page.locator('.compare-arena-section .compare-all-metrics-acc');
    await setAccordion(allMetricsAcc, 'All scenario focus metrics', true);
    const metricsTable = page.locator('.compare-arena-section .compare-all-metrics-acc .compare-metrics-table');
    assert((await metricsTable.first().locator('thead th').count()) === 4, 'focus metrics table has metric + 3 build columns');
    assert((await metricsTable.first().locator('tbody tr').count()) >= 3, 'focus metrics table lists metrics');
    assert((await metricsTable.first().locator('.compare-best-badge').count()) >= 1, 'focus metrics table highlights winners');
    assert((await page.locator('.compare-arena-section .compare-all-metrics-acc .compare-delta').count()) >= 1, 'vs start adds delta values to detailed metrics table');
    assert((await page.locator('.compare-arena-section .compare-all-metrics-acc .compare-more-metrics').count()) === 1, 'more metrics accordion present');
    await deltaToggle.click();
    await page.waitForTimeout(150);

    // Definitions accordion in verdict panel.
    const defAcc = page.locator('.compare-definitions-acc');
    await setAccordion(defAcc, 'Metric definitions', true);
    const defText = norm(await defAcc.innerText());
    assert(/Best . tied/i.test(defText) && /N\/A/.test(defText), 'metric definitions explain ties and N/A');
    await shot(page, '14-compare-shared-desktop', true);

    // Drawers: Edit scenarios, Fairness, Next upgrades, Lineup, Build details.
    const openDrawerBy = async (label) => {
      await page.locator('.compare-verdict-actions button', { hasText: label }).click();
      await page.waitForSelector('.compare-drawer');
      await page.waitForTimeout(300);
    };
    const closeDrawer = async () => {
      await page.keyboard.press('Escape');
      await page.waitForSelector('.compare-drawer', { state: 'detached' });
      await page.waitForTimeout(200);
    };
    await openDrawerBy('Fairness & mechanisms');
    assert(norm(await page.locator('.compare-drawer .compare-drawer-title').innerText()) === 'Fairness & mechanisms', 'Fairness drawer title');
    const fairnessText = norm(await page.locator('.compare-drawer').innerText());
    assert(/Fairness & caveats/i.test(fairnessText) && /Active scenario rationale/i.test(fairnessText) && /Definitions & verdict rules/i.test(fairnessText) && /Mechanisms/i.test(fairnessText), `Fairness drawer lists caveats/rationale/mechanisms/definitions: ${fairnessText.slice(0, 220)}`);
    await closeDrawer();

    await openDrawerBy('Next upgrades');
    assert(norm(await page.locator('.compare-drawer .compare-drawer-title').innerText()) === 'Next upgrades', 'Next upgrades drawer title');
    assert((await page.locator('.compare-drawer .compare-next-build').count()) === 3, 'Next upgrades lists all three builds');
    const firstNext = page.locator('.compare-drawer .compare-next-build').first();
    assert(await firstNext.evaluate((el) => el.open), 'Next upgrades details default open');
    const nextText = norm(await firstNext.innerText());
    assert(/Missing plan items/i.test(nextText) && /Lowest \/ losing focus metrics/i.test(nextText) && /Shared build .*save a copy/i.test(nextText), `Next upgrades explains missing items, losing focus metrics and shared copy CTA: ${nextText.slice(0, 360)}`);
    assert((await firstNext.locator('button', { hasText: 'Save a copy' }).count()) === 1, 'shared build next upgrade offers Save a copy');
    await closeDrawer();

    await openDrawerBy('Lineup & coverage');
    assert(norm(await page.locator('.compare-drawer .compare-drawer-title').innerText()) === 'Lineup & coverage', 'Lineup drawer title');
    assert((await page.locator('.compare-drawer .compare-party-table').count()) === 1 && (await page.locator('.compare-drawer .compare-team-table').count()) === 1, 'Lineup drawer renders party + team tables');
    const diffToggle = page.locator('.compare-drawer-toolbar .compare-toggle');
    await diffToggle.click();
    await page.waitForTimeout(250);
    assert((await diffToggle.getAttribute('aria-pressed')) === 'true' && (await page.locator('.compare-drawer .compare-panel-flag').count()) >= 1, 'Differences only flags filtered panels');
    assert((await page.locator('.compare-drawer .compare-turn-table').count()) === 1, 'Lineup drawer includes turn detail table');
    assert((await page.locator('.compare-drawer .compare-cov-cards').count()) === 1, 'Lineup drawer includes coverage cards');
    await closeDrawer();

    const firstChipDetails = page.locator('.compare-chip').first().locator('.compare-details-btn');
    await firstChipDetails.click();
    await page.waitForSelector('.compare-drawer');
    await page.waitForTimeout(300);
    assert(norm(await page.locator('.compare-drawer .compare-drawer-title').innerText()) === 'Smoke Blaze Evoker', 'Build details drawer title names the build');
    assert((await page.locator('.compare-drawer .compare-build-drawer-head').count()) === 1 && (await page.locator('.compare-drawer .compare-build-metrics-table').count()) === 1, 'Build details drawer shows full metrics table');
    assert((await page.locator('.compare-drawer .compare-fair-chips').count()) >= 1, 'Build details drawer shows fairness chips');
    await closeDrawer();

    // Edit scenarios drawer (set editor + base settings).
    await page.locator('.compare-scenarios-actions button[aria-label="Edit scenarios and base settings"]').click();
    await page.waitForSelector('.compare-drawer');
    await page.waitForTimeout(300);
    assert(norm(await page.locator('.compare-drawer .compare-drawer-title').innerText()) === 'Scenarios & base settings', 'Edit scenarios drawer title');
    assert((await page.locator('.compare-drawer .compare-set-row').count()) === scenarioCount, 'scenario editor lists current scenario set');
    assert((await page.locator('.compare-drawer .sim-settings').count()) === 1 && (await page.locator('.compare-drawer input[aria-label="Turns"]').count()) === 1, 'scenario drawer carries base simulator settings');
    assert((await page.locator('.compare-drawer button', { hasText: 'Add scenario' }).count()) === 1 && (await page.locator('.compare-drawer button', { hasText: 'Re-pick auto' }).count()) === 1, 'scenario editor offers Add scenario + Re-pick auto');
    await closeDrawer();

    // Caution + replay leader / column modals.
    assert((await page.locator('.compare-caution').count()) === 1, 'coverage caution shown when shared candidates differ');
    const cautionText = norm(await page.locator('.compare-caution').innerText());
    assert(/Coverage differs between these builds/i.test(cautionText) && /modeled coverage:/i.test(cautionText), `coverage caution explains difference: ${cautionText.slice(0, 240)}`);
    assert((await page.locator('.compare-prefer-btn').count()) === 1 && /Prefer higher coverage/i.test(norm(await page.locator('.compare-prefer-btn').innerText())), 'Prefer higher coverage offered');

    const replayBtn = page.locator('.compare-arena-col .compare-replay-btn').first();
    assert((await replayBtn.getAttribute('aria-label')) === 'Replay Smoke Blaze Evoker in Training Dummy', `arena Replay button labelled: ${await replayBtn.getAttribute('aria-label')}`);
    await replayBtn.click();
    await page.waitForSelector('.replay-modal .replay-panel', { timeout: 30000 });
    await page.waitForTimeout(300);
    const replayModalText = norm(await page.locator('.replay-modal').innerText());
    assert(/Battle replay/i.test(replayModalText) && /SIMULATED/i.test(replayModalText) && /Expected.*Best.*Worst/i.test(replayModalText), `Compare Replay modal opens on-demand full replay: ${replayModalText.slice(0, 200)}`);
    assert(Number(await page.locator('.replay-modal .replay-panel').getAttribute('data-beats')) > 0, 'replay modal has events');
    await page.keyboard.press('Escape');
    await page.waitForSelector('.replay-modal', { state: 'detached' });
    await page.waitForTimeout(200);

    // Export menu: Copy Markdown + Export CSV.
    await page.locator('.compare-export-menu > button').click();
    const exportItems = (await page.locator('.compare-export-menu .compare-export-item').allInnerTexts()).map(norm);
    assert(exportItems.includes('Copy Markdown') && exportItems.includes('Export CSV'), `Compare Export menu offers Markdown and CSV: ${exportItems.join(' | ')}`);
    await page.locator('.compare-export-menu .compare-export-item', { hasText: 'Copy Markdown' }).click();
    await page.waitForTimeout(400);
    const compareClip = await page.evaluate(() => navigator.clipboard.readText());
    assert(compareClip.includes('Smoke Blaze Evoker') && compareClip.includes('Training Dummy'), 'Copy Markdown copies compare report with build + scenario');
    await page.locator('.compare-export-menu > button').click();
    const [csvDownload] = await Promise.all([
      page.waitForEvent('download', { timeout: 10000 }),
      page.locator('.compare-export-menu .compare-export-item', { hasText: 'Export CSV' }).click(),
    ]);
    assert(csvDownload.suggestedFilename().endsWith('.csv'), `Compare CSV export filename: ${csvDownload.suggestedFilename()}`);
    const csvPath = await csvDownload.path();
    if (csvPath) {
      const csv = fs.readFileSync(csvPath, 'utf8');
      assert(csv.includes('Smoke Blaze Evoker') && csv.includes('Training Dummy'), 'CSV export includes builds + scenarios');
    }

    // Share modal: shared-only by default, optional settings snapshot + scenario set.
    await page.locator('.compare-head-actions button[aria-label="Share comparison"]').click();
    await page.waitForSelector('.modal-card .compare-share-modal');
    await page.waitForTimeout(300);
    const shareModalText = norm(await page.locator('.modal-card').innerText());
    assert(shareModalText.includes('Share comparison') && shareModalText.includes('Shared-only links by default'), 'Share modal explains shared-only default');
    assert((await page.locator('.compare-share-entry').count()) === 3 && (await page.locator('.compare-share-entry-status', { hasText: 'linked from shared library' }).count()) === 3, 'share modal lists 3 shared library entries');
    const shareScenarioLine = norm(await page.locator('.compare-share-scenarios-line').innerText());
    assert(new RegExp(`^${scenarioCount} scenarios?:`).test(shareScenarioLine) && /Training Dummy/.test(shareScenarioLine) && /Enemy attack benchmark/.test(shareScenarioLine), `share modal includes the scenario set: ${shareScenarioLine}`);
    let shareUrl = await page.locator('.compare-share-url').inputValue();
    assert(shareUrl.includes('#/compare?b=') && shareUrl.includes('lib:shared:') && !/[?&]sc=/.test(shareUrl), `shared share link has b= picks and no embedded codes: ${shareUrl.slice(0, 160)}`);
    const includeSettings = page.locator('input[aria-label="Include simulator settings snapshot"]');
    assert(await includeSettings.isChecked(), 'settings snapshot included by default');
    assert(/[?&]s=/.test(shareUrl) && /[?&]set=/.test(shareUrl), 'share link includes settings snapshot s= + scenario set set=');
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
    await page.waitForFunction(() => document.querySelectorAll('.compare-chip').length === 2 && document.querySelectorAll('.compare-arena-col').length === 2, null, { timeout: 20000 });
    await page.waitForTimeout(800);
    const sharedReloadTitles = (await page.locator('.compare-chip .compare-chip-title').allInnerTexts()).map(norm);
    assert(sharedReloadTitles.length === 2 && sharedReloadTitles.every((t) => t !== removedSharedTitle), 'removed shared pick stays removed after reload');
    assert(page.url() === sharedUrlRemoved, 'shared Compare URL persisted removed picks');

    // Swap picker: Shared builds / Saved builds tabs, disabled rows, search/spec filter.
    await page.locator('.compare-chip').nth(1).locator('.compare-swap-btn').click();
    await page.waitForSelector('.compare-picker-modal');
    await page.waitForTimeout(300);
    assert((await page.locator('.compare-picker-modal .modal-title').innerText()).includes('Swap build in slot 2'), 'Swap picker opens for slot 2');
    const pickerTabs = (await page.locator('.compare-picker-tab').allInnerTexts()).map(norm);
    assert(pickerTabs.some((t) => /^Shared builds/.test(t)) && pickerTabs.some((t) => /^Saved builds/.test(t)), `picker tabs include Shared + Saved builds: ${pickerTabs.join(' | ')}`);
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
    await page.locator('.compare-picker-tab', { hasText: 'Saved builds' }).click();
    await page.waitForTimeout(200);
    assert((await page.locator('.compare-picker-empty').count()) === 1 && /No saved builds yet/i.test(norm(await page.locator('.compare-picker-empty').innerText())), 'Saved builds picker tab empty state on fresh device');
    await page.locator('.compare-picker-modal .modal-foot button', { hasText: 'Close' }).click();
    await page.waitForSelector('.compare-picker-modal', { state: 'detached' });
    await page.waitForTimeout(200);

    await page.getByRole('button', { name: /Reset picks/i }).click();
    await page.waitForTimeout(900);
    const sharedResetTitles = (await page.locator('.compare-chip .compare-chip-title').allInnerTexts()).map(norm);
    assert(sharedResetTitles.length === 3 && sharedResetTitles[0] === 'Smoke Blaze Evoker' && sharedResetTitles.includes(removedSharedTitle), 'Reset picks restores auto-filled shared suggestions');
    assert(/Picks reset/i.test(norm(await page.locator('.compare-toast').innerText())), 'shared reset toast shown');

    // Save a copy directly from a Compare shared chip.
    await page.locator('.compare-chip .compare-save-copy-btn').first().click();
    await page.waitForTimeout(500);
    const toastText = norm(await page.locator('.compare-toast').innerText());
    assert(/Saved a copy of .*Smoke Blaze Evoker.* to Saved builds/i.test(toastText), `Compare toast confirms saved copy: ${toastText}`);
    const copyList = await readStorageJson(page, STORE_KEY);
    assert(Array.isArray(copyList) && copyList.length === 1 && copyList[0].originSharedId === 'shared:smoke-evoker-blaze', 'Compare Save a copy stores shared origin locally');
    const copyLink = page.locator('.compare-toast a.toast-link, .compare-toast a').first();
    assert((await copyLink.count()) === 1 && /#\/build\/build_/.test(await copyLink.getAttribute('href') || ''), 'Compare toast links to the saved copy');
    await shot(page, '14b-compare-shared-after.png', false);
    ok('Compare shared library: smart auto scenario tabs/glider, arena columns + verdict/why/drawers, Raw numbers + vs start deltas, definitions, fairness/next/lineup/build details, Edit scenarios drawer, on-demand replay modal, Markdown+CSV exports, share s=/set= toggles, persistence/reset, picker search/filter, Save a copy');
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
    assert(/Shared.*Smoke Author/.test(copiedCardText), `saved copy shows shared origin chip with author: ${copiedCardText.slice(0, 200)}`);
    const savedAfterCopy = await readStorageJson(page, STORE_KEY);
    assert(Array.isArray(savedAfterCopy) && savedAfterCopy.length === 1 && savedAfterCopy[0].originSharedId === 'shared:smoke-evoker-blaze', 'saved copy persists originSharedId');
    assert(!('originCommunityId' in savedAfterCopy[0]), 'saved copy has no legacy origin field');
    sharedCopyId = savedAfterCopy[0].id;

    await gotoRoute(page, `/build/${sharedCopyId}/playbook`);
    await page.waitForSelector('.playbook-page .plan-page-sheet');
    await page.waitForTimeout(500);
    const sharedPbText = norm(await page.locator('.plan-sheet-summary').allInnerTexts().then((a) => a.join(' ')));
    assert(sharedPbText.includes('Shared build') && sharedPbText.includes('Approved build'), 'shared-origin Playbook shows Shared/Approved badges');
    assert(/Where this build comes from:\s*Shared build "Smoke Blaze Evoker" by Smoke Author/i.test(sharedPbText), `shared-origin attribution: ${sharedPbText.slice(0, 320)}`);
    assert(sharedPbText.includes('Reviewed & approved by IrulanSB') && !/license/i.test(sharedPbText), 'shared-origin Playbook shows reviewer and no license');
    assert((await page.locator('.plan-sheet-summary .plan-origin-links a, .plan-sheet-summary .plan-origin a').count()) >= 1, 'shared-origin Playbook shows provenance links');
    assert((await page.locator('.plan-sheet-summary .pb-cover-seal').count()) >= 1, 'Playbook cover prints the cover seal');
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
    await page.waitForFunction(() => document.querySelectorAll('.compare-chip').length === 3 && document.querySelectorAll('.compare-arena-col').length >= 2, null, { timeout: 20000 });
    await page.waitForTimeout(900);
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
    await card.locator('.home-open-link').click();
    await page.waitForSelector('.wb-head');
    await waitSaved(page);
    const checks = norm(await page.locator('.wb-head-checks').innerText());
    assert(checks.includes('0 errors') && /0 warnings/.test(checks), `migrated build remains legal: ${checks}`);
    await shot(page, '01d-legacy-migration', false);
    ok('legacy build migration: dead community origin dropped, generated note stripped, user notes kept, legal in workbench');
    await context.close();
  }

﻿  // ---------------------------------------------------------------- workbench core + Team & rules + drawers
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
    assert(navTabs.join('|') === 'Edit|Fusion|Numbers|Optimize|Upgrade|Playbook|Compare', `workspace tabs list seven destinations: ${navTabs.join(', ')}`);
    assert((await page.locator('.wb-name-input').inputValue()) === MAIN_BUILD.name, 'saved build name loaded');
    const checksText = norm(await page.locator('.wb-head-checks').innerText());
    assert(checksText.includes('Legal') && /0 errors/.test(checksText) && /0 warnings/.test(checksText), `fixture build legal with clean checks: ${checksText}`);
    assert((await page.locator('.wb-head-checks .wb-count.wb-status-pill').count()) === 1, 'legality summary is one status pill button');
    assert((await page.locator('.wb-spec-chip .wb-spec-chip-label').innerText()) === 'Evoker', 'header spec chip shows current specialization');
    assert((await page.locator('.wb-head-share').count()) === 1 && (await page.locator('.wb-head-maximize').count()) === 1, 'header exposes Share and Maximize actions');
    const moreTrigger = page.locator('.wb-head-more-btn');
    await moreTrigger.click();
    await page.waitForSelector('.wb-head-more-pop');
    const moreItems = (await page.locator('.wb-head-more-pop .wb-head-more-item').allInnerTexts()).map(norm);
    for (const label of ['Change specialization', 'Advisor', 'Keyboard shortcuts', 'Share', 'Export JSON', 'Duplicate build', 'Submit for review', 'Undo', 'Redo']) {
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

    // Obsidian layout: left party rail + 3 drawer strips + compact section list.
    const stripTexts = (await page.locator('.wb-strips .wb-strip').allInnerTexts()).map(norm);
    assert(stripTexts.some((t) => /advisor/i.test(t)) && stripTexts.some((t) => /checks/i.test(t)) && stripTexts.some((t) => /sources/i.test(t)), `compact drawer strips present: ${stripTexts.join(' | ')}`);
    assert((await page.locator('.wb-strip-help').getAttribute('aria-label')) === 'Keyboard shortcuts', 'keyboard shortcuts strip present');
    const rail = page.locator('.wb-rail-wrap .wb-partynav-rail');
    assert((await rail.locator('.wb-rail-card').count()) === 6, 'party rail lists six slots');
    assert((await rail.locator('.wb-rail-card.is-active').getAttribute('data-slot-index')) === '0', 'slot 01 is active by default');
    assert((await rail.locator('.wb-rail-team').innerText()).includes('Team & rules') && /Evoker/.test(norm(await rail.locator('.wb-rail-team').innerText())), 'rail exposes Team & rules with current spec');
    assert(/1 perk .*1 relic .*1 anoint/.test(norm(await rail.locator('.wb-rail-team').innerText())), 'rail team meta counts perks/relics/anointments');
    const planLink = rail.locator('.wb-plan');
    assert((await planLink.getAttribute('href')) === `#/build/${MAIN_BUILD.id}/fusion` && /Plan fusions/.test(norm(await planLink.innerText())), 'party rail exposes Plan fusions link to Fusion Board');
    const cards = await page.locator('.wb-slot-editor .wb-card.wb-sec').evaluateAll((els) => els.map((el) => `${el.getAttribute('data-wb-anchor')}:${(el.querySelector('.obs-section-head')?.textContent || '').replace(/\s+/g, ' ').trim()}`));
    assert(cards.length === 6 && cards[0].startsWith('creature:01') && cards[1].startsWith('fusion:02') && cards[2].startsWith('traits:03') && cards[3].startsWith('artifact:04') && cards[4].startsWith('gems:05') && cards[5].startsWith('notes:06'), `slot editor renders six numbered sections: ${cards.join(' | ')}`);
    assert((await page.locator('.wb-artslots-acc .obs-acc-head').getAttribute('aria-expanded')) === 'false' && (await page.locator('.wb-nether-acc .obs-acc-head').getAttribute('aria-expanded')) === 'false', 'Artifact slots + Nether Stone accordions start collapsed');
    assert((await page.locator('.wb-gem-props-acc .obs-acc-head').evaluateAll((els) => els.every((el) => el.getAttribute('aria-expanded') === 'false'))), 'gem Properties accordions start collapsed');
    assert((await page.locator('.wb-sec[data-wb-anchor="traits"] .wb-xtraits').isVisible()) && (await page.locator('.wb-sec[data-wb-anchor="notes"] .wb-notes').isVisible()), 'Extra traits and Notes sections are open by default');
    await shot(page, '10-workbench-desktop', false);

    // Slot toolbar: Prev/Next, Copy gear/Paste gear, More menu, keyboard shortcuts.
    const toolbar = page.locator('.wb-toolbar');
    assert((await toolbar.locator('.wb-tb-pos').innerText()) === 'Slot 01 / 06', 'slot toolbar shows Slot 01 / 06');
    assert((await toolbar.locator('.wb-tbtn-arrow').count()) === 2 && (await toolbar.locator('button', { hasText: 'Copy gear' }).count()) === 1 && (await toolbar.locator('button', { hasText: 'Paste gear' }).count()) === 1, 'slot toolbar exposes Prev/Next + Copy gear + Paste gear');
    await toolbar.locator('button[aria-label="Next slot"]').click();
    await page.waitForTimeout(250);
    assert((await page.locator('.wb-rail-wrap .wb-rail-card.is-active').getAttribute('data-slot-index')) === '1' && (await toolbar.locator('.wb-tb-pos').innerText()) === 'Slot 02 / 06', 'toolbar Next moves to slot 2');
    await page.keyboard.press('[');
    await page.waitForTimeout(220);
    assert((await page.locator('.wb-rail-wrap .wb-rail-card.is-active').getAttribute('data-slot-index')) === '0', 'keyboard [ returns to previous slot');
    await page.keyboard.press(']');
    await page.waitForTimeout(220);
    assert((await page.locator('.wb-rail-wrap .wb-rail-card.is-active').getAttribute('data-slot-index')) === '1', 'keyboard ] moves to next slot');
    await page.keyboard.press('[');
    await page.waitForTimeout(220);
    await page.keyboard.press('?');
    await page.waitForSelector('.wb-help-pop');
    const helpText = norm(await page.locator('.wb-help-pop').innerText());
    assert(/Keyboard shortcuts/i.test(helpText) && /Previous slot/.test(helpText) && /Copy gear/.test(helpText) && /Undo/.test(helpText) && /Ctrl.+Z/.test(helpText), `keyboard shortcuts popover lists shortcuts: ${helpText.slice(0, 180)}`);
    await page.keyboard.press('Escape');
    await page.waitForSelector('.wb-help-pop', { state: 'detached' });

    // Drawer strips: Checks, Sources, Advisor.
    const openDrawer = async (selector) => {
      await page.locator(selector).click();
      await page.waitForSelector('.wb-drawer');
      await page.waitForTimeout(280);
    };
    const closeDrawer = async () => {
      await page.locator('.wb-drawer-close').click();
      await page.waitForSelector('.wb-drawer', { state: 'detached' });
      await page.waitForTimeout(180);
    };
    await openDrawer('.wb-strip-checks');
    assert(norm(await page.locator('.wb-drawer .wb-drawer-title').innerText()) === 'Legality checks', 'Checks drawer opens from the Checks strip');
    assert((await page.locator('.wb-drawer .wb-tabs .wb-tab').count()) === 3, 'drawer has Sources / Checks / Advisor tabs');
    assert(/No legality issues/i.test(norm(await page.locator('.wb-drawer').innerText())), 'clean build Checks drawer reports no issues');
    await closeDrawer();

    await openDrawer('.wb-strip-sources');
    assert(norm(await page.locator('.wb-drawer .wb-drawer-title').innerText()) === 'Slot sources', 'Sources drawer opens from the Sources strip');
    assert((await page.locator('.wb-drawer .wb-source-group').count()) >= 1 && /Slot 01/i.test(norm(await page.locator('.wb-drawer .wb-sources-top').innerText())), 'Sources drawer lists collected source groups for the active slot');
    const sourceDrawerText = norm(await page.locator('.wb-drawer').innerText());
    assert(/Hand of Light/i.test(sourceDrawerText) && /Sources/i.test(sourceDrawerText) && /wiki\.gg|Game/i.test(sourceDrawerText), `Sources drawer shows trait source groups: ${sourceDrawerText.slice(0, 220)}`);
    await closeDrawer();

    await openDrawer('.wb-strip-advisor');
    assert(norm(await page.locator('.wb-drawer .wb-drawer-title').innerText()) === 'Build advisor', 'Advisor drawer opens from the Advisor strip');
    assert((await page.locator('.wb-drawer .advisor-panel').count()) === 1, 'Advisor panel renders inside the slide-over drawer');
    const advHeadText = norm(await page.locator('.wb-drawer .adv-head').innerText());
    assert(/Advisor . static plan review/i.test(advHeadText) && /Modeled roles, coverage/i.test(advHeadText), `Advisor header explains static plan review: ${advHeadText.slice(0, 160)}`);
    const advisorTotal = Number(await page.locator('.wb-drawer .adv-count-total').innerText().catch(() => 0));
    assert(advisorTotal > 0, `Advisor reports item count (${advisorTotal})`);
    assert((await page.locator('.wb-drawer .adv-filters').count()) === 2 && (await page.locator('.wb-drawer .adv-group').count()) >= 1, 'Advisor exposes scope/confidence filters and advice groups');
    const advWhy = page.locator('.wb-drawer .adv-why').first();
    await advWhy.locator('summary').click();
    await page.waitForTimeout(200);
    const whyText = norm(await advWhy.locator('.adv-why-body').innerText());
    assert(whyText.length > 10, `Advisor Why details show evidence: ${whyText.slice(0, 160)}`);
    const advPicker = page.locator('.wb-drawer .adv-action[data-action-kind="picker"]').first();
    if ((await advPicker.count()) > 0) {
      await advPicker.click();
      await page.waitForSelector('.picker-modal');
      await page.waitForTimeout(250);
      assert((await page.locator('.wb-pick-reason').count()) === 1 && /Advisor:/i.test(norm(await page.locator('.wb-pick-reason').innerText())), 'picker opened from Advisor shows the reason banner');
      await page.keyboard.press('Escape');
      await page.waitForSelector('.picker-modal', { state: 'detached' });
    } else {
      await closeDrawer();
    }

    // Team & rules: sticky team nav, ordered perks/max confirm, +Anoint, relic bearer/cost, spec picker, fallback initials.
    await page.locator('.wb-rail-wrap .wb-rail-team').click();
    await page.waitForSelector('.team-panel');
    await page.waitForTimeout(350);
    assert((await page.locator('.team-panel').count()) === 1, 'Team & rules renders in the editor pane');
    const editorTeamText = norm(await page.locator('.wb-editor').innerText());
    assert(editorTeamText.includes('Specialization') && editorTeamText.includes('Perks') && editorTeamText.includes('Anointments'), 'team panel rendered');
    assert(!/\bnull\b/i.test(editorTeamText), 'team panel has no literal null text');
    assert((await page.locator('.team-nav-wrap').evaluate((el) => getComputedStyle(el).position)) === 'sticky', 'team section nav is sticky');
    const teamNavLabels = (await page.locator('.team-nav-btn').allInnerTexts()).map(norm);
    for (const label of ['Spec', 'Perks', 'Anointments', 'Relics', 'Cards', 'Guilds', 'Notes']) {
      assert(teamNavLabels.some((t) => t.startsWith(label)), `team nav includes ${label}: ${teamNavLabels.join(' | ')}`);
    }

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
    await page.waitForTimeout(400);
    assert((await page.locator('.team-perk.is-picked .team-perk-name').allInnerTexts()).map(norm).join('|') === pickedNamesBefore.join('|'), 'Undo restores pick order');
    await page.locator('.wb-head-undo button[aria-label="Undo last change"]').click();
    await page.waitForTimeout(400);
    assert((await page.locator('.team-perk.is-picked').count()) === 1, 'Undo restores the original single ranked perk');
    await page.locator('.team-section', { hasText: 'Perks' }).getByRole('button', { name: 'Max normal perks' }).click();
    await page.waitForSelector('.modal-card');
    await page.waitForTimeout(200);
    assert(norm(await page.locator('.modal-card .modal-title').innerText()) === 'Max normal perks?', 'Max normal perks opens a confirmation modal');
    assert((await page.locator('.modal-card .wb-confirm-body').count()) === 1 && /Maxed \d+ perks?.*points/i.test(norm(await page.locator('.modal-card .wb-confirm-summary').innerText())) && (await page.locator('.modal-card .wb-confirm-details li').count()) >= 1 && /Undo/i.test(norm(await page.locator('.modal-card .wb-confirm-note').innerText())), 'confirm modal shows summary, detail lines and Undo note');
    await page.locator('.modal-card button', { hasText: 'Cancel' }).click();
    await page.waitForSelector('.modal-card', { state: 'detached' });
    await page.waitForTimeout(200);
    assert((await page.locator('.team-perk.is-picked').count()) === 1, 'Cancel keeps perk ranks unchanged');

    await page.locator('.team-nav-btn', { hasText: 'Relics' }).click();
    await page.waitForTimeout(1100);
    assert((await page.locator('.team-nav-btn', { hasText: 'Relics' }).getAttribute('aria-current')) === 'location', 'team nav marks active section');
    await shot(page, '12-workbench-team', false);

    const quickAnoint = page.locator('.team-anoint-quick:not(.is-on)').first();
    await quickAnoint.scrollIntoViewIfNeeded();
    const beforeAnoints = await page.locator('.team-anoint').count();
    await quickAnoint.click();
    await page.waitForTimeout(250);
    assert((await page.locator('.team-anoint').count()) === beforeAnoints + 1, '+ Anoint adds an Anointment row');
    assert(norm(await page.locator('.team-count-pill').first().innerText()).includes(`${beforeAnoints + 1} / 5`), 'anointment cap count updates');
    await page.locator('.team-anoint').last().locator('button').first().click();
    await page.waitForTimeout(250);
    assert((await page.locator('.team-anoint').count()) === beforeAnoints, 'Remove removes the added Anointment');

    const relicSection = page.locator('#team-section-relics');
    await relicSection.scrollIntoViewIfNeeded();
    const beforeRelics = await page.locator('.team-relic').count();
    await relicSection.getByRole('button', { name: /Add relic/i }).click();
    await page.waitForSelector('.picker-modal');
    assert(norm(await page.locator('.picker-modal .modal-title').innerText()) === 'Add a Relic', 'Add a Relic picker opens');
    await page.locator('.picker-modal .picker-row').nth(1).click();
    await page.waitForSelector('.picker-modal', { state: 'detached' });
    await page.waitForTimeout(300);
    assert((await page.locator('.team-relic').count()) === beforeRelics + 1, 'Adding a relic creates a relic row');
    const newRelic = page.locator('.team-relic').last();
    await newRelic.scrollIntoViewIfNeeded();
    assert(norm(await newRelic.locator('.team-relic-bearer-line').innerText()).includes('Not chosen'), 'new relic bearer starts Not chosen');
    await newRelic.locator('.team-bearer-btn', { hasText: 'Slot 1' }).click();
    await page.waitForTimeout(250);
    assert(norm(await newRelic.locator('.team-relic-bearer-line').innerText()).includes('Aegis Angel'), 'relic bearer attuned to Slot 1 creature');
    assert((await newRelic.locator('.team-bearer-btn.is-active').count()) === 1, 'selected relic bearer button active');
    const costCard = norm(await newRelic.locator('.team-cost-card').innerText());
    assert(/Awaken/.test(costCard) && /upgrades/.test(costCard) && /Next rank/i.test(costCard) && /Piety/.test(costCard), `relic cost card shows awaken/upgrades/next rank: ${costCard.slice(0, 220)}`);
    await newRelic.locator('button', { hasText: /Remove/ }).click();
    await page.waitForTimeout(250);
    assert((await page.locator('.team-relic').count()) === beforeRelics, 'Removing added relic restores count');

    await page.locator('.team-spec').getByRole('button', { name: 'Change' }).click();
    await page.waitForSelector('.picker-modal');
    assert(norm(await page.locator('.picker-modal .modal-title').innerText()) === 'Change specialization', 'specialization picker opens');
    await page.locator('.picker-modal input[type=search]').fill('Antiquarian');
    await page.waitForTimeout(300);
    await page.locator('.picker-modal .picker-row', { hasText: 'Antiquarian' }).first().click();
    await page.waitForSelector('.picker-modal', { state: 'detached' });
    await page.waitForTimeout(300);
    assert(((await page.locator('.team-spec-seal .motion-seal-abbr').textContent()) || '').trim() === 'ANT', 'null-abbreviation spec renders initials ANT');
    assert((await page.locator('.team-spec-seal').getAttribute('aria-label') || '').includes('ANT'), 'spec seal accessible label includes ANT');
    assert(!/\bnull\b/i.test(norm(await page.locator('.team-panel').innerText())), 'Team panel never renders literal null');
    await page.locator('.wb-head-undo button[aria-label="Undo last change"]').click();
    await waitSaved(page);
    assert((await page.locator('.team-spec-name').innerText()) === 'Evoker', 'undo restores the specialization after team test');
    ok('Team & rules: drawer strips + sticky team nav, ordered perks (picked/divider/drag/move) + Max + confirm modal, +Anoint, relic picker/bearer/cost, null-abbrev initials fallback, Advisor drawer Why/picker reason');
    await context.close();
  }

  // ---------------------------------------------------------------- fresh workbench: pickers, artifact/gem accordions, checks drawer, slot tools, undo/redo
  if (want('workbench-fresh')) {
    const { context, page } = await newPage({ width: 1440, height: 1000 });
    await gotoHome(page);
    await page.locator('.home-head-actions .home-new-btn').click();
    // First-run SpecChooser opens automatically for a new build; skip it to keep editing any-spec.
    await page.waitForSelector('.fsc-panel');
    await page.waitForTimeout(250);
    assert((await page.locator('.fsc-panel .fsc-card').count()) === 43, 'first-run SpecChooser lists all 43 specializations');
    assert((await page.locator('.fsc-panel .fsc-skip').count()) >= 1, 'SpecChooser offers Skip for now');
    await page.locator('.fsc-foot .fsc-skip').click();
    await page.waitForSelector('.fsc-layer', { state: 'detached' });
    await page.waitForSelector('.wb-empty');
    await page.waitForTimeout(250);
    const buildId = page.url().split('/build/')[1].split('/')[0];
    assert(/^build_/.test(buildId), 'new build opens in workbench');
    assert((await page.locator('.wb-empty-step0').count()) === 1 && /Choose a specialization/i.test(norm(await page.locator('.wb-empty-step0').innerText())), 'empty slot shows Step 1 choose-specialization CTA after skipping');
    await page.waitForFunction(({ key, id }) => {
      try { return JSON.parse(localStorage.getItem(key) || '[]').some((b) => b.id === id); } catch { return false; }
    }, { key: STORE_KEY, id: buildId }, { timeout: 5000 });
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('.wb-head');
    await page.waitForTimeout(350);
    assert((await page.locator('.fsc-layer').count()) === 0, 'skipping the SpecChooser persists per build across reload');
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

    // Paged wide creature picker: 48/page, 1,362 statted creatures, theme select, side preview + target chips, trait search highlight + full text.
    await page.getByRole('button', { name: 'Choose a creature', exact: true }).click();
    await page.waitForSelector('.picker-modal');
    await page.waitForTimeout(300);
    assert((await page.locator('.picker-modal.picker-modal-wide').count()) === 1, 'creature picker uses the wide two-pane modal');
    assert(norm(await page.locator('.picker-modal .modal-title').innerText()) === 'Choose a creature', 'creature picker opens');
    assert((await page.locator('.picker-modal .picker-row').count()) === 48, 'picker shows 48 rows per page');
    assert(norm(await page.locator('.picker-modal .picker-count').innerText()) === '48 of 1362 results', `picker reports 48 of 1362 results (${norm(await page.locator('.picker-modal .picker-count').innerText())})`);
    assert((await page.locator('.picker-modal .picker-more').innerText()).includes('Showing 48 of 1362'), 'picker footer shows more');
    assert((await page.locator('.picker-modal .picker-hidden-toggle').count()) === 0, 'no statless toggle when all 1,362 creatures have stats');
    assert((await page.locator('.picker-modal .picker-row .mini-tag', { hasText: 'No stats' }).count()) === 0, 'no No stats badges');
    assert((await page.locator('.picker-modal .picker-side .wb-picker-preview').count()) === 1, 'wide picker renders the side FusionCandidatePreview panel');
    assert((await page.locator('.picker-modal .wb-pick-target').count()) === 6 && (await page.locator('.picker-modal .wb-pick-target.is-active').count()) === 1, 'wide picker has six target-slot chips with slot 1 active');
    assert((await page.locator('.picker-modal .picker-use-next').count()) === 1 && /Use & choose next/i.test(norm(await page.locator('.picker-modal .picker-use-next').innerText())), 'wide picker offers Use & choose next');
    const themeSelect = page.locator('.picker-modal .picker-selects select[aria-label="Theme"]');
    assert((await themeSelect.count()) === 1, 'picker has Theme select');
    const themeOptions = (await themeSelect.locator('option').allInnerTexts()).map(norm);
    for (const theme of ['All themes', 'Burning', 'Poison', 'Bleed', 'Frozen', 'Debuffs', 'Dodge', 'Barrier', 'Minions']) {
      assert(themeOptions.includes(theme), `picker theme option ${theme}`);
    }
    await themeSelect.selectOption('burning');
    await page.waitForTimeout(300);
    assert(norm(await page.locator('.picker-modal .picker-count').innerText()) === '27 results', `Burning theme narrows picker to 27 creatures (${norm(await page.locator('.picker-modal .picker-count').innerText())})`);
    await themeSelect.selectOption('all');
    await page.waitForTimeout(200);
    const pickerSearch = page.locator('.picker-modal input[type=search]');
    await pickerSearch.fill('burning');
    await page.waitForTimeout(450);
    assert((await page.locator('.picker-modal .picker-relevance-chip').count()) === 1 && /Auto: Relevance/i.test(norm(await page.locator('.picker-modal .picker-relevance-chip').innerText())), 'picker applies relevance automatically while searching');
    assert((await page.locator('.picker-modal .picker-row .obs-hl').count()) >= 1, 'picker highlights trait-text matches with obs-hl');
    const firstDesc = page.locator('.picker-modal .picker-row .picker-row-desc-text').first();
    const descMetrics = await firstDesc.evaluate((el) => ({ text: el.textContent || '', clamp: getComputedStyle(el).webkitLineClamp, overflow: getComputedStyle(el).overflow }));
    assert(descMetrics.text.length > 30 && descMetrics.clamp === 'none', `picker shows full unclamped trait text: clamp=${descMetrics.clamp}`);
    await pickerSearch.fill('Aegis Angel');
    await page.waitForTimeout(350);
    await page.locator('.picker-modal .picker-row', { hasText: 'Aegis Angel' }).first().click();
    await page.waitForSelector('.picker-modal', { state: 'detached' });
    await page.waitForTimeout(300);
    assert((await page.locator('.wb-editor').innerText()).includes('Aegis Angel'), 'creature selected into slot 1');

    // Inline fusion picker is gone; section 02 points at the Fusion Board route.
    const fusionSection = page.locator('.wb-sec[data-wb-anchor="fusion"]');
    assert(/No fusion partner yet/i.test(norm(await fusionSection.innerText())) && /A partner.s innate trait becomes this slot.s Fused trait/i.test(norm(await fusionSection.innerText())), 'Fusion section shows empty prompt');
    assert((await fusionSection.locator('a', { hasText: 'Open Fusion Board' }).getAttribute('href')) === `#/build/${buildId}/fusion?slot=1`, 'Fusion section links to Fusion Board route for current slot');
    assert((await fusionSection.locator('.wb-pickbtn').count()) === 0, 'no inline fusion picker button remains');

    // Artifact: accordion, type, tier presets, single Artifact Trait editor.
    const artSection = page.locator('.wb-sec[data-wb-anchor="artifact"]');
    const artAcc = artSection.locator('.wb-artslots-acc');
    assert((await artAcc.locator('.obs-acc-head').getAttribute('aria-expanded')) === 'false', 'Artifact slots accordion starts collapsed');
    await artAcc.locator('.obs-acc-head').click();
    await page.waitForTimeout(350);
    assert((await artAcc.locator('.obs-acc-head').getAttribute('aria-expanded')) === 'true', 'Artifact slots accordion opens from its head');
    await page.locator('.wb-type-grid button', { hasText: 'Sword' }).click();
    await page.waitForTimeout(200);
    const presetLabels = (await page.locator('.wb-tier-presets .wb-preset-chip').allInnerTexts()).map(norm);
    assert(presetLabels.some((t) => t === 'T1') && presetLabels.some((t) => t === 'T5') && presetLabels.some((t) => t === 'T15') && presetLabels.some((t) => t === 'T25') && presetLabels.some((t) => /^T50/.test(t)), `artifact tier presets: ${presetLabels.join(', ')}`);
    await page.locator('.wb-tier-presets .wb-preset-chip').filter({ hasText: /^T25$/ }).click();
    await page.waitForTimeout(300);
    assert(norm(await page.locator('.wb-tier-big').innerText()) === '25', 'tier preset T25 sets Artifact tier 25');
    assert(norm(await page.locator('.wb-tier-of').innerText()) === '/ 50', 'artifact max tier 50 shown');
    const traitRows = page.locator('.wb-artslot').filter({ has: page.locator('.wb-artslot-label', { hasText: /^Trait Slot$/ }) });
    assert((await traitRows.count()) === 1, 'single Artifact Trait editor row exists');
    await traitRows.locator('button', { hasText: /Choose|Change/ }).click();
    await page.waitForSelector('.picker-modal');
    assert(/Artifact Trait Slot/.test(norm(await page.locator('.picker-modal .modal-title').innerText())), 'Artifact Trait picker opens');
    assert((await page.locator('.picker-modal .wb-pick-context').innerText()).includes('Unlocked'), 'Artifact Trait picker context shows unlocked at tier 25');
    await page.locator('.picker-modal input[type=search]').fill('Flesh Rot');
    await page.waitForTimeout(350);
    await page.locator('.picker-modal .picker-row', { hasText: 'Flesh Rot' }).first().click();
    await page.waitForSelector('.picker-modal', { state: 'detached' });
    await page.waitForTimeout(300);
    assert(norm(await traitRows.innerText()).includes('Flesh Rot'), 'Artifact Trait row shows selected trait');

    // Gem spell picker: Recommended pinned section + why reasons, quick chips, facets/sort controls.
    const gem1 = page.locator('.wb-gem').first();
    await gem1.locator('.wb-pickbtn').click();
    await page.waitForSelector('.picker-modal');
    await page.waitForTimeout(400);
    assert(/Gem 1/.test(norm(await page.locator('.picker-modal .modal-title').innerText())), 'gem spell picker opens for Gem 1');
    const gemQuick = (await page.locator('.picker-modal .picker-quick .chip').allInnerTexts()).map(norm);
    assert(gemQuick.some((t) => /^All 747$/.test(t)) && gemQuick.some((t) => /^Recommended/.test(t)) && gemQuick.some((t) => /^Matching class/.test(t)) && gemQuick.some((t) => /^Damage/.test(t)), `gem picker quick filters present: ${gemQuick.join(' | ')}`);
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
    await page.waitForTimeout(300);
    await page.locator('.picker-modal input[type=search]').fill('Fireball');
    await page.waitForTimeout(350);
    await page.locator('.picker-modal .picker-row', { hasText: 'Fireball' }).first().click();
    await page.waitForSelector('.picker-modal', { state: 'detached' });
    await page.waitForTimeout(450);
    const afterChecks = norm(await page.locator('.wb-head-checks').innerText());
    assert(afterChecks.includes('0 errors') && afterChecks.includes('1 warning'), `class mismatch warning expected, got: ${afterChecks}`);
    await page.locator('.wb-head-checks button').click();
    await page.waitForSelector('.wb-drawer');
    await page.waitForTimeout(300);
    const checksBody = norm(await page.locator('.wb-drawer').innerText());
    assert(/Fireball is Chaos/.test(checksBody) && /Aegis Angel is Life/.test(checksBody), `gem class warning names effective class: ${checksBody.slice(0, 260)}`);
    await shot(page, '21b-new-build-checks', false);
    await page.locator('.wb-drawer-close').click();
    await page.waitForSelector('.wb-drawer', { state: 'detached' });

    // Gem tier presets + Properties accordion slots.
    const gemTierPresets = (await gem1.locator('.wb-gemtier-row .wb-gemtier-presets button').allInnerTexts()).map(norm);
    assert(gemTierPresets.includes('T1') && gemTierPresets.includes('T5') && gemTierPresets.includes('T15'), `gem tier presets: ${gemTierPresets.join(', ')}`);
    await gem1.locator('.wb-gemtier-presets button').filter({ hasText: /^T5$/ }).click();
    await page.waitForTimeout(300);
    assert(/1 of 3 property slots open/.test(norm(await gem1.locator('.wb-gemtier-status').innerText())), 'Gem T5 opens 1 property slot');
    const propsAcc = gem1.locator('.wb-gem-props-acc');
    assert((await propsAcc.locator('.obs-acc-head').getAttribute('aria-expanded')) === 'false', 'gem Properties accordion stays collapsed until opened');
    await propsAcc.locator('.obs-acc-head').click();
    await page.waitForTimeout(300);
    assert((await propsAcc.locator('.obs-acc-head').getAttribute('aria-expanded')) === 'true', 'gem Properties accordion expands');
    assert((await propsAcc.locator('.wb-props-list > *').count()) === 3 && (await propsAcc.locator('.wb-prop-row').count()) === 1 && (await propsAcc.locator('.wb-prop.is-locked').count()) === 2, 'gem properties shows one open slot + two locked slots');
    assert((await propsAcc.locator('.wb-prop-row .wb-prop-title').first().innerText()).trim().length > 0, 'open gem property slot shows a selectable property');
    await propsAcc.locator('.obs-acc-head').click();
    await page.waitForTimeout(200);

    // Lowering Artifact tier below 15 flags the Artifact Trait lock; Checks jump auto-opens the collapsed artifact accordion.
    await page.locator('.wb-tier-presets .wb-preset-chip').filter({ hasText: /^T1$/ }).click();
    await page.waitForTimeout(400);
    const lockedChecks = norm(await page.locator('.wb-head-checks').innerText());
    assert(lockedChecks.includes('1 error'), `Artifact Trait locked error appears: ${lockedChecks}`);
    await artAcc.locator('.obs-acc-head').click();
    await page.waitForTimeout(250);
    assert((await artAcc.locator('.obs-acc-head').getAttribute('aria-expanded')) === 'false', 'Artifact slots accordion closed before Checks jump');
    await page.locator('.wb-head-checks button').click();
    await page.waitForSelector('.wb-drawer');
    await page.waitForTimeout(300);
    assert(norm(await page.locator('.wb-drawer .wb-drawer-title').innerText()) === 'Legality checks', 'Checks drawer opens from header pill');
    const scopeChips = (await page.locator('.wb-scope-filters .chip').allInnerTexts()).map(norm);
    assert(scopeChips.some((t) => /^All/.test(t)) && scopeChips.some((t) => /^This slot/.test(t)) && scopeChips.some((t) => /^Team/.test(t)), `check scope filters present: ${scopeChips.join(' | ')}`);
    assert((await page.locator('.wb-issuecard').count()) === 3, `3 issue cards: locked trait error + gem warning + no-specialization info (${await page.locator('.wb-issuecard').count()})`);
    const artifactJump = page.locator('.wb-issuecard-go', { hasText: 'Artifact' }).first();
    assert((await artifactJump.count()) === 1, 'issue has section-aware Go to Artifact trait jump');
    await artifactJump.click();
    await page.waitForSelector('.wb-drawer', { state: 'detached' });
    await page.waitForTimeout(450);
    assert((await artAcc.locator('.obs-acc-head').getAttribute('aria-expanded')) === 'true', 'Checks jump auto-opens collapsed Artifact slots accordion');
    await page.locator('.wb-head-checks button').click();
    await page.waitForSelector('.wb-drawer');
    await page.waitForTimeout(300);
    const raiseBtn = page.locator('.wb-quickfix', { hasText: 'Raise to tier 15' });
    assert((await raiseBtn.count()) === 1, 'locked Artifact Trait offers Raise to tier 15 quick fix');
    await raiseBtn.click();
    await page.waitForTimeout(400);
    const fixedChecks = norm(await page.locator('.wb-head-checks').innerText());
    assert(fixedChecks.includes('0 errors') && fixedChecks.includes('1 warning'), `quick fix clears error and keeps warning: ${fixedChecks}`);
    assert(norm(await page.locator('.wb-tier-big').innerText()) === '15', 'quick fix raised Artifact tier to 15');
    assert((await page.locator('.wb-issuecard').count()) === 2, 'warning + info issues remain after quick fix');
    await page.locator('.wb-scope-filters .chip', { hasText: 'Team' }).click();
    await page.waitForTimeout(250);
    const teamIssueCount = await page.locator('.wb-issuecard').count();
    assert(teamIssueCount === 1 && /No specialization chosen yet/i.test(norm(await page.locator('.wb-issuecard').first().innerText())), 'Team scope keeps team/build info and hides slot-only issues');
    await page.locator('.wb-scope-filters .chip', { hasText: 'All' }).click();
    await page.waitForTimeout(200);
    await page.locator('.wb-check-filters:not(.wb-scope-filters) .chip', { hasText: 'Warnings' }).click();
    await page.waitForTimeout(200);
    assert((await page.locator('.wb-issuecard').count()) === 1 && /Fireball/.test(norm(await page.locator('.wb-issuecard').innerText())), 'Warnings severity filter shows only the gem warning');
    await page.locator('.wb-check-filters:not(.wb-scope-filters) .chip', { hasText: /^All/ }).click();
    await page.waitForTimeout(200);
    await page.locator('.wb-drawer-close').click();
    await page.waitForSelector('.wb-drawer', { state: 'detached' });
    await page.waitForTimeout(200);

    // Stat slot material picker after quick fix.
    const statRow = page.locator('.wb-artslot').filter({ has: page.locator('.wb-artslot-label', { hasText: /^Stat Slot I$/ }) });
    await statRow.locator('button', { hasText: /Choose|Change/ }).click();
    await page.waitForSelector('.picker-modal');
    assert(/Stat Slot I/.test(norm(await page.locator('.picker-modal .modal-title').innerText())), 'Stat Slot I picker opens');
    await page.locator('.picker-modal input[type=search]').fill('Defense');
    await page.waitForTimeout(350);
    await page.locator('.picker-modal .picker-row').filter({ has: page.locator('.picker-row-title', { hasText: /^Defense$/ }) }).first().click();
    await page.waitForSelector('.picker-modal', { state: 'detached' });
    await page.waitForTimeout(300);
    assert(norm(await statRow.innerText()).includes('Defense'), 'Stat Slot I material selected');

    // Persistence after reload: accordions reset collapsed; open shows persisted gear.
    await waitSaved(page);
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('.wb-head');
    await page.waitForTimeout(350);
    await waitSaved(page);
    assert((await page.locator('.wb-name-input').inputValue()) === 'E2E Smoke Build', 'name persisted after reload');
    assert((await page.locator('.fsc-layer').count()) === 0, 'existing build does not auto-open the SpecChooser');
    assert((await page.locator('.wb-artslots-acc .obs-acc-head').getAttribute('aria-expanded')) === 'false', 'Artifact slots accordion collapses after reload');
    assert((await page.locator('.wb-nether-acc .obs-acc-head').getAttribute('aria-expanded')) === 'false', 'Nether Stone accordion collapses after reload');
    assert((await page.locator('.wb-gem-props-acc .obs-acc-head').evaluateAll((els) => els.every((el) => el.getAttribute('aria-expanded') === 'false'))), 'gem Properties accordions collapse after reload');
    await page.locator('.wb-artslots-acc .obs-acc-head').click();
    await page.waitForTimeout(350);
    const reloadedEditor = norm(await page.locator('.wb-editor').innerText());
    assert(reloadedEditor.includes('Aegis Angel') && reloadedEditor.includes('Flesh Rot') && reloadedEditor.includes('Defense') && reloadedEditor.includes('Fireball'), 'creature/artifact trait/stat material/gem persisted after reload');
    assert(norm(await page.locator('.wb-tier-big').innerText()) === '15', 'Artifact tier persisted after reload');
    assert(/Tier 5/.test(norm(await page.locator('.wb-gem').first().innerText())) && /Fireball/.test(norm(await page.locator('.wb-gem').first().innerText())), 'gem1 Fireball tier 5 persisted after reload');

    // Duplicate gem tool + undo.
    await page.locator('.wb-gem').first().locator('button', { hasText: /Duplicate/ }).click();
    await waitStored(page, buildId, 'b.party[0].gems.length === 4');
    assert((await page.locator('.wb-gem').count()) === 4, 'gem Duplicate adds a fourth gem');
    await page.locator('.wb-head-undo button[aria-label="Undo last change"]').click();
    await waitStored(page, buildId, 'b.party[0].gems.length === 3');
    await page.waitForTimeout(400);

    // Add slot 2 creature for tool tests.
    const rail = (i) => page.locator(`.wb-rail-wrap .wb-rail-card[data-slot-index="${i}"] .wb-rail-main`);
    const undo = async () => {
      await page.locator('.wb-head-undo button[aria-label="Undo last change"]').click();
      await page.waitForTimeout(500);
    };
    await rail(1).click();
    await page.waitForSelector('.wb-empty-cta');
    await page.locator('.wb-empty-cta').click();
    await page.waitForSelector('.picker-modal');
    await page.locator('.picker-modal input[type=search]').fill('Asura Blooddrinker');
    await page.waitForTimeout(350);
    await page.locator('.picker-modal .picker-row', { hasText: 'Asura Blooddrinker' }).first().click();
    await page.waitForSelector('.picker-modal', { state: 'detached' });
    await page.waitForTimeout(350);
    await waitSaved(page);

    const openMenu = async () => {
      if ((await page.locator('.wb-menu').count()) === 0) await page.locator('.wb-more-trigger').click();
      await page.waitForSelector('.wb-menu');
    };
    const menuAction = async (label) => {
      await openMenu();
      await page.locator('.wb-menu .wb-menu-item', { hasText: label }).first().click();
      await page.waitForTimeout(200);
    };
    const targetSlot = async (slotNo) => {
      await page.locator('.wb-menu .wb-menu-group .wb-menu-item').filter({
        has: page.locator('.wb-menu-slotno', { hasText: new RegExp(`^${slotNo}$`) }),
      }).first().click();
      await page.waitForTimeout(250);
    };

    // Copy gear / Paste gear toolbar quick actions.
    await rail(0).click();
    await page.waitForTimeout(250);
    await page.locator('.wb-toolbar > .wb-tbtn', { hasText: 'Copy gear' }).click();
    await page.waitForTimeout(250);
    await rail(1).click();
    await page.waitForTimeout(250);
    await page.locator('.wb-toolbar > .wb-tbtn', { hasText: 'Paste gear' }).click();
    await waitStored(page, buildId, "b.party[1].artifact.typeId === 'sword' && b.party[1].artifactTraitId === 'trait:flesh-rot' && b.party[1].gems[0].spellId != null && b.party[1].creatureId === 'creature:asura-blooddrinker'");
    await page.waitForTimeout(350);
    await undo();
    await waitStored(page, buildId, "b.party[1].artifact.typeId === null && b.party[1].artifactTraitId === null");
    await page.waitForTimeout(350);

    // Copy slot / Paste slot.
    await rail(0).click(); await page.waitForTimeout(250);
    await openMenu();
    await page.locator('.wb-menu .wb-menu-item', { hasText: 'Copy slot' }).click();
    await page.waitForTimeout(300);
    await rail(1).click(); await page.waitForTimeout(250);
    await openMenu();
    const pasteSlotItem = page.locator('.wb-menu .wb-menu-item', { hasText: 'Paste slot' });
    assert(!(await pasteSlotItem.isDisabled()), 'Paste slot enabled after Copy slot');
    await pasteSlotItem.click();
    await waitStored(page, buildId, "b.party[1].creatureId === 'creature:aegis-angel' && b.party[1].artifact.typeId === 'sword'");
    await page.waitForTimeout(350);
    await undo();
    await waitStored(page, buildId, "b.party[1].creatureId === 'creature:asura-blooddrinker' && b.party[1].artifact.typeId === null");
    await page.waitForTimeout(350);

    // Duplicate to target -> Move -> Swap.
    await rail(0).click(); await page.waitForTimeout(250);
    await menuAction('Duplicate slot');
    await targetSlot('02');
    await waitStored(page, buildId, "b.party[1].creatureId === 'creature:aegis-angel' && b.party[1].artifact.typeId === 'sword'");
    await page.waitForTimeout(350);
    await undo();
    await waitStored(page, buildId, "b.party[0].creatureId === 'creature:aegis-angel' && b.party[1].creatureId === 'creature:asura-blooddrinker'");
    await page.waitForTimeout(350);
    await menuAction('Move to slot');
    await targetSlot('02');
    await waitStored(page, buildId, "b.party[0].creatureId === null && b.party[1].creatureId === 'creature:aegis-angel'");
    await page.waitForTimeout(350);
    await undo();
    await waitStored(page, buildId, "b.party[0].creatureId === 'creature:aegis-angel' && b.party[1].creatureId === 'creature:asura-blooddrinker'");
    await page.waitForTimeout(350);
    await menuAction('Swap with slot');
    await targetSlot('02');
    await waitStored(page, buildId, "b.party[0].creatureId === 'creature:asura-blooddrinker' && b.party[1].creatureId === 'creature:aegis-angel'");
    await page.waitForTimeout(350);
    await undo();
    await waitStored(page, buildId, "b.party[0].creatureId === 'creature:aegis-angel' && b.party[1].creatureId === 'creature:asura-blooddrinker'");
    await page.waitForTimeout(350);

    // Copy gear to target / Swap gear / Apply artifact to empty slots.
    await rail(0).click(); await page.waitForTimeout(200);
    await menuAction('Copy gear to slot');
    await targetSlot('02');
    await waitStored(page, buildId, "b.party[1].artifact.typeId === 'sword' && b.party[0].artifact.typeId === 'sword'");
    await page.waitForTimeout(350);
    await undo();
    await waitStored(page, buildId, "b.party[1].artifact.typeId === null && b.party[0].artifact.typeId === 'sword'");
    await page.waitForTimeout(350);
    await menuAction('Swap gear');
    await targetSlot('02');
    await waitStored(page, buildId, "b.party[0].artifact.typeId === null && b.party[1].artifact.typeId === 'sword'");
    await page.waitForTimeout(350);
    await undo();
    await waitStored(page, buildId, "b.party[0].artifact.typeId === 'sword' && b.party[1].artifact.typeId === null");
    await page.waitForTimeout(350);
    await menuAction('Apply artifact to empty slots');
    await waitStored(page, buildId, "b.party[1].artifact.typeId === 'sword' && b.party[1].artifactTraitId === 'trait:flesh-rot'");
    await page.waitForTimeout(350);
    await undo();
    await waitStored(page, buildId, "b.party[1].artifact.typeId === null && b.party[1].artifactTraitId === null");
    await page.waitForTimeout(350);

    // Reset gems / Clear gear / Clear slot.
    await menuAction('Reset gems');
    await waitStored(page, buildId, "b.party[0].gems.every(g => !g.spellId && !g.propertyIds.some(Boolean))");
    await page.waitForTimeout(350);
    await undo();
    await waitStored(page, buildId, "b.party[0].gems[0].spellId != null");
    await page.waitForTimeout(350);
    await menuAction('Clear gear');
    await waitStored(page, buildId, "b.party[0].artifact.typeId === null && b.party[0].artifactTraitId === null && b.party[0].gems[0].spellId == null");
    await page.waitForTimeout(350);
    await undo();
    await waitStored(page, buildId, "b.party[0].artifact.typeId === 'sword' && b.party[0].gems[0].spellId != null");
    await page.waitForTimeout(350);
    await menuAction('Clear slot');
    await waitStored(page, buildId, "b.party[0].creatureId === null && b.party[0].artifact.typeId === null");
    await page.waitForTimeout(350);
    await undo();
    await waitStored(page, buildId, "b.party[0].creatureId === 'creature:aegis-angel' && b.party[0].artifact.typeId === 'sword' && b.party[0].gems[0].spellId != null");
    ok('workbench fresh: first-run SpecChooser skip persistence, wide creature picker + relevance/highlight/full text + side preview + Use & choose next, fusion section routes to Fusion Board, artifact accordion/tier presets/trait picker, gem picker recommended/why/facets/sort + properties accordion, checks drawer jump/quick fix/scope/severity, persistent gear, duplicate gem, toolbar/slot/gear tools with undo/redo');
    await context.close();
  }

  // ---------------------------------------------------------------- first-run SpecChooser (Esc/skip persistence + choose path)
  if (want('spec-chooser')) {
    const { context, page } = await newPage({ width: 1440, height: 1000 });
    await gotoHome(page);
    await page.locator('.home-head-actions .home-new-btn').click();
    await page.waitForSelector('.fsc-panel');
    await page.waitForTimeout(300);
    assert(norm(await page.locator('.fsc-panel .fsc-title').innerText()) === 'Choose specialization', 'first-run New build opens the Choose specialization modal');
    assert(/Sets your team rules, perks and advisor/i.test(norm(await page.locator('.fsc-panel .fsc-sub').innerText())), 'SpecChooser subtitle explains rules/perks/advisor');
    const buildId = page.url().split('/build/')[1].split('/')[0];
    const fscChips = (await page.locator('.fsc-panel .fsc-filter').allInnerTexts()).map(norm);
    assert(fscChips.length === 4 && fscChips.join('|') === 'All 43|Starter 42|Advanced 3|Challenge 2', `SpecChooser filter chips + counts: ${fscChips.join(' | ')}`);
    const allSpecs = await page.locator('.fsc-panel .fsc-card').count();
    assert(allSpecs === 43, `SpecChooser lists every specialization (${allSpecs})`);
    assert(/43 specializations/.test(norm(await page.locator('.fsc-panel .fsc-count').innerText())), 'SpecChooser status reports specialization count');
    // Filter chips + search + detail panel.
    await page.locator('.fsc-panel .fsc-filter', { hasText: 'Challenge' }).click();
    await page.waitForTimeout(300);
    assert((await page.locator('.fsc-panel .fsc-card').count()) === 2, 'Challenge filter shows 2 specs');
    await page.locator('.fsc-panel .fsc-filter', { hasText: 'Advanced' }).click();
    await page.waitForTimeout(300);
    assert((await page.locator('.fsc-panel .fsc-card').count()) === 3, 'Advanced filter shows 3 specs');
    await page.locator('.fsc-panel .fsc-filter', { hasText: /^All/ }).click();
    await page.waitForTimeout(250);
    await page.locator('.fsc-panel .fsc-search-input').fill('Evoker');
    await page.waitForTimeout(300);
    assert((await page.locator('.fsc-panel .fsc-card').count()) === 1 && /Evoker/.test(norm(await page.locator('.fsc-panel .fsc-card').innerText())), 'SpecChooser search narrows to Evoker');
    await page.locator('.fsc-panel .fsc-card-pick').first().click();
    await page.waitForTimeout(300);
    assert((await page.locator('.fsc-panel .fsc-card.is-selected').count()) === 1 && norm(await page.locator('.fsc-panel .fsc-detail-name').innerText()) === 'Evoker', 'selecting a card highlights it and updates the detail panel');
    assert(/Evoker selected/.test(norm(await page.locator('.fsc-panel .fsc-foot-left').innerText())), 'footer status names the selected spec');
    const chooseBtn = page.locator('.fsc-panel .fsc-foot .fsc-choose-btn');
    assert(/Choose Evoker/.test(norm(await chooseBtn.innerText())) && !(await chooseBtn.isDisabled()), 'footer choose button names the selected specialization');
    // Esc on first-run persists skip.
    await page.locator('.fsc-panel .fsc-close').click();
    await page.waitForSelector('.fsc-layer', { state: 'detached' });
    await page.waitForSelector('.wb-empty-step0');
    await page.waitForFunction(({ key, id }) => {
      try { return JSON.parse(localStorage.getItem(key) || '[]').some((b) => b.id === id); } catch { return false; }
    }, { key: STORE_KEY, id: buildId }, { timeout: 5000 });
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('.wb-head');
    await page.waitForTimeout(350);
    assert((await page.locator('.fsc-layer').count()) === 0 && (await page.locator('.wb-empty-step0').count()) === 1, 'close/skip persists per build and leaves the Step 1 specialization CTA');
    // Reopen via the empty-slot CTA, search, select and choose.
    await page.locator('.wb-empty-step0').click();
    await page.waitForSelector('.fsc-panel');
    await page.locator('.fsc-panel .fsc-search-input').fill('Evoker');
    await page.waitForTimeout(300);
    assert((await page.locator('.fsc-panel .fsc-card').count()) === 1, 'reopened SpecChooser searches to Evoker');
    await page.locator('.fsc-panel .fsc-card-pick').first().click();
    await page.waitForTimeout(200);
    await page.locator('.fsc-panel .fsc-foot .fsc-choose-btn').click();
    await page.waitForSelector('.fsc-layer', { state: 'detached' });
    await page.waitForSelector('.team-panel');
    await page.waitForTimeout(350);
    assert((await page.locator('.wb-spec-chip .wb-spec-chip-label').innerText()) === 'Evoker', 'choosing a specialization updates the header chip');
    assert((await page.locator('.team-spec-name').innerText()) === 'Evoker', 'choosing lands in Team & rules with the selected specialization');
    await waitSaved(page);
    assert((await readStoredBuild(page, buildId))?.specializationId === 'spec:evoker', 'chosen specialization persists locally');
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('.wb-head');
    await page.waitForTimeout(350);
    assert((await page.locator('.fsc-layer').count()) === 0 && (await page.locator('.wb-spec-chip .wb-spec-chip-label').innerText()) === 'Evoker', 'existing specialization does not reopen the chooser after reload');
    await shot(page, '10b-spec-chooser-workbench', false);
    ok('SpecChooser first-run: modal, 4 filter chips/43 cards, search/detail, Esc/skip persists per build, Step 1 CTA reopens, choose lands Team & rules + header chip persists');
    await context.close();
  }

  // ---------------------------------------------------------------- Fusion Board route (?slot sync, search/highlight, shelf, assign/undo, preview)
  if (want('fusion-board')) {
    const { context, page } = await newPage({ width: 1440, height: 1000 }, { seedBuilds: [MAIN_BUILD] });
    await openSavedBuildFromHome(page, MAIN_BUILD.name);
    const slot1FusionLink = page.locator('.wb-sec[data-wb-anchor="fusion"] a', { hasText: 'Open Fusion Board' }).first();
    const fusionHref = await slot1FusionLink.getAttribute('href');
    assert(fusionHref === `#/build/${MAIN_BUILD.id}/fusion?slot=1`, `Workbench fusion prompt links to Fusion Board route for Slot 01: ${fusionHref}`);
    await slot1FusionLink.click();
    await page.waitForSelector('.fusion-page .fz-board');
    await page.waitForTimeout(500);
    assert(page.url().includes(`/build/${MAIN_BUILD.id}/fusion?slot=1`), `Fusion Board route opens with ?slot=1: ${page.url()}`);
    assert(norm(await page.locator('.fz-title').innerText()) === 'Fusion Board', 'Fusion Board heading present');
    assert(/6 pairs . saved automatically/.test(norm(await page.locator('.fz-save-status').innerText())), `Fusion save status shows 6 pairs autosaved: ${norm(await page.locator('.fz-save-status').innerText())}`);
    assert(await page.locator('.fz-undo-btn').isDisabled(), 'Undo starts disabled');
    assert((await page.locator('.fz-rail .fz-slot').count()) === 6 && (await page.locator('.fz-slot-hit').count()) === 6, 'slot rail lists 6 slots with hit targets');
    assert((await page.locator('.fz-slot.is-active').getAttribute('aria-label') || norm(await page.locator('.fz-slot.is-active').innerText())).length > 0, 'focused slot marked active');

    // ?slot sync: click slot 2 updates query param + focus.
    await page.locator('.fz-slot-hit').nth(1).click();
    await page.waitForTimeout(350);
    assert(page.url().includes('slot=2'), `clicking Slot 02 syncs ?slot=2: ${page.url()}`);
    assert((await page.locator('.fz-slot').nth(1).getAttribute('class')).includes('is-active'), 'Slot 02 becomes the active rail slot');
    assert(/Diamond Paragon/.test(norm(await page.locator('.fz-slot').nth(1).innerText())), 'Slot 02 has the fixture Diamond Paragon primary');

    // Candidate browser: 1,362 creatures, shelf, trait-text search with highlight + full text.
    const totalCandText = norm(await page.locator('.fz-result-count').innerText());
    assert(totalCandText === '1,362 creatures', `candidate browser lists all creatures: ${totalCandText}`);
    assert((await page.locator('.fz-shelf .fz-shelf-card').count()) >= 3, 'recommended shelf renders a row of suggested partners');
    assert(/Recommended partners for Slot 02/i.test(await page.locator('.fz-shelf').getAttribute('aria-label') || ''), 'recommended shelf is scoped to the focused slot');
    const shelfNames = (await page.locator('.fz-shelf .fz-shelf-name').allInnerTexts()).map(norm);
    assert(shelfNames.length >= 3 && shelfNames.every((n) => n.length > 0), `recommended shelf names candidates: ${shelfNames.join(' | ')}`);
    const searchInput = page.locator('.fz-search-input');
    await searchInput.fill('burning');
    await page.waitForTimeout(450);
    const burningCount = await page.locator('.fz-cand').count();
    assert(burningCount > 0 && burningCount < 200, `search "burning" narrows candidates (${burningCount})`);
    assert((await page.locator('.fz-auto-badge').count()) === 1 && /^auto$/i.test(norm(await page.locator('.fz-auto-badge').innerText())), 'search auto-switches sort to Relevance');
    assert((await page.locator('.fz-sort-select').inputValue()) === 'relevance', 'sort select reflects auto relevance');
    assert((await page.locator('.fz-result-count').innerText()).includes('matches'), `result count reports matches while filtering: ${norm(await page.locator('.fz-result-count').innerText())}`);
    assert((await page.locator('.fz-cand .obs-hl').count()) >= 1, 'search hits are highlighted with obs-hl');
    const firstCandTrait = page.locator('.fz-cand .fz-cand-trait-text').first();
    const fullTrait = norm(await firstCandTrait.innerText());
    const traitStyle = await firstCandTrait.evaluate((el) => ({ clamp: getComputedStyle(el).webkitLineClamp, overflow: getComputedStyle(el).overflow }));
    assert(fullTrait.length > 30 && traitStyle.clamp === 'none', `candidate rows show full unclamped trait text: clamp=${traitStyle.clamp}`);
    await shot(page, '10c-fusion-board-desktop', false);

    // Filters: class / family / theme + clear.
    await page.locator('.fz-search-clear').click();
    await page.waitForTimeout(350);
    const klassSelect = page.locator('.fz-filters select[aria-label="Filter by class"]');
    await klassSelect.selectOption('Chaos');
    await page.waitForTimeout(350);
    const chaosCount = await page.locator('.fz-cand').count();
    assert(chaosCount > 0 && chaosCount < 1362, `class filter narrows candidates (${chaosCount})`);
    await klassSelect.selectOption('');
    const familySelect = page.locator('.fz-filters select[aria-label="Filter by family"]');
    assert((await familySelect.locator('option').count()) > 100, 'family filter lists all families');
    await familySelect.selectOption('Abomination');
    await page.waitForTimeout(350);
    const abomCount = await page.locator('.fz-cand').count();
    assert(abomCount > 0 && abomCount < 1362, `family filter narrows candidates (${abomCount})`);
    assert((await page.locator('.fz-cand meta, .fz-cand').first().innerText()).includes('Abomination'), 'family filter results all show Abomination');
    await familySelect.selectOption('');
    const themeSelect = page.locator('.fz-filters select[aria-label="Filter by theme"]');
    const themeOptions = (await themeSelect.locator('option').allInnerTexts()).map(norm);
    for (const t of ['Burning', 'Poison', 'Bleed', 'Frozen', 'Debuffs', 'Dodge', 'Barrier', 'Minions']) {
      assert(themeOptions.includes(t), `theme filter includes ${t}`);
    }
    await themeSelect.selectOption('');
    await page.waitForTimeout(200);

    // Fuse via candidate row, toast/undo, preview full fused trait/stats/class, merge animation.
    await searchInput.fill('Abomination Brute');
    await page.waitForTimeout(400);
    const abomRow = page.locator('.fz-cand', { hasText: 'Abomination Brute' }).first();
    await abomRow.waitFor();
    assert((await page.locator('.fz-cand').count()) === 1, 'search narrows to one creature');
    const abomTrait = norm(await abomRow.locator('.fz-cand-trait-text').innerText());
    assert(/After an enemy is afflicted with either Weak or Vulnerable/i.test(abomTrait), 'candidate row shows full Flesh Rot trait text');
    await abomRow.locator('.fz-cand-fuse').click();
    await page.waitForSelector('.fz-toast', { timeout: 4000 });
    const mergeSeen = await page.waitForSelector('.fz-preview.is-merging', { timeout: 1500 }).then(() => true).catch(() => false);
    await waitStored(page, MAIN_BUILD.id, "b.party[1].fusionId === 'creature:abomination-brute'");
    assert(mergeSeen, 'assigning a partner triggers the merge animation class on the preview');
    const toastText = norm(await page.locator('.fz-toast').innerText());
    assert(/Slot 02 fused with Abomination Brute/.test(toastText) && (await page.locator('.fz-toast-undo').count()) === 1, `assign toast offers Undo: ${toastText}`);
    const previewText = norm(await page.locator('.fz-preview').innerText());
    assert(/Fused trait/i.test(previewText) && /Flesh Rot/i.test(previewText) && /After an enemy is afflicted with either Weak or Vulnerable/i.test(previewText), `preview shows full fused trait text: ${previewText.slice(0, 260)}`);
    assert((await page.locator('.fz-fused-trait .obs-trait-text').count()) === 1, 'preview renders fused TraitBlock');
    assert((await page.locator('.fz-stats-block').count()) === 1 && /Health|Attack|Defense/.test(norm(await page.locator('.fz-stats-block').innerText())), 'preview renders fused averaged base stats');
    assert(/Class/i.test(previewText) && /Abomination Brute/.test(previewText), 'preview includes class derivation + partner');
    assert((await page.locator('.fz-preview .fz-pv-undo').count()) === 1, 'preview footer exposes Undo available');
    assert((await page.locator('.fz-slot.is-active .fz-slot-trait').innerText()) === 'Flesh Rot', 'rail slot shows fused trait name');
    assert(!(await page.locator('.fz-undo-btn').isDisabled()), 'header Undo becomes enabled after assignment');
    await shot(page, '10c-fusion-board-assigned', false);

    // Toast Undo restores.
    await page.locator('.fz-toast-undo').click();
    await page.waitForFunction(() => /Undid last change/.test(document.querySelector('.fz-toast')?.textContent || ''), null, { timeout: 4000 });
    await waitStored(page, MAIN_BUILD.id, 'b.party[1].fusionId === null');
    assert(/No partner/i.test(norm(await page.locator('.fz-slot').nth(1).innerText())), 'toast Undo clears the partner');
    assert((await page.locator('.fz-preview .fz-pv-undo-flat').innerText()).includes('6 pairs live'), 'preview footer shows live pair count after undo');

    // Re-assign and use header Undo.
    const abomRow2 = page.locator('.fz-cand', { hasText: 'Abomination Brute' }).first();
    await abomRow2.locator('.fz-cand-pick').click();
    await waitStored(page, MAIN_BUILD.id, "b.party[1].fusionId === 'creature:abomination-brute'");
    await page.waitForTimeout(350);
    await page.locator('.fz-undo-btn').click();
    await page.waitForFunction(() => /Undid last change/.test(document.querySelector('.fz-toast')?.textContent || ''), null, { timeout: 4000 });
    await waitStored(page, MAIN_BUILD.id, 'b.party[1].fusionId === null');
    await page.waitForTimeout(350);

    // Re-assign, then inspect fused stats/effective class in Edit and section 02 link.
    await page.locator('.fz-cand', { hasText: 'Abomination Brute' }).first().locator('.fz-cand-pick').click();
    await waitStored(page, MAIN_BUILD.id, "b.party[1].fusionId === 'creature:abomination-brute'");
    await page.waitForTimeout(400);
    await gotoRoute(page, `/build/${MAIN_BUILD.id}`);
    await page.waitForSelector('.wb-slot-editor');
    await page.waitForTimeout(350);
    await page.locator('.wb-rail-wrap .wb-rail-card[data-slot-index="1"] .wb-rail-main').click();
    await page.waitForTimeout(350);
    assert(norm(await page.locator('.wb-ed-name').innerText()) === 'Diamond Paragon', 'Slot 02 selected in workbench');
    const fusedSection = page.locator('.wb-sec[data-wb-anchor="fusion"]');
    const fusedText = norm(await fusedSection.innerText());
    assert(fusedText.includes('Abomination Brute') && /Fused trait/i.test(fusedText) && /Flesh Rot/i.test(fusedText) && /Effective class/i.test(fusedText) && /Death/i.test(fusedText) && /inherited from partner/i.test(fusedText), `Workbench fusion section shows partner, full fused trait and effective class: ${fusedText.slice(0, 320)}`);
    assert((await fusedSection.locator('a', { hasText: 'Edit in Fusion Board' }).getAttribute('href')) === `#/build/${MAIN_BUILD.id}/fusion?slot=2`, 'Edit in Fusion Board links back to the focused slot');
    const creatureTags = norm(await page.locator('.wb-creature-info').innerText());
    assert(/Death/.test(creatureTags) && /from Abomination Brute/.test(creatureTags), `creature header shows fusion class source: ${creatureTags}`);
    const statsAria = await page.locator('.wb-stats').getAttribute('aria-label');
    assert(/fused base stats, averaged with Abomination Brute/.test(statsAria || ''), `fused stats grid is labelled averaged: ${statsAria}`);
    assert(/Averaged base stats/i.test(norm(await page.locator('.wb-fusion-foot .wb-avg-mini').innerText())), 'fusion foot shows averaged base stats summary');
    ok('Fusion Board: route + ?slot focus sync, search across trait text with obs-hl + auto relevance + full text, class/family/theme filters, recommended shelf, Fuse assigns partner, merge animation, preview fused trait/stats/class, toast + header Undo, Workbench fused stats/class link');
    await context.close();
  }

  // ---------------------------------------------------------------- import share code / file drop zone
  if (want('import-share')) {
    if (!sharedCode) {
      const tmp = await newPage({ width: 1440, height: 1000 }, { seedBuilds: [MAIN_BUILD] });
      await gotoHome(tmp.page);
      await tmp.page.locator('.build-card').first().locator('.card-menu-trigger').click();
      await tmp.page.locator('.card-menu-pop .card-menu-item', { hasText: 'Share' }).click();
      await tmp.page.waitForSelector('.modal-card .share-modal');
      const vals = await tmp.page.locator('.modal-card textarea').evaluateAll((els) => els.map((e) => e.value));
      sharedCode = vals.find((v) => v.startsWith('SA1')) || '';
      await tmp.context.close();
    }
    assert(sharedCode.length > 200, 'share code available for import');
    const { context, page } = await newPage({ width: 1440, height: 1000 });
    await gotoHome(page);
    await page.locator('.home-head-actions .home-import-btn').click();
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

﻿  // ---------------------------------------------------------------- Numbers cockpit: auto-pick, scenario picker, replay, logs, coverage, settings
  if (want('numbers')) {
    const { context, page } = await newPage({ width: 1440, height: 1000 }, { seedBuilds: [MAIN_BUILD] });
    await gotoRoute(page, `/build/${MAIN_BUILD.id}/numbers`);
    await page.waitForSelector('.numbers-page .numbers-hero');
    await page.waitForTimeout(550);
    assert((await page.locator('.numbers-page .numbers-context').count()) === 1, 'Numbers renders the scenario/context cockpit strip');
    assert(/Plan checks: legal/i.test(norm(await page.locator('.numbers-page .numbers-checks').innerText())), 'Numbers shows legal plan checks line');
    const sourceChip = page.locator('.numbers-source-chip');
    assert((await sourceChip.count()) === 1 && /Auto-picked/i.test(norm(await sourceChip.innerText())), `fresh Numbers auto-picks a scenario (${norm(await sourceChip.innerText())})`);
    const triggerText = norm(await page.locator('.numbers-context-trigger').innerText());
    assert(triggerText.length > 4 && !/Training Dummy/i.test(triggerText), `auto-picked scenario context: ${triggerText.slice(0, 200)}`);
    const why = page.locator('.numbers-why');
    assert((await why.count()) === 1 && /Why this scenario\?/i.test(norm(await why.locator('summary').innerText())), 'Why this scenario accordion present');
    await why.locator('summary').click();
    await page.waitForTimeout(200);
    assert((await why.locator('li').count()) >= 1 && norm(await why.locator('li').first().innerText()).length > 8, `Why this scenario lists auto-pick reasons: ${norm(await why.locator('li').first().innerText())}`);
    const compareHref = await page.locator('.numbers-context-compare').getAttribute('href');
    assert(compareHref.startsWith(`#/build/${MAIN_BUILD.id}/compare?b=`) && /[?&]s=/.test(compareHref) && /[?&]set=/.test(compareHref), `Compare in this scenario link carries build + settings + scenario set: ${(compareHref || '').slice(0, 100)}`);
    assert((await page.locator('.numbers-context-meta').innerText()).includes('5 turns') && /Benchmark gear/.test(norm(await page.locator('.numbers-context-meta').innerText())), 'context strip shows horizon + gear mode');
    assert((await page.locator('.numbers-page .numbers-hero .obs-tile').count()) === 6, 'Numbers shows six hero StatTiles');
    const heroLabels = (await page.locator('.numbers-hero-tile .obs-tile-label').allInnerTexts()).map((t) => norm(t).toLowerCase());
    assert(heroLabels.some((l) => /damage/.test(l)) && heroLabels.some((l) => /survivability/.test(l)) && heroLabels.some((l) => /consistency/.test(l)) && heroLabels.some((l) => /statuses/.test(l)) && heroLabels.some((l) => /speed/.test(l)), `hero tiles cover damage/survivability/consistency/statuses/speed: ${heroLabels.join(' | ')}`);
    const modeledValue = norm(await page.locator('.numbers-hero-tile', { hasText: 'Consistency' }).locator('.obs-count').innerText());
    assert(/\d/.test(modeledValue), `hero tile shows computed value (${modeledValue})`);
    assert((await page.locator('.numbers-timeline-panel').count()) === 1 && /Battle timeline/i.test(norm(await page.locator('.numbers-timeline-panel').innerText())), 'Battle timeline panel rendered');
    assert((await page.locator('.numbers-timeline-panel button.numbers-tl-dot').count()) > 0 && (await page.locator('.numbers-timeline-panel .numbers-tl-row').count()) >= 2 && (await page.locator('.numbers-timeline-panel .numbers-tl-lane').count()) >= 2, 'Battle timeline has turn bands, event dots and combatant lanes');
    assert(/simulated/i.test(norm(await page.locator('.numbers-timeline-panel .replay-sim-badge').innerText())), 'timeline carries Simulated badge');
    const tabs = page.locator('.numbers-tabsbar .obs-tab');
    assert((await tabs.count()) === 5, 'Numbers has 5 tabs: Breakdown, Replay, Log, Advisor, Coverage');
    assert((await page.locator('#numbers-tab-tab-breakdown').getAttribute('aria-selected')) === 'true', 'Breakdown is the default tab');
    assert((await page.locator('#numbers-panel-breakdown .numbers-turn-table tbody tr').count()) >= 1 && (await page.locator('#numbers-panel-breakdown .numbers-party-table tbody tr').count()) === 6, 'Breakdown renders per-turn table + six party rows');
    assert((await page.locator('#numbers-panel-breakdown .numbers-enemies-panel').count()) === 1, 'Breakdown renders enemies panel');
    await shot(page, '11-numbers-desktop', true);
    ok('Numbers cockpit: auto-picked scenario + Why reasons, context meta, 6 hero StatTiles, Battle timeline lanes/dots, 5 tabs default Breakdown (turns/party/enemies)');

    // Timeline click switches to Replay at that event; RNG/control playback.
    await page.locator('.numbers-timeline-panel button.numbers-tl-dot').nth(2).click();
    await page.waitForSelector('#numbers-panel-replay .replay-panel');
    await page.waitForTimeout(350);
    assert((await page.locator('#numbers-tab-tab-replay').getAttribute('aria-selected')) === 'true', 'clicking a timeline event switches to the Replay tab');
    const replayPanel = page.locator('#numbers-panel-replay .replay-panel');
    const replayText = norm(await replayPanel.innerText());
    assert(/Battle replay/i.test(replayText) && /Simulated/i.test(replayText) && /Expected simulated run/i.test(replayText), `Replay panel shows simulated badge + mode: ${replayText.slice(0, 180)}`);
    assert(/Event 3 \//.test(norm(await replayPanel.locator('.replay-event-pos').innerText()).replace(/^.*?(Event \d+ \/ \d+).*$/, '$1')) || /Event 3 \//.test(norm(await replayPanel.innerText())), 'timeline click opens replay at Event 3');
    const rngBtns = replayPanel.locator('.replay-rng-btn');
    assert((await rngBtns.allInnerTexts()).map(norm).join('|') === 'Expected|Best|Worst', 'Replay exposes Expected/Best/Worst RNG modes');
    await rngBtns.nth(1).click();
    await page.waitForTimeout(250);
    assert((await replayPanel.getAttribute('data-rng')) === 'best' && /Best-case simulated run/i.test(norm(await replayPanel.innerText())), 'Best RNG mode switches replay trace');
    await rngBtns.nth(0).click();
    await page.waitForTimeout(250);
    assert((await replayPanel.getAttribute('data-rng')) === 'expected', 'Expected RNG mode restores');
    const posBefore = norm(await replayPanel.locator('.replay-event-pos').innerText());
    await replayPanel.locator('.replay-ctl-btn[aria-label="Next event"]').click();
    await page.waitForTimeout(250);
    const posAfter = norm(await replayPanel.locator('.replay-event-pos').innerText());
    assert(posAfter !== posBefore && /Event \d+ \/ \d+/.test(posAfter), `Next event steps replay position (${posBefore} -> ${posAfter})`);
    await replayPanel.locator('.replay-ctl-btn[aria-label="Previous event"]').click();
    await page.waitForTimeout(200);
    assert(norm(await replayPanel.locator('.replay-event-pos').innerText()) === posBefore, 'Previous event steps back');
    await replayPanel.locator('.replay-speed-btn', { hasText: '2×' }).click();
    await page.waitForTimeout(150);
    assert((await replayPanel.locator('.replay-speed-btn', { hasText: '2×' }).getAttribute('aria-pressed')) === 'true', 'replay speed 2× selects');
    await replayPanel.locator('.replay-ctl-play').click();
    await page.waitForTimeout(300);
    assert((await replayPanel.locator('.replay-ctl-play').getAttribute('aria-label')) === 'Pause replay' || /is-playing/.test(await replayPanel.locator('.replay-ctl-play').getAttribute('class') || ''), 'Play button toggles playback state');
    await replayPanel.locator('.replay-ctl-play').click();
    await page.waitForTimeout(200);
    assert((await replayPanel.locator('.replay-ctl-play').getAttribute('aria-label')) === 'Play replay', 'Pause stops playback');
    // Scrub dot + replay assumptions handoff to Coverage.
    const dots = replayPanel.locator('.replay-tl-dots .replay-dot');
    assert((await dots.count()) > 3, 'replay timeline renders event dots');
    await dots.nth(1).click();
    await page.waitForTimeout(250);
    assert(/Event 2 \//.test(norm(await replayPanel.locator('.replay-event-pos').innerText())), 'clicking replay timeline dot seeks Event 2');
    await replayPanel.locator('.replay-assumptions-link').click();
    await page.waitForTimeout(300);
    assert((await page.locator('#numbers-tab-tab-coverage').getAttribute('aria-selected')) === 'true', 'Replay Coverage & assumptions link opens Coverage tab');
    ok('Numbers replay tab: timeline event opens replay at beat, Expected/Best/Worst RNG switch, step/play/pause/speed/scrub controls, assumptions handoff');

    // Coverage tab: tiers, modeled gaps, assumption ids, enemy coverage, documented notes.
    const covPanel = page.locator('#numbers-panel-coverage');
    const playerTiers = covPanel.locator('.numbers-cov-tiers').first();
    assert((await playerTiers.locator('.numbers-cov-tier').count()) === 3, 'Coverage tab renders three player clause tiers');
    const tierLabels = (await playerTiers.locator('.numbers-cov-tier .numbers-cov-tier-label').allInnerTexts()).map((t) => norm(t).toLowerCase());
    assert(tierLabels.join('|') === 'exact|approx|unmodeled', `coverage tier labels exact/approx/unmodeled: ${tierLabels.join(' | ')}`);
    const covText = norm(await covPanel.innerText());
    assert(/Modeled coverage & gaps/i.test(covText) && /Assumption ids/i.test(covText), 'Coverage panel lists gaps + assumption ids');
    assert((await covPanel.locator('.numbers-enemy-coverage').count()) === 1 && /Enemy coverage & gaps/i.test(norm(await covPanel.locator('.numbers-enemy-coverage').innerText())) && /Enemy-side modeling/i.test(norm(await covPanel.locator('.numbers-enemy-coverage').innerText())), 'Enemy coverage & gaps section rendered');
    assert((await covPanel.locator('.numbers-scenario-notes').count()) === 1, 'Coverage tab includes scenario notes');
    ok('Numbers Coverage tab: exact/approx/unmodeled tiers, modeled gaps + assumption ids, enemy coverage & gaps, scenario notes');

    // Log + Advisor tabs.
    await page.locator('#numbers-tab-tab-log').click();
    await page.waitForTimeout(250);
    const logPanel = page.locator('#numbers-panel-log');
    const logLines = await logPanel.locator('.numbers-log-line').count();
    assert(logLines > 0 && /Simulated turn log/i.test(norm(await logPanel.innerText())), `Log tab lists simulated lines (${logLines})`);
    await logPanel.locator('input[aria-label="Filter simulated turn log"]').fill('turn');
    await page.waitForTimeout(250);
    const filteredLogCount = await logPanel.locator('.numbers-log-line').count();
    assert(filteredLogCount <= logLines && filteredLogCount > 0, 'log filter narrows lines');
    await logPanel.locator('input[aria-label="Filter simulated turn log"]').fill('zzzz-no-match');
    await page.waitForTimeout(250);
    assert((await logPanel.locator('.numbers-log-line').count()) === 0 && (await logPanel.locator('.numbers-log-empty').count()) === 1, 'log filter shows empty state');
    await logPanel.locator('.search-clear').click();
    await page.waitForTimeout(200);
    await page.locator('#numbers-tab-tab-advisor').click();
    await page.waitForTimeout(300);
    const advisorPanel = page.locator('#numbers-panel-advisor');
    assert((await advisorPanel.locator('.numbers-advisor-strip').count()) === 1, 'Advisor tab renders measured next-steps strip');
    assert(/Advisor . measured next steps/i.test(norm(await advisorPanel.innerText())), 'Advisor strip title present');
    assert((await advisorPanel.locator('.numbers-advisor-open').getAttribute('href')) === `#/build/${MAIN_BUILD.id}`, 'Advisor strip links back to Edit');
    assert(/From this simulation run only/i.test(norm(await advisorPanel.innerText())), 'Advisor strip explains local simulation evidence');
    ok('Numbers Log tab filter/empty state + Advisor tab measured next-steps strip');

    // Scenario picker: modal basics + Gate D10 + handoff to Compare.
    await page.locator('.numbers-context-trigger').click();
    await verifyScenarioPickerBasics(page, 'Numbers scenario picker');
    ok('scenario picker: Quick presets, library categories/counts, profile-only blocked, Gate proxy/Avatar-backed labels');
    await applyLibraryScenario(page, { categoryText: 'Gate of the Gods', difficulty: '10', cardNamePart: 'Difficulty 10' });
    await page.locator('#numbers-tab-tab-breakdown').click();
    await page.waitForTimeout(500);
    const gateSource = norm(await page.locator('.numbers-source-chip').innerText());
    assert(/Picked|Selected manually/i.test(gateSource) && (await page.locator('.numbers-autopick-reset').count()) === 1, `manual scenario selection updates source chip + Auto-pick reset (${gateSource})`);
    const gateTrigger = norm(await page.locator('.numbers-context-trigger').innerText());
    assert(/Gate of the Gods/.test(gateTrigger) && /Difficulty 10/i.test(gateTrigger), `Numbers trigger shows Gate D10: ${gateTrigger.slice(0, 240)}`);
    assert(/Difficulty 10|D10|Lv 1500/.test(gateTrigger), 'Numbers trigger reflects Gate difficulty 10 / enemy level 1500');
    assert((await page.locator('.numbers-enemies-panel').count()) === 1, 'Gate enemies panel rendered');
    assert((await page.locator('.numbers-enemies-panel tbody tr').count()) === 6, 'Gate enemies list has six enemies');
    const gateEnemyText = norm(await page.locator('.numbers-enemies-panel').innerText());
    assert(/Gate god|Avatar-backed/i.test(gateEnemyText) && /Proxy stats/i.test(gateEnemyText) && /Boss/i.test(gateEnemyText), 'Gate enemy table marks proxy/boss tags');
    assert(/1,500/.test(gateEnemyText), 'Gate D10 enemy level shown in enemy table');
    const gateEnemyNote = norm(await page.locator('.numbers-enemy-note').innerText());
    assert(/Gate of the Gods/.test(gateEnemyNote) && /32-creature pool/i.test(gateEnemyNote) && /65% indirect DR/i.test(gateEnemyNote) && /Reflection/i.test(gateEnemyNote) && /approximations/i.test(gateEnemyNote), `Gate enemy note explains proxy pool, indirect DR, Reflection and approximations: ${gateEnemyNote.slice(0, 300)}`);
    const gateHeroLabels = (await page.locator('.numbers-hero-tile .obs-tile-label').allInnerTexts()).map((t) => norm(t).toLowerCase());
    assert(gateHeroLabels.some((l) => l.includes('damage to clear')) && gateHeroLabels.some((l) => l.includes('turns to clear')), `Gate uses clear-aware hero labels: ${gateHeroLabels.join(' | ')}`);
    assert(!gateHeroLabels.some((l) => l.includes('time to kill')), 'clear scenario does not show dummy Time to kill label');
    await shot(page, '11b-numbers-gate-desktop', true);
    {
      const gateCompareHref = await page.locator('.numbers-context-compare').getAttribute('href');
      assert(gateCompareHref.startsWith(`#/build/${MAIN_BUILD.id}/compare?b=`) && /[?&]s=/.test(gateCompareHref) && /[?&]set=/.test(gateCompareHref), `Gate Compare link carries settings + scenario set: ${(gateCompareHref || '').slice(0, 120)}`);
      const comparePage = await context.newPage();
      await comparePage.goto(`${BASE}${gateCompareHref}`, { waitUntil: 'networkidle' });
      await comparePage.waitForSelector('.compare-page');
      await comparePage.waitForFunction(() => document.querySelectorAll('.compare-chip').length === 1 && document.querySelectorAll('.compare-arena-col').length === 1 && document.querySelectorAll('.compare-scenario-tab').length >= 2, null, { timeout: 20000 });
      await comparePage.waitForTimeout(1200);
      const cpHref = await comparePage.url();
      assert(cpHref.includes(`#/build/${MAIN_BUILD.id}/compare?b=mine:${MAIN_BUILD.id}`) && /[?&]s=/.test(cpHref) && /[?&]set=/.test(cpHref), `Numbers Compare link keeps build + settings + scenario set: ${cpHref.slice(0, 180)}`);
      const cpTitles = (await comparePage.locator('.compare-chip .compare-chip-title').allInnerTexts()).map(norm);
      assert(cpTitles.length === 1 && cpTitles[0] === MAIN_BUILD.name, 'Numbers Compare link compares the saved build');
      assert(norm(await comparePage.locator('.compare-set-mode').innerText()) === 'Custom set', 'Numbers Compare link uses a custom scenario set');
      const cpTabs = (await comparePage.locator('.compare-scenario-tab').allInnerTexts()).map(norm);
      assert(cpTabs.some((t) => /Gate of the Gods/i.test(t) && /D10|Difficulty 10|Lv 1500/i.test(t)), `Compare link includes the Gate D10 scenario: ${cpTabs.join(' | ')}`);
      assert(cpTabs.some((t) => /Training Dummy/i.test(t)) && cpTabs.some((t) => /Enemy attack benchmark/i.test(t)), 'Compare link keeps Dummy + Enemy attack alongside Gate');
      assert(/Using settings from this link/i.test(norm(await comparePage.locator('.compare-link-banner').innerText())) && (await comparePage.locator('.compare-link-banner button', { hasText: 'Use my settings' }).count()) === 1, 'Compare link banner explains snapshot settings');
      await comparePage.close();
    }
    ok('Numbers Gate D10: manual source chip + Auto-pick reset, clear labels, 6 proxy enemies with Avatar-backed note, indirect DR/Reflection, Compare handoff (custom set + settings banner)');

    // Luckmantria family six-stack
    await page.locator('.numbers-context-trigger').click();
    await applyLibraryScenario(page, { categoryText: 'Realm packs', searchText: 'Luckmantria', cardNamePart: 'Luckmantria Family Six-Stack' });
    await page.waitForTimeout(450);
    const luckTrigger = norm(await page.locator('.numbers-context-trigger').innerText());
    assert(/Luckmantria Family Six-Stack/i.test(luckTrigger) && /6 enemies/i.test(luckTrigger), `Numbers trigger shows family stack: ${luckTrigger.slice(0, 220)}`);
    const luckEnemyText = norm(await page.locator('.numbers-enemies-panel').innerText());
    assert((await page.locator('.numbers-enemies-panel tbody tr').count()) === 6, 'Luckmantria enemies list has six enemies');
    for (const name of ['Ace Luckmantria', 'Club Luckmantria', 'Diamond Luckmantria', 'Heart Luckmantria', 'Joker Luckmantria', 'Spade Luckmantria']) {
      assert(luckEnemyText.includes(name), `Luckmantria enemy list includes ${name}`);
    }
    await page.locator('#numbers-tab-tab-coverage').click();
    await page.waitForTimeout(300);
    const luckCovText = norm(await page.locator('#numbers-panel-coverage .numbers-scenario-notes').innerText());
    assert(/House of Cards|Derived/i.test(luckCovText) || /Luckmantria/.test(luckCovText), `Luckmantria documented notes listed: ${luckCovText.slice(0, 260)}`);
    await shot(page, '11c-numbers-luckmantria-desktop', true);
    ok('Numbers Luckmantria family six-stack: six named enemies, clear labels, documented notes in Coverage');

    // Custom encounter builder: empty validation then a two-wave clear encounter.
    await page.locator('.numbers-context-trigger').click();
    await page.waitForSelector('.scn-modal');
    await page.locator('.scn-modal .scn-tabs .scn-tab', { hasText: 'Custom encounter' }).click();
    await page.waitForSelector('.scn-modal .enb');
    assert(/0 usable waves . 0 valid enemies/.test(norm(await page.locator('.scn-modal .enb-foot').innerText())), 'empty custom builder reports 0 usable');
    assert(await page.getByRole('button', { name: /Apply scenario/i }).isDisabled(), 'custom encounter cannot apply empty');
    await page.locator('.scn-modal .enb input[placeholder="Custom encounter"]').fill('Smoke multi-wave clear');
    const wave1 = page.locator('.scn-modal .enb-wave').nth(0);
    const creatureCombo = wave1.locator('input[role="combobox"][aria-label="Enemy 1 creature"]');
    await creatureCombo.click();
    await creatureCombo.fill('Aegis Angel');
    await page.waitForSelector('.scn-modal .enb-combo-option');
    await page.locator('.scn-modal .enb-combo-option', { hasText: 'Aegis Angel' }).first().click();
    await page.waitForTimeout(200);
    assert(/1 usable wave . 1 valid enemy/.test(norm(await page.locator('.scn-modal .enb-foot').innerText())), 'custom builder reports one valid enemy');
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
    assert(/2 usable waves . 2 valid enemies/.test(norm(await page.locator('.scn-modal .enb-foot').innerText())), 'custom builder reports two usable waves / two enemies');
    assert(!(await page.getByRole('button', { name: /Apply scenario/i }).isDisabled()), 'multi-wave custom encounter can apply');
    await page.getByRole('button', { name: /Apply scenario/i }).click();
    await page.waitForSelector('.scn-modal', { state: 'detached' });
    await page.locator('#numbers-tab-tab-breakdown').click();
    await page.waitForTimeout(500);
    const customTrigger = norm(await page.locator('.numbers-context-trigger').innerText());
    assert(/Smoke multi-wave clear/.test(customTrigger) && /Custom/.test(customTrigger), `custom encounter applied: ${customTrigger.slice(0, 200)}`);
    assert((await page.locator('.numbers-enemies-panel tbody tr').count()) === 2, 'custom multi-wave encounter has two enemy rows');
    const customEnemyText = norm(await page.locator('.numbers-enemies-panel').innerText());
    assert(/Aegis Angel/.test(customEnemyText) && /Asura Blooddrinker/.test(customEnemyText), 'custom enemies are Aegis Angel and Asura Blooddrinker');
    const customHeroLabels = (await page.locator('.numbers-hero-tile .obs-tile-label').allInnerTexts()).join(' | ').toLowerCase();
    assert(customHeroLabels.includes('damage to clear') && customHeroLabels.includes('turns to clear'), 'custom encounter uses clear-aware labels');

    // Settings drawer: 20 turns + Max gear persist across reload; settings closed by default.
    await page.locator('.numbers-settings-trigger').click();
    await page.waitForSelector('.numbers-drawer');
    await page.waitForTimeout(250);
    assert(norm(await page.locator('.numbers-drawer .numbers-drawer-title').innerText()) === 'Settings', 'settings slide-over drawer opens');
    assert((await page.locator('.numbers-drawer .sim-settings').count()) === 1, 'settings drawer hosts the simulator settings panel');
    const turnsInput = page.locator('.numbers-drawer input[aria-label="Turns"]');
    await turnsInput.fill('20');
    await turnsInput.press('Tab');
    await page.locator('.numbers-drawer select[aria-label="Gear assumed"]').selectOption('max');
    await page.waitForTimeout(500);
    await page.locator('.numbers-drawer-close').click();
    await page.waitForSelector('.numbers-drawer', { state: 'detached' });
    await page.waitForTimeout(200);
    assert((await page.locator('.numbers-context-meta').innerText()).includes('20 turns') && /Max gear/.test(norm(await page.locator('.numbers-context-meta').innerText())), 'context strip reflects 20 turns + Max gear');
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('.numbers-page .numbers-hero');
    await page.waitForTimeout(500);
    assert((await page.locator('.numbers-context-meta').innerText()).includes('20 turns') && /Max gear/.test(norm(await page.locator('.numbers-context-meta').innerText())), '20 turns + Max gear persisted across reload');
    const reloadTrigger = norm(await page.locator('.numbers-context-trigger').innerText());
    assert(/Smoke multi-wave clear/.test(reloadTrigger) && /2 waves|2 enemies/i.test(reloadTrigger), `custom encounter persisted across reload: ${reloadTrigger.slice(0, 200)}`);
    assert((await page.locator('.numbers-enemies-panel tbody tr').count()) === 2, 'custom encounter enemies persisted across reload');
    await page.locator('.numbers-settings-trigger').click();
    await page.waitForSelector('.numbers-drawer');
    await page.waitForTimeout(250);
    assert((await page.locator('.numbers-drawer input[aria-label="Turns"]').inputValue()) === '20' && (await page.locator('.numbers-drawer select[aria-label="Gear assumed"]').inputValue()) === 'max', 'settings drawer shows persisted Turns = 20 + Gear assumed = max');
    await page.locator('.numbers-drawer-close').click();
    await page.waitForSelector('.numbers-drawer', { state: 'detached' });
    await shot(page, '11d-numbers-custom-desktop', true);

    // Auto-pick reset discards manual/custom scenario.
    await page.locator('.numbers-autopick-reset').click();
    await page.waitForTimeout(500);
    assert(/Auto-picked/i.test(norm(await page.locator('.numbers-source-chip').innerText())) && (await page.locator('.numbers-why').count()) === 1, 'Auto-pick button restores auto-picked scenario + Why details');
    ok('custom encounter builder (validation + 2-wave clear), settings drawer 20 turns/Max gear + custom scenario persistence reload, Auto-pick reset');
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
    assert((await page.locator('.pb-toolbar-title, .pb-toolbar-back, .pb-toolbar-inner .pb-back').count()) === 0, 'old Playbook toolbar title/back chrome removed');
    assert((await page.locator('.pb-workspace-nav .build-nav-tab').count()) >= 6 || (await page.locator('.build-nav-tab').count()) === 7, 'Playbook embeds the seven-tab workspace nav');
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
    assert((await page.locator('.plan-sheet-summary .pb-cover-seal').count()) >= 1, 'cover prints the cover seal');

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
    assert(/^Page\s*2\s*\/\s*\d+$/.test(norm(await page.locator('.pb-pager-count').innerText())), `pager jump moves to Party slots (page 2): ${norm(await page.locator('.pb-pager-count').innerText())}`);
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
      assert(envelope.format === 'siralim-atlas-playbook-json' && envelope.version === 1 && envelope.snapshot, 'JSON envelope carries config + snapshot metadata');
      assert(envelope.build?.name === MAIN_BUILD.name, 'JSON envelope embeds the build');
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

  // ---------------------------------------------------------------- submission workflow (format v2, split editor/preview, step progress)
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
    await page.waitForTimeout(400);
    assert(page.url().includes('/submit?build='), `Submit opened from saved build card: ${page.url()}`);
    assert((await page.locator('#submit-source-saved').inputValue()) === MAIN_BUILD.id, 'saved build preselected on Submit page');

    // 4-step progress (all sections visible, clickable steps/Back/Next).
    const stepBtns = page.locator('.submit-stepper .submit-step-btn');
    assert((await stepBtns.count()) === 4, 'Submit stepper shows 4 steps');
    const stepTexts = (await stepBtns.allInnerTexts()).map(norm);
    for (const label of ['Choose build', 'Describe', 'Preview', 'Submit']) {
      assert(stepTexts.some((t) => t.includes(label)), `stepper step ${label} present: ${stepTexts.join(' | ')}`);
    }
    assert((await stepBtns.nth(0).getAttribute('aria-current')) === 'step' && (await page.locator('.submit-step-controls button', { hasText: 'Back' }).isDisabled()), 'first step is active and Back disabled');
    await stepBtns.nth(1).click();
    await page.waitForTimeout(250);
    assert((await stepBtns.nth(1).getAttribute('aria-current')) === 'step', 'clicking Describe step marks it active');
    await page.locator('.submit-step-controls button', { hasText: 'Next' }).click();
    await page.waitForTimeout(250);
    assert((await stepBtns.nth(2).getAttribute('aria-current')) === 'step', 'Next advances to Preview step');
    await page.locator('.submit-step-controls button', { hasText: 'Back' }).click();
    await page.waitForTimeout(250);
    assert((await stepBtns.nth(1).getAttribute('aria-current')) === 'step', 'Back returns to Describe step');
    await stepBtns.nth(0).click();
    await page.waitForTimeout(200);
    assert((await page.locator('#submit-step-1').isVisible()) && (await page.locator('#submit-step-2').isVisible()) && (await page.locator('#submit-step-3').isVisible()), 'all three form sections stay visible with the stepper');

    for (const id of [
      'submit-turn-order', 'submit-macros', 'submit-stat-priorities', 'submit-matchups', 'submit-weakness', 'submit-when-to-use',
      'submit-gate', 'submit-mandatory', 'submit-anoint-notes', 'submit-relic-notes', 'submit-changelog', 'submit-content-warnings',
      'submit-commentary-count', 'submit-slot-note-1', 'submit-slot-note-6',
    ]) {
      assert((await page.locator(`#${id}`).count()) === 1, `Submit form exposes #${id}`);
    }
    assert(/0\/12000 combined/.test(norm(await page.locator('#submit-commentary-count').innerText())), 'commentary combined counter starts at 0/12000');
    const moreAcc = page.locator('.submit-more-acc');
    assert((await moreAcc.locator('.obs-acc-head').getAttribute('aria-expanded')) === 'true', 'More commentary (optional) accordion defaults open');
    const submitFormText = norm(await page.locator('.submit-page').innerText());
    assertNoBannedVisible(submitFormText, 'Submit page');
    assert(!/license|CC BY|declaration/i.test(submitFormText), 'Submit page has no licensing/declaration copy');
    assert(/issue and packet are public/i.test(submitFormText) && /include no private details/i.test(submitFormText), 'Submit explains public issue/packet privacy');
    assert(/Saved builds?/.test(submitFormText) && /Shared builds/.test(submitFormText) && /Approved build/.test(submitFormText), 'Submit uses neutral Saved/Shared/Approved copy');
    assert((await page.locator('input[type=checkbox][id*="license"], #submit-license').count()) === 0, 'no license checkbox present');
    const previewText = norm(await page.locator('.submit-build-preview').innerText());
    assert(previewText.includes(MAIN_BUILD.name) && previewText.includes('6/6 creatures'), `selected build summary shown: ${previewText.slice(0, 180)}`);
    assert(/Legal build . 0 errors/i.test(previewText), `Saved build is ready: ${previewText.slice(0, 200)}`);
    const buildIcons = await iconImagesLoaded(page.locator('.submit-build-preview'), 1);
    assert(buildIcons.ok, `Submit selected build summary renders extracted spec icon: ${JSON.stringify(buildIcons)}`);
    assert(await page.locator('.submit-submit-btn').isDisabled(), 'submit disabled with blockers');
    const initialBlockers = (await page.locator('.submit-blocker-list li').allInnerTexts()).map(norm);
    assert(initialBlockers.length >= 4, `blockers listed before metadata: ${initialBlockers.length}`);
    assert(initialBlockers.some((t) => /Credit name is required/i.test(t)) && initialBlockers.some((t) => /Short summary is required/i.test(t)), 'missing metadata blockers shown');
    assert(/Ready|blocker|Checks/i.test(norm(await page.locator('.submit-rail-head').innerText())), 'checks rail reflects readiness');
    await shot(page, '30-submit-form', true);

    // Paste source tab: reject Planner-only link, accept Atlas share code.
    await page.locator('#submit-mode-paste').click();
    await page.waitForSelector('#submit-source-paste');
    await page.locator('#submit-source-paste').fill('https://berated-bert.github.io/siralim-planner/?b=abc');
    await page.getByRole('button', { name: /Load preview/i }).click();
    await page.waitForTimeout(250);
    assert(/Planner links are accepted only as provenance/i.test(norm(await page.locator('.submit-field .form-error').innerText())), 'Planner link rejected as build source with provenance guidance');
    await page.locator('#submit-source-paste').fill(sharedCode || 'SA1-invalid');
    if (sharedCode) {
      await page.getByRole('button', { name: /Load preview/i }).click();
      await page.waitForSelector('.submit-loaded-note');
      assert(/Loaded from share code/i.test(norm(await page.locator('.submit-loaded-note').innerText())), 'share code loaded as submission source');
      assert((await page.locator('.submit-build-preview').innerText()).includes(MAIN_BUILD.name), 'pasted build preview shown');
    }
    await page.locator('#submit-mode-saved').click();
    await page.waitForTimeout(200);
    assert((await page.locator('#submit-source-saved').inputValue()) === MAIN_BUILD.id, 'switch back to saved build source');

    await fillSubmissionForm(page, { title: 'Smoke Evoker Submission' });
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

    // Live preview: Public card + Reviewer snapshot.
    const publicCard = page.locator('.submit-public-card');
    assert((await publicCard.count()) === 1, 'public card preview rendered');
    const publicText = norm(await publicCard.innerText());
    assert(publicText.includes('Smoke Evoker Submission') && publicText.includes('Smoke Submitter') && publicText.includes('Endgame') && !/license/i.test(publicText), `public preview shows metadata: ${publicText.slice(0, 200)}`);
    assert((await page.locator('.submit-public-party .submit-public-chip').count()) === 6, 'public preview renders six party chips');
    assert(/Flashing effects/.test(norm(await publicCard.innerText())) && /Lead slot commentary/.test(norm(await publicCard.innerText())), 'public preview includes content warnings and slot commentary');
    await page.locator('.submit-preview-tabs .chip', { hasText: 'Reviewer view' }).click();
    await page.waitForSelector('.submit-reviewer');
    const reviewerText = norm(await page.locator('.submit-reviewer').innerText());
    const reviewerLower = reviewerText.toLowerCase();
    assert(reviewerLower.includes('smoke evoker submission') && reviewerLower.includes('smoke submitter') && reviewerLower.includes('guilds') && reviewerLower.includes('rd 430'), `reviewer snapshot shows metadata: ${reviewerText.slice(0, 300)}`);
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
    await page.waitForTimeout(400);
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
    const issueTemplate = fs.readFileSync(path.resolve('.github', 'ISSUE_TEMPLATE', 'submit-build.yml'), 'utf8');
    assert(/formatVersion:\s*2/.test(issueTemplate) && /1.{1,3}6 creatures/.test(issueTemplate) && /Submission packet \(JSON\)/.test(issueTemplate), 'submit-build issue template documents v2 packet + partial parties');
    assert(/title=%5BBuild%20submission%5D%20Smoke%20Evoker%20Submission/.test(issueHref), `GitHub issue link prefills submission title: ${issueHref}`);
    await page.waitForTimeout(300);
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
    ok('Submit flow: 4-step progress (all sections visible/Back/Next), v2 fields/commentary IDs + default-open accordion, blockers, live previews (public + reviewer with commentary/warnings), no license copy, formatVersion 2 packet with commentary/slot note, GitHub issue link + template, receipt + thread URL persist');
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
    assert(/No saved or shared builds are available yet/i.test(emptyText), 'zero-state explains why empty');
    assert((await page.locator('.compare-empty-actions button', { hasText: /Create build/ }).count()) === 1, 'zero-state Create build action');
    assert((await page.locator('.compare-empty-actions a[href="#/?import=1"]', { hasText: /Import build/i }).count()) === 1, 'zero-state Import build action');
    assert((await page.locator('.compare-empty-actions a[href="#/submit"]', { hasText: /Submit a build/i }).count()) === 1, 'zero-state Submit a build action');
    assert(/0 builds . \d+ scenarios/.test(norm(await page.locator('.compare-head-sub').innerText())), 'zero-state header subtitle counts 0 builds');
    assert((await page.locator('.compare-tray').count()) === 0, 'zero-state hides the contender tray');
    await shot(page, '14c-compare-empty-desktop', true);
    ok('global Compare zero state: retired lib:community key dropped, Nothing to compare yet EmptyDiorama + Create build/Import/Submit actions, header 0 builds/scenarios');

    for (const [route, selector] of [
      ['/build/build_missing', '.wb-missing'],
      ['/build/build_missing/numbers', '.sim-page .empty-state'],
      ['/build/build_missing/optimize', '.optimize-page .empty-state'],
      ['/build/build_missing/upgrade', '.upgrade-page .empty-state'],
      ['/build/build_missing/playbook', '.playbook-page.pb-missing .obs-diorama-title'],
      ['/build/build_missing/compare', '.compare-missing-anchor .empty-state'],
    ]) {
      await gotoRoute(page, route);
      await page.waitForSelector(selector);
      const missingText = norm(await page.locator(selector).innerText());
      assert(missingText.includes('Build not found') || /This build isn.t in Saved builds/i.test(missingText), `${route} shows Build not found copy: ${missingText.slice(0, 140)}`);
      if (selector !== '.playbook-page.pb-missing .obs-diorama-title') {
        assert(missingText.includes('Build not found'), `${route} missing state title Build not found`);
      }
      const rootText = norm(await page.locator('body').innerText());
      assert(!/community|preset/i.test(rootText) || !/community build/i.test(rootText), `${route} missing state uses neutral copy`);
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
    await page.waitForFunction(() => document.querySelectorAll('.compare-chip').length === 1 && document.querySelectorAll('.compare-arena-col').length === 1 && document.querySelectorAll('.compare-scenario-tab').length >= 2, null, { timeout: 20000 });
    await page.waitForTimeout(1300);
    const singleTabCount = await page.locator('.compare-scenario-tab').count();
    assert(singleTabCount >= 3 && singleTabCount <= 4, `single-build Compare auto-picks 3–4 benchmarks (${singleTabCount})`);
    const singleTabLabels = (await page.locator('.compare-scenario-tab .compare-scenario-tab-name').allInnerTexts()).map(norm);
    assert(singleTabLabels.some((n) => /Training Dummy/i.test(n)) && singleTabLabels.some((n) => /Enemy attack benchmark/i.test(n)) && singleTabLabels.some((n) => !/Training Dummy|Enemy attack/i.test(n)), `single-build auto set includes Dummy, Enemy attack and a clear library benchmark (${singleTabLabels.join(' | ')})`);
    assert(norm(await page.locator('.compare-set-mode').innerText()) === 'Auto-picked', 'single-build scenario set is Auto-picked');
    const titles = (await page.locator('.compare-chip .compare-chip-title').allInnerTexts()).map(norm);
    assert(titles.length === 1 && titles[0] === MAIN_BUILD.name, `one saved build auto-fills as the single anchor (${titles.join(' | ')})`);
    assert((await page.locator('.compare-chip .compare-badge.is-anchor').innerText()) === 'Starting build', 'single saved build gets Starting build badge');
    assert((await page.locator('.compare-chip .compare-badge.is-mine').innerText()) === 'Saved build', 'single saved build is marked Saved build');
    assert((await page.locator('.compare-chip .compare-badge.is-approved').count()) === 0 && (await page.locator('.compare-chip .compare-badge.is-shared').count()) === 0, 'saved-only Compare has no shared badges');
    assert(page.url().includes(`#/compare?b=mine:${MAIN_BUILD.id}`), `single saved Compare URL persists pick: ${page.url()}`);
    assert((await page.locator('.compare-single-note').count()) === 1 && /Add at least one more build/i.test(norm(await page.locator('.compare-single-note').innerText())), 'single-build note shown');
    assert((await page.locator('.compare-alert').count()) === 0, 'no evaluation error for single saved build');
    assert((await page.locator('.compare-arena-col').count()) === 1 && /only evaluated build/i.test(norm(await page.locator('.compare-arena-verdict-line').innerText())), 'single-build arena explains only build');
    assert((await page.locator('.compare-chip-direct-links a').count()) === 4, 'saved chip offers direct Edit/Numbers/Playbook/Optimize links');

    // Single-build picker has only Saved builds tab.
    await page.locator('.compare-add-card').first().click();
    await page.waitForSelector('.compare-picker-modal');
    await page.waitForTimeout(250);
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
    assert(/Omitted . local-only saved build/i.test(shareText) && /local-only and was left out of this link/i.test(shareText), `saved-only share defaults to omission warning: ${shareText.slice(0, 320)}`);
    let url = await page.locator('.compare-share-url').inputValue();
    assert(!/[?&]sc=/.test(url) && !/[?&]b=mine:/.test(url), `omitted saved copy not embedded in default link: ${url}`);
    assert(/[?&]s=/.test(url) && /[?&]set=/.test(url), 'share link includes settings snapshot + scenario set by default');
    assert(new RegExp(`${singleTabCount} scenarios?:`, 'i').test(norm(await page.locator('.compare-share-scenarios-line').innerText())), 'share modal lists the auto-picked scenarios');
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
    await page.waitForTimeout(900);
    assert((await page.locator('.compare-recovery').count()) >= 1, 'recovery banner appears for missing pick');
    const recoveryText = norm(await page.locator('.compare-recovery').first().innerText());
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
    ok('Compare single saved build: anchor/note/direct links, auto scenario set, Saved-builds-only picker, share omits saved then embeds sc= + s= + set=, URL diagnostics banner, Upgrade existing Optimize handoff');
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
    await page.waitForFunction(() => document.querySelectorAll('.compare-chip').length === 2 && document.querySelectorAll('.compare-arena-col').length === 2 && document.querySelectorAll('.compare-scenario-tab').length >= 3, null, { timeout: 20000 });
    await page.waitForTimeout(1400);
    const tieScenarioCount = await page.locator('.compare-scenario-tab').count();
    assert((await page.locator('.compare-arena-col[data-status="best-tied"]').count()) === 2, 'identical builds tie for best in active arena board');
    assert((await page.locator('.compare-arena-col[data-status="best"]').count()) === 0, 'no sole best arena column when builds tie');
    const tieVerdict = norm(await page.locator('.compare-verdict-panel').innerText());
    assert(/tied|share the lead/i.test(tieVerdict) && !/leads in \d+ of/i.test(norm(await page.locator('.compare-overview-verdict').innerText())), `verdict explains tied leaders: ${norm(await page.locator('.compare-overview-verdict').innerText())}`);
    const arenaVerdict = norm(await page.locator('.compare-arena-verdict-line').innerText());
    assert(/No unique leads across \d+ outcome metrics/i.test(arenaVerdict) && /\d+ tied, 0 N\/A/i.test(arenaVerdict), `arena verdict counts ties without leaders: ${arenaVerdict}`);

    // Detailed metrics tables show Best · tied only.
    const allMetrics = page.locator('.compare-arena-section .compare-all-metrics-acc');
    await setAccordion(allMetrics, 'All scenario focus metrics', true);
    assert((await page.locator('.compare-arena-section .compare-all-metrics-acc .compare-best-badge.is-tied').count()) > 0, 'detailed focus metrics show Best · tied badges');
    assert((await page.locator('.compare-arena-section .compare-all-metrics-acc .compare-best-badge:not(.is-tied)').count()) === 0, 'no sole Best badge when all matched values tie');

    // Overview matrix accordion marks every cell best-tied.
    const matrixAcc = page.locator('.compare-overview-matrix-acc');
    await setAccordion(matrixAcc, 'At a glance matrix', true);
    await page.waitForTimeout(250);
    assert((await page.locator('.compare-matrix-row').count()) === 2, 'overview matrix has one row per build');
    assert((await page.locator('.compare-matrix-cell').count()) === 2 * tieScenarioCount, 'overview matrix has one cell per build × scenario');
    assert((await page.locator('.compare-matrix-cell[data-status="best-tied"]').count()) === 2 * tieScenarioCount, 'overview matrix marks every tied cell best-tied');
    assert((await page.locator('.compare-matrix-cell[data-status="best"]').count()) === 0, 'overview matrix shows no outright winner when values tie');

    // Differences only semantics in Lineup & coverage drawer.
    await page.locator('.compare-verdict-actions button', { hasText: 'Lineup & coverage' }).click();
    await page.waitForSelector('.compare-drawer');
    await page.waitForTimeout(300);
    await page.locator('.compare-drawer-toolbar .compare-toggle').click();
    await page.waitForTimeout(300);
    assert((await page.locator('.compare-drawer-toolbar .compare-toggle').getAttribute('aria-pressed')) === 'true', 'Differences only toggle active');
    const drawer = page.locator('.compare-drawer');
    const diffAcc = drawer.locator('.obs-acc', { hasText: 'Differences vs starting build' });
    await setAccordion(diffAcc, 'Differences vs starting build', true);
    assert(/All compared builds have identical loadouts and plans/i.test(norm(await diffAcc.innerText())), 'Differences panel reports identical loadouts/plans');
    const partyAcc = drawer.locator('.obs-acc', { hasText: 'Party & fusions' });
    await setAccordion(partyAcc, 'Party & fusions', true);
    assert(/No party differences from the starting build/i.test(norm(await partyAcc.innerText())), 'Differences only reports no party differences for identical plans');
    assert((await drawer.locator('.compare-panel-flag').count()) >= 1, 'Differences only flags filtered panels');
    await page.keyboard.press('Escape');
    await page.waitForSelector('.compare-drawer', { state: 'detached' });
    await shot(page, '14e-compare-ties-desktop', true);
    ok('Compare tie semantics: arena best-tied columns + no leaders, Best · tied badges only, matrix best-tied cells, verdict copy, Differences only empty notes');
    await context.close();
  }

  // ---------------------------------------------------------------- Compare saved-only 3 builds + per-build anchor
  if (want('compare-saved')) {
    const savedThree = [MAIN_BUILD, ALPHA_BUILD, BETA_BUILD];
    const { context, page } = await newPage({ width: 1440, height: 1000 }, { seedBuilds: savedThree });
    await gotoRoute(page, '/compare');
    await page.waitForSelector('.compare-page');
    await page.waitForFunction(() => document.querySelectorAll('.compare-chip').length === 3 && document.querySelectorAll('.compare-arena-col').length === 3 && document.querySelectorAll('.compare-scenario-tab').length >= 2, null, { timeout: 20000 });
    await page.waitForTimeout(1400);
    const titles = (await page.locator('.compare-chip .compare-chip-title').allInnerTexts()).map(norm);
    assert(titles.join('|') === [MAIN_BUILD.name, ALPHA_BUILD.name, BETA_BUILD.name].join('|'), `global Compare auto-fills latest 3 saved builds in order (${titles.join(' | ')})`);
    assert((await page.locator('.compare-chip .compare-badge.is-mine').count()) === 3 && (await page.locator('.compare-chip .compare-badge.is-approved').count()) === 0, 'saved-only auto-fill badges');
    assert((await page.locator('.compare-chip .compare-badge.is-anchor').count()) === 1 && (await page.locator('.compare-chip.is-anchor .compare-badge.is-anchor').innerText()) === 'Starting build', 'newest saved build is the anchor');
    const globalUrl = page.url();
    assert(globalUrl.includes(`#/compare?b=mine:${MAIN_BUILD.id}`) && globalUrl.includes(`mine:${ALPHA_BUILD.id}`) && globalUrl.includes(`mine:${BETA_BUILD.id}`), `global saved-only URL persists 3 picks: ${globalUrl}`);
    await setAccordion(page.locator('.compare-arena-section .compare-all-metrics-acc'), 'All scenario focus metrics', true);
    assert((await page.locator('.compare-arena-section .compare-all-metrics-acc .compare-metrics-table').first().locator('thead th').count()) === 4, 'saved-only 3-way active scenario metrics table has 4 columns');
    assert((await page.locator('.compare-arena-section .compare-all-metrics-acc .compare-best-badge').count()) > 0, 'saved-only Compare highlights winners');
    await shot(page, '14f-compare-saved-three-desktop', true);

    // Per-build Compare: explicit anchor first + latest two saved builds, fixed anchor, persistence, reset, picker search.
    await gotoRoute(page, `/build/${BETA_BUILD.id}/compare`);
    await page.waitForSelector('.compare-page');
    await page.waitForFunction(() => document.querySelectorAll('.compare-chip').length === 3 && document.querySelectorAll('.compare-arena-col').length === 3, null, { timeout: 20000 });
    await page.waitForTimeout(1400);
    const anchorTitles = (await page.locator('.compare-chip .compare-chip-title').allInnerTexts()).map(norm);
    assert(anchorTitles[0] === BETA_BUILD.name && anchorTitles[1] === MAIN_BUILD.name && anchorTitles[2] === ALPHA_BUILD.name, `per-build Compare auto-fills explicit anchor + latest 2 saved (${anchorTitles.join(' | ')})`);
    assert((await page.locator('.compare-chip.is-anchor .compare-badge.is-anchor').innerText()) === 'Starting build' && (await page.locator('.compare-chip.is-anchor .compare-badge.is-mine').innerText()) === 'Saved build', 'per-build anchor badges');
    assert((await page.locator('.compare-chip.is-anchor .compare-swap-btn').count()) === 1 && (await page.locator('.compare-chip.is-anchor .compare-remove-btn').count()) === 1, 'per-build anchor offers swap + remove controls');
    assert(page.url().includes('?b=') && page.url().includes(`mine:${BETA_BUILD.id}`), 'per-build Compare URL persists anchor + picks');
    await shot(page, '14g-compare-saved-anchor-desktop', true);

    const removedTitle = anchorTitles[1];
    await page.locator('.compare-chip').nth(1).locator('.compare-remove-btn').click();
    await page.waitForTimeout(500);
    assert((await page.locator('.compare-chip').count()) === 2 && (await page.locator('.compare-chip .compare-chip-title').allInnerTexts()).every((t) => norm(t) !== removedTitle), 'removed non-anchor saved chip stays out');
    const anchorUrlRemoved = page.url();
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('.compare-page');
    await page.waitForFunction(() => document.querySelectorAll('.compare-chip').length === 2 && document.querySelectorAll('.compare-arena-col').length === 2, null, { timeout: 20000 });
    await page.waitForTimeout(700);
    const anchorReloadTitles = (await page.locator('.compare-chip .compare-chip-title').allInnerTexts()).map(norm);
    assert(anchorReloadTitles.length === 2 && anchorReloadTitles[0] === BETA_BUILD.name && anchorReloadTitles.every((t) => t !== removedTitle), 'removed saved pick persists after reload without auto re-add');
    assert(page.url() === anchorUrlRemoved, 'per-build Compare URL persisted removed picks');
    await page.getByRole('button', { name: /Reset picks/i }).click();
    await page.waitForTimeout(800);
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
    await page.waitForFunction(() => document.querySelectorAll('.compare-chip').length === 2 && document.querySelectorAll('.compare-arena-col').length === 2 && document.querySelectorAll('.compare-scenario-tab').length >= 2, null, { timeout: 20000 });
    await page.waitForTimeout(1300);
    const tabNames = () => page.locator('.compare-scenario-tab .compare-scenario-tab-name').allInnerTexts().then((a) => a.map(norm));
    const autoNames = await tabNames();
    const autoCount = autoNames.length;
    assert(autoCount >= 2 && autoCount <= 4, `Compare auto-picks ${autoCount} scenarios for two saved builds`);
    assert(norm(await page.locator('.compare-set-mode').innerText()) === 'Auto-picked', 'scenario set starts Auto-picked');
    assert(!/set=/.test(page.url()), 'auto scenario set is not serialized into the URL until customized');

    // Change first scenario from the Edit scenarios drawer: modal categories/builtins/profile-only blocking/library replace.
    await page.locator('.compare-scenarios-actions button[aria-label="Edit scenarios and base settings"]').click();
    await page.waitForSelector('.compare-drawer');
    await page.waitForTimeout(300);
    const setRows = page.locator('.compare-drawer .compare-set-row');
    assert((await setRows.count()) === autoCount, 'Edit scenarios drawer lists auto-picked scenario set');
    await setRows.first().locator('.compare-scenario-action', { hasText: 'Change' }).click();
    await page.waitForSelector('.compare-scenario-modal');
    await page.waitForTimeout(300);
    assert(/^Change scenario/.test(norm(await page.locator('.compare-scenario-modal .modal-title').innerText())), 'Change opens the Change scenario modal');
    assert(/Profile-only entries cannot be simulated/i.test(norm(await page.locator('.compare-scenario-modal .modal-subtitle').innerText())), 'scenario modal explains profile-only/legacy exclusions');
    assert((await page.locator('.compare-scenario-builtin').count()) === 3, 'scenario modal lists three built-in benchmark scenarios');
    const builtinTexts = (await page.locator('.compare-scenario-builtin').allInnerTexts()).map(norm);
    assert(builtinTexts.some((t) => /^Training Dummy/.test(t)) && builtinTexts.some((t) => /^Enemy attack benchmark/.test(t)) && builtinTexts.some((t) => /^Current settings scenario/.test(t)), `builtins list Dummy, Enemy attack and Current: ${builtinTexts.join(' | ')}`);
    assert((await page.locator('.compare-scenario-builtin.is-disabled').count()) >= 1, 'already-included builtins are disabled');
    const modalCats = (await page.locator('.compare-scenario-cat-row .chip').allInnerTexts()).map(norm);
    for (const expected of ['All 708', 'Gate of the Gods 300', 'Masters 156', 'Story 21', 'Nether 105', 'False Gods 10']) {
      assert(modalCats.some((t) => t.startsWith(expected)), `scenario modal category ${expected} present: ${modalCats.join(' | ')}`);
    }
    await page.locator('.compare-scenario-cat-row .chip', { hasText: 'False Gods' }).click();
    await page.waitForTimeout(300);
    assert((await page.locator('.compare-scenario-lib-row').count()) === 10 && (await page.locator('.compare-scenario-lib-row.is-disabled').count()) === 10, 'False Gods library rows are profile-only and disabled');
    assert(/Profile only/i.test(norm(await page.locator('.compare-scenario-lib-row').first().innerText())), 'profile-only rows explain why they cannot be simulated');
    const modalPrimary = page.locator('.compare-scenario-modal-foot-actions .btn-primary');
    assert(await modalPrimary.isDisabled(), 'modal confirm disabled with no selectable scenario selected');
    await page.locator('.compare-scenario-cat-row .chip', { hasText: 'Realm' }).click();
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
    assert(norm(await page.locator('.compare-set-mode').innerText()) === 'Custom set', 'replacing a scenario switches the set to Custom set');
    const afterReplaceNames = await tabNames();
    assert(afterReplaceNames[0] === replacementName, `first scenario replaced with ${replacementName} (${afterReplaceNames.join(' | ')})`);
    assert(/set=/.test(page.url()), `custom scenario set serialized into URL: ${page.url().slice(0, 180)}`);
    assert(afterReplaceNames.length === autoCount, 'replacing keeps scenario count');

    // Drawer is still open after replace; reorder move controls, remove one, add one.
    await page.waitForSelector('.compare-drawer');
    await page.waitForTimeout(350);
    const drawerNamesBeforeMove = (await page.locator('.compare-drawer .compare-set-row .compare-scenario-name').allInnerTexts()).map(norm);
    await page.locator('.compare-drawer .compare-set-row').nth(1).locator('.compare-scenario-move').first().click();
    await page.waitForTimeout(450);
    const drawerNamesAfterMove = (await page.locator('.compare-drawer .compare-set-row .compare-scenario-name').allInnerTexts()).map(norm);
    assert(drawerNamesAfterMove[0] === drawerNamesBeforeMove[1] && drawerNamesAfterMove[1] === drawerNamesBeforeMove[0], `move earlier swaps scenario order (${drawerNamesBeforeMove.slice(0, 2).join(', ')} -> ${drawerNamesAfterMove.slice(0, 2).join(', ')})`);
    assert(await page.locator('.compare-drawer .compare-set-row').first().locator('.compare-scenario-move').first().isDisabled(), 'first scenario cannot move earlier');
    await page.locator('.compare-drawer .compare-set-row').last().locator('.compare-scenario-remove').click();
    await page.waitForTimeout(450);
    assert((await page.locator('.compare-drawer .compare-set-row').count()) === autoCount - 1, 'removing a scenario reduces the set');
    const addScenarioBtn = page.locator('.compare-drawer .compare-set-editor-actions button', { hasText: 'Add scenario' });
    assert(!(await addScenarioBtn.isDisabled()), 'Add scenario is enabled once below the max of 4');
    await addScenarioBtn.click();
    await page.waitForSelector('.compare-scenario-modal');
    await page.waitForTimeout(300);
    assert(/^Add benchmark scenario/.test(norm(await page.locator('.compare-scenario-modal .modal-title').innerText())), 'Add scenario opens Add benchmark scenario modal');
    await page.locator('.compare-scenario-cat-row .chip', { hasText: 'Realm' }).click();
    await page.waitForTimeout(300);
    const addRow = page.locator('.compare-scenario-lib-row:not(.is-disabled)').first();
    await addRow.waitFor();
    const addedName = norm(await addRow.locator('strong').innerText());
    await addRow.click();
    await page.waitForTimeout(200);
    await page.locator('.compare-scenario-modal-foot-actions .btn-primary', { hasText: 'Add scenario' }).click();
    await page.waitForSelector('.compare-scenario-modal', { state: 'detached' });
    await page.waitForSelector('.compare-drawer');
    await page.waitForTimeout(650);
    const drawerNamesAfterAdd = (await page.locator('.compare-drawer .compare-set-row .compare-scenario-name').allInnerTexts()).map(norm);
    assert(drawerNamesAfterAdd.length === autoCount && drawerNamesAfterAdd.includes(addedName), `added scenario card present: ${drawerNamesAfterAdd.join(' | ')}`);
    const orderBadges = (await page.locator('.compare-drawer .compare-set-row .compare-scenario-order').allInnerTexts()).map(norm);
    assert(orderBadges.join('|') === orderBadges.map((_, i) => String(i + 1)).join('|'), `scenario rows renumber 1..N: ${orderBadges.join(', ')}`);
    assert(norm(await page.locator('.compare-set-mode').innerText()) === 'Custom set', 'edited scenario set stays Custom set');
    await page.keyboard.press('Escape');
    await page.waitForSelector('.compare-drawer', { state: 'detached' });

    // Persistence across reload + share link carries custom set= only with settings snapshot.
    const customNames = await tabNames();
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('.compare-page');
    await page.waitForFunction((n) => document.querySelectorAll('.compare-scenario-tab').length === n && document.querySelectorAll('.compare-arena-col').length === 2, customNames.length, { timeout: 20000 });
    await page.waitForTimeout(1200);
    assert(norm(await page.locator('.compare-set-mode').innerText()) === 'Custom set', 'Custom scenario set persists after reload');
    assert((await tabNames()).join('|') === customNames.join('|'), 'custom scenario order persists after reload');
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
    await page.locator('.compare-scenarios-actions button[aria-label="Re-pick auto scenarios"]').click();
    await page.waitForTimeout(1000);
    assert(norm(await page.locator('.compare-set-mode').innerText()) === 'Auto-picked', 'Re-pick auto restores Auto-picked mode');
    assert((await page.locator('.compare-scenario-tab').count()) >= 3, 'Re-pick auto restores smart benchmark scenarios');
    await shot(page, '14h-compare-scenarios-desktop', true);
    ok('Compare smart scenarios: Auto-picked default, Edit scenarios drawer + Change modal builtins/categories/profile-only blocking/search/replace, reorder/remove/add in drawer, Custom set= URL, reload persistence, share set= only with settings, Re-pick auto');
    await context.close();
  }

  // ---------------------------------------------------------------- Optimize: pool modal, locks/rules, config, scrying progress/cancel, full run, results, replay, save/compare
  if (want('optimize')) {
    const { context, page } = await newPage(
      { width: 1440, height: 1000 },
      { seedBuilds: [MAIN_BUILD], sharedShard: SHARED_SHARD, permissions: ['clipboard-read', 'clipboard-write'] },
    );
    await openSavedBuildFromHome(page, MAIN_BUILD.name);
    const originalBuildId = page.url().split('/build/')[1].split('/')[0];
    const originalBuildName = await page.locator('.wb-name-input').inputValue();
    await page.locator('.build-nav-tab', { hasText: 'Optimize' }).click();
    await page.waitForSelector('.optimize-page');
    await page.waitForTimeout(450);
    assertOptimizeRunAccessSafe: {
      const runBtn = page.locator('.opt-runbar .opt-run-btn');
      await runBtn.waitFor({ state: 'visible' });
      assert((await runBtn.count()) === 1 && /Run optimizer/i.test(norm(await runBtn.innerText())), 'primary run bar has Run optimizer');
      assert(await inViewport(page, runBtn), 'Run optimizer is in the viewport on desktop');
    }
    assert((await page.locator('.optimize-page .scn-trigger-field, .optimize-page .opt-runbar button.scn-card-trigger, .optimize-page .opt-runbar .scn-trigger').count()) === 0, 'Optimize has no scenario target/picker UI');
    const runbarText = norm(await page.locator('.opt-runbar').innerText());
    assert(!/scenario/i.test(runbarText), `Optimize run bar has no scenario target: ${runbarText.slice(0, 240)}`);
    assert(/Max effort/i.test(norm(await page.locator('.opt-runbar').innerText())) && /Maximum . full plan to convergence/.test(norm(await page.locator('.opt-runbar').innerText())), `run bar reports maximum full search effort: ${runbarText.slice(0, 220)}`);
    const configText = norm(await page.locator('.opt-config').innerText());
    assert(!/time budget|\bQuick\b|\bStandard\b|\bDeep\b/i.test(runbarText + ' ' + configText), 'no old effort/time-budget options remain');
    assert((await page.locator('.opt-runbar select[aria-label="Specialization mode"]').count()) === 1, 'run bar carries specialization selector');
    const policySelect = page.locator('.opt-fusion-policy select[aria-label="Fusion policy"]');
    assert((await policySelect.count()) === 1 && (await policySelect.inputValue()) === 'prefer', 'Fusion policy defaults to Prefer fusions');
    const policyOptions = (await policySelect.locator('option').allInnerTexts()).map(norm);
    for (const label of ['Prefer fusions', 'Any (pure score)', 'Require all slots fused', 'Preserve existing fusions']) {
      assert(policyOptions.includes(label), `Fusion policy option present: ${label}`);
    }
    const moveLabels = (await page.locator('.opt-moves .opt-move strong').allInnerTexts()).map(norm);
    assert((await page.locator('.opt-moves input[type=checkbox]').count()) === 9, 'optimizer shows 9 move toggles');
    assert(moveLabels.includes('Replace creatures') && moveLabels.includes('Fusion partners'), `roster and fusion toggles present: ${moveLabels.join(', ')}`);
    assert(/9 of 9 move groups enabled/.test(configText), 'all 9 move groups enabled by default');
    assert(!(await page.locator('details.opt-advanced').evaluate((el) => el.open)), 'Advanced settings start collapsed');
    const advancedSummary = norm(await page.locator('details.opt-advanced > summary').innerText());
    assert(/Advanced .* gear \(Optimize freely\) & rules/i.test(advancedSummary), `Advanced summary names current gear policy: ${advancedSummary}`);
    assert((await page.locator('.opt-preset-row button').count()) === 5, 'five goal preset buttons rendered');
    await shot(page, '15-optimize-config', false);

    // Creature pool modal (tabs, groups, archetypes, selected pool, required/banned, locks & gear).
    await page.locator('.opt-pool-card').click();
    await page.waitForSelector('.cnp-modal');
    await page.waitForTimeout(350);
    assert(norm(await page.locator('.cnp-modal .modal-title').innerText()) === 'Creature pool, locks & rules', 'pool modal title is Creature pool, locks & rules');
    const poolTabs = (await page.locator('.cnp-tabs .scn-tab').allInnerTexts()).map(norm);
    assert(poolTabs.some((t) => /^Pool/.test(t)) && poolTabs.some((t) => /^Required & banned/.test(t)) && poolTabs.some((t) => /^Locks & gear/.test(t)), `pool tabs: ${poolTabs.join(' | ')}`);
    const groupCounts = await page.locator('.cnp-group').evaluateAll((els) => Object.fromEntries(els.map((el) => [el.getAttribute('aria-label'), el.querySelectorAll('.cnp-row').length])));
    assert(groupCounts.General === 4 && groupCounts.Archetypes === 14 && groupCounts['Status themes'] === 5 && groupCounts.Classes === 5 && groupCounts.Families === 164 && groupCounts.Origins === 4 && groupCounts['Custom pool'] === 1, `pool group counts: ${JSON.stringify(groupCounts)}`);
    assert((await page.locator('.cnp-presets .cnp-preset').count()) === 14, '14 tag-driven archetype presets');
    const archetypeText = norm(await page.locator('.cnp-presets').innerText());
    assert(archetypeText.includes('Dodge') && /cand . E\d+\/A\d+\/U\d+/.test(archetypeText), 'archetype readiness counts shown');
    const burningRow = page.locator('.cnp-group[aria-label="Status themes"] .cnp-row', { hasText: 'Burning + Efreet' }).first();
    assert(norm(await burningRow.locator('.cnp-count').innerText()) === '27', 'Burning + Efreet pool count is 27');
    await burningRow.click();
    await page.waitForTimeout(300);
    assert((await burningRow.getAttribute('aria-pressed')) === 'true' && norm(await burningRow.locator('.cnp-count').innerText()) === '27', 'Burning + Efreet selected with count 27');
    assert(/Burning theme . 27 eligible/.test(norm(await page.locator('.cnp-active').innerText())), 'pool active summary names Burning theme 27 eligible');
    assert(/Burning theme . 27 eligible/.test(norm(await page.locator('.cnp-foot').innerText())), 'pool footer preview shows 27 eligible');
    assert(/Theme pool: tag-driven/.test(norm(await page.locator('.cnp-note').first().innerText())), 'theme pool note explains tag-driven scoping');

    // Required & banned tab.
    await page.locator('.cnp-tabs .scn-tab', { hasText: 'Required & banned' }).click();
    await page.waitForSelector('.cnp-panel');
    const constraintInput = page.locator('.cnp-search-row input[aria-label="Search creatures or traits"]');
    await constraintInput.fill('Aegis Angel');
    await page.waitForTimeout(350);
    const angelRow = page.locator('.cnp-cresult').filter({ has: page.locator('.cnp-cresult-main strong', { hasText: /^Aegis Angel$/ }) }).first();
    await angelRow.waitFor();
    await angelRow.locator('.cnp-toggle.is-req').click();
    await page.waitForTimeout(200);
    let groupsText = norm(await page.locator('.cnp-active-groups').innerText());
    assert(/Required creatures 1/i.test(groupsText) && /Aegis Angel/.test(groupsText), `required creature added: ${groupsText}`);
    assert((await page.locator('.cnp-tab-badge').innerText()).trim() === '1', 'constraint tab badge shows 1');
    await constraintInput.fill('Efreet');
    await page.waitForTimeout(350);
    const firstEfreet = page.locator('.cnp-cresult').first();
    const bannedName = norm(await firstEfreet.locator('.cnp-cresult-main strong').innerText());
    await firstEfreet.locator('.cnp-toggle.is-ban').click();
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

    // Locks & gear tab.
    await page.locator('.cnp-tabs .scn-tab', { hasText: 'Locks & gear' }).click();
    await page.waitForTimeout(250);
    const policyLabels = (await page.locator('.cnp-policy strong').allInnerTexts()).map(norm);
    assert(policyLabels.join('|') === 'Optimize freely|Upgrade existing|Keep existing', `gear policies: ${policyLabels.join(' | ')}`);
    assert((await page.locator('.cnp-locks-table tbody tr').count()) === 6 && (await page.locator('.cnp-locks-table input[type=checkbox]').count()) === 42, '6 slot lock rows × 7 lock columns');
    await page.locator('input[aria-label="Lock Creature in slot 1"]').check();
    await page.waitForTimeout(250);
    assert(/1 lock/.test(norm(await page.locator('.cnp-locks-actions').innerText())) && /1 slot lock/.test(norm(await page.locator('.cnp-foot').innerText())), 'locking a slot updates lock count');
    await page.locator('.cnp-locks-actions button', { hasText: 'Clear all slot locks' }).click();
    await page.waitForTimeout(250);
    assert(/No slot locks/.test(norm(await page.locator('.cnp-foot').innerText())), 'Clear all slot locks resets locks');
    await page.locator('.cnp-foot button', { hasText: 'Done' }).click();
    await page.waitForSelector('.cnp-modal', { state: 'detached' });
    await page.waitForTimeout(300);
    const poolCardText = norm(await page.locator('.opt-pool-card').innerText());
    assert(/Burning theme/.test(poolCardText) && /27 eligible/.test(poolCardText) && /Optimize freely/.test(poolCardText), `run bar pool card reflects Burning theme + gear policy: ${poolCardText}`);
    ok('Optimize pool modal: 7 groups/14 archetypes + 5 status themes readiness, Burning + Efreet 27, required/banned, locks & gear policies');

    // Pool/config auto-restore across reload + explicit presets + gear caps.
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('.optimize-page');
    await page.waitForTimeout(600);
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
    await page.waitForTimeout(300);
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
    await page.waitForTimeout(300);
    assert(/Saved config preset/.test(norm(await page.locator('.toast').innerText())), 'config preset saved toast');
    const presetSelect = page.locator('select[aria-label="Saved config presets"]');
    await presetSelect.selectOption('Smoke preset');
    await page.locator('.opt-advanced button', { hasText: /^Load$/ }).click();
    await page.waitForTimeout(300);
    assert(/Loaded config preset/.test(norm(await page.locator('.toast').innerText())), 'config preset loaded');
    await page.locator('.opt-advanced button', { hasText: /^Delete$/ }).click();
    await page.waitForTimeout(300);
    assert(/Deleted config preset/.test(norm(await page.locator('.toast').innerText())), 'config preset deleted');
    await page.locator('details.opt-advanced > summary').click();
    await page.waitForTimeout(200);

    // Progress + scrying orb + co-located Cancel.
    await page.locator('.opt-runbar .opt-run-btn').click();
    await page.waitForSelector('.opt-progress', { timeout: 5000 });
    assert(await page.locator('.opt-progress').isVisible(), 'progress card visible while optimizing');
    const progressBar = page.locator('.opt-progress [role="progressbar"]');
    assert((await progressBar.count()) === 1 && (await progressBar.getAttribute('aria-label')) === 'Optimization progress', 'progressbar labelled');
    assert((await page.locator('.opt-progress .opt-orb-core').count()) === 1 && (await page.locator('.opt-progress .opt-orb-rifts .opt-rift').count()) === 4, 'scrying orb + rift glimpses render while running');
    const progressCancel = page.locator('.opt-progress .opt-progress-actions button', { hasText: /Cancel search/i });
    assert((await progressCancel.count()) === 1 && await progressCancel.isVisible(), 'Cancel button co-located in progress card');
    assert(/Scrying|Optimizing|Starting|Warm/i.test(norm(await page.locator('.opt-progress').innerText())), 'progress card shows scrying/optimizing status');
    assert(/Cancel search/i.test(norm(await page.locator('.opt-runbar .opt-run-btn').innerText())), 'run bar swaps to Cancel search while running');
    await progressCancel.click();
    await page.waitForSelector('.opt-progress', { state: 'detached' });
    await page.waitForTimeout(350);
    assert(/Optimization cancelled/i.test(norm(await page.locator('.toast').innerText())), 'cancel notice appears');
    assert((await page.locator('.opt-error').count()) === 0, 'cancel does not surface an error');
    assert(/Run optimizer/i.test(norm(await page.locator('.opt-runbar .opt-run-btn').innerText())) && !(await page.locator('.opt-runbar .opt-run-btn').isDisabled()), 'Run optimizer returns enabled after cancel');
    ok('Optimize progress + scrying orb/rift glimpses + co-located Cancel, cancel notice, no error, Run returns');

    // Full max-effort run with Burning pool (27 eligible keeps runtime modest).
    const runStart = Date.now();
    await page.locator('.opt-runbar .opt-run-btn').click();
    await page.waitForSelector('.opt-results .opt-result-head', { timeout: 90000 });
    await page.waitForTimeout(700);
    assert((await page.locator('.opt-error').count()) === 0, `optimizer error: ${await page.locator('.opt-error').innerText().catch(() => '')}`);
    assert((await page.locator('.opt-progress').count()) === 0, 'progress card gone after run completes');
    const resultHead = page.locator('.opt-result-head');
    const resultHeadText = norm(await resultHead.innerText());
    assert(/Results/i.test(resultHeadText) && /Training Dummy \+ Enemy attack/.test(resultHeadText) && /Pool . Burning theme/.test(resultHeadText) && /Fusion . Prefer fusions/.test(resultHeadText) && /Gear . Optimize freely/.test(resultHeadText) && /Spec . Evoker/.test(resultHeadText), `result header shows benchmark + pool/fusion/gear/spec chips: ${resultHeadText.slice(0, 280)}`);
    const optMeta = norm(await page.locator('.opt-meta').innerText());
    assert(/Max effort.*full plan/i.test(optMeta) && /candidates evaluated/i.test(optMeta) && /3 real benchmark enemies/i.test(optMeta) && /27 in pool/.test(optMeta), `result meta shows full search scope: ${optMeta}`);
    assert((await page.locator('.opt-bench-tile').count()) === 2, 'two benchmark tiles rendered');
    const dummyPanel = norm(await page.locator('.opt-bench-tile.is-dummy').innerText());
    assert(/Expected damage/i.test(dummyPanel) && /TTK/i.test(dummyPanel) && /Speed/i.test(dummyPanel) && /Consistency/i.test(dummyPanel) && /Replay sim/i.test(dummyPanel), 'Training Dummy tile shows damage/TTK/speed/consistency + Replay sim');
    const enemyPanel = norm(await page.locator('.opt-bench-tile.is-enemy').innerText());
    assert(/Survivability/i.test(enemyPanel) && /Control/i.test(enemyPanel) && /Reliability/i.test(enemyPanel) && /Replay sim/i.test(enemyPanel), 'Enemy attack tile shows survivability/control/reliability + Replay sim');
    const factText = norm(await page.locator('.opt-facts').innerText());
    assert(/Weighted score/i.test(factText) && /Clause coverage . not scored/i.test(factText) && /Acquisition cost/i.test(factText) && /Fusions/i.test(factText) && /Exact \d+/.test(factText) && /Approx \d+/.test(factText) && /Unmodeled \d+/.test(factText), `summary fact tiles show score/coverage/cost/fusions: ${factText.slice(0, 260)}`);
    assert((await page.locator('.opt-party-grid .opt-party-card').count()) === 6 && (await page.locator('.opt-loadout .opt-loadout-item').count()) === 4, 'resulting party grid lists six slots + loadout summary');
    const changeRows = await page.locator('.opt-changes-panel .opt-change-row').count();
    assert(changeRows > 0, 'Top changes panel lists change rows');
    assert(!/Fusions:\s*$/im.test(await page.locator('.opt-changes-panel').innerText()), 'no awkward empty Fusions line');
    const expandChanges = page.locator('.opt-changes-panel .opt-expand-btn');
    if (await expandChanges.count()) {
      const before = await page.locator('.opt-changes-panel .opt-change-row').count();
      await expandChanges.click();
      await page.waitForTimeout(250);
      assert((await page.locator('.opt-changes-panel .opt-change-row').count()) >= before, 'Show all changes expands the changes list');
    }
    assert((await page.locator('.opt-why-acc').count()) === 1 && /Why this wins/i.test(norm(await page.locator('.opt-why-acc').innerText())), 'Why this wins accordion present');
    const altCards = page.locator('.opt-alt-card');
    assert((await altCards.count()) >= 3, `Alternatives panel shows ranked candidates (${await altCards.count()})`);
    assert((await page.locator('.opt-alt-card.is-selected').count()) === 1 && /#1/.test(norm(await page.locator('.opt-alt-card.is-selected').innerText())), 'top candidate is selected by default');
    await page.locator('.opt-alt-card').nth(1).locator('.opt-alt-select').click();
    await page.waitForTimeout(350);
    assert(/^#2/.test(norm(await page.locator('.opt-alt-card.is-selected').innerText())), 'selecting alternative #2 updates viewed candidate');
    await page.locator('.opt-alt-card').nth(0).locator('.opt-alt-select').click();
    await page.waitForTimeout(350);
    assert(/^#1/.test(norm(await page.locator('.opt-alt-card.is-selected').innerText())), 'reselecting #1 restores top candidate');
    const nextText = norm(await page.locator('.opt-next-steps').innerText());
    assert(/Next steps/i.test(nextText) && /Open Advisor/i.test(nextText) && /Numbers/i.test(nextText) && /Coverage details/i.test(nextText), `next steps offers Advisor/Numbers/Coverage details: ${nextText.slice(0, 200)}`);
    assert((await page.locator('.opt-next-steps .opt-next-links a, .opt-next-steps .opt-next-links button').count()) === 3, 'next steps has three navigation controls');
    assert(/Unmodeled \d+/i.test(nextText) && /Inert \d+/i.test(nextText) && /Approx \d+/i.test(nextText), `next steps shows unmodeled/inert/approx flags: ${nextText.slice(0, 200)}`);
    assert(/Measured|No measured red flags/i.test(nextText), 'next steps carries measured notes or empty state');
    await shot(page, '15c-optimize-result', true);
    ok(`Optimize full run (${((Date.now() - runStart) / 1000).toFixed(1)}s): result header chips, dual benchmark tiles, fact tiles, party/loadout, Top changes + Show all, Why, selectable Alternatives, Next steps`);

    // Made-build comparison panel (Original / Saved / Approved Shared groups).
    const madeSelect = page.locator('.opt-made-select select[aria-label="Made build to compare"]');
    const optgroups = await madeSelect.locator('optgroup').evaluateAll((els) => els.map((e) => e.label));
    assert(optgroups.includes('Original (source build)') && optgroups.includes('Saved builds') && optgroups.includes('Approved Shared builds'), `made build groups: ${optgroups.join(' | ')}`);
    let madeText = norm(await page.locator('.opt-made-panel').innerText());
    assert(/Optimized vs made build/.test(madeText) && /Verdict:/.test(madeText) && /Leads \d+–\d+ . \d+ tied/.test(madeText), `made panel verdict + leads: ${madeText.slice(0, 280)}`);
    assert(/Training Dummy benchmark/.test(madeText) && /Enemy attack benchmark/.test(madeText), 'made panel compares both benchmarks');
    const originalValue = await madeSelect.locator('option').first().getAttribute('value');
    const sharedOption = madeSelect.locator('option', { hasText: 'Smoke Blaze Evoker' }).first();
    assert((await sharedOption.count()) === 1, 'made selector lists approved Shared build');
    await madeSelect.selectOption(await sharedOption.getAttribute('value'));
    await page.waitForTimeout(500);
    madeText = norm(await page.locator('.opt-made-panel').innerText());
    assert(/Smoke Blaze Evoker/.test(madeText) && /Approved shared build/i.test(madeText) && /Verdict:/.test(madeText), 'made panel can compare an Approved Shared build');
    await madeSelect.selectOption(originalValue);
    await page.waitForTimeout(400);
    assert(/Source build \(snapshot\)/.test(norm(await page.locator('.opt-made-panel').innerText())), 'made selector returns to Original snapshot');

    // Pin candidate, details accordion (full evaluate coverage/turn logs).
    await page.locator('.opt-actions-row .opt-pin-toggle').click();
    await page.waitForTimeout(300);
    assert((await page.locator('.opt-actions-row .opt-pin-toggle').getAttribute('aria-pressed')) === 'true' && /Pinned/.test(norm(await page.locator('.opt-actions-row .opt-pin-toggle').innerText())), 'Pin candidate button switches to Pinned');
    assert((await page.locator('.opt-alt-card.is-pinned').count()) >= 1 && /Pinned/.test(norm(await page.locator('.opt-alt-card.is-pinned').first().innerText())), 'pinned row marked in alternatives cards');
    await page.locator('.opt-next-steps button', { hasText: 'Coverage details' }).click();
    await page.waitForTimeout(900);
    assert(await page.locator('details.opt-details').evaluate((el) => el.open), 'Coverage details opens the Details accordion');
    const detailsText = norm(await page.locator('.opt-details').innerText());
    assert(/Score math \(objective = .* weight . quality\)/.test(detailsText) && /Coverage .* clause-level exact \/ approx \/ unmodeled/.test(detailsText) && /Enemy clauses: exact/.test(detailsText), `details include score math + clause coverage: ${detailsText.slice(0, 320)}`);
    assert(/Benchmarks, sources & searched fields/.test(detailsText) && /Assumptions & formulas/.test(detailsText) && /Optimizer notes/.test(detailsText) && /Per-effect contribution/.test(detailsText) && /Turn logs/.test(detailsText), 'details include sources, assumptions, notes, contribution and turn logs');
    assert((await page.locator('.opt-score-table tbody tr').count()) >= 7, 'score table lists weighted components');
    assert((await page.locator('.opt-cov-table tbody tr').count()) >= 2, 'coverage table lists active effects');
    assert((await page.locator('.opt-log-details').count()) === 2 && /Dummy turn log/.test(detailsText) && /Enemy attack turn log/.test(detailsText), 'details include dummy + enemy turn log blocks');
    ok('Optimize made-build panel groups/raw Compare metrics, Pin candidate, Details score math/coverage/assumptions/sources/contribution/turn logs');

    // Stale snapshot after local Turns change; global SimOptions untouched until explicit Save settings globally.
    const turnsInput = page.locator('.opt-config input[aria-label="Turns"]');
    assert((await turnsInput.inputValue()) === '5', 'optimizer snapshot horizon starts at 5');
    const factBefore = norm(await page.locator('.opt-facts').innerText());
    await turnsInput.fill('9');
    await turnsInput.press('Tab');
    await page.waitForTimeout(600);
    const staleText = norm(await page.locator('.opt-stale').innerText());
    assert(/Settings changed since this run/.test(staleText) && /5 turns/.test(staleText), `stale banner shows snapshot horizon: ${staleText}`);
    assert(/Burning theme/.test(staleText) && /Prefer fusions/.test(staleText) && /Optimize freely/.test(staleText), 'stale banner names snapshot pool/fusion policy/gear policy');
    assert(!/9 turns/.test(staleText), 'stale banner does not use the changed horizon');
    assert(norm(await page.locator('.opt-facts').innerText()) === factBefore, 'result metrics stay on snapshot horizon after Turns changes');
    assert((await page.locator('.opt-actions-note').count()) === 1 && /snapshot settings/i.test(norm(await page.locator('.opt-actions-note').innerText())), 'stale note warns save/export use snapshot');
    let simRaw = await page.evaluate((k) => localStorage.getItem(k), SIM_OPTIONS_KEY);
    let simOpts = simRaw ? JSON.parse(simRaw) : null;
    assert(!simOpts || simOpts.horizon !== 9, 'Optimize local settings do not overwrite global SimOptions');
    await page.locator('.opt-config .opt-save-global').click();
    await page.waitForTimeout(350);
    assert(/Saved these Optimize settings as the global SimOptions/.test(norm(await page.locator('.toast').innerText())), 'explicit Save settings globally toast');
    simOpts = JSON.parse(await page.evaluate((k) => localStorage.getItem(k), SIM_OPTIONS_KEY));
    assert(simOpts.horizon === 9, 'explicit Save settings globally writes SimOptions');
    assert(norm(await page.locator('.opt-facts').innerText()) === factBefore, 'saving global settings does not mutate existing result snapshot');
    await shot(page, '15d-optimize-stale', false);
    ok('Optimize stale snapshot banner + explicit Save settings globally; existing results stay on snapshot 5 turns');

    // Replay sim opens on-demand full simulation ReplayModal.
    const replayBtn = page.locator('.opt-bench-tile.is-dummy .opt-replay-btn');
    assert((await replayBtn.count()) === 1 && !(await replayBtn.isDisabled()), 'Replay sim button enabled on Training Dummy tile');
    await replayBtn.click();
    await page.waitForSelector('.replay-modal .replay-panel', { timeout: 30000 });
    await page.waitForTimeout(350);
    const optReplayText = norm(await page.locator('.replay-modal').innerText());
    assert(/Battle replay . Training Dummy/i.test(optReplayText) && /SIMULATED/i.test(optReplayText) && /Expected.*Best.*Worst/i.test(optReplayText), `Optimize Replay sim opens full simulation replay: ${optReplayText.slice(0, 220)}`);
    assert(Number(await page.locator('.replay-modal .replay-panel').getAttribute('data-beats')) > 0, 'Optimize replay has events');
    await page.keyboard.press('Escape');
    await page.waitForSelector('.replay-modal', { state: 'detached' });
    await page.waitForTimeout(250);
    ok('Optimize Replay sim: on-demand full evaluate opens Battle replay modal with RNG controls/events');

    // Export menu (Copy JSON) + Save as new build stays on Optimize; original untouched.
    await page.locator('.opt-export-menu > button').click();
    const exportItems = (await page.locator('.opt-export-pop [role="menuitem"]').allInnerTexts()).map(norm);
    assert(exportItems.includes('Download JSON file') && exportItems.includes('Copy JSON'), `Optimize Export menu offers JSON download/copy: ${exportItems.join(' | ')}`);
    await page.locator('.opt-export-pop [role="menuitem"]', { hasText: 'Copy JSON' }).click();
    await page.waitForTimeout(400);
    const copiedOptJson = await page.evaluate(() => navigator.clipboard.readText());
    assert(copiedOptJson.trim().startsWith('{') && copiedOptJson.includes('"name"'), 'Copy JSON copies optimized build JSON');
    const beforeSaveList = await readStorageJson(page, STORE_KEY);
    await page.locator('.opt-actions-row button', { hasText: /Save as new build|Save separate build anyway/ }).click();
    await page.waitForTimeout(650);
    assert(/\/build\/[^/]+\/optimize/.test(page.url()), `Save copy stays on Optimize: ${page.url()}`);
    assert(await page.locator('.opt-results .opt-result-head').isVisible(), 'Optimize results remain visible after Save copy');
    const saveToast = norm(await page.locator('.toast').innerText());
    assert(/Saved/.test(saveToast) && /original untouched/i.test(saveToast) && /Snapshot settings stay with this result/i.test(saveToast) && /global SimOptions were not overwritten/i.test(saveToast), `Save copy toast explains snapshot behavior: ${saveToast}`);
    const afterSaveList = await readStorageJson(page, STORE_KEY);
    assert(afterSaveList.length === beforeSaveList.length + 1, 'Save copy creates one Saved build');
    const savedCopy = afterSaveList.find((b) => !beforeSaveList.some((x) => x.id === b.id));
    assert(savedCopy?.name.includes('Optimized'), `optimized copy named distinctly: ${savedCopy?.name}`);

    // Save & Compare opens full Compare with embedded optimized copy + made build + snapshot settings.
    await page.locator('.opt-actions-row button', { hasText: 'Save & Compare' }).click();
    await page.waitForURL(/\/compare/, { timeout: 15000 });
    await page.waitForSelector('.compare-page');
    await page.waitForFunction(() => document.querySelectorAll('.compare-chip').length === 2 && document.querySelectorAll('.compare-arena-col').length === 2, null, { timeout: 20000 });
    await page.waitForTimeout(1300);
    const optCompareUrl = page.url();
    assert(/[?&]b=mine:embed_0,mine:embed_1/.test(optCompareUrl) && /[?&]s=/.test(optCompareUrl) && /[?&]set=/.test(optCompareUrl) && /[?&]sc=/.test(optCompareUrl), `Save & Compare URL carries embedded picks + settings snapshot + scenario set + share codes: ${optCompareUrl.slice(0, 220)}`);
    const optCompareTitles = (await page.locator('.compare-chip .compare-chip-title').allInnerTexts()).map(norm);
    assert(optCompareTitles.length === 2 && /Optimized/.test(optCompareTitles[0]) && optCompareTitles[1] === originalBuildName, `Compare shows optimized copy + made build: ${optCompareTitles.join(' | ')}`);
    assert((await page.locator('.compare-chip .compare-badge.is-embedded').count()) === 2, 'both Compare chips marked embedded link copy');
    assert((await page.locator('.compare-chip.is-anchor .compare-badge.is-anchor').innerText()) === 'Starting build', 'optimized copy is starting build');
    const bannerText = norm(await page.locator('.compare-link-banner').innerText());
    assert(/Using settings from this link/.test(bannerText) && /5 turns/.test(bannerText) && /Benchmark gear/.test(bannerText) && /nothing was saved/.test(bannerText), `Compare link settings banner: ${bannerText}`);
    const optCompareTabs = await page.locator('.compare-scenario-tab').count();
    assert(optCompareTabs >= 3 && norm(await page.locator('.compare-set-mode').innerText()) === 'Auto-picked', `Save & Compare arrives with auto-picked benchmark scenarios (${optCompareTabs})`);
    await setAccordion(page.locator('.compare-arena-section .compare-all-metrics-acc'), 'All scenario focus metrics', true);
    assert((await page.locator('.compare-arena-section .compare-all-metrics-acc .compare-metrics-table').first().locator('thead th').count()) === 3, 'Compare shows metric + 2 columns for optimized/made');
    const beforeUseSettings = norm(await page.locator('.compare-settings-summary').innerText());
    assert(/5 turns/.test(beforeUseSettings) && /Benchmark gear/.test(beforeUseSettings), `Compare uses snapshot benchmark settings (5 turns): ${beforeUseSettings}`);
    await page.locator('.compare-link-banner button', { hasText: 'Use my settings' }).click();
    await page.waitForTimeout(450);
    assert((await page.locator('.compare-link-banner').count()) === 0, 'Use my settings dismisses link snapshot banner');
    assert(/9 turns/.test(norm(await page.locator('.compare-settings-summary').innerText())), 'Use my settings switches to saved local SimOptions (9 turns)');
    await shot(page, '15e-optimize-compare', false);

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
    ok('Optimize Save copy stays on Optimize + Export/Copy JSON + Save & Compare opens Compare with embedded optimized copy, made build, snapshot settings + Use my settings; original untouched');
    await context.close();
  }

  // ---------------------------------------------------------------- Tutorial (two cuts, simplified player, chapters, transcript, deep links)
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
    assert(/^Tutorial\b/.test(tutHead.replace(/^.*?Tutorial\b/, 'Tutorial')) && /Two cuts .* music \+ captions/i.test(tutHead), `Tutorial heading and two-cut promise: ${tutHead.slice(0, 180)}`);
    const cutCards = page.locator('.tut-cuts .tut-cut-card');
    assert((await cutCards.count()) === 2, 'tutorial offers two cut cards');
    const cutTexts = (await cutCards.allInnerTexts()).map(norm);
    assert(cutTexts.some((t) => /Feature Tour/.test(t) && /Quick tour/.test(t) && /4:30/.test(t)) && cutTexts.some((t) => /Complete Tutorial/.test(t) && /Full walkthrough/.test(t) && /12:50/.test(t)), `cut cards show names, taglines, durations: ${cutTexts.join(' | ')}`);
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
      sources: Array.from(v.querySelectorAll('source')).map((s) => ({ src: s.getAttribute('src') || '', type: s.getAttribute('type') || '' })),
      trackKind: v.querySelector('track')?.getAttribute('kind') || '',
      trackSrc: v.querySelector('track')?.getAttribute('src') || '',
      trackLang: v.querySelector('track')?.getAttribute('srclang') || '',
      trackDefault: v.querySelector('track')?.hasAttribute('default') || false,
    }));
    assert(videoFacts.controls && !videoFacts.autoplay && videoFacts.preload === 'metadata' && videoFacts.paused, `video has controls, no autoplay, metadata preload, starts paused: ${JSON.stringify(videoFacts)}`);
    assert(videoFacts.poster.includes('media/tutorial/poster-highlight.jpg') && videoFacts.sources.length === 2 && videoFacts.sources[0].src.includes('media/tutorial/tutorial-highlight-1080p.mp4') && videoFacts.sources[0].type === 'video/mp4' && videoFacts.sources[1].src.includes('media/tutorial/tutorial-highlight-720p.mp4'), `highlight cut poster + 1080p/720p MP4 sources: ${JSON.stringify(videoFacts.sources)}`);
    assert(videoFacts.trackKind === 'captions' && videoFacts.trackSrc.includes('media/tutorial/tutorial-highlight.en.vtt') && videoFacts.trackLang === 'en' && videoFacts.trackDefault, 'English VTT caption track is default');
    assert(videoFacts.cut === 'highlight' && videoFacts.duration === '270', `highlight cut metadata matches 270s timeline: ${videoFacts.cut}/${videoFacts.duration}`);
    assert((await page.locator('.tut-bigplay').count()) === 1 && (await page.locator('.tut-bigplay').getAttribute('aria-label')) === 'Play Feature Tour', 'large Play overlay labelled for Feature Tour');
    assert((await page.locator('.tut-rail .tut-rail-seg').count()) === 7 && (await page.locator('.tut-chapters .tut-chapter').count()) === 7, 'highlight cut has 7 rail seek segments + 7 chapter rows');
    assert((await page.locator('.tut-chapters .tut-chapter.is-active').count()) === 1 && /Start here/.test(norm(await page.locator('.tut-now-title').innerText())), 'active chapter starts at Start here');
    assert(norm(await page.locator('.tut-now-time').innerText()) === '0:00', 'player clock starts at 0:00');
    assert((await page.locator('.tut-quick .tut-step').count()) === 5, 'Quick start lists 5 steps');
    const dlChips = page.locator('.tut-dls .tut-dl');
    const dlLabels = (await dlChips.allInnerTexts()).map(norm);
    assert(dlLabels.join('|') === '1080p MP4|720p MP4|VTT|SRT', `highlight download chips list 1080p/720p/VTT/SRT: ${dlLabels.join(' | ')}`);
    assert((await dlChips.nth(0).getAttribute('href')).includes('media/tutorial/tutorial-highlight-1080p.mp4') && (await dlChips.nth(2).getAttribute('href')).includes('tutorial-highlight.en.vtt'), 'highlight download chip hrefs point at cut media');
    await assertNoOverflow(page, 'tutorial desktop');

    // Transcript details collapsed by default; expands via summary, timestamps + chapter buttons seek.
    const transcript = page.locator('details.tut-transcript');
    assert(!(await transcript.evaluate((el) => el.open)), 'transcript starts collapsed');
    await transcript.locator('summary.tut-tx-summary').click();
    await page.waitForTimeout(300);
    assert(await transcript.evaluate((el) => el.open), 'clicking transcript summary expands details');
    assert((await page.locator('.tut-transcript-section').count()) === 7 && (await page.locator('.tut-ts').count()) > 20, 'highlight transcript renders 7 chapter sections with timestamp buttons');
    const playsBeforeTranscript = await page.evaluate(() => window.__smokePlayCalls);
    await page.locator('.tut-transcript-section h3 button').nth(2).click();
    await page.waitForTimeout(300);
    assert(page.url().includes('chapter=workbench') && (await page.evaluate(() => window.__smokePlayCalls)) > playsBeforeTranscript, 'transcript chapter timestamp seeks + updates URL');
    await transcript.locator('summary.tut-tx-summary').click();
    await page.waitForTimeout(220);
    assert(!(await transcript.evaluate((el) => el.open)), 'second summary click collapses transcript');

    // Chapter seek + cut switch.
    await page.locator('.tut-chapter-btn').nth(2).click();
    await page.waitForTimeout(300);
    assert(page.url().includes('chapter=workbench'), `chapter button updates deep-link URL: ${page.url()}`);
    assert(/Workbench, fusion & Upgrade/.test(norm(await page.locator('.tut-now-title').innerText())), 'chapter seek activates Workbench chapter');
    assert((await page.evaluate(() => window.__smokePlayCalls)) >= 2, 'chapter seek asks the player to play');
    assert(await video.evaluate((v) => v.paused), 'video remains paused with stubbed play (no autoplay)');
    await page.locator('#cut-tab-full').click();
    await page.waitForTimeout(550);
    assert(page.url().includes('cut=full') && page.url().includes('chapter=workbench'), `cut switch keeps matching chapter deep link: ${page.url()}`);
    assert((await page.locator('#cut-tab-full').getAttribute('aria-selected')) === 'true', 'Complete Tutorial cut becomes active');
    const fullFacts = await page.locator('video.tut-video').evaluate((v) => ({
      cut: v.getAttribute('data-cut'), duration: v.getAttribute('data-duration'),
      poster: v.getAttribute('poster') || '', paused: v.paused,
      sources: Array.from(v.querySelectorAll('source')).map((s) => s.getAttribute('src') || ''),
      track: v.querySelector('track')?.getAttribute('src') || '',
    }));
    assert(fullFacts.cut === 'full' && fullFacts.duration === '770' && fullFacts.paused, `Complete Tutorial uses full cut 770s and stays paused: ${JSON.stringify(fullFacts)}`);
    assert(fullFacts.poster.includes('poster-full.jpg') && fullFacts.sources.some((s) => s.includes('tutorial-full-1080p.mp4')) && fullFacts.sources.some((s) => s.includes('tutorial-full-720p.mp4')) && fullFacts.track.includes('tutorial-full.en.vtt'), 'full cut loads full poster/MP4s/VTT assets');
    assert((await page.locator('.tut-rail .tut-rail-seg').count()) === 13 && (await page.locator('.tut-chapters .tut-chapter').count()) === 13, 'full cut has 13 rail segments + 13 chapter rows');
    assert(/Workbench & editing/.test(norm(await page.locator('.tut-now-title').innerText())), 'cut switch keeps mapped Workbench chapter active');
    const fullDls = await page.locator('.tut-dls .tut-dl').evaluateAll((els) => els.map((el) => ({ label: (el.textContent || '').trim(), href: el.getAttribute('href') || '' })));
    assert(fullDls.map((d) => d.label).join('|') === '1080p MP4|720p MP4|VTT|SRT' && fullDls[0].href.includes('tutorial-full-1080p.mp4') && fullDls[1].href.includes('tutorial-full-720p.mp4'), `full cut download chips link full assets: ${JSON.stringify(fullDls)}`);
    // Keyboard cut tabs: ArrowLeft from full returns to highlight and focuses the active tab.
    await page.locator('#cut-tab-full').focus();
    await page.keyboard.press('ArrowLeft');
    await page.waitForTimeout(400);
    assert(page.url().includes('cut=highlight') && await page.locator('#cut-tab-highlight').evaluate((el) => document.activeElement === el), `ArrowLeft switches cuts and focuses active highlight tab (${page.url()})`);
    await shot(page, '18-tutorial-desktop', true);

    // Deep links: direct chapter, cross-cut chapter switches cut, legacy tour alias canonicalizes.
    await gotoRoute(page, '/tutorial?cut=full&chapter=workbench');
    await page.waitForSelector('.tutorial-page');
    await page.waitForTimeout(450);
    assert((await page.locator('#cut-tab-full').getAttribute('aria-selected')) === 'true' && /Workbench & editing/.test(norm(await page.locator('.tut-now-title').innerText())), 'deep link lands on Complete Tutorial Workbench & editing chapter');
    assert((await page.locator('video.tut-video').getAttribute('data-cut')) === 'full' && await page.locator('video.tut-video').evaluate((v) => v.paused), 'deep-linked video stays paused');
    assert(!(await page.locator('.tut-transcript').evaluate((el) => el.open)), 'deep link page starts with transcript collapsed');
    await gotoRoute(page, '/tutorial?cut=highlight&chapter=guides');
    await page.waitForSelector('.tutorial-page');
    await page.waitForFunction(() => location.hash.includes('cut=full') && location.hash.includes('chapter=guides'), null, { timeout: 5000 });
    assert((await page.locator('#cut-tab-full').getAttribute('aria-selected')) === 'true' && /Inside an Atlas guide/.test(norm(await page.locator('.tut-now-title').innerText())), 'cross-cut chapter deep link switches to Complete Tutorial and canonical URL');
    await gotoRoute(page, '/tutorial?cut=tour');
    await page.waitForSelector('.tutorial-page');
    await page.waitForFunction(() => location.hash.includes('cut=highlight'), null, { timeout: 5000 });
    assert(page.url().includes('cut=highlight') && (await page.locator('#cut-tab-highlight').getAttribute('aria-selected')) === 'true', 'legacy ?cut=tour alias canonicalizes to highlight');
    ok('Tutorial: two cut cards, video controls/no-autoplay/metadata/two MP4 sources/VTT, 7 + 13 rail/chapter lists, 4 download chips, quick start, collapsed transcript toggle + chapter/timestamp seek, cut keyboard switch, deep/cross-cut/legacy links');
    await context.close();
  }

  // ---------------------------------------------------------------- Atlas guides (Home Atlas tab, filters, guide page accordions, actions, picker, save origin, optimize handoff)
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
    const atlasTags = norm(await hellRow.locator('.h-atags').innerText());
    assert(/Boss Killer/i.test(atlasTags) && /Glass Cannon/i.test(atlasTags) && /Combo/i.test(atlasTags), `Atlas row shows all three tag labels: ${atlasTags}`);
    assert((await hellRow.locator('.atlas-view-link').getAttribute('href')) === '#/guides/hell-knight-infernal-vanguard' && (await hellRow.locator('.atlas-endgame-link').getAttribute('href')) === '#/guides/hell-knight-infernal-vanguard/endgame', 'Atlas row links View guide + Open endgame');
    assert(/Hell Knight/.test(await hellRow.locator('.atlas-mini-steps').getAttribute('aria-label') || '') && (await hellRow.locator('.atlas-evidence').innerText()).length > 0, 'Atlas row exposes stage aria-label + evidence label');

    // Filters popover: specialization/stage/difficulty/tag + search + clear.
    await page.locator('.home-filters-btn').click();
    await page.waitForSelector('.home-filters-pop');
    assert((await page.locator('.home-filters-pop select').count()) === 4, 'Atlas filters popover exposes 4 selects');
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

    // Open guide page and verify header/hero/stepper/overview/loadout accordions.
    await hellRow.locator('.atlas-view-link').click();
    await page.waitForSelector('.guide-page');
    await page.waitForTimeout(450);
    assert(page.url().includes('#/guides/hell-knight-infernal-vanguard'), `View guide navigates to guide URL: ${page.url()}`);
    const guideHead = norm(await page.locator('.guide-head').innerText());
    assert(guideHead.includes(hellGuide.name) && guideHead.includes('Atlas curated') && guideHead.includes('Hell Knight') && /intermediate/i.test(guideHead), `guide head shows curated badge/spec/difficulty: ${guideHead.slice(0, 180)}`);
    assert(guideHead.includes(hellGuide.summary), 'guide head shows the guide summary');
    assert(/revision 1/i.test(norm(await page.locator('.guide-foot-note').innerText())) && /curated by/i.test(norm(await page.locator('.guide-foot-note').innerText())), `guide foot carries revision + curator: ${norm(await page.locator('.guide-foot-note').innerText()).slice(0, 240)}`);
    assert((await page.locator('.guide-breadcrumb').innerText()).includes('Atlas builds') && (await page.locator('.guide-breadcrumb a').count()) === 2, 'guide breadcrumb links Builds + Atlas builds');
    assert((await page.locator('.guide-hero .g-lineup .g-lu').count()) === 6 && (await page.locator('.guide-hero .g-lineup .g-lu.is-empty').count()) === 4, 'guide hero shows 6-slot endgame lineup');
    assert((await page.locator('.guide-stepper .guide-step').count()) === 5 && (await page.locator('.guide-stepper .guide-step.is-active').getAttribute('data-stage-id')) === 'early', 'guide stepper lists 5 stages with Early active');
    const stepLabels = (await page.locator('.guide-stepper .guide-step-label').allInnerTexts()).map(norm);
    assert(stepLabels.join('|') === 'Early|Mid|Late|Gate|Endgame', `guide stepper labels canonical compact order: ${stepLabels.join(' | ')}`);
    const overview = page.locator('.guide-overview');
    const overviewText = norm(await overview.innerText());
    assert(overviewText.includes(hellGuide.stages[0].headline) && /target RD 15/.test(overviewText) && /Goals/i.test(overviewText) && /Key changes/i.test(overviewText) && /Tips/i.test(overviewText) && /Upgrade priorities/i.test(overviewText), `stage overview shows headline/RD/goals/changes/tips/priorities: ${overviewText.slice(0, 280)}`);
    assert((await page.locator('.guide-overview .g-envelopes .g-env').count()) >= 3, 'stage overview shows planning-envelope pill row');
    const tipsAcc = overview.locator('.g-tips-acc');
    assert((await tipsAcc.locator('.obs-acc-head').getAttribute('aria-expanded')) === 'false', 'Tips accordion starts collapsed');
    await setAccordion(tipsAcc, 'Tips', true);
    assert((await tipsAcc.locator('.guide-tips-list li').count()) === (hellGuide.stages[0].tips || []).length, 'expanded Tips accordion lists all stage tips');
    const prioritiesAcc = overview.locator('.g-priorities-acc');
    await setAccordion(prioritiesAcc, 'Upgrade priorities', true);
    assert((await prioritiesAcc.locator('.guide-bullets-ordered li').count()) === (hellGuide.stages[0].upgradePriority || []).length, 'expanded Upgrade priorities lists all items');

    // Loadout: 6 slots, 2 filled + 4 empty, gear accordions collapsed then open.
    const loadout = page.locator('.guide-loadout');
    assert((await loadout.locator('.guide-slot').count()) === 6 && /2\/6 creatures/.test(norm(await loadout.locator('.guide-section-meta').innerText())), 'early stage loadout shows six slots with 2/6 creatures filled');
    assert((await loadout.locator('.guide-slot.is-empty').count()) === 4 && (await loadout.locator('.guide-slot-creature').count()) === 2, 'early stage cards mark 2 creature slots + 4 empty slots');
    const gearAcc = loadout.locator('.guide-slot .g-gear-acc').first();
    assert((await loadout.locator('.g-gear-acc').count()) === 2 && (await gearAcc.locator('.obs-acc-head').getAttribute('aria-expanded')) === 'false', 'filled slots carry collapsed Artifact & gems accordions');
    await gearAcc.locator('.obs-acc-head').click();
    await page.waitForTimeout(280);
    assert((await gearAcc.locator('.obs-acc-head').getAttribute('aria-expanded')) === 'true', 'gear accordion expands');
    const gearText = norm(await gearAcc.innerText());
    assert(/Artifact/i.test(gearText) && /Spell Gems/i.test(gearText) && /Nether Stone/i.test(gearText), `expanded gear accordion shows artifact/gems/nether detail: ${gearText.slice(0, 220)}`);
    await assertNoOverflow(page, 'guide desktop');

    // Long sections: Team rules, commentary, evidence, acquisition are collapsed accordions.
    const teamSection = page.locator('.guide-team');
    const teamAcc = teamSection.locator('.g-team-acc');
    assert((await teamAcc.locator('.obs-acc-head').getAttribute('aria-expanded')) === 'false', 'Team rules accordion starts collapsed');
    await setAccordion(teamAcc, 'Team rules & pick order', true);
    const teamText = norm(await teamAcc.innerText());
    assert((await teamAcc.locator('.guide-team-block').count()) >= 6 && /Specialization/i.test(teamText) && /Perks .* pick order/i.test(teamText) && /Anointments/i.test(teamText) && /Relics/i.test(teamText) && /Card targets/i.test(teamText) && /Guild targets/i.test(teamText), `expanded Team rules lists spec/perks/anointments/relics/cards/guilds: ${teamText.slice(0, 260)}`);

    const commentarySection = page.locator('.guide-commentary');
    const commentaryAcc = commentarySection.locator('.g-long-acc');
    assert((await commentaryAcc.locator('.obs-acc-head').getAttribute('aria-expanded')) === 'false', 'commentary accordion starts collapsed');
    await setAccordion(commentaryAcc, 'How to play & commentary', true);
    const commentaryText = norm(await commentaryAcc.innerText());
    assert(/How to play & commentary/i.test(commentaryText) && /Guide overview/i.test(commentaryText) && commentaryText.includes(hellGuide.overview.slice(0, 40)), 'expanded commentary includes guide overview + notes');
    assert((await commentaryAcc.locator('.guide-commentary-row').count()) >= 1, 'expanded commentary renders topic rows');
    if ((hellGuide.commentary?.anointNotes || hellGuide.commentary?.relicNotes || hellGuide.stages[0].commentary)) {
      assert(/Guide overview/i.test(commentaryText), 'commentary content rendered');
    }

    const evidenceSection = page.locator('.guide-evidence');
    const evidenceAcc = evidenceSection.locator('.g-long-acc');
    assert((await evidenceAcc.locator('.obs-acc-head').getAttribute('aria-expanded')) === 'false', 'evidence accordion starts collapsed');
    await setAccordion(evidenceAcc, 'Evidence & known gaps', true);
    const evidenceText = norm(await evidenceAcc.innerText());
    assert(/Evidence & known gaps/i.test(evidenceText) && /Simulated/i.test(evidenceText) && /Known model gaps/i.test(evidenceText) && /Optimizer metrics/i.test(evidenceText) && /Simulator coverage/i.test(evidenceText), `expanded evidence panel shows simulated/known gaps/optimizer/simulator coverage: ${evidenceText.slice(0, 260)}`);
    assert((await evidenceAcc.locator('.guide-gaps li').count()) === (hellGuide.evidence.knownModelGaps || []).length, 'evidence lists every known model gap');

    const acqSection = page.locator('.guide-acquisition');
    const acqAcc = acqSection.locator('.g-long-acc');
    assert((await acqAcc.locator('.obs-acc-head').getAttribute('aria-expanded')) === 'false', 'acquisition accordion starts collapsed');
    await setAccordion(acqAcc, 'Acquisition route & shopping', true);
    assert((await acqAcc.locator('.guide-acq-phase').count()) >= 1 && /Shopping list/i.test(norm(await acqAcc.innerText())), 'expanded acquisition details list phases + shopping list');
    await shot(page, '18c-atlas-guide-desktop', true);

    // Upgrade my build picker empty state on fresh device.
    await page.locator('.guide-upgrade-mine').click();
    await page.waitForSelector('.modal-card');
    const emptyPicker = norm(await page.locator('.modal-card').innerText());
    assert(/Upgrade to this stage/.test(emptyPicker) && /No saved builds yet/.test(emptyPicker) && /New build & upgrade/.test(emptyPicker), 'Upgrade my build with no saved builds explains + offers New build & upgrade');
    await page.keyboard.press('Escape');
    await page.waitForSelector('.modal-card', { state: 'detached' });
    assert((await readStorageJson(page, STORE_KEY)).length === 0, 'opening the empty upgrade picker creates no build');

    // Action bar: primary buttons + More menu containing Save & open Edit/Numbers/Playbook.
    const actionBarText = norm(await page.locator('.guide-action-bar').innerText());
    for (const label of ['Save stage', 'Upgrade my build', 'Optimize this stage', 'More']) {
      assert(actionBarText.includes(label), `guide action bar offers ${label}: ${actionBarText}`);
    }
    await page.locator('.guide-more-btn').click();
    await page.waitForSelector('.guide-more-menu');
    const moreItems = (await page.locator('.guide-more-menu .guide-save-open').allInnerTexts()).map(norm);
    assert(moreItems.join('|') === 'Save & open Edit|Save & open Numbers|Save & open Playbook', `More menu lists Save & open Edit/Numbers/Playbook: ${moreItems.join(' | ')}`);
    await page.keyboard.press('Escape');
    await page.waitForSelector('.guide-more-menu', { state: 'detached' });

    // Save stage -> banner + storage origin + Playbook attribution.
    await page.locator('.guide-save-stage').click();
    await page.waitForSelector('.guide-banner-saved');
    await page.waitForTimeout(650);
    const savedBanner = norm(await page.locator('.guide-banner-saved').innerText());
    assert(/Saved copy:/.test(savedBanner), `Save stage confirms saved copy: ${savedBanner.slice(0, 180)}`);
    const bannerLinks = (await page.locator('.guide-banner-saved .guide-saved-links a').allInnerTexts()).map(norm);
    assert(bannerLinks.join('|') === 'Open Edit|Numbers|Playbook|Upgrade', `saved banner links Open Edit/Numbers/Playbook/Upgrade: ${bannerLinks.join(' | ')}`);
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
    await page.locator('.guide-more-btn').click();
    await page.locator('.guide-more-menu .guide-save-open', { hasText: 'Save & open Edit' }).click();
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
    await page.locator('.guide-more-btn').click();
    await page.locator('.guide-more-menu .guide-save-open', { hasText: 'Save & open Numbers' }).click();
    await page.waitForSelector('.numbers-page .numbers-hero');
    await page.waitForTimeout(600);
    stored = await readStorageJson(page, STORE_KEY);
    assert(stored.length === beforeNumbersCount + 1 && /\/build\/[^/]+\/numbers/.test(page.url()), 'Save & open Numbers creates a copy and opens Numbers');
    const numbersCopy = stored.find((b) => page.url().includes(`/build/${b.id}`));
    assert(numbersCopy && numbersCopy.originGuideId === `atlas:${hellGuide.slug}`, 'Numbers copy keeps Atlas origin');

    const beforePlaybookCount = stored.length;
    await gotoRoute(page, '/guides/hell-knight-infernal-vanguard/early');
    await page.waitForSelector('.guide-page');
    await page.locator('.guide-more-btn').click();
    await page.locator('.guide-more-menu .guide-save-open', { hasText: 'Save & open Playbook' }).click();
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

    // Upgrade my build picker with saved copies -> Upgrade target prefilled; choose an Early copy to guarantee a plan.
    await gotoRoute(page, '/guides/hell-knight-infernal-vanguard/mid');
    await page.waitForSelector('.guide-page');
    await page.locator('.guide-upgrade-mine').click();
    await page.waitForSelector('.modal-card');
    const pickerTitle = norm(await page.locator('.modal-card .modal-title').innerText());
    assert(pickerTitle === 'Upgrade to this stage' && /Hell Knight . Infernal Vanguard . Mid/.test(norm(await page.locator('.modal-card .modal-subtitle').innerText())), `Upgrade picker names target stage: ${pickerTitle}`);
    assert((await page.locator('.guide-picker-list li').count()) === stored.length && /Spec match/.test(norm(await page.locator('.guide-picker-list').innerText())), `Upgrade picker lists ${stored.length} saved builds with spec matches`);
    const earlyPickerRow = page.locator('.guide-picker-list li', { hasText: /Early/ }).first();
    assert((await earlyPickerRow.count()) === 1, 'Upgrade picker includes an Early-snapshot copy');
    await earlyPickerRow.locator('button', { hasText: 'Upgrade this build' }).click();
    await page.waitForSelector('.upgrade-page');
    await page.waitForTimeout(450);
    assert(/\/build\/[^/]+\/upgrade\?guide=hell-knight-infernal-vanguard&stage=mid/.test(page.url()), `Upgrade picker opens Upgrade page for guide+mid: ${page.url()}`);
    assert((await page.locator('select[aria-label="Target Atlas build guide"]').inputValue()) === `atlas:${hellGuide.slug}` && (await page.locator('select[aria-label="Target guide stage"]').inputValue()) === 'mid', 'Upgrade page prefills guide + Mid target');
    assert((await page.locator('.upgrade-plan-toolbar').count()) === 1 && (await page.locator('.upgrade-action').count()) > 0, 'Upgrade page shows a plan from the Early copy');

    // Stage stepper navigation -> Mid overview + collapsed upgrade preview + 4/6 loadout.
    await gotoRoute(page, '/guides/hell-knight-infernal-vanguard/early');
    await page.waitForSelector('.guide-page');
    await page.locator('.guide-step[data-stage-id="mid"]').click();
    await page.waitForFunction(() => location.hash.includes('/guides/hell-knight-infernal-vanguard/mid'), null, { timeout: 5000 });
    await page.waitForTimeout(450);
    assert((await page.locator('.guide-stepper .guide-step.is-active').getAttribute('data-stage-id')) === 'mid' && (await page.locator('.guide-stage-headline').innerText()).includes('Asura engine comes online'), 'stepper navigation switches to Mid stage overview');
    assert(/4\/6 creatures/.test(norm(await page.locator('.guide-loadout .guide-section-meta').innerText())), 'Mid stage loadout reports 4/6 creatures');
    const upPreview = page.locator('.guide-upgrade-preview');
    assert((await upPreview.locator('.obs-acc-head').first().getAttribute('aria-expanded')) === 'false', 'Upgrade from Early preview starts collapsed');
    assert(/Upgrade from Early/.test(norm(await upPreview.locator('.obs-acc-head').first().innerText())), 'Upgrade preview head names Early -> Mid');
    await upPreview.locator('.obs-acc-head').first().click();
    await page.waitForTimeout(250);
    const upPreviewOpen = norm(await upPreview.innerText());
    assert(/Use this stage as upgrade target/.test(upPreviewOpen) && (await upPreview.locator('.guide-use-target-btn').count()) === 1, 'expanded Mid upgrade preview exposes target button');
    assert((await page.locator('.guide-stage-foot .guide-next-stage').count()) === 1 && /next stage/i.test(norm(await page.locator('.guide-next-stage').innerText())) && /late/i.test(norm(await page.locator('.guide-next-stage').innerText())), 'Mid stage offers Next stage: Late link');
    assert((await page.locator('.guide-stage-foot a.g-pager.prev', { hasText: /previous stage/i }).count()) === 1 && /early/i.test(norm(await page.locator('.guide-stage-foot a.g-pager.prev').innerText())), 'stage foot links Previous stage: Early');

    // Unknown guide slug shows neutral missing state.
    await gotoRoute(page, '/guides/not-a-real-guide');
    await page.waitForSelector('.guide-missing');
    const missingGuide = norm(await page.locator('.guide-missing').innerText());
    assert(/Guide not found/.test(missingGuide) && /Atlas builds/.test(missingGuide) && /Back to builds/.test(missingGuide), `unknown guide shows Guide not found + actions: ${missingGuide.slice(0, 180)}`);
    ok('Atlas guides: Home Atlas rows/filters/search, hero/stepper/overview accordions, loadout/gear accordions, team/commentary/evidence/acquisition accordions, empty + populated Upgrade picker, Save stage origin, Playbook attribution, More-menu Save & open Edit/Numbers/Playbook, Optimize stage caps, stepper + preview/Mid, missing state');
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
    const targetSummaryHead = norm(await page.locator('.upgrade-target-summary').innerText());
    assert(/Atlas guide/i.test(targetSummaryHead) && /Early/.test(targetSummaryHead) && /Hell Knight/.test(targetSummaryHead), `target summary names Atlas guide + stage: ${targetSummaryHead.slice(0, 180)}`);
    assert((await page.locator('.upgrade-target-party .up-tcp-t').count()) === 6 && (await page.locator('.upgrade-target-party .up-tcp-t:not(.is-empty)').count()) === 2, 'target summary renders six Early party tiles with two creatures');
    assert((await page.locator('.upgrade-target-summary .up-envelopes .g-env').count()) >= 3, 'target summary shows stage planning envelope pills');
    await shot(page, '18d-upgrade-on-target', false);

    // Jump target to Mid -> plan with actions.
    await page.locator('.upgrade-stage-banner button', { hasText: 'Next stage target' }).click();
    await page.waitForSelector('.upgrade-plan-toolbar');
    await page.waitForTimeout(500);
    assert(page.url().includes('stage=mid') && (await page.locator('select[aria-label="Target guide stage"]').inputValue()) === 'mid', 'Next stage target updates URL + select to mid');
    assert((await page.locator('.upgrade-target-pill').innerText()).includes('Mid') && /Atlas guide/i.test(norm(await page.locator('.upgrade-target-summary').innerText())), 'target summary + pill describe Atlas Mid target');
    const actionCount = await page.locator('.upgrade-action').count();
    assert(actionCount === 74, `Mid plan lists 74 upgrade actions (${actionCount})`);
    const toolbar = page.locator('.upgrade-plan-toolbar');
    for (const label of ['Apply all', 'Apply selected', 'Save as new build', 'Optimize for this stage']) {
      assert((await toolbar.getByRole('button', { name: new RegExp(label, 'i') }).count()) === 1, `plan toolbar offers ${label}`);
    }
    assert(/^\d+ of \d+ actions? selected/.test(norm(await page.locator('.upgrade-count').innerText())) && new RegExp(`^${actionCount} of ${actionCount} actions selected`).test(norm(await page.locator('.upgrade-count').innerText())), `all plan actions selected by default: ${norm(await page.locator('.upgrade-count').innerText())}`);
    assert((await page.locator('.upgrade-action[data-checked="true"]').count()) === actionCount, 'all action checkboxes checked by default');
    assert((await page.locator('.upgrade-cost-strip .up-stat-tile').count()) >= 3, 'selected upgrade totals strip renders StatTiles');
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
    ok(`Upgrade plan: prefilled target + summary/envelope/party, Already on target, Mid ${actionCount}-action plan, selection None/Select all, Save as new copy keeps original, destructive confirm Cancel, Apply all -> notice/on-target/persist, Undo restores plan+loadout, Optimize stage handoff`);
    await context.close();
  }

  // ---------------------------------------------------------------- App shell (topbar/footer, lazy fallback, command palette, Settings sheet, redirects, build workspace)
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
    assert(!initialResources.some((u) => /\/assets\/(DataPage|CodexPage|TutorialPage|GuidePage|PlaybookPage|OptimizePage|ComparePage|UpgradePage|NumbersPage|WorkbenchPage|SubmitPage|FusionPage)-/.test(u)), `Home does not eagerly load lazy route chunks (${initialResources.filter((u) => u.includes('/assets/')).map((u) => u.split('/assets/')[1]).join(', ')})`);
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
    const paletteTool = page.locator('.topbar-tool.cmdk-trigger');
    assert((await paletteTool.getAttribute('aria-label')) === 'Search and jump (Ctrl+K)' && (await paletteTool.locator('.cmdk-trigger-hint').innerText()).replace(/\s+/g, '') === 'CtrlK', 'topbar palette tool exposes accessible label + Ctrl K key hint');
    assert((await page.locator('.topbar-settings').getAttribute('aria-label')) === 'Settings', 'topbar Settings gear exposed');
    const footerText = norm(await page.locator('.site-footer').innerText());
    assert(/Siralim Atlas/.test(footerText) && /An unofficial fan-made planner/.test(footerText) && /No accounts\. No tracking\. Saved builds stay on this device\./.test(footerText), `footer carries brand/disclaimer/device note: ${footerText.slice(0, 260)}`);
    const footerLinkLabels = (await page.locator('.footer-link').allInnerTexts()).map(norm);
    assert(footerLinkLabels.join('|') === 'Tutorial|GitHub|Releases|Siralim Wiki', `footer links include Tutorial + project links: ${footerLinkLabels.join(' | ')}`);
    const footerMeta = norm(await page.locator('.footer-meta').innerText());
    assert(/Snapshot/.test(footerMeta) && /build/.test(footerMeta), `footer meta lists snapshot/build: ${footerMeta}`);
    const mainMinHeight = await page.locator('.app-main').evaluate((el) => getComputedStyle(el).minHeight);
    assert(mainMinHeight && mainMinHeight !== '0px', 'app-main reserves viewport height below topbar');

    // Command palette (Ctrl+K): groups/icons/highlight/Enter/Esc + topbar trigger.
    await page.keyboard.press('Control+k');
    await page.waitForSelector('.cmdk-panel[role="dialog"]');
    await page.waitForTimeout(250);
    assert((await page.locator('.cmdk-panel').getAttribute('aria-label')) === 'Command palette', 'Ctrl+K opens the Command palette dialog');
    assert(await page.locator('.cmdk-input').evaluate((el) => document.activeElement === el), 'command palette focuses its search input');
    assert((await page.locator('.cmdk-input').getAttribute('aria-label')) === 'Search pages, builds, creatures, traits, spells, and guides', 'command palette input has descriptive aria-label');
    const initialPaletteGroups = (await page.locator('.cmdk-group-label').allInnerTexts()).map((t) => norm(t).toLowerCase());
    assert(initialPaletteGroups.includes('jump to') && initialPaletteGroups.includes('commands') && initialPaletteGroups.includes('recent builds'), `empty palette shows Jump to, Commands and Recent builds: ${initialPaletteGroups.join(' | ')}`);
    assert((await page.locator('.cmdk-row .cmdk-ico > *').count()) >= (await page.locator('.cmdk-row').count()), 'every initial palette row renders an icon');
    await shot(page, '18h-command-palette', false);
    await page.locator('.cmdk-input').fill('hell knight');
    await page.waitForFunction(() => (document.querySelectorAll('.cmdk-group-label').length >= 2 && document.querySelector('.cmdk-row.is-active')?.textContent?.includes('Hell Knight')), null, { timeout: 5000 });
    const hellGroups = (await page.locator('.cmdk-group-label').allInnerTexts()).map((t) => norm(t).toLowerCase());
    assert(hellGroups.includes('atlas guides') && hellGroups.includes('perks'), `hell knight results include Atlas guides + Perks: ${hellGroups.join(' | ')}`);
    const hellRowsText = norm(await page.locator('.cmdk-body').innerText());
    assert(/Hell Knight . Pyre Charge/.test(hellRowsText) && /Hell Knight . Infernal Vanguard/.test(hellRowsText), 'hell knight results list both Hell Knight guides');
    assert((await page.locator('.cmdk-row .obs-hl').count()) >= 2 && (await page.locator('.cmdk-row .cmdk-ico .gi, .cmdk-row .cmdk-ico svg').count()) >= 2, 'hell knight results highlight matched text + render icons');
    assert(/^1[0-9] results?$/.test(norm(await page.locator('.cmdk-foot-meta').innerText())) || /\d+ results?$/.test(norm(await page.locator('.cmdk-foot-meta').innerText())), `palette footer reports result count: ${norm(await page.locator('.cmdk-foot-meta').innerText())}`);
    const activeHell = norm(await page.locator('.cmdk-row.is-active').innerText());
    assert(activeHell.includes('Hell Knight'), `first active result is Hell Knight row: ${activeHell.slice(0, 120)}`);
    await page.keyboard.press('Enter');
    await page.waitForSelector('.guide-page', { timeout: 10000 });
    await page.waitForTimeout(400);
    assert(page.url().includes('#/guides/hell-knight-pyre-charge'), `Enter opens the active Hell Knight guide result: ${page.url()}`);
    assert((await page.locator('.guide-head h1').innerText()).includes('Pyre Charge'), 'Enter navigates to the selected guide page');
    await page.waitForSelector('.cmdk-layer', { state: 'detached' });
    await paletteTool.click();
    await page.waitForSelector('.cmdk-panel');
    await page.locator('.cmdk-input').fill('burning');
    await page.waitForFunction(() => document.querySelectorAll('.cmdk-row').length >= 5, null, { timeout: 5000 });
    await page.waitForTimeout(250);
    const burningGroups = (await page.locator('.cmdk-group-label').allInnerTexts()).map((t) => norm(t).toLowerCase());
    assert(burningGroups.includes('atlas guides') && burningGroups.includes('creatures') && burningGroups.includes('traits'), `burning results span guides/creatures/traits: ${burningGroups.join(' | ')}`);
    const burningRows = norm(await page.locator('.cmdk-body').innerText());
    assert(/Burning/i.test(burningRows) && (await page.locator('.cmdk-row .obs-hl').count()) >= 3, 'burning results highlight matches across rows');
    assert((await page.locator('.cmdk-row .cmdk-ico .sprite').count()) >= 1 && (await page.locator('.cmdk-row .cmdk-ico .gi').count()) >= 1, 'burning results use creature sprites and game icons');
    await page.keyboard.press('Escape');
    await page.waitForSelector('.cmdk-layer', { state: 'detached' });
    assert(page.url().includes('#/guides/hell-knight-pyre-charge'), 'Escape closes the palette without navigating');
    ok('Shell chrome + Command palette: 40px sticky topbar/tools + Ctrl K hint, footer links/meta/disclaimer, Ctrl+K palette groups/icons/highlight, hell knight Enter opens guide, burning sprites/game icons, Esc closes');

    // Settings sheet (Ctrl+,): backup export download, version/update check, reset confirmation + cancel.
    await page.keyboard.press('Control+,');
    await page.waitForSelector('.settings-sheet[role="dialog"]');
    await page.waitForTimeout(300);
    assert(norm(await page.locator('.settings-title').innerText()) === 'Settings', 'Ctrl+, opens the Settings sheet');
    const settingsText = norm(await page.locator('.settings-sheet').innerText());
    assert(/Data backup/i.test(settingsText) && /Reset local data/i.test(settingsText) && /App & updates/i.test(settingsText), `Settings sheet sections present: ${settingsText.slice(0, 220)}`);
    assert(/1 saved build/i.test(settingsText) && /preference/i.test(settingsText), `Settings summary shows saved build + preference counts: ${settingsText.slice(0, 180)}`);
    const factsText = norm(await page.locator('.settings-facts').innerText());
    assert(/Version\s+2\.1\.0/i.test(factsText) && /Data snapshot/i.test(factsText) && /Ruleset/i.test(factsText), `Settings facts show version 2.1.0 + snapshot + ruleset: ${factsText}`);
    const [backupDownload] = await Promise.all([
      page.waitForEvent('download', { timeout: 10000 }),
      page.locator('.settings-sheet button', { hasText: 'Export backup' }).click(),
    ]);
    assert(/^siralim-atlas-backup-\d{4}-\d{2}-\d{2}\.json$/.test(backupDownload.suggestedFilename()), `backup export filename: ${backupDownload.suggestedFilename()}`);
    const backupPath = await backupDownload.path();
    assert(!!backupPath, 'backup download has a readable temp path');
    const backupJson = JSON.parse(fs.readFileSync(backupPath, 'utf8'));
    assert(backupJson.format === 'siralim-atlas-backup' && backupJson.version === 1 && backupJson.appVersion === '2.1.0', 'backup file carries format/version/appVersion');
    assert(Array.isArray(backupJson.builds) && backupJson.builds.length === 1 && backupJson.builds[0].name === MAIN_BUILD.name, 'backup file includes the saved build');
    assert(backupJson.prefs && typeof backupJson.prefs === 'object', 'backup file includes preference map');
    await page.waitForSelector('.settings-section .settings-status[role="status"]');
    assert(/Backup exported: 1 build/.test(norm(await page.locator('.settings-section').first().locator('.settings-status').innerText())), 'backup export status confirms 1 build');
    const appSection = page.locator('.settings-section').filter({ hasText: 'App & updates' });
    await appSection.locator('button', { hasText: /Check for updates/i }).click();
    await page.waitForFunction(() => !!document.querySelector('.settings-section:last-of-type .settings-status'), null, { timeout: 8000 });
    const updateStatus = norm(await appSection.locator('.settings-status').innerText());
    assert(/Offline cache|Up to date|Update found|not available|Could not check/i.test(updateStatus), `update check reports a status: ${updateStatus}`);
    await page.locator('.settings-danger-row button').click();
    await page.waitForSelector('.modal-card');
    await page.waitForTimeout(200);
    assert(norm(await page.locator('.modal-card .modal-title').innerText()) === 'Reset local data?', 'Reset button opens Reset local data? confirmation');
    const resetModalText = norm(await page.locator('.modal-card').innerText());
    assert(/Delete all local builds and preferences on this device\?/.test(resetModalText) && /cannot be undone/.test(resetModalText), `reset confirmation explains destructive scope: ${resetModalText.slice(0, 200)}`);
    await page.locator('.modal-card button', { hasText: /^Cancel$/ }).click();
    await page.waitForSelector('.modal-card', { state: 'detached' });
    assert((await page.locator('.settings-sheet').count()) === 1 && (await readStorageJson(page, STORE_KEY)).length === 1, 'canceling reset keeps the Settings sheet open and build intact');
    await page.screenshot({ path: path.join(OUT, '18k-settings-sheet.png'), fullPage: false });
    await page.keyboard.press('Escape');
    await page.waitForSelector('.settings-sheet', { state: 'detached' });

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
    assert(fallbackText.includes('Siralim Atlas') && /Loading view/i.test(fallbackText), `RouteFallback is branded + concise: ${fallbackText}`);
    assert((await fallbackPage.locator('.route-fallback .route-fallback-mark svg').count()) === 1 && (await fallbackPage.locator('.route-fallback .route-fallback-mark .rf-orbit').count()) >= 1 && (await fallbackPage.locator('.route-fallback .route-fallback-bar').count()) === 1, 'RouteFallback renders sigil svg + progress bar');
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

    // Build workspace shell: topbar static, single 36px sticky workspace bar with 7 tabs, no footer/mobile nav.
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
    assert((await page.locator('.wb-name-input').inputValue()) === MAIN_BUILD.name && (await page.locator('.build-nav .wb-head').count()) === 1 && (await page.locator('.build-nav-tab').count()) === 7, 'build workspace bar merges build header + 7 tabs');
    const shellBuildTabs = (await page.locator('.build-nav-tab').allInnerTexts()).map(norm);
    assert(shellBuildTabs.join('|') === 'Edit|Fusion|Numbers|Optimize|Upgrade|Playbook|Compare', `workspace bar tabs include Fusion + Upgrade: ${shellBuildTabs.join(' | ')}`);

    ok('App shell: compact 40px topbar/footer, lazy DataPage + branded RouteFallback, redirects, build route static topbar + 36px sticky 7-tab bar');
    await context.close();

    // Reset confirmation in a clean context (no seed init script) truly clears local data and returns to fresh Home.
    {
      const { context: resetContext, page: resetPage } = await newPage({ width: 1440, height: 1000 });
      await gotoHome(resetPage);
      await resetPage.evaluate((builds) => {
        localStorage.setItem('siralim-atlas.builds.v1', JSON.stringify(builds));
      }, [MAIN_BUILD]);
      await resetPage.reload({ waitUntil: 'networkidle' });
      await resetPage.waitForSelector('.build-card');
      await resetPage.locator('.topbar-settings').click();
      await resetPage.waitForSelector('.settings-sheet');
      await resetPage.locator('.settings-danger-row button').click();
      await resetPage.waitForSelector('.modal-card');
      const reloadWait = resetPage.waitForEvent('load', { timeout: 10000 }).catch(() => null);
      await resetPage.locator('.modal-card button', { hasText: 'Delete local data' }).click();
      await reloadWait;
      await resetPage.waitForLoadState('networkidle');
      await resetPage.waitForSelector('.home', { timeout: 10000 });
      await resetPage.waitForSelector('.atlas-row', { timeout: 10000 });
      const afterReset = await readStorageJson(resetPage, STORE_KEY);
      assert(afterReset == null || (Array.isArray(afterReset) && afterReset.length === 0), `confirming reset clears saved builds (${JSON.stringify(afterReset)?.slice(0, 80)})`);
      assert((await resetPage.locator('.build-card').count()) === 0 && (await resetPage.locator('.atlas-row').count()) === 12, 'reset returns to fresh Home with Atlas default and no saved builds');
      assert(/Atlas builds/.test(norm(await resetPage.locator('.home-tab.is-active').innerText())), 'reset Home defaults back to Atlas builds');
      await resetContext.close();
    }
    ok('Settings sheet: Ctrl+, / gear open, version 2.1.0 + data info, Export backup downloads valid backup JSON, update check status, Reset confirm cancel keeps data + confirm clears local data and returns to fresh Home');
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
    assert(/Saved builds/.test(norm(await page.locator('.home-tab.is-active').innerText())) && (await page.locator('.build-card').count()) === 3, 'mobile home renders Saved builds cards');
    ok('mobile home (saved builds) loads without overflow');

    await gotoRoute(page, '/codex');
    await page.waitForSelector('.codex-page');
    await page.waitForTimeout(400);
    await shot(page, '05-codex-mobile');
    await assertNoOverflow(page, 'mobile codex');
    assert(/Showing 1.30 of 1,362 creatures/.test(norm(await page.locator('.codex-shelf-summary').innerText())), `mobile Codex remains 30/page (${norm(await page.locator('.codex-shelf-summary').innerText()).slice(0, 80)})`);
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
    assert((await page.locator('.build-nav-tab').count()) === 7, 'mobile workspace tabs count 7');
    const mobileWorkspaceTabs = (await page.locator('.build-nav-tab').allInnerTexts()).map(norm);
    assert(mobileWorkspaceTabs.join('|') === 'Edit|Fusion|Numbers|Optimize|Upgrade|Playbook|Compare', `mobile workspace tabs list all 7 destinations: ${mobileWorkspaceTabs.join(' | ')}`);
    const partyStrip = page.locator('.wb-partynav-strip');
    assert(await partyStrip.isVisible(), 'mobile party strip is visible');
    assert((await partyStrip.locator('.wb-rail-card').count()) === 6 && (await partyStrip.locator('.wb-rail-card.is-active').count()) === 1, 'party strip renders six slots with one active');
    assert((await partyStrip.locator('.wb-rail-team').count()) === 1 && /Team & rules/.test(norm(await partyStrip.locator('.wb-rail-team').innerText())), 'party strip carries Team & rules control');
    await partyStrip.locator('.wb-rail-main').nth(1).click();
    await page.waitForTimeout(300);
    assert((await page.locator('.wb-toolbar .wb-tb-pos').innerText()).replace(/\s+/g, ' ').trim() === 'Slot 02 / 06', `selecting slot 2 updates the slot toolbar: ${norm(await page.locator('.wb-toolbar .wb-tb-pos').innerText())}`);
    await assertNoOverflow(page, 'mobile workbench slot 2');
    await page.locator('.wb-strip-advisor').click();
    await page.waitForSelector('.wb-drawer[role="dialog"]');
    await page.waitForTimeout(200);
    assert(/advisor/i.test(norm(await page.locator('.wb-drawer-title').innerText())), `mobile Advisor drawer opens: ${norm(await page.locator('.wb-drawer-title').innerText())}`);
    await page.locator('.wb-drawer-close').click();
    await page.waitForSelector('.wb-drawer', { state: 'detached' });
    await page.locator('.wb-strip-checks').click();
    await page.waitForSelector('.wb-drawer[role="dialog"]');
    await page.waitForTimeout(200);
    assert(/checks/i.test(norm(await page.locator('.wb-drawer-title').innerText())), `mobile Checks drawer opens: ${norm(await page.locator('.wb-drawer-title').innerText())}`);
    await page.locator('.wb-drawer-close').click();
    await page.waitForSelector('.wb-drawer', { state: 'detached' });
    await page.locator('.wb-partynav-strip .wb-rail-team').click();
    await page.waitForSelector('.team-panel');
    assert((await page.locator('.team-nav-btn').count()) === 7, 'mobile Team panel exposes 7 section nav buttons');
    await assertNoOverflow(page, 'mobile workbench team');
    ok('mobile workbench + 7 tabs + party strip (6 slots/active slot/Team & rules) + Advisor/Checks drawers + Team panel without overflow');

    await page.locator('.build-nav-tab', { hasText: 'Numbers' }).click();
    await page.waitForSelector('.numbers-page .numbers-hero');
    await page.waitForTimeout(500);
    await assertNoOverflow(page, 'mobile numbers');
    assert(/Auto-picked/i.test(norm(await page.locator('.numbers-source-chip').innerText())), `mobile Numbers auto-picks a scenario: ${norm(await page.locator('.numbers-source-chip').innerText())}`);
    assert(norm(await page.locator('.numbers-context-trigger').innerText()).length > 4, 'mobile Numbers context trigger names the scenario');
    assert((await page.locator('.numbers-drawer').count()) === 0, 'mobile Numbers settings drawer starts closed');
    await page.locator('.numbers-settings-trigger').click();
    await page.waitForSelector('.numbers-drawer');
    await page.waitForTimeout(250);
    assert(norm(await page.locator('.numbers-drawer .numbers-drawer-title').innerText()) === 'Settings' && (await page.locator('.numbers-drawer .sim-settings').count()) === 1, 'mobile Numbers Settings drawer opens with simulator settings');
    await page.locator('.numbers-drawer-close').click();
    await page.waitForSelector('.numbers-drawer', { state: 'detached' });
    const mobilePartyCards = await page.locator('.numbers-party-cards .numbers-mobile-card').evaluateAll((els) => els.filter((el) => getComputedStyle(el).display !== 'none').length);
    assert(mobilePartyCards === 6, `mobile Numbers renders six stacked party cards: ${mobilePartyCards}`);
    await shot(page, '14b-numbers-mobile', false);
    ok('mobile Numbers: auto-picked cockpit, Settings drawer open/close, six party cards, no overflow');

    await page.locator('.build-nav-tab', { hasText: 'Playbook' }).click();
    await page.waitForSelector('.playbook-page .plan-page-sheet');
    await page.waitForTimeout(500);
    await assertNoOverflow(page, 'mobile playbook');
    assert(!(await playbookOptionsOpen(page)), 'mobile Playbook options drawer starts collapsed');
    assert(!(await page.locator('.pb-options-details').evaluate((el) => el.open)), 'mobile Playbook options details starts collapsed');
    await openPlaybookOptions(page);
    assert(await page.locator('.pb-options').isVisible() && await page.locator('.pb-options-inner').isVisible(), 'mobile Playbook options drawer opens');
    await closePlaybookOptions(page);
    assert(!(await page.locator('.pb-options-details').evaluate((el) => el.open)), 'mobile Playbook options details collapses again');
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
    ok('mobile Playbook: options drawer open/close, jump select, one-sheet pager, progress pill, collapsible page, no overflow');

    await page.locator('.build-nav-tab', { hasText: 'Compare' }).click();
    await page.waitForSelector('.compare-page');
    await page.waitForFunction(() => document.querySelectorAll('.compare-chip').length === 3 && document.querySelectorAll('.compare-arena-col').length === 3 && document.querySelectorAll('.compare-scenario-tab').length >= 3, null, { timeout: 20000 });
    await page.waitForTimeout(1500);
    assert((await page.locator('.compare-chip').count()) === 3, 'mobile Compare auto-fills 3 saved builds');
    assert(await page.locator('.compare-tray').isVisible(), 'mobile Compare tray visible');
    await assertNoOverflow(page, 'mobile compare');
    assert((await page.locator('.compare-mobile-builds').count()) === 0, 'legacy separate mobile build cards are removed');
    const mobileScenarioTabs = await page.locator('.compare-scenario-tab').count();
    assert(mobileScenarioTabs >= 3 && (await page.locator('.compare-scenario-tab[aria-selected="true"]').count()) === 1, `mobile Compare renders scenario tabs with one active (${mobileScenarioTabs})`);
    assert(norm(await page.locator('.compare-scenario-tab[aria-selected="true"] .compare-scenario-tab-name').innerText()) === norm(await page.locator('.compare-arena-head h2').innerText()), 'mobile active scenario tab matches arena board heading');
    const mobileArenaCols = page.locator('.compare-arena-col');
    assert((await mobileArenaCols.count()) === 3 && await mobileArenaCols.first().isVisible(), 'mobile arena board renders three contender cards');
    assert((await page.locator('.compare-arena-section .arena-metric-row').count()) >= 3 && (await page.locator('.compare-arena-section .arena-bar-fill.is-drawn').count()) >= 1, 'mobile arena board renders metric bars');
    assert((await page.locator('.compare-arena-section .arena-metric-row.is-best, .compare-arena-section .arena-metric-row.is-tied').count()) >= 1, 'mobile arena board highlights winning metric rows');
    const allMetricsAcc = page.locator('.compare-arena-section .compare-all-metrics-acc');
    await setAccordion(allMetricsAcc, 'All scenario focus metrics', true);
    const metricsWrap = page.locator('.compare-arena-section .compare-all-metrics-acc .compare-metrics-wrap').first();
    await metricsWrap.waitFor();
    assert((await metricsWrap.getAttribute('role')) === 'group' && /scroll horizontally/i.test(await metricsWrap.getAttribute('aria-label') || ''), 'mobile detailed focus metrics use horizontal scroll wrapper');
    assert((await metricsWrap.locator('.compare-metrics-table thead th').count()) === 4 && (await metricsWrap.locator('.compare-metrics-table tbody tr').count()) >= 3, 'mobile detailed metrics table lists metric + 3 build columns');
    assert((await metricsWrap.locator('.compare-best-badge').count()) >= 1, 'mobile detailed metrics table highlights winners');
    await assertNoOverflow(page, 'mobile compare metrics open');
    await page.locator('.compare-chip').nth(1).locator('.compare-remove-btn').click();
    await page.waitForTimeout(450);
    assert((await page.locator('.compare-chip').count()) === 2, 'mobile Compare tray remove works');
    assert((await page.locator('.compare-add-card').count()) === 1, 'mobile Compare offers Add build slot');
    await page.getByRole('button', { name: /Reset picks/i }).click();
    await page.waitForTimeout(800);
    assert((await page.locator('.compare-chip').count()) === 3, 'mobile Reset picks restores 3 saved chips');
    await assertNoOverflow(page, 'mobile compare after tray changes');
    await shot(page, '15b-compare-mobile', false);
    ok('mobile Compare: scenario tabs -> ArenaBoard cards/metric bars/winners, scrollable detailed metrics, auto-fill 3, tray remove/reset, no overflow');

    await page.locator('.build-nav-tab', { hasText: 'Optimize' }).click();
    await page.waitForSelector('.optimize-page');
    await page.waitForTimeout(600);
    await assertNoOverflow(page, 'mobile optimize');
    assert(await page.locator('.opt-dock').isVisible(), 'mobile Optimize dock visible');
    assert(!(await page.locator('details.opt-advanced').evaluate((el) => el.open)), 'mobile Optimize advanced settings stay collapsed');
    await assertOptimizeRunAccess(page, 'mobile 390x844');
    await shot(page, '15c-optimize-mobile', false);
    ok('mobile Optimize: docked Run in viewport at top + after scrolling, inline action hidden, no overflow');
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
    await page.waitForTimeout(400);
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
    await page.waitForFunction(() => document.querySelectorAll('.compare-chip').length === 3 && document.querySelectorAll('.compare-arena-col').length === 3, null, { timeout: 20000 });
    await page.waitForTimeout(1000);
    assert((await page.locator('.compare-chip').count()) === 3, 'mobile mixed shared-library Compare auto-fills 3 chips');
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
    await page.waitForSelector('.build-card');
    const navNamed = await page.evaluate(() => Array.from(document.querySelectorAll('.topnav-link')).every((a) => (a.textContent || '').trim().length > 0 && getComputedStyle(a).display !== 'none'));
    assert(navNamed, 'top nav links keep visible text labels at 820px');
    await assertNoOverflow(page, 'tablet home');
    await openSavedBuildFromHome(page, MAIN_BUILD.name);
    assert((await page.locator('.build-nav-tab').count()) === 7, 'tablet workspace tabs count 7');
    await assertNoOverflow(page, 'tablet workbench');
    ok('tablet nav keeps labels, workspace has 7 tabs, workbench fits without overflow');

    await page.locator('.build-nav-tab', { hasText: 'Optimize' }).click();
    await page.waitForSelector('.optimize-page');
    await page.waitForTimeout(450);
    await assertNoOverflow(page, 'tablet optimize');
    await assertOptimizeRunAccess(page, 'tablet 820x1000');
    await shot(page, '16-optimize-tablet', false);
    ok('tablet Optimize: inline Run optimizer in viewport at top, reachable after scroll, no dock/no overflow');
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
    assert(precache.urls.length === expectedPrecache, `precache holds ${precache.urls.length} entries (expected dynamic ${expectedPrecache})`);
    assert(expectedPrecache >= 90, `dynamic precache has grown to current build (${expectedPrecache} entries)`);
    for (const required of [
      '/index.html', '/manifest.webmanifest', '/data/meta.json', '/data/creatures.json', '/data/traits.json',
      '/data/spells.json', '/data/specs.json', '/data/scenarios.json', '/data/atlasGuides.json', '/data/sharedBuilds.json',
    ]) {
      assert(precache.urls.includes(required), `precache includes ${required}`);
    }
    for (const chunk of [
      'DataPage', 'CodexPage', 'TutorialPage', 'GuidePage', 'UpgradePage', 'PlaybookPage', 'OptimizePage',
      'ComparePage', 'NumbersPage', 'WorkbenchPage', 'FusionPage', 'SubmitPage', 'optimizer.worker',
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
      await page.waitForTimeout(route === '/compare' ? 1400 : 500);
    }
    await page.evaluate(() => { localStorage.removeItem('siralim-atlas.builds.v1'); });
    await context.setOffline(true);

    // Offline fresh Home: Atlas default, empty Saved tab, no empty Shared tab, no legacy tutorial card.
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
    assert((await page.locator('.home-tutorial-card').count()) === 0, 'legacy Home tutorial card remains removed offline');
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
    assert((await page.locator('.wb-name-input').inputValue()) === MAIN_BUILD.name && (await page.locator('.build-nav-tab').count()) === 7, 'offline Workbench renders the saved build + seven workspace tabs');
    await page.evaluate((id) => { location.hash = `#/build/${id}/playbook`; }, MAIN_BUILD.id);
    await page.waitForSelector('.playbook-page .plan-page-sheet', { timeout: 15000 });
    await page.waitForTimeout(450);
    assert(norm(await page.locator('.plan-sheet-summary').first().innerText()).includes(MAIN_BUILD.name), 'offline Playbook renders the build sheet');

    // Offline Compare with three builds, scenarios, arena board, matrix and outcomes.
    await page.evaluate(() => { location.hash = '#/compare'; });
    await page.waitForSelector('.compare-page', { timeout: 15000 });
    await page.waitForFunction(() => document.querySelectorAll('.compare-chip').length === 3 && document.querySelectorAll('.compare-arena-col').length === 3 && document.querySelectorAll('.compare-scenario-tab').length >= 3, null, { timeout: 30000 });
    await page.waitForTimeout(1200);
    const offlineCompareTitles = (await page.locator('.compare-chip .compare-chip-title').allInnerTexts()).map(norm);
    assert(offlineCompareTitles.includes(MAIN_BUILD.name) && (await page.locator('.compare-chip').count()) === 3, `offline Compare shows three saved builds: ${offlineCompareTitles.join(' | ')}`);
    assert((await page.locator('.compare-scenario-tab').count()) >= 3 && (await page.locator('.compare-arena-section .arena-metric-row').count()) > 0 && (await page.locator('.compare-alert').count()) === 0, 'offline Compare evaluates scenarios + arena board without errors');
    await setAccordion(page.locator('.compare-overview-matrix-acc'), 'At a glance matrix', true);
    assert((await page.locator('.compare-matrix-cell').count()) > 0, 'offline Compare overview matrix renders from precached data');
    await setAccordion(page.locator('.compare-arena-section .compare-all-metrics-acc'), 'All scenario focus metrics', true);
    assert((await page.locator('.compare-arena-section .compare-all-metrics-acc .compare-metrics-table tbody tr').count()) > 0, 'offline Compare active scenario table renders metrics');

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
    await page.locator('details.tut-transcript summary').click();
    await page.waitForTimeout(250);
    assert(await page.locator('details.tut-transcript').evaluate((el) => el.open) && (await page.locator('.tut-transcript-section').count()) === 7, 'offline Tutorial transcript toggles and renders all chapters');
    await shot(page, '17b-pwa-offline-tutorial', false);

    // Offline use never caches excluded tutorial media into the service worker.
    const afterCaches = await readCaches();
    const afterPrecache = afterCaches.find((c) => c.name.startsWith('workbox-precache-v2-'));
    assert(afterPrecache && afterPrecache.urls.length === expectedPrecache, 'precache entry count remains stable after offline use');
    assert(!afterCaches.some((c) => c.urls.some((u) => u.includes('/media/tutorial/'))), 'tutorial media is never cached by offline use');
    await context.setOffline(false);
    ok(`PWA offline: ${expectedPrecache}-entry dynamic precache (all data shards + FusionPage/lazy chunks, no tutorial media), fresh + saved offline Home, Workbench (7 tabs), Playbook, Compare ArenaBoard/matrix/metrics, Guide, Codex, Data, Tutorial transcript; pre-cache stable`);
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
    assert(/^Traits, 1,780 entries$/.test(traitTabLabel || ''), `Codex Traits regression: tab aria-label reports all 1,780 entries (${traitTabLabel})`);
    assert(/^Traits\s+1,780$/.test(norm(await page.locator('#codex-tab-traits').innerText())), 'Codex Traits tab label/count shows 1,780');
    const noStackChip = page.locator('.codex-shelf-filters .codex-chip', { hasText: /Does not stack/i });
    if (await noStackChip.count()) {
      assert(/1,607/.test(norm(await noStackChip.innerText())), `Codex Does not stack facet reports 1,607 traits: ${norm(await noStackChip.innerText())}`);
    }
    if (knownBugs.length === 0) ok('Codex traits full coverage regression: tab reports 1,780 entries + count, doesNotStack facet 1,607 (old shadowing bug stays fixed)');
    await context.close();
  }

﻿} catch (e) {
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

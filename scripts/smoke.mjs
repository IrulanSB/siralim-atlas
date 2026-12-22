// End-to-end smoke checks and screenshots for Siralim Atlas v3.0.0:
// Home (Saved / Shared / API voting + pending + evidence + revisions), unified Workbench,
// Numbers, Optimize background jobs, Playbook, build-context Submit, Compare, Codex (13 tabs),
// Data tab, Upgrade diff/paste, Tutorial, Settings hub, responsive layouts and PWA offline.
//
// Start the production preview first:
//   npm run build && node node_modules/vite/bin/vite.js preview --host 127.0.0.1 --port 4173 --strictPort
//   $env:BASE_URL='http://127.0.0.1:4173/'; node scripts/smoke.mjs
// Optional debugging filter: $env:SMOKE_ONLY='codex,home-saved' runs only those sections.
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
const COMPARE_DEFAULTS_KEY = 'atlas.compare.defaults.v1';
const COMPARE_DEFAULT_PICKS_KEY = 'atlas.compare.default.picks.v1';
const COMPARE_DEFAULT_SET_KEY = 'atlas.compare.default.set.v1';
const PLAYBOOK_DEFAULTS_KEY = 'atlas.playbook.defaults.v1';
const PLAYBOOK_CONFIG_GLOBAL_KEY = 'atlas.playbook.config.global.v2';
const OPTIMIZE_CONFIG_GLOBAL_KEY = 'atlas.optimize.config.global.v1';
const OPTIMIZE_PRESETS_KEY = 'atlas.optimize.presets.v1';
const ADVISOR_PREFS_KEY = 'atlas.advisor.prefs.v1';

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
const TRAITS = readShard('traits');
const CREATURES = readShard('creatures');
const MATERIALS = readShard('materials');
const SCENARIOS = readShard('scenarios');
const CREATURE_BY_ID = new Map(CREATURES.map((c) => [c.id, c]));
const SPELLS_BY_CLASS = new Map();
for (const spell of SPELLS) {
  if (spell.legacyApiOnly) continue;
  const list = SPELLS_BY_CLASS.get(spell.klass) ?? [];
  list.push(spell.id);
  SPELLS_BY_CLASS.set(spell.klass, list);
}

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
  id, name, specId = 'spec:evoker', creatureIds = SET_A, gear = 'light',
  updatedAt = '2026-06-03T12:00:00.000Z', createdAt, notes = '', originSharedId, ...extra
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
  id: 'build_smoke_main', name: 'Smoke Evoker Squad', gear: 'full',
  updatedAt: '2026-06-03T12:00:00.000Z', notes: 'Smoke fixture user note.',
});
const ALPHA_BUILD = makeBuild({
  id: 'build_smoke_alpha', name: 'Smoke Cleric Ward', specId: 'spec:cleric',
  creatureIds: SET_B, gear: 'light', updatedAt: '2026-06-02T12:00:00.000Z',
});
const BETA_BUILD = makeBuild({
  id: 'build_smoke_beta', name: 'Smoke Animator Pack', specId: 'spec:animator',
  creatureIds: SET_C, gear: 'none', updatedAt: '2026-06-01T12:00:00.000Z',
});
const PARTIAL_BUILD = makeBuild({
  id: 'build_smoke_partial', name: 'Smoke Partial Pair', specId: 'spec:evoker',
  creatureIds: ['creature:aegis-angel', 'creature:diamond-paragon', null, null, null, null],
  gear: 'none', updatedAt: '2026-05-28T12:00:00.000Z',
});

const LEGACY_NOTE = [
  'This older planner link lists more Anointments than the 2.0 base cap of 5; only the first five are kept - swap them in the workbench.',
  'Community build by Westrah (Gamer of Passion - Siralim Ultimate Community Build Directory).',
  'Gate of the Gods · RD 240+ · tested at Realm Depth 245 · 2.0 era · high confidence.',
  'Mandatory: Keep an Occultist in the first slot and keep the Clawing Cockatrice trait in the team.',
  "Source: the Siralim Planner link encodes the specialization, creatures + fusions + traits, Nether traits, Anointments and Relics only. Artifact types/tiers/materials, Spell Gems, cards, scrolls and specialization perks are not in the link - fill them in the workbench and read the author's guide for those details.",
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
  issueNumber, reactions, evidence, revisionHistory, supersedes,
}) {
  const id = `shared:${slug}`;
  return {
    id, slug, submissionId, name, buildName: build.name, specId, specName, anySpec,
    stage, stageLabel, rd, experimental, tags, author, credit, description,
    whenToUse: 'Use this build when testing the Shared builds ledger and Compare suggestions in smoke runs.',
    mandatory: 'Keep the fixture party legal and all six slots filled.',
    gate: 'Gate note: fixture data only.',
    weakness: 'Weakness note: fixture only.',
    setup: 'Setup note: fixture only, used to check the shared detail modal and Playbook origin.',
    anointNotes: 'Anointment note: fixture only.',
    relicNotes: 'Relic note: fixture only.',
    reviewer, reviewerNote, reviewedAt, approvedAt, publishedRevision,
    ...(issueNumber != null ? { issueNumber } : {}),
    ...(reactions ? { reactions } : {}),
    ...(evidence ? { evidence } : {}),
    ...(revisionHistory ? { revisionHistory } : {}),
    ...(supersedes ? { supersedes } : {}),
    sourceUrl, plannerUrl, provenanceNote, build, extras: sharedExtras(build, extrasMissing),
  };
}

const BLAZE_BUILD = makeBuild({
  id: 'build_shared_smoke_blaze', name: 'Evoker - Smoke Blaze', specId: 'spec:evoker',
  creatureIds: SET_A, gear: 'full', updatedAt: '2026-12-01T00:00:00.000Z',
});
const EMBER_BUILD = makeBuild({
  id: 'build_shared_smoke_ember', name: 'Evoker - Smoke Ember', specId: 'spec:evoker',
  creatureIds: SET_A, gear: 'light', updatedAt: '2026-12-02T00:00:00.000Z',
});
const FROST_BUILD = makeBuild({
  id: 'build_shared_smoke_frost', name: 'Evoker - Smoke Frost', specId: 'spec:evoker',
  creatureIds: SET_A, gear: 'none', updatedAt: '2026-12-03T00:00:00.000Z',
});
FROST_BUILD.party[0].artifact.typeId = 'sword';
FROST_BUILD.party[0].artifact.tier = 15;
FROST_BUILD.party[0].artifactTraitId = 'trait:anatidaephobia';
const CLERIC_SHARED_BUILD = makeBuild({
  id: 'build_shared_smoke_cleric', name: 'Cleric - Smoke Ward', specId: 'spec:cleric',
  creatureIds: SET_B, gear: 'light', updatedAt: '2026-12-04T00:00:00.000Z',
});

const EVIDENCE_FIXTURE = {
  kind: 'simulated',
  generatedAt: '2026-12-21T12:00:00.000Z',
  dataVersion: '2026.12.19',
  coverage: {
    exact: 9, approx: 3, unmodeled: 2,
    exactPct: 64.3, approxPct: 21.4, modeledPct: 85.7, unmodeledPct: 14.3,
  },
  dummy: { expectedDamage: 123456, ttkTurns: 4.25, speed: 82, consistencyPct: 91.5 },
  enemy: { survivabilityPct: 77.8, control: 2.5, reliabilityPct: 84, ttkTurns: 5.5, enemyHpRemainingPct: 12.4 },
  score: 0.87,
  assumptionsCount: 14,
};

const SNAPSHOT_REACTIONS = {
  blaze: { up: 5, down: 2, heart: 1, laugh: 0, hooray: 0, confused: 0, rocket: 0, eyes: 0, capturedAt: '2026-12-20T12:00:00.000Z' },
  ember: { up: 9, down: 1, heart: 2, laugh: 1, hooray: 0, confused: 1, rocket: 1, eyes: 0, capturedAt: '2026-12-20T12:00:00.000Z' },
  frost: { up: 2, down: 3, heart: 0, laugh: 0, hooray: 0, confused: 0, rocket: 0, eyes: 0, capturedAt: '2026-12-20T12:00:00.000Z' },
  cleric: { up: 4, down: 0, heart: 1, laugh: 0, hooray: 0, confused: 0, rocket: 0, eyes: 0, capturedAt: '2026-12-20T12:00:00.000Z' },
};

const SHARED_RECORDS = [
  makeSharedRecord({
    slug: 'smoke-evoker-blaze', submissionId: 'sub_smokeapproved0001', name: 'Smoke Blaze Evoker',
    build: BLAZE_BUILD, specId: 'spec:evoker', specName: 'Evoker', stage: 'guilds', stageLabel: 'Guilds - RD 415+', rd: 430,
    tags: ['endgame', 'boss-killer', 'combo', 'speed-farm'], author: 'Smoke Author', credit: 'Smoke Author',
    description: 'Full-gear Evoker smoke fixture with complete artifacts, gems, relic, cards and guild targets.',
    reviewerNote: 'Legality, clarity and credit checked for the smoke fixture.',
    sourceUrl: 'https://example.com/smoke-blaze',
    plannerUrl: 'https://berated-bert.github.io/siralim-planner/?b=smoke-blaze',
    issueNumber: 4101, reactions: SNAPSHOT_REACTIONS.blaze, evidence: EVIDENCE_FIXTURE,
    publishedRevision: 2, supersedes: 'smoke-evoker-ember',
    revisionHistory: [
      { revision: 1, title: 'Smoke Blaze first cut', approvedAt: '2026-11-20T12:00:00.000Z' },
      { revision: 2, title: 'Smoke Blaze revised', approvedAt: '2026-12-11T12:00:00.000Z', supersedes: 'smoke-evoker-ember' },
    ],
  }),
  makeSharedRecord({
    slug: 'smoke-evoker-ember', name: 'Smoke Ember Evoker', build: EMBER_BUILD,
    specId: 'spec:evoker', specName: 'Evoker', stage: 'guilds', stageLabel: 'Guilds - RD 415+', rd: 420,
    tags: ['boss-killer', 'combo'], author: 'Ember Author', credit: 'Ember Author',
    description: 'Lighter-gear Evoker fixture used to compare modeled coverage against the full-gear anchor.',
    reviewerNote: 'Approved after fixture review.', reviewedAt: '2026-12-08T12:00:00.000Z',
    approvedAt: '2026-12-09T12:00:00.000Z', extrasMissing: ['Cards'],
    issueNumber: 4102, reactions: SNAPSHOT_REACTIONS.ember,
  }),
  makeSharedRecord({
    slug: 'smoke-evoker-frost', name: 'Smoke Frost Evoker', build: FROST_BUILD,
    specId: 'spec:evoker', specName: 'Evoker', stage: 'post-story', stageLabel: 'Post-story - RD 65+', rd: 210,
    tags: ['budget', 'combo'], author: 'Frost Author', credit: 'Frost Author',
    description: 'Bare-creature Evoker fixture for post-story stage filtering and lower modeled coverage.',
    reviewerNote: 'Budget fixture approved for smoke tests.', reviewedAt: '2026-12-06T12:00:00.000Z',
    approvedAt: '2026-12-07T12:00:00.000Z', issueNumber: 4103, reactions: SNAPSHOT_REACTIONS.frost,
  }),
  makeSharedRecord({
    slug: 'smoke-cleric-clean', name: 'Smoke Cleric Clean', build: CLERIC_SHARED_BUILD,
    specId: 'spec:cleric', specName: 'Cleric', stage: 'story', stageLabel: 'Story - RD 1-64', rd: 40,
    tags: ['beginner-friendly'], author: 'Cleric Author', credit: 'Cleric Author',
    description: 'Cleric fixture for shared specialization filters and the picker Shared builds tab.',
    reviewerNote: 'Beginner-friendly fixture approved for smoke tests.', reviewedAt: '2026-12-05T12:00:00.000Z',
    approvedAt: '2026-12-06T12:00:00.000Z', issueNumber: 4104, reactions: SNAPSHOT_REACTIONS.cleric,
  }),
];
const SHARED_SHARD = {
  meta: {
    schemaVersion: 1, generatedAt: '2026-12-12T00:00:00.000Z', count: SHARED_RECORDS.length,
    reviewPolicy: 'owner-approved-shared-builds', note: 'Owner-approved shared builds only. Smoke fixture shard.',
  },
  builds: SHARED_RECORDS,
};

// Mock community API responses (see src/lib/iruApi.ts + HomePage tests).
const MOCK_VOTES = {
  '4101': { issueNumber: 4101, up: 14, down: 2, heart: 3, laugh: 1, hooray: 2, confused: 0, rocket: 4, eyes: 1, capturedAt: '2026-12-22T12:00:00.000Z', stale: false },
  '4102': { issueNumber: 4102, up: 11, down: 1, heart: 2, laugh: 1, hooray: 0, confused: 1, rocket: 1, eyes: 0, capturedAt: '2026-12-22T12:00:00.000Z', stale: false },
  '4103': { issueNumber: 4103, up: 2, down: 3, heart: 0, laugh: 0, hooray: 0, confused: 0, rocket: 0, eyes: 0, capturedAt: '2026-12-21T12:00:00.000Z', stale: true, warning: 'serving stale cache' },
  '4104': { issueNumber: 4104, up: 3, down: 1, heart: 1, laugh: 0, hooray: 0, confused: 0, rocket: 0, eyes: 0, capturedAt: '2026-12-22T12:00:00.000Z', stale: false },
};
const MOCK_REFRESH_VOTE_4101 = {
  issueNumber: 4101, up: 20, down: 1, heart: 5, laugh: 1, hooray: 2, confused: 0, rocket: 4, eyes: 1,
  capturedAt: '2026-12-22T15:30:00.000Z', stale: false,
};
const MOCK_PENDING = [
  {
    issueNumber: 4201, title: 'Issue title pending',
    url: 'https://github.com/IrulanSB/siralim-atlas/issues/4201',
    htmlUrl: 'https://github.com/IrulanSB/siralim-atlas/issues/4201',
    author: 'octocat', createdAt: '2026-12-20T12:00:00.000Z', updatedAt: '2026-12-21T12:00:00.000Z',
    comments: 2, labels: ['submission', 'status:pending'],
    votes: { issueNumber: 4201, up: 14, down: 2, heart: 3, laugh: 1, hooray: 2, confused: 0, rocket: 4, eyes: 1, capturedAt: '2026-12-22T12:00:00.000Z', stale: false },
    preview: {
      formatVersion: 2, submissionId: 'sub_pending001', title: 'Pending Evoker', name: 'Pending Evoker Build',
      credit: 'Pending Author', author: 'Pending Author', stage: 'story', specializationId: 'spec:animator',
      specName: 'Animator', rd: 55, testedRd: 55, tags: ['beginner-friendly', 'budget', 'combo'],
      experimental: false, summary: 'A short pending summary for smoke tests.',
      strategy: 'Shield up, then burn the boss down.',
      commentary: { turnOrder: 'Shield first.', macros: 'Cast twice.', contentWarnings: ['Flashing effects.'] },
      partyCount: 2,
      party: [
        { creatureId: 'creature:aegis-angel', fusionId: 'creature:diamond-paragon' },
        { creatureId: 'creature:abyss-banshee', fusionId: null },
        { creatureId: null, fusionId: null }, { creatureId: null, fusionId: null },
        { creatureId: null, fusionId: null }, { creatureId: null, fusionId: null },
      ],
    },
  },
  {
    issueNumber: 4202, title: 'Unreadable submission issue',
    url: 'https://github.com/IrulanSB/siralim-atlas/issues/4202',
    htmlUrl: 'https://github.com/IrulanSB/siralim-atlas/issues/4202',
    author: 'brokenpacket', createdAt: '2026-12-19T12:00:00.000Z', updatedAt: '2026-12-19T12:00:00.000Z',
    comments: 0, labels: ['submission', 'status:pending'],
    votes: { issueNumber: 4202, up: 0, down: 0, heart: 0, laugh: 0, hooray: 0, confused: 0, rocket: 0, eyes: 0, capturedAt: '2026-12-22T12:00:00.000Z', stale: false },
    parseError: 'No submission packet JSON found.',
  },
];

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

const BANNED_VISIBLE = /\b(?:official|verified|verify|patch[- ]?notes?|patch[- ]?2\.0|licen[cs]e|licenced|licensed|CC BY|unlicensed|GPL)\b|Atlas (?:curated|build guides?|guides?)|\bAtlas build guide\b/i;

function stripAllowedWording(text) {
  return norm(text)
    .replace(/not an official or verified(?: in-game measurement)?/gi, '')
    .replace(/unofficial fan-made planner/gi, '');
}

function assertNoBannedVisible(text, label) {
  const match = stripAllowedWording(text).match(BANNED_VISIBLE);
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
  const apiCalls = [];
  if (opts.apiMock) {
    const api = opts.apiMock;
    await context.route(/\/api-config\.json(\?.*)?$/, (route) => route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ apiBaseUrl: api.enabled === false ? '' : 'https://mock-api.test' }),
    }));
    await context.route('https://mock-api.test/**', (route) => {
      const req = route.request();
      const u = new URL(req.url());
      const key = `${u.pathname}${u.search}`;
      api.calls.push(key);
      apiCalls.push(key);
      const refresh = u.searchParams.get('refresh') === '1';
      let body = null;
      if (u.pathname === '/v1/atlas/votes') {
        const issues = (u.searchParams.get('issues') || '').split(',').filter(Boolean);
        const votes = {};
        for (const n of issues) {
          const source = refresh ? (api.refreshVotes?.[n] ?? api.votes?.[n]) : api.votes?.[n];
          if (source) votes[n] = source;
        }
        body = { ok: true, votes };
      } else if (/^\/v1\/atlas\/votes\/\d+$/.test(u.pathname)) {
        const n = u.pathname.split('/').pop();
        const source = refresh ? (api.refreshVotes?.[n] ?? api.votes?.[n]) : api.votes?.[n];
        body = { ok: true, votes: source ? { [n]: source } : {} };
      } else if (u.pathname === '/v1/atlas/pending') {
        body = {
          ok: true,
          pending: refresh ? (api.refreshPending ?? api.pending ?? []) : (api.pending ?? []),
          generatedAt: '2026-12-22T12:00:00.000Z',
          stale: api.pendingStale === true,
          cached: false,
          repo: 'IrulanSB/siralim-atlas',
        };
      }
      if (!body) {
        route.fulfill({ status: 404, contentType: 'application/json', body: '{"ok":false}' });
        return;
      }
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
    });
  }
  if (opts.mockExternal) {
    const baseOrigin = new URL(BASE).origin;
    await context.route(/^https?:\/\//, (route) => {
      const requestUrl = new URL(route.request().url());
      if (requestUrl.origin === baseOrigin) return route.fallback();
      return route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><html><body>Mock external page</body></html>' });
    });
  }
  if (opts.seedBuilds !== undefined || opts.seedStorage || opts.seedSession) {
    const payload = {
      builds: opts.seedBuilds === undefined ? null : opts.seedBuilds,
      storage: opts.seedStorage || {},
      session: opts.seedSession || {},
    };
    await context.addInitScript((seed) => {
      try {
        if (seed.builds !== null && window.localStorage.getItem('siralim-atlas.builds.v1') == null) {
          window.localStorage.setItem('siralim-atlas.builds.v1', JSON.stringify(seed.builds));
        }
        for (const [key, value] of Object.entries(seed.storage || {})) {
          if (window.localStorage.getItem(key) == null) window.localStorage.setItem(key, JSON.stringify(value));
        }
        for (const [key, value] of Object.entries(seed.session || {})) {
          if (window.sessionStorage.getItem(key) == null) window.sessionStorage.setItem(key, typeof value === 'string' ? value : JSON.stringify(value));
        }
      } catch {
        // Seeding is best effort; the smoke assertions catch failed seed flows.
      }
    }, payload);
  }
  if (opts.initScript) await context.addInitScript(opts.initScript);
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    if (opts.ignoreConsole && opts.ignoreConsole(m)) return;
    errors.push(`console: ${m.text()}`);
  });
  page.on('request', (req) => {
    try {
      const u = new URL(req.url());
      if (u.pathname.startsWith('/v1/atlas/')) apiCalls.push(`${u.pathname}${u.search}`);
    } catch {
      // ignore malformed URLs
    }
  });
  return { context, page, apiCalls };
}

async function shot(page, name, fullPage = true) {
  await page.screenshot({ path: path.join(OUT, `${name}.png`), fullPage });
}

function ok(name, detail = '') {
  results.push({ name, detail });
  console.log(`ok   ${name}${detail ? ' - ' + detail : ''}`);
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
async function readStorageJson(page, key) {
  return page.evaluate((k) => {
    const raw = window.localStorage.getItem(k);
    return raw == null ? null : JSON.parse(raw);
  }, key);
}
async function readSessionJson(page, key) {
  return page.evaluate((k) => {
    const raw = window.sessionStorage.getItem(k);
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
  await page.waitForTimeout(400);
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

async function openSettings(page) {
  await page.keyboard.press('Control+,');
  await page.waitForSelector('.settings-sheet[role="dialog"]');
  await page.waitForTimeout(280);
}
async function closeSettings(page) {
  await page.keyboard.press('Escape');
  await page.waitForSelector('.settings-sheet', { state: 'detached' });
  await page.waitForTimeout(150);
}
async function fillSubmitForm(page, {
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
    await tagButton.waitFor();
    if ((await tagButton.getAttribute('aria-pressed')) !== 'true') await tagButton.click();
  }
  await page.locator('#submit-summary').fill(summary);
  await page.locator('#submit-strategy').fill(strategy);
  await page.locator('#submit-planner-url').fill(plannerUrl);
  await page.locator('#submit-source-url').fill(sourceUrl);
  await page.waitForTimeout(250);
}

// ---------------------------------------------------------------------------
// Run all requested sections
// ---------------------------------------------------------------------------
try {
  // ---------------------------------------------------------------- fresh Home / shell basics
  if (want('home-empty')) {
    const { context, page } = await newPage({ width: 1440, height: 1000 });
    await gotoHome(page);
    await shot(page, '01-home-desktop');
    ok('home loads', await page.title());

    const topnav = (await page.locator('.topnav-link').allInnerTexts()).map((t) => norm(t).toUpperCase());
    assert(topnav.join('|') === 'BUILDS|COMPARE|CODEX', `top nav has 3 links Builds/Compare/Codex: ${topnav.join(', ')}`);
    assert((await page.locator('.topbar-link, .topnav-link').count()) === 3, 'no extra topnav links');
    const topbarH = Math.round((await page.locator('.topbar').boundingBox()).height);
    assert(topbarH === 36, `topbar is 36px tall (${topbarH}px)`);
    const paletteBtn = page.locator('.topbar-tool.cmdk-trigger');
    assert((await paletteBtn.getAttribute('aria-label')) === 'Search and jump (Ctrl+K)', 'topbar exposes command palette button');
    assert((await paletteBtn.locator('.kbd').allInnerTexts()).map(norm).join(' ') === 'Ctrl K', 'palette button shows Ctrl K hint');
    assert((await page.locator('.topbar-settings').getAttribute('aria-label')) === 'Settings', 'topbar exposes Settings gear');

    // Fresh Home: concise toolbar, Builds + Shared always shown, empty saved state.
    assert((await page.locator('.home-tab').count()) === 2, 'fresh Home shows Builds + Shared tabs');
    const tabTexts = (await page.locator('.home-tab').allInnerTexts()).map((t) => norm(t));
    assert(tabTexts[0] === 'Builds 0' && tabTexts[1] === 'Shared 0', `fresh tab labels: ${tabTexts.join(' | ')}`);
    assert((await page.locator('.home-tab.is-active').innerText()).includes('Builds'), 'fresh Home defaults to Builds');
    const headActions = (await page.locator('.home-head-actions').innerText()).replace(/\s+/g, ' ').trim();
    assert(/Tutorial/.test(headActions) && /Import/.test(headActions) && /New build/.test(headActions), `toolbar has Tutorial/Import/New build: ${headActions}`);
    assert((await page.locator('.home-head-actions a.home-tutorial-link').getAttribute('href')) === '#/tutorial', 'toolbar Tutorial links to /tutorial');
    assert((await page.locator('.home-head-actions .home-import-btn').count()) === 1 && (await page.locator('.home-head-actions .home-new-btn').count()) === 1, 'toolbar Import + New build buttons present');
    assert((await page.locator('.home-head-actions a.home-head-submit, .home-head-actions .home-submit-link').count()) === 0, 'no header Submit action');
    assert((await page.locator('.home-view-btn, .home-view-toggle').count()) === 0, 'no Cards/Rows toggle');

    const emptyText = norm(await page.locator('.home-empty').innerText());
    assert(emptyText.includes('No builds yet'), 'fresh empty state title');
    assert(emptyText.includes('Builds stay on this device') && /Start blank or import a build/.test(emptyText), `empty state device copy: ${emptyText}`);
    assert((await page.locator('.home-empty .obs-diorama').count()) === 1 && norm(await page.locator('.obs-diorama-title').innerText()) === 'No builds yet', 'empty state uses EmptyDiorama');
    assert((await page.locator('.home-empty-actions button', { hasText: /New build/ }).count()) === 1, 'empty state New build CTA');
    assert((await page.locator('.home-empty-actions button', { hasText: /Import build/ }).count()) === 1, 'empty state Import build CTA');
    assert((await page.locator('.home-empty-actions button', { hasText: /Atlas builds/ }).count()) === 0, 'no Atlas builds CTA');
    assert((await page.locator('.home-tutorial-card, .home-steps, .atlas-row').count()) === 0, 'legacy tutorial card / Atlas rows removed');
    assert((await page.locator('.lib-table, .hl-shared-table').count()) === 0 && (await page.locator('.home-search').count()) === 0, 'no search/table chrome on completely fresh Home');

    await page.locator('.home-tab', { hasText: 'Shared' }).click();
    await page.waitForSelector('.home-empty');
    await page.waitForTimeout(200);
    const sharedEmpty = norm(await page.locator('.home-empty').innerText());
    assert(/No shared builds yet/.test(sharedEmpty) && /Approved community builds appear here after review/.test(sharedEmpty), `Shared empty state: ${sharedEmpty}`);
    assert(page.url().includes('tab=shared'), 'Shared tab updates URL ?tab=shared');
    assert((await page.locator('.shared-inreview').count()) === 0, 'offline static mode shows no In review section');
    await page.locator('.home-tab', { hasText: 'Builds' }).click();
    await page.waitForTimeout(150);

    const footerText = norm(await page.locator('.site-footer').innerText());
    assert(/unofficial fan-made planner/i.test(footerText) && /Not affiliated with or endorsed by Thylacine Studios/i.test(footerText), 'fan disclaimer present');
    assert(/Snapshot/.test(footerText) && /20548371|build/i.test(footerText), 'footer shows snapshot/build');
    assert(/No accounts\. No tracking\. Saved builds stay on this device\./.test(footerText), 'footer device note present');
    const footerLinks = (await page.locator('.footer-link').allInnerTexts()).map(norm);
    assert(footerLinks.join('|') === 'GitHub|Releases|Siralim Wiki', `footer links exactly GitHub/Releases/Siralim Wiki: ${footerLinks.join(', ')}`);
    assert(!footerLinks.includes('Tutorial'), 'footer has no Tutorial link');
    assertNoBannedVisible(await page.locator('body').innerText(), 'Home');
    await shot(page, '01b-home-fresh', false);
    ok('fresh Home: 36px topbar 3 links + palette/settings, Builds|Shared always, toolbar Tutorial/Import/New build, empty Diorama, neutral copy, footer GitHub/Releases/Wiki + disclaimer');
    await context.close();
  }

  // ---------------------------------------------------------------- Codex (13 tabs incl Materials, Scenarios, Data)
  if (want('codex')) {
    const { context, page } = await newPage({ width: 1440, height: 1000 }, { permissions: ['clipboard-read', 'clipboard-write'] });
    await gotoRoute(page, '/codex');
    await page.waitForSelector('.codex-page');
    await page.waitForTimeout(500);
    await shot(page, '03-codex-desktop');
    assert((await page.locator('.codex-page.is-compact').count()) === 1, 'Codex renders compact layout');
    assert((await page.locator('.codex-density-btn').count()) === 0, 'Codex has no density toggle');
    const indexbarHeight = Math.round((await page.locator('.codex-indexbar').boundingBox()).height);
    const shelfHeight = Math.round((await page.locator('.codex-shelf').boundingBox()).height);
    assert(indexbarHeight <= 56, `Codex index bar compact (${indexbarHeight}px)`);
    assert(shelfHeight <= 46, `Codex shelf compact single row (${shelfHeight}px)`);
    const tabLabels = (await page.locator('.codex-tab').allInnerTexts()).map((t) => norm(t));
    assert(tabLabels.length === 13, `Codex renders 13 tabs (${tabLabels.length})`);
    for (const expected of [
      /^Creatures 1,362$/, /^Traits 1,780$/, /^Spells 747$/, /^Artifacts 64$/, /^Gem properties 28$/,
      /^Relics 31$/, /^Specializations 43$/, /^Perks 661$/, /^Cards 155$/, /^Materials 1,738$/,
      /^Scenarios 708$/, /^Reference 324$/, /^Data 7,317$/,
    ]) {
      assert(tabLabels.some((t) => expected.test(t)), `Codex tab ${expected} present: ${tabLabels.join(' | ')}`);
    }
    assertNoBannedVisible(await page.locator('.codex-page').innerText(), 'Codex creatures');

    const sortSelect = page.locator('select[aria-label="Sort creatures"]');
    assert((await sortSelect.inputValue()) === 'family', 'creatures default sort is Family A-Z');
    const sortLabels = (await sortSelect.locator('option').allInnerTexts()).map(norm);
    for (const expected of ['Family A–Z', 'Name A–Z', 'Total stats ↓', 'Health ↓', 'Attack ↓', 'Intelligence ↓', 'Defense ↓', 'Speed ↓', 'Realm depth ↑']) {
      assert(sortLabels.includes(expected), `sort option ${expected} present: ${sortLabels.join(' | ')}`);
    }
    assert((await page.locator('.codex-grouphead').count()) >= 3, 'creature family group headers rendered');
    assert(/ABOMINATION FAMILY/i.test(norm(await page.locator('.codex-grouphead').first().innerText())), 'first family group is Abomination');
    assert(/Showing 1–30 of 1,362 creatures . Page 1 of 46/.test(norm(await page.locator('.codex-shelf-summary').innerText())), `creature pagination summary: ${norm(await page.locator('.codex-shelf-summary').innerText())}`);
    const firstCreatureRow = page.locator('.codex-creature-row').first();
    const rowH = Math.round((await firstCreatureRow.boundingBox()).height);
    assert(rowH <= 42, `Codex rows are flat/dense (~34px): ${rowH}px`);
    assert((await firstCreatureRow.locator('.codex-mini-stats .gi-stat').count()) === 5, 'creature row lists 5 stat icons');
    assert((await firstCreatureRow.locator('.codex-classbadge .gi-class').count()) === 1, 'creature row shows class icon badge');
    const rowIcons = await iconImagesLoaded(firstCreatureRow, 6);
    assert(rowIcons.ok, `Codex creature row icons load: ${JSON.stringify(rowIcons)}`);

    // Trait hover preview (full text + material + source chips, Esc closes) and keyboard focus.
    const fleshTrait = TRAITS.find((t) => t.name === 'Flesh Rot');
    assert(!!fleshTrait, 'Flesh Rot trait fixture present');
    const traitTrigger = firstCreatureRow.locator('.codex-trait-trigger');
    assert((await traitTrigger.getAttribute('aria-label')) === 'Trait preview for Flesh Rot on Abomination Brute', 'trait trigger labels Flesh Rot on Abomination Brute');
    await traitTrigger.hover();
    const previewCard = page.locator('.codex-trait-preview');
    await previewCard.waitFor({ timeout: 4000 });
    await page.waitForTimeout(200);
    assert(norm(await previewCard.locator('.codex-preview-text').innerText()) === norm(fleshTrait.text), 'hover preview renders full trait text');
    const previewAll = norm(await previewCard.innerText());
    assert(previewAll.includes('Abomination Brute') && /Abomination family/.test(previewAll), 'hover preview names creature + family');
    assert((await previewCard.locator('.codex-preview-material').innerText()).includes('Brute Stitches'), 'hover preview shows trait material');
    assert((await previewCard.locator('.codex-source-chip, .codex-preview-meta').count()) >= 1, 'hover preview shows source chips');
    assert((await page.locator('.codex-trait-preview').getAttribute('role')) === 'dialog', 'trait preview is a dialog');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
    assert((await page.locator('.codex-trait-preview').count()) === 0, 'Escape closes trait preview');
    await firstCreatureRow.locator('.codex-creature-open').focus();
    await page.keyboard.press('Tab');
    await page.waitForSelector('.codex-trait-preview', { timeout: 3000 });
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);

    // Creature detail sheet: favorite, copy link, previous/next, close clears entry params.
    await firstCreatureRow.locator('.codex-creature-open').click();
    const dialog = page.locator('.codex-modal');
    await dialog.waitFor();
    await page.waitForTimeout(300);
    assert((await dialog.locator('.modal-title').count()) === 1 || /Abomination Brute/.test(norm(await dialog.innerText())), 'creature detail sheet opens');
    assert(/entry=/.test(page.url()) && /entryTab=/.test(page.url()), 'detail persists in URL');
    const favBtn = dialog.locator('button', { hasText: /^(Favorite|Favorited)$/ }).first();
    assert((await favBtn.count()) === 1, 'creature detail has Favorite toggle');
    await favBtn.click();
    await page.waitForTimeout(200);
    assert(/Favorited/.test(norm(await favBtn.innerText())), 'Favorite toggle switches to Favorited');
    const copyLinkBtn = dialog.locator('button', { hasText: /Copy link/i }).first();
    if ((await copyLinkBtn.count()) > 0) {
      await copyLinkBtn.click();
      await page.waitForTimeout(200);
    }
    const nextBtn = dialog.locator('button[aria-label="Next entry"], .codex-modal-foot button', { hasText: /Next entry/i }).first();
    if ((await nextBtn.count()) > 0) {
      await nextBtn.click();
      await page.waitForTimeout(250);
      assert(/entry=/.test(page.url()), 'Next entry navigates');
    }
    await page.keyboard.press('Escape');
    await page.waitForTimeout(250);
    assert((await page.locator('.codex-modal').count()) === 0 && !/entryTab=|&entry=/.test(page.url()), 'closing clears entry params');
    const favChip = page.locator('.codex-viewtoggle button', { hasText: 'Favorites' });
    const recentChip = page.locator('.codex-viewtoggle button', { hasText: 'Recent' });
    assert(/1/.test(norm(await favChip.innerText())), 'Favorites count 1 after favoriting');
    assert(/Recent\s*[1-9]\d*/.test(norm(await recentChip.innerText())), 'Recent count updated');
    await favChip.click();
    await page.waitForTimeout(250);
    assert((await page.locator('.codex-creature-row').count()) >= 1, 'Favorites view lists favorited creature');
    await recentChip.click();
    await page.waitForTimeout(250);
    assert((await page.locator('.codex-creature-row').count()) >= 1, 'Recent view lists opened creature');
    await page.locator('.codex-viewtoggle button', { hasText: /^All$/ }).click();
    await page.waitForTimeout(200);

    // Persistent search + trait text indexing + highlight.
    await page.locator('#codex-tab-traits').click();
    await page.waitForTimeout(300);
    await page.locator('#codex-search').fill('whichever of these debuffs');
    await page.waitForTimeout(500);
    await page.locator('[aria-label="Open trait entry for Flesh Rot"]').waitFor({ timeout: 5000 });
    assert((await page.locator('.codex-hl').count()) >= 1, 'search hits highlighted');
    assert(/^[1-9]\d* (results?|matches?)$/i.test(norm(await page.locator('.codex-search-count').innerText())), 'trait text search returns count');
    assert(new URLSearchParams(page.url().split('#')[1]?.split('?')[1] || '').get('q') === 'whichever of these debuffs', 'query persisted in URL');
    await page.locator('#codex-tab-creatures').click();
    await page.waitForTimeout(300);
    assert((await page.locator('#codex-search').inputValue()) === 'whichever of these debuffs', 'query persists across tabs');
    assert(/matches/.test(await page.locator('#codex-tab-traits').getAttribute('aria-label') || ''), 'per-tab label switches to matches');
    await page.locator('.codex-search-clear').click();
    await page.waitForTimeout(250);

    // Spells facets/sort persisted in URL + reload.
    await page.locator('#codex-tab-spells').click();
    await page.waitForTimeout(350);
    assert(/Showing 1–30 of 747 spells . Page 1 of 25/.test(norm(await page.locator('.codex-shelf-summary').innerText())), 'spells 747 paginated 30/page');
    const spellSort = page.locator('select[aria-label="Sort spells"]');
    const spellSortLabels = (await spellSort.locator('option').allInnerTexts()).map(norm);
    for (const expected of ['Name A-Z', 'Charges high → low', 'Charges low → high', 'Damage tier high → low', 'New in 2.0 first']) {
      assert(spellSortLabels.includes(expected), `spell sort option ${expected} present: ${spellSortLabels.join(' | ')}`);
    }
    const moreBtn = page.locator('.codex-shelf-filters .codex-chip', { hasText: 'More filters' });
    await moreBtn.click();
    await page.waitForSelector('#codex-more-panel');
    const facetLabels = await page.locator('#codex-more-panel .spell-facet-group').evaluateAll((els) => els.map((el) => el.getAttribute('aria-label')));
    for (const expected of ['Role', 'Targeting', 'Coverage', 'Source', 'Charges', 'Other']) {
      assert(facetLabels.includes(expected), `spell facet group ${expected} present`);
    }
    const facetChip = (group, label) => page.locator(`#codex-more-panel .spell-facet-group[aria-label="${group}"] .spell-facet-chip`, { hasText: new RegExp(`^${label}`) }).first();
    await facetChip('Role', 'Damage').click();
    await page.waitForTimeout(300);
    assert(/spRole=damage/.test(page.url()), 'Role facet persisted in URL');
    assert(/Showing 1–30 of 339 spells . 747 in archive/.test(norm(await page.locator('.codex-shelf-summary').innerText())), 'Damage role narrows spells to 339');
    await facetChip('Targeting', 'All enemies').click();
    await page.waitForTimeout(200);
    await facetChip('Coverage', 'Exact').click();
    await page.waitForTimeout(200);
    await facetChip('Source', 'God Shop').click();
    await page.waitForTimeout(200);
    await facetChip('Charges', 'Mid').click();
    await page.waitForTimeout(200);
    await facetChip('Other', 'New in 2.0').click();
    await page.waitForTimeout(300);
    assert(/spRole=damage/.test(page.url()) && /spTgt=all-enemies/.test(page.url()) && /spCov=exact/.test(page.url()) && /spSrc=godShop/.test(page.url()) && /spChg=mid/.test(page.url()) && /spOther=new2_0/.test(page.url()), 'all spell facets serialize to URL');
    assert(/More filters\s*6/.test(norm(await moreBtn.innerText())), 'More filters badge counts 6 facets');
    await spellSort.selectOption('damage-desc');
    await page.waitForTimeout(300);
    assert(/spSort=damage-desc/.test(page.url()), 'spell sort persisted in URL');
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('.codex-page');
    await page.waitForTimeout(350);
    assert((await page.locator('select[aria-label="Sort spells"]').inputValue()) === 'damage-desc' && /spRole=damage/.test(page.url()), 'spell sort/facets survive reload');
    await page.locator('.codex-shelf-filters .codex-chip-reset').click();
    await page.waitForTimeout(300);
    assert(/Showing 1–30 of 747 spells/.test(norm(await page.locator('.codex-shelf-summary').innerText())), 'Reset filters restores all spells');

    // Artifacts tab: 64 properties, slot filter, link to Data tab.
    await page.locator('#codex-tab-artifacts').click();
    await page.waitForTimeout(300);
    const artShelfText = norm(await page.locator('.codex-shelf').innerText());
    assert(/Stat 15 . Trick 47 . Slot 2/.test(artShelfText), `artifact group counts: ${artShelfText.slice(0, 220)}`);
    assert(/Showing 1–30 of 64 (?:artifact )?properties/.test(artShelfText), `artifacts paginated 30/page: ${artShelfText.slice(-220)}`);
    assert((await page.locator('.codex-shelf-link[href="#/codex?tab=data"]').count()) === 1, 'Artifact rules links to Codex Data tab');
    for (const [label, expectText] of [['Stat', /Showing 1–15 of 15 (?:artifact )?properties/], ['Trick', /of 47 (?:artifact )?properties/], ['Slot', /Showing 1–2 of 2 (?:artifact )?properties/]]) {
      await page.locator('.codex-shelf-filters .codex-chip', { hasText: new RegExp(`^${label} *\\d+$`) }).first().click();
      await page.waitForTimeout(250);
      assert(expectText.test(norm(await page.locator('.codex-shelf-summary').innerText())), `${label} filter shows expected properties`);
    }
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

    // Materials tab: 1,738 paging/search/source+acquisition filters/detail modal.
    await page.locator('#codex-tab-materials').click();
    await page.waitForTimeout(350);
    const matSummary = norm(await page.locator('.codex-shelf-summary').innerText());
    assert(/Showing 1–30 of 1,738 trait materials . Page 1 of 58/.test(matSummary), `Materials 1,738 paginated: ${matSummary}`);
    assert((await page.locator('.codex-tab.is-active').innerText()).includes('Materials'), 'Materials tab active (legacy materials tab)');
    const matSourceChips = (await page.locator('.codex-shelf-filters .codex-chipgroup').first().locator('.codex-chip').allInnerTexts()).map(norm);
    assert(matSourceChips.some((t) => /^All sources 1,738$/.test(t)) && matSourceChips.some((t) => /^Wiki 1,565$/.test(t)) && matSourceChips.some((t) => /^Game \+ Wiki 156$/.test(t)) && matSourceChips.some((t) => /^Unknown 17$/.test(t)), `material source chips: ${matSourceChips.join(' | ')}`);
    const matAcq = page.locator('select[aria-label="Filter trait materials by acquisition"]');
    assert((await matAcq.locator('option').count()) >= 8, 'acquisition filter exposes options');
    await matAcq.selectOption('mission');
    await page.waitForTimeout(300);
    assert(/in archive/.test(norm(await page.locator('.codex-shelf-summary').innerText())) && /mAcq=mission/.test(page.url()), 'acquisition filter narrows materials + URL');
    await matAcq.selectOption('all');
    await page.locator('.codex-shelf-filters .codex-chip', { hasText: /^Unknown/ }).click();
    await page.waitForTimeout(300);
    const unknownMatSummary = norm(await page.locator('.codex-shelf-summary').innerText());
    assert(/Showing 1–17 of 17 trait materials/.test(unknownMatSummary) && /mSrc=unknown/.test(page.url()), `Unknown material filter shows 17: ${unknownMatSummary}`);
    await page.locator('.codex-shelf-filters .codex-chip', { hasText: /^All sources/ }).click();
    await page.waitForTimeout(200);
    await page.locator('#codex-search').fill('Brute Stitches');
    await page.waitForTimeout(450);
    const matRow = page.locator('[aria-label="Open trait material Brute Stitches"]').first();
    await matRow.waitFor({ timeout: 5000 });
    assert(/1 result|matches/.test(norm(await page.locator('.codex-shelf-summary').innerText())) || (await page.locator('.codex-material-row').count()) >= 1, 'material search finds Brute Stitches');
    await matRow.click();
    await dialog.waitFor();
    await page.waitForTimeout(300);
    assert(norm(await dialog.locator('.modal-title').innerText()) === 'Brute Stitches', 'material detail modal opens');
    const matDetail = norm(await dialog.innerText());
    assert(/Trait material/i.test(matDetail) && /Grants traits|Traits/i.test(matDetail) && /Found on|Owners/i.test(matDetail) && /Flesh Rot/i.test(matDetail), `material detail shows traits/owners: ${matDetail.slice(0, 240)}`);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
    await page.locator('.codex-search-clear').click();
    await page.waitForTimeout(300);
    await page.locator('.codex-pagination .codex-page-btn', { hasText: /^2$/ }).click();
    await page.waitForTimeout(300);
    assert(/Showing 31–60 of 1,738 trait materials . Page 2 of 58/.test(norm(await page.locator('.codex-shelf-summary').innerText())), 'Materials page 2 works');

    // Scenarios tab: 708 category/policy/sort/search/detail modal waves.
    await page.locator('#codex-tab-scenarios').click();
    await page.waitForTimeout(350);
    assert(/Showing 1–30 of 708 scenarios . Page 1 of 24/.test(norm(await page.locator('.codex-shelf-summary').innerText())), 'Scenarios 708 paginated 30/page');
    const scnCats = (await page.locator('.codex-chipgroup[aria-label="Filter scenarios by category"] .codex-chip').allInnerTexts()).map(norm);
    for (const expected of ['All 708', 'Realm 116', 'Story 21', 'Nether 105', 'Gate 300', 'Master 156', 'False God 10']) {
      assert(scnCats.some((t) => t.startsWith(expected)), `scenario category ${expected}: ${scnCats.join(' | ')}`);
    }
    const scnPolicies = (await page.locator('.codex-chipgroup[aria-label="Filter scenarios by data backing"] .codex-chip').allInnerTexts()).map(norm);
    assert(scnPolicies.some((t) => /^All backing 708$/.test(t)) && scnPolicies.some((t) => /^Data-backed 272$/.test(t)) && scnPolicies.some((t) => /^Proxy 300$/.test(t)) && scnPolicies.some((t) => /^Profile-only 136$/.test(t)), `scenario policy facets: ${scnPolicies.join(' | ')}`);
    const scnSort = page.locator('select[aria-label="Sort scenarios"]');
    assert((await scnSort.locator('option').allInnerTexts()).map(norm).join('|') === 'Name A–Z|Realm depth|Category', 'scenario sort options');
    await page.locator('.codex-chipgroup[aria-label="Filter scenarios by category"] .codex-chip', { hasText: /^Gate/ }).click();
    await page.waitForTimeout(300);
    assert(/Showing 1–30 of 300 scenarios/.test(norm(await page.locator('.codex-shelf-summary').innerText())) && /scCat=gate/.test(page.url()), 'Gate category filter gives 300');
    await page.locator('.codex-chipgroup[aria-label="Filter scenarios by category"] .codex-chip', { hasText: /^All/ }).click();
    await page.waitForTimeout(250);
    await page.locator('.codex-chipgroup[aria-label="Filter scenarios by data backing"] .codex-chip', { hasText: /^Profile-only/ }).click();
    await page.waitForTimeout(300);
    assert(/Showing 1–30 of 136 scenarios/.test(norm(await page.locator('.codex-shelf-summary').innerText())) && /scPolicy=profile-only/.test(page.url()), 'Profile-only facet filters to 136 scenarios');
    await page.locator('.codex-shelf-filters .codex-chip-reset').click();
    await page.waitForTimeout(250);
    await page.locator('#codex-search').fill('Forgotten Lab');
    await page.waitForTimeout(450);
    const scnRow = page.locator('.codex-scenario-row').first();
    await scnRow.waitFor({ timeout: 5000 });
    assert((await page.locator('.codex-scenario-row').count()) >= 1, 'scenario search finds Forgotten Lab');
    await scnRow.click();
    await dialog.waitFor();
    await page.waitForTimeout(300);
    const scnDetail = norm(await dialog.innerText());
    assert(/Scenario|Gate of the Gods|Profile-only|Data-backed|Proxy/i.test(scnDetail), 'scenario detail modal opens with backing/profile info');
    assert(/Waves|wave/i.test(scnDetail) || /No readable waves|Profile-only/.test(scnDetail), 'scenario detail shows wave info or profile note');
    assert(/Notes|Strategy|Mechanics|Unmodeled|Provenance|Source/i.test(scnDetail), 'scenario detail shows notes/mechanics/provenance');
    assertNoBannedVisible(scnDetail, 'scenario detail');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
    await page.locator('.codex-search-clear').click();
    await page.waitForTimeout(250);

    // Reference tab: 324 rows across 9 tables, sticky nav, status icons.
    await page.locator('#codex-tab-reference').click();
    await page.waitForTimeout(350);
    const refTotal = norm(await page.locator('.codex-ref-total').innerText());
    assert(refTotal.includes('324 rows') && refTotal.includes('across 9 reference tables'), `reference overview: ${refTotal.slice(0, 160)}`);
    const refNav = page.locator('.codex-ref-nav');
    assert(await refNav.evaluate((el) => getComputedStyle(el).position) === 'sticky', 'reference jump nav sticky');
    assert((await page.locator('.codex-ref-nav .chip').count()) === 9, 'reference nav has 9 jumps');
    assert(/67 rows/.test(norm(await page.locator('#codex-ref-realmProperties .codex-ref-count').innerText())), 'Realm properties 67 rows');
    assert(/31 rows/.test(norm(await page.locator('#codex-ref-avatars .codex-ref-count').innerText())), 'Avatars 31 rows');
    assert(/38 rows/.test(norm(await page.locator('#codex-ref-statuses .codex-ref-count').innerText())), 'Statuses 38 rows');
    const refStatus = page.locator('#codex-ref-statuses');
    await refStatus.scrollIntoViewIfNeeded();
    await page.waitForTimeout(500);
    assert((await refStatus.locator('.codex-status-item').count()) === 38, '38 reference status rows');
    const refIcons = await refStatus.locator('.codex-status-item .codex-status-glyph .gi-status img.gi-img').evaluateAll(async (imgs) => {
      for (const img of imgs) img.loading = 'eager';
      await new Promise((r) => setTimeout(r, 700));
      return { total: imgs.length, loaded: imgs.filter((i) => i.complete && i.naturalWidth > 0).length, src: imgs[0]?.getAttribute('src') || '' };
    });
    assert(refIcons.total === 38 && refIcons.loaded >= 1, `reference status icons load: ${JSON.stringify(refIcons)}`);
    await refNav.locator('button', { hasText: 'Realm properties' }).click();
    await page.waitForFunction(() => document.querySelector('.codex-ref-nav .chip.is-active')?.textContent?.includes('Realm properties'), null, { timeout: 5000 });
    assertNoBannedVisible(await page.locator('.codex-page').innerText(), 'Codex reference');
    await shot(page, '03b-codex-reference', false);

    // Data tab: inner Overview | Data explorer segmented tabs + dataView URL + trust dashboard values.
    await page.locator('#codex-tab-data').click();
    await page.waitForSelector('.codex-data');
    await page.waitForTimeout(450);
    assert(/tab=data/.test(page.url()) && !/dataView=/.test(page.url()), 'Data tab default URL ?tab=data (overview default)');
    assert((await page.locator('.codex-data .data-toolbar .obs-tab').count()) === 2, 'Data tab has Overview | Data explorer inner tabs');
    const dataTabs = (await page.locator('.codex-data .data-toolbar .obs-tab').allInnerTexts()).map(norm);
    assert(dataTabs[0] === 'Overview' && /^Data explorer\s+7,317$/.test(dataTabs[1]), `Data inner tabs: ${dataTabs.join(' | ')}`);
    assert((await page.locator('.data-about').count()) === 1 && (await page.locator('.data-about').evaluate((el) => el.open)) === false, 'About ledger collapsed by default');
    assert(/Snapshot 2026-12-19/.test(norm(await page.locator('.codex-data .data-toolbar-meta').innerText())), 'Data toolbar snapshot metadata');
    assert((await page.locator('.coverage-table').count()) === 1, 'coverage table present');
    const headers = (await page.locator('.coverage-head [role="columnheader"]').allInnerTexts()).map((t) => t.trim().toLowerCase());
    assert(headers.join('|') === 'record type|total|game only|wiki only|game + wiki|unknown|sourced %', `coverage columns: ${headers.join(' | ')}`);
    assert((await page.locator('.coverage-row').count()) === 13, 'coverage table has header + 11 rows + overall');
    const statsText = norm(await page.locator('.data-stats').innerText());
    assert(statsText.includes('99.5%'), 'overall sourced coverage 99.5%');
    assert(statsText.includes('7,283 of 7,317 indexed records list a Game, Wiki, or Game + Wiki source'), `sourced count 7,283/7,317: ${statsText.slice(0, 220)}`);
    assert(statsText.includes('1,362 / 1,362 with base stats'), 'all creatures have base stats');
    assert(statsText.includes('272 data-backed · 300 proxy · 136 profile-only'), 'scenario readiness breakdown');
    assert(statsText.includes('4,055 / 4,055'), 'game-file text matches 4,055');
    assert(statsText.includes('34 records carry an explicit Unknown source card (Traits 17 · Trait materials 17)'), 'unknown source summary 34');
    assert((await page.locator('.data-stats .obs-tile').count()) >= 6, 'trust dashboard stat tiles');
    const overall = norm(await page.locator('.coverage-row.coverage-total').innerText());
    assert(/7,317.*235.*5,868.*1,180.*34.*99\.5%/.test(overall), `overall partition totals: ${overall}`);
    for (const expected of ['Creatures', 'Traits', 'Trait materials', 'Spells', 'Scenarios']) {
      assert((await page.locator('.coverage-row', { has: page.locator('.coverage-name', { hasText: new RegExp(`^${expected}$`) }) }).count()) === 1, `coverage row ${expected}`);
    }
    assert((await page.locator('.gap-list .gap-item').count()) === 9, '9 residual gaps tracked');
    const gapsText = norm(await page.locator('.gap-list').innerText());
    assert(/17 Backer-family trait materials/.test(gapsText) && /40 creatures have no trait material/.test(gapsText) && /realm generation is procedural/i.test(gapsText), 'residual gaps content');
    assert((await page.locator('.source-registry .registry-card').count()) === 2, 'source registry lists game files + wiki');
    const ledgerText = norm(await page.locator('.data-section', { hasText: 'Snapshot ledger' }).last().innerText());
    assert(!/atlasGuides|Atlas builds: curated/i.test(ledgerText), 'snapshot ledger filters legacy atlasGuides note');
    const sharedSection = page.locator('.data-section', { hasText: 'Player-submitted loadouts' }).last();
    assert(/0 approved shared builds/i.test(norm(await sharedSection.innerText())), 'Data tab shows 0 approved shared builds');
    assertNoBannedVisible(await page.locator('.codex-data').innerText(), 'Codex Data overview');

    // Data explorer inner view: URL dataView=explorer, categories/search/source/Show more/drawer/Open in Codex.
    await page.locator('#codex-data-view-tab-explorer').click();
    await page.waitForSelector('.data-explorer');
    await page.waitForTimeout(350);
    assert(/tab=data/.test(page.url()) && /dataView=explorer/.test(page.url()), `Data explorer URL dataView=explorer: ${page.url()}`);
    const catLabels = (await page.locator('.data-cat-btn').allInnerTexts()).map(norm);
    for (const expected of ['All indexed 7,317', 'Creatures 1,362', 'Traits 1,780', 'Materials 1,738', 'Spells 747', 'Scenarios 708', 'Reference 354']) {
      assert(catLabels.includes(expected), `explorer category "${expected}" present: ${catLabels.join(' | ')}`);
    }
    const sourceChips = (await page.locator('.data-source-chips .data-src-chip').allInnerTexts()).map(norm);
    for (const expected of ['All sources 7,317', 'Game 235', 'Wiki 5,868', 'Game + Wiki 1,180', 'Unknown 34']) {
      assert(sourceChips.includes(expected), `explorer source chip "${expected}": ${sourceChips.join(' | ')}`);
    }
    assert((await page.locator('.data-explorer-table tbody tr').count()) === 50, 'explorer paginates 50 rows');
    assert(await page.locator('.data-explorer-more button').innerText().then((t) => t.includes('Show 50 more')), 'Show 50 more control');
    await page.locator('.data-explorer-more button').click();
    await page.waitForTimeout(250);
    assert((await page.locator('.data-explorer-table tbody tr').count()) === 100, 'Show more loads 100 rows');
    await page.locator('#data-explorer-search').fill('burning');
    await page.waitForTimeout(400);
    assert((await page.locator('.data-explorer-row').count()) > 0 && (await page.locator('.data-explorer-results .obs-hl').count()) >= 1, 'explorer search highlights matches');
    await page.locator('.data-explorer-clear').click();
    await page.waitForTimeout(250);
    await page.locator('.data-src-chip', { hasText: /^Unknown/ }).click();
    await page.waitForTimeout(300);
    assert((await page.locator('.data-explorer-row').count()) === 34, 'Unknown source filter lists 34 rows');
    await page.locator('.data-src-chip', { hasText: /^All sources/ }).click();
    await page.waitForTimeout(200);
    await page.locator('.data-cat-btn', { hasText: /^Creatures/ }).click();
    await page.waitForTimeout(300);
    const firstRowBtn = page.locator('.data-ex-name-btn').first();
    const firstName = norm(await firstRowBtn.locator('.data-ex-name').innerText());
    await firstRowBtn.click();
    await page.waitForSelector('.data-drawer');
    await page.waitForTimeout(250);
    assert((await page.locator('.data-drawer').getAttribute('role')) === 'dialog', 'explorer detail drawer is dialog');
    assert(norm(await page.locator('#data-drawer-title').innerText()) === firstName, 'drawer title matches record');
    assert((await page.locator('.data-drawer .data-drawer-raw').count()) === 1 && (await page.locator('.data-drawer .data-drawer-raw').evaluate((el) => el.open)) === false, 'raw JSON collapsed by default');
    await page.locator('.data-drawer .data-drawer-raw summary').click();
    await page.waitForTimeout(150);
    const rawText = await page.locator('.data-drawer .data-json-pre').innerText();
    assert(rawText.trim().startsWith('{') && rawText.includes(firstName.split(' ')[0]), 'raw record JSON renders');
    const openInCodex = page.locator('.data-drawer a, .data-drawer button', { hasText: /Open in Codex/i }).first();
    assert((await openInCodex.count()) === 1, 'drawer exposes Open in Codex');
    await page.locator('.data-drawer-close').click();
    await page.waitForSelector('.data-drawer', { state: 'detached' });
    await page.waitForTimeout(200);
    await page.locator('.data-cat-btn', { hasText: /^Scenarios/ }).click();
    await page.waitForTimeout(300);
    assert(/Showing 1–50 of 708 scenarios/.test(norm(await page.locator('.data-explorer-summary').innerText())), 'explorer Scenarios 708');
    await page.locator('.data-cat-btn', { hasText: /^Reference/ }).click();
    await page.waitForTimeout(300);
    assert(/Showing 1–50 of 354 reference tables/.test(norm(await page.locator('.data-explorer-summary').innerText())), 'explorer Reference 354');
    await shot(page, '03c-codex-data-explorer', false);

    // Legacy route/deep links: /data redirects to codex?tab=data, legacy materials tab + artifact deep link normalize.
    await gotoRoute(page, '/data');
    await page.waitForSelector('.codex-data');
    await page.waitForTimeout(350);
    assert(/#\/codex\?tab=data/.test(page.url()), `/data redirects to #/codex?tab=data: ${page.url()}`);
    await gotoRoute(page, '/codex?tab=materials');
    await page.waitForSelector('.codex-page');
    await page.waitForTimeout(350);
    assert((await page.locator('.codex-tab.is-active').innerText()).includes('Materials') && (await page.locator('.codex-material-row').count()) > 0, 'legacy ?tab=materials shows Materials collection');
    const artMod = readShard('artifactMods')[0];
    await gotoRoute(page, `/codex?tab=materials&entryTab=materials&entry=${encodeURIComponent(artMod.id)}`);
    await page.waitForSelector('.codex-modal');
    await page.waitForTimeout(250);
    assert(norm(await page.locator('.codex-modal .modal-title').innerText()) === artMod.name, 'legacy artifact deep link with tab=materials opens artifact property');
    assert((await page.locator('#codex-tab-artifacts.is-active').count()) === 1, 'legacy artifact deep link normalizes tab to Artifacts');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);

    ok('Codex: 13 tabs (Materials 1,738 + Scenarios 708 + Data 7,317), compact flat rows (~34px), icons, trait hover/focus preview, search/favorites/recents, spell facets, Artifacts 64, Materials filters/detail, Scenarios facets/detail, Reference 324, Data Overview/Explorer with dataView URL + legacy redirects');
    await context.close();
  }

  // ---------------------------------------------------------------- Home Saved builds (dense rows, menus, persistence)
  if (want('home-saved')) {
    const { context, page } = await newPage(
      { width: 1440, height: 1000 },
      {
        seedBuilds: [MAIN_BUILD, ALPHA_BUILD, BETA_BUILD],
        sharedShard: SHARED_SHARD,
        seedStorage: {
          [RECEIPTS_KEY]: [
            { id: 'sub_smokeapproved0001', title: 'Smoke Blaze Evoker', slugHint: 'smoke-evoker-blaze', createdAt: '2026-12-10T10:00:00.000Z', buildId: MAIN_BUILD.id },
            { id: 'sub_inreview0001', title: 'Smoke Cleric Pending', slugHint: 'smoke-cleric-pending', createdAt: '2026-12-11T10:00:00.000Z', buildId: ALPHA_BUILD.id },
          ],
        },
      },
    );
    await gotoRoute(page, '/?tab=saved');
    await page.waitForSelector('.home');
    await page.waitForTimeout(300);
    assert((await page.locator('.build-card').count()) === 3, 'three saved rows listed');
    assert(/Builds 3/.test(norm(await page.locator('.home-tab', { hasText: 'Builds' }).innerText())), 'Builds tab shows 3');
    assert((await page.locator('.home-tab', { hasText: 'Shared' }).count()) === 1, 'Shared tab always present');
    assert((await page.locator('.build-list.view-cards, .home-view-btn, .h-saved-card').count()) === 0, 'no Cards/Rows view toggle or cards');
    assert((await page.locator('.hl-table.hl-saved-table').count()) === 1 && (await page.locator('.hl-saved-row').count()) === 3, 'dense saved table rows');
    const rowH = Math.round((await page.locator('.hl-saved-row').first().boundingBox()).height);
    assert(rowH >= 28 && rowH <= 40, `saved rows dense (~32px): ${rowH}px`);
    const heroRow = page.locator('.hl-saved-row', { hasText: MAIN_BUILD.name }).first();
    const heroText = norm(await heroRow.innerText());
    assert(heroText.includes(MAIN_BUILD.name) && heroText.includes('Evoker') && heroText.includes('Legal') && heroText.includes('6/6 slots'), `saved row summary: ${heroText.slice(0, 220)}`);
    assert((await heroRow.locator('.hl-party .hl-mini').count()) === 6, 'saved row shows six mini party sprites');
    assert((await heroRow.locator('.hl-spec-inline .gi-img').count()) >= 1, 'saved row shows spec icon');
    assert(/Approved/.test(norm(await heroRow.locator('.hl-submission-chip').innerText())), 'Approved receipt chip shown on saved row');
    const alphaRow = page.locator('.hl-saved-row', { hasText: ALPHA_BUILD.name }).first();
    assert(/In review/.test(norm(await alphaRow.locator('.hl-submission-chip').innerText())), 'In review receipt chip shown on saved row');
    assert(heroText.includes('Local'), 'saved row shows Local origin');
    assert(heroText.includes('Jun 3'), `saved row shows updated date: ${heroText.slice(-80)}`);
    assert((await heroRow.locator('.home-open-link').count()) === 1 && (await heroRow.locator('.home-playbook-link').count()) === 1 && (await heroRow.locator('.home-numbers-link').count()) === 1 && (await heroRow.locator('.card-menu-trigger').count()) === 1, 'row actions Open/Playbook/Numbers/More');
    assert((await heroRow.locator('a.home-submit-link').count()) === 0, 'Submit link lives in More menu only');
    await shot(page, '01c-home-saved-desktop', false);

    const searchSaved = page.locator('input[aria-label="Search builds"]');
    await searchSaved.fill('Cleric');
    await page.waitForTimeout(250);
    assert((await page.locator('.build-card').count()) === 1 && norm(await page.locator('.build-card').innerText()).includes(ALPHA_BUILD.name), 'saved search filters by name/creature/spec');
    await searchSaved.fill('');
    await page.waitForTimeout(200);

    // Filters popover.
    await page.locator('.home-filters-btn').click();
    await page.waitForSelector('.home-filters-pop');
    const savedSpec = page.locator('.home-filters-pop select[aria-label="Filter saved builds by specialization"]');
    await savedSpec.selectOption('spec:animator');
    await page.waitForTimeout(250);
    assert((await page.locator('.build-card').count()) === 1 && norm(await page.locator('.build-card').innerText()).includes(BETA_BUILD.name), 'specialization filter works');
    await savedSpec.selectOption('all');
    const savedLegal = page.locator('.home-filters-pop select[aria-label="Filter saved builds by legality"]');
    await savedLegal.selectOption('legal');
    await page.waitForTimeout(200);
    assert((await page.locator('.build-card').count()) === 3, 'legality filter Legal includes all 3');
    await savedLegal.selectOption('all');
    await page.locator('.home-filters-btn').click();
    await page.waitForSelector('.home-filters-pop', { state: 'detached' });

    const savedSort = page.locator('select[aria-label="Sort saved builds"]');
    assert((await savedSort.locator('option').allInnerTexts()).map(norm).join('|') === 'Recently updated|Name (A–Z)', 'saved sort options');
    await savedSort.selectOption('name');
    await page.waitForTimeout(250);
    let order = (await page.locator('.hl-saved-row .build-card-title').allInnerTexts()).map(norm);
    assert(order.join('|') === 'Smoke Animator Pack|Smoke Cleric Ward|Smoke Evoker Squad', `name sort A-Z: ${order.join(' | ')}`);
    await savedSort.selectOption('updated');
    await page.waitForTimeout(250);
    order = (await page.locator('.hl-saved-row .build-card-title').allInnerTexts()).map(norm);
    assert(order.join('|') === 'Smoke Evoker Squad|Smoke Cleric Ward|Smoke Animator Pack', `recently updated sort: ${order.join(' | ')}`);

    // Rename and rename back (inline input).
    let mainRow = page.locator('.hl-saved-row', { hasText: MAIN_BUILD.name }).first();
    await mainRow.locator('.build-rename-btn').click();
    const renameInput = page.locator('.build-card-title-input');
    await renameInput.fill('Smoke Evoker Renamed');
    await renameInput.press('Enter');
    await page.waitForTimeout(400);
    assert((await page.locator('.build-card-title', { hasText: 'Smoke Evoker Renamed' }).count()) === 1, 'rename updates row title');
    assert((await readStoredBuild(page, MAIN_BUILD.id))?.name === 'Smoke Evoker Renamed', 'rename persists locally');
    const renamedRow = page.locator('.hl-saved-row', { hasText: 'Smoke Evoker Renamed' }).first();
    await renamedRow.locator('.build-rename-btn').click();
    const renameInput2 = page.locator('.build-card-title-input');
    await renameInput2.fill(MAIN_BUILD.name);
    await renameInput2.press('Enter');
    await page.waitForTimeout(400);
    assert((await readStoredBuild(page, MAIN_BUILD.id))?.name === MAIN_BUILD.name, 'rename back saved');

    // More menu actions + Submit route + Share modal.
    mainRow = page.locator('.hl-saved-row', { hasText: MAIN_BUILD.name }).first();
    await mainRow.locator('.card-menu-trigger').click();
    const menu = page.locator('.card-menu-pop');
    await menu.waitFor();
    const menuItems = (await menu.locator('.card-menu-item').allInnerTexts()).map(norm);
    for (const item of ['Submit for review', 'Share', 'Optimize', 'Upgrade plan', 'Compare', 'Duplicate', 'Export JSON', 'Delete']) {
      assert(menuItems.includes(item), `More menu has ${item}: ${menuItems.join(', ')}`);
    }
    assert((await menu.locator('.home-submit-link').getAttribute('href')) === `#/build/${MAIN_BUILD.id}/submit`, 'More menu Submit targets build-context route');
    assert((await menu.locator('.home-upgrade-link').getAttribute('href')) === `#/build/${MAIN_BUILD.id}/upgrade`, 'More menu Upgrade link targets upgrade route');
    await menu.locator('.card-menu-item', { hasText: 'Share' }).click();
    await page.waitForSelector('.modal-card .share-modal');
    const shareText = norm(await page.locator('.modal-card').innerText());
    assert(shareText.includes('Share this build') && shareText.includes('Saved builds stay on this device'), 'Share modal neutral copy');
    assertNoBannedVisible(shareText, 'Share modal');
    const shareVals = await page.locator('.modal-card textarea').evaluateAll((els) => els.map((e) => e.value));
    assert(shareVals.some((v) => v.includes('#/import/SA1')), 'Share modal has share link');
    sharedCode = shareVals.find((v) => v.startsWith('SA1')) || sharedCode;
    assert(sharedCode.length > 200, 'Share code present');
    await page.locator('.modal-card button', { hasText: 'Close' }).click();
    await page.waitForSelector('.modal-card', { state: 'detached' });

    // Duplicate -> Delete cancel/confirm -> reload persistence.
    await page.locator('[aria-label="More actions for Smoke Evoker Squad"]').click();
    await page.locator('.card-menu-pop .card-menu-item', { hasText: 'Duplicate' }).click();
    await page.waitForTimeout(400);
    assert((await page.locator('.build-card').count()) === 4, 'Duplicate adds fourth row');
    const copyTitle = norm(await page.locator('.hl-saved-row').first().locator('.build-card-title').innerText());
    assert(copyTitle.includes('Smoke Evoker Squad (copy)'), `duplicate named (copy): ${copyTitle}`);
    await page.locator('[aria-label="More actions for Smoke Evoker Squad (copy)"]').click();
    await page.locator('.card-menu-pop .card-menu-item', { hasText: 'Delete' }).click();
    await page.waitForSelector('.modal-card');
    assert(/Delete this build\?/.test(norm(await page.locator('.modal-card .modal-title').innerText())), 'delete confirmation opens');
    await page.locator('.modal-card button', { hasText: 'Cancel' }).click();
    await page.waitForSelector('.modal-card', { state: 'detached' });
    assert((await page.locator('.build-card').count()) === 4, 'Cancel keeps build');
    await page.locator('[aria-label="More actions for Smoke Evoker Squad (copy)"]').click();
    await page.locator('.card-menu-pop .card-menu-item', { hasText: 'Delete' }).click();
    await page.waitForSelector('.modal-card');
    await page.locator('.modal-card button', { hasText: 'Delete build' }).click();
    await page.waitForTimeout(400);
    assert((await page.locator('.build-card').count()) === 3, 'delete removes duplicate');
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('.build-card');
    await page.waitForTimeout(300);
    assert((await page.locator('.build-card').count()) === 3 && (await page.locator('.build-card-title', { hasText: '(copy)' }).count()) === 0, 'deleted build stays gone after reload');

    // Delete all remaining -> persistent empty state.
    for (const name of [BETA_BUILD.name, ALPHA_BUILD.name, MAIN_BUILD.name]) {
      const row = page.locator('.hl-saved-row', { hasText: name }).first();
      await row.locator('.card-menu-trigger').click();
      await page.locator('.card-menu-pop .card-menu-item', { hasText: 'Delete' }).click();
      await page.waitForSelector('.modal-card');
      await page.locator('.modal-card button', { hasText: 'Delete build' }).click();
      await page.waitForTimeout(350);
    }
    assert((await page.locator('.build-card').count()) === 0, 'deleting last build removes rows');
    await page.waitForSelector('.home-empty');
    assert((await page.locator('.home-tab.is-active').innerText()).includes('Builds') && /No builds yet/.test(norm(await page.locator('.home-empty').innerText())), 'empty Builds state after deleting all');
    await page.waitForFunction((key) => {
      try { return JSON.parse(localStorage.getItem(key) || 'null')?.length === 0; } catch { return false; }
    }, STORE_KEY, { timeout: 5000 });
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('.home');
    await page.waitForTimeout(300);
    assert((await page.locator('.home-empty').count()) === 1 && (await readStorageJson(page, STORE_KEY))?.length === 0, 'empty saved state persists on reload');
    assertNoBannedVisible(await page.locator('.home').innerText(), 'Home saved');
    ok('Saved Home: Builds/Shared tabs, dense ~32px table rows with sprites/spec/status/origin/updated, receipt Approved + In review chips, search/filters/sort, rename, More menu (Submit route, Upgrade, Share/SA1), duplicate/delete cancel+confirm, reload persistence, delete-all empty state');
    await context.close();
  }

  // ---------------------------------------------------------------- Shared builds offline snapshot (votes/evidence/revisions)
  if (want('shared-home')) {
    const { context, page, apiCalls } = await newPage({ width: 1440, height: 1000 }, { sharedShard: SHARED_SHARD });
    await gotoHome(page);
    assert((await page.locator('.home-tab', { hasText: 'Shared' }).count()) === 1, 'Shared tab shown even with 0 saved builds');
    await page.locator('.home-tab', { hasText: 'Shared' }).click();
    await page.waitForSelector('.shared-row');
    await page.waitForTimeout(400);
    assert(/Shared 4/.test(norm(await page.locator('.home-tab.is-active').innerText())), 'Shared tab shows 4 recorded builds');
    assert((await page.locator('.shared-row').count()) === 4, 'four shared rows render');
    assert((await page.locator('.shared-inreview').count()) === 0, 'static mode shows no In review section');
    assert(apiCalls.length === 0, `static mode makes no API calls: ${apiCalls.join(', ')}`);
    assert((await page.locator('.home-shared-sort').locator('option').allInnerTexts()).map(norm).join('|') === 'Curated order|Most upvoted', 'Shared sort select offers Curated order / Most upvoted');
    assert((await page.locator('.home-shared-sort').inputValue()) === 'default', 'Shared default sort is Curated order');

    const blazeRow = page.locator('.shared-row', { hasText: 'Smoke Blaze Evoker' }).first();
    const blazeText = norm(await blazeRow.innerText());
    assert(blazeText.includes('Approved build') && blazeText.includes('Smoke Author'), 'shared row has Approved badge + submitter');
    assert(/Guilds/i.test(blazeText) && /RD 430/.test(blazeText), `shared row shows stage/RD: ${blazeText.slice(0, 240)}`);
    assert(blazeText.includes('Endgame') && blazeText.includes('Boss killer') && blazeText.includes('+2'), 'shared row caps tags at 2 +2');
    assert(blazeText.includes('Revision 2'), 'shared row shows Revision 2 badge');
    assert((await blazeRow.locator('.vote-badge').count()) === 1, 'shared row includes Votes badge');
    const badgeText = norm(await blazeRow.locator('.vote-badge').innerText());
    assert(/3/.test(badgeText) && /▲/.test(badgeText), `snapshot vote badge shows net +3: ${badgeText}`);
    const badgeTitle = await blazeRow.locator('.vote-badge').getAttribute('title') || '';
    assert(/Net \+3/.test(badgeTitle) && /Up 5/.test(badgeTitle) && /Down 2/.test(badgeTitle) && /Total 8/.test(badgeTitle) && /shard snapshot/.test(badgeTitle), `vote badge tooltip: ${badgeTitle}`);
    assert((await blazeRow.locator('.lib-row-actions button', { hasText: 'Details' }).count()) === 1 && (await blazeRow.locator('.lib-row-actions button', { hasText: 'Save a copy' }).count()) === 1, 'shared row has Details + Save a copy');

    // Shared sort by Most upvoted using snapshot reactions.
    await page.locator('.home-shared-sort').selectOption('most-upvoted');
    await page.waitForTimeout(250);
    const upvotedOrder = (await page.locator('.shared-row .hl-name-link').allInnerTexts()).map(norm);
    assert(upvotedOrder.join('|') === 'Smoke Ember Evoker|Smoke Cleric Clean|Smoke Blaze Evoker|Smoke Frost Evoker', `Most upvoted snapshot order: ${upvotedOrder.join(' | ')}`);
    await page.locator('.home-shared-sort').selectOption('default');

    // Filters/search.
    await page.locator('.home-filters-btn').click();
    await page.waitForSelector('.home-filters-pop');
    await page.locator('.home-filters-pop select[aria-label="Filter shared builds by specialization"]').selectOption('Cleric');
    await page.waitForTimeout(200);
    assert((await page.locator('.shared-row').count()) === 1 && norm(await page.locator('.shared-row').innerText()).includes('Smoke Cleric Clean'), 'specialization filter narrows to Cleric');
    await page.locator('.home-filters-pop select[aria-label="Filter shared builds by specialization"]').selectOption('all');
    await page.locator('.home-filters-pop select[aria-label="Filter shared builds by stage"]').selectOption('post-story');
    await page.waitForTimeout(200);
    assert((await page.locator('.shared-row').count()) === 1 && norm(await page.locator('.shared-row').innerText()).includes('Smoke Frost Evoker'), 'stage filter narrows to post-story');
    await page.locator('.home-filters-pop select[aria-label="Filter shared builds by stage"]').selectOption('all');
    await page.locator('.home-filters-btn').click();
    await page.waitForSelector('.home-filters-pop', { state: 'detached' });
    await page.locator('input[aria-label="Search shared builds"]').fill('Smoke Frost');
    await page.waitForTimeout(250);
    assert((await page.locator('.shared-row').count()) === 1 && norm(await page.locator('.shared-row').innerText()).includes('Smoke Frost Evoker'), 'search narrows shared builds');
    await page.locator('input[aria-label="Search shared builds"]').fill('no such shared build');
    await page.waitForTimeout(250);
    assert((await page.locator('.shared-row').count()) === 0 && (await page.locator('.empty-state .empty-title').innerText()) === 'No shared builds match those filters', 'empty filtered shared state');
    await page.getByRole('button', { name: 'Clear filters' }).click();
    await page.waitForTimeout(200);
    assert((await page.locator('.shared-row').count()) === 4, 'Clear filters restores shared builds');

    // Detail modal: votes (snapshot, no Refresh offline), 8 reactions, evidence block, revisions.
    await page.locator('.shared-row', { hasText: 'Smoke Blaze Evoker' }).locator('.lib-row-name').click();
    await page.waitForSelector('.modal-card .shared-detail');
    await page.waitForTimeout(250);
    const detailText = norm(await page.locator('.modal-card .shared-detail').innerText());
    const detailLower = detailText.toLowerCase();
    assert(detailText.includes('Approved build') && detailText.includes('Submitted by Smoke Author') && detailText.includes('Reviewed & approved by IrulanSB'), 'detail shows approval + submitter + reviewer');
    assert(detailText.includes('Endgame') && detailText.includes('Boss killer') && detailText.includes('Combo') && detailText.includes('Speed farm'), 'detail shows all tags');
    assert(detailLower.includes('reviewer note') && detailLower.includes('legality, clarity and credit checked'), 'detail shows reviewer note');
    assert(detailLower.includes('party') && detailLower.includes('team setup') && detailLower.includes('provenance'), 'detail shows party/team/provenance');
    assert(detailLower.includes('published revision 2'), 'detail shows published revision 2');
    assert((await page.locator('.preset-origin-links a[href="https://example.com/smoke-blaze"]').count()) === 1 && (await page.locator('.preset-origin-links a[href*="berated-bert.github.io/siralim-planner"]').count()) === 1, 'detail source + planner links');
    const voteSection = page.locator('.modal-card .vote-section');
    assert((await voteSection.count()) === 1 && /community votes/i.test(norm(await voteSection.innerText())), 'detail has Community votes section');
    const voteText = norm(await voteSection.innerText());
    assert(/Net \+3/i.test(voteText) && /snapshot/i.test(voteText), `offline detail shows snapshot vote net +3: ${voteText.slice(0, 220)}`);
    assert((await voteSection.locator('.vote-react').count()) === 8, 'Community votes shows 8-reaction breakdown');
    const reactionLabels = (await voteSection.locator('.vote-react .vote-react-label').allInnerTexts()).map(norm);
    assert(reactionLabels.join('|') === 'Up|Down|Heart|Laugh|Hooray|Confused|Rocket|Eyes', `reaction labels: ${reactionLabels.join('|')}`);
    assert((await voteSection.locator('.vote-github-link').getAttribute('href')) === 'https://github.com/IrulanSB/siralim-atlas/issues/4101', 'Vote on GitHub links to issue 4101');
    assert(/Captured Dec 20, 2026/i.test(voteText), `capturedAt label shown: ${voteText.slice(0, 260)}`);
    assert((await voteSection.locator('.vote-refresh-btn').count()) === 0, 'offline/static mode hides Refresh votes');
    assert((await page.locator('.modal-card .evidence-section').count()) === 1, 'Simulated summary block present');
    const evText = norm(await page.locator('.modal-card .evidence-section').innerText());
    assert(/simulated summary/i.test(evText) && /deterministic engine/i.test(evText) && /not an official or verified in-game measurement/i.test(evText), 'evidence disclaimer wording');
    assert(evText.includes('64.3%') && evText.includes('9 mechanics') && evText.includes('21.4%') && evText.includes('14.3%'), 'evidence coverage tiers');
    assert(evText.includes('123,456') && evText.includes('4.3 turns') && evText.includes('91.5%'), 'evidence dummy metrics');
    assert(evText.includes('77.8%') && evText.includes('84%') && evText.includes('5.5 turns') && evText.includes('12.4%'), 'evidence enemy metrics');
    assert(evText.includes('0.87') && evText.includes('14'), 'evidence score/assumptions');
    const revDetails = page.locator('.modal-card .shared-rev-details');
    assert((await revDetails.count()) === 1 && /Revision 2/i.test(norm(await revDetails.innerText())) && /2 recorded/i.test(norm(await revDetails.innerText())), 'revision badge/history details present');
    await revDetails.locator('summary').click();
    await page.waitForTimeout(150);
    assert(/Smoke Blaze revised/i.test(norm(await revDetails.innerText())) && /supersedes smoke-evoker-ember/i.test(norm(await revDetails.innerText())), 'revision history lists entries + supersedes');
    const detailActions = (await page.locator('.shared-actions button').allInnerTexts()).map(norm);
    assert(detailActions.some((t) => t === 'Save a copy') && detailActions.some((t) => t.includes('Save & open Edit')) && detailActions.some((t) => t.includes('Save & open Numbers')) && detailActions.some((t) => t.includes('Save & open Playbook')), `detail actions: ${detailActions.join(' | ')}`);
    assertNoBannedVisible(detailText, 'Shared detail modal');
    await shot(page, '01d-shared-detail', false);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
    assert((await page.locator('.modal-card').count()) === 0, 'shared detail closes on Escape');
    await context.close();
    ok('Shared offline: Shared tab always visible, dense rows with Votes badge/tooltip + Revision badge, Curated/Most upvoted sort, search/popover filters, detail modal snapshot Community votes (8 reactions, captured, Vote on GitHub, no Refresh), Simulated summary coverage/dummy/enemy/not-official disclaimer, revision history, no API calls');
  }

  // ---------------------------------------------------------------- Shared builds live mocked API + in-review queue
  if (want('shared-api')) {
    const apiMock = {
      votes: MOCK_VOTES,
      refreshVotes: { 4101: MOCK_REFRESH_VOTE_4101 },
      pending: MOCK_PENDING,
      refreshPending: [MOCK_PENDING[0]],
      calls: [],
    };
    const { context, page } = await newPage({ width: 1440, height: 1000 }, { sharedShard: SHARED_SHARD, apiMock });
    await gotoHome(page);
    await page.locator('.home-tab', { hasText: 'Shared' }).click();
    await page.waitForSelector('.shared-row');
    await page.waitForSelector('.shared-inreview');
    await page.waitForFunction(() => {
      const row = Array.from(document.querySelectorAll('.shared-row')).find((el) => el.textContent?.includes('Smoke Blaze Evoker'));
      return !!row && /12/.test(row.querySelector('.vote-badge')?.textContent || '');
    }, null, { timeout: 6000 });
    await page.waitForTimeout(250);
    assert(apiMock.calls.some((c) => c.startsWith('/v1/atlas/votes?issues=')), `fetches batch votes when API enabled: ${apiMock.calls.join(' | ')}`);
    assert(apiMock.calls.some((c) => c === '/v1/atlas/pending'), 'fetches pending list when API enabled');
    assert((await page.locator('.shared-inreview').count()) === 1, 'In review section shown when API enabled');

    // Live votes override snapshots and update badge tooltip.
    const blazeRow = page.locator('.shared-row', { hasText: 'Smoke Blaze Evoker' }).first();
    assert(/12/.test(norm(await blazeRow.locator('.vote-badge').innerText())), 'Blaze row shows live net +12');
    assert(/Net \+12/.test(await blazeRow.locator('.vote-badge').getAttribute('title') || ''), 'live tooltip net +12');
    const frostRow = page.locator('.shared-row', { hasText: 'Smoke Frost Evoker' }).first();
    assert(await frostRow.locator('.vote-badge').evaluate((el) => el.classList.contains('is-stale')), 'stale live vote badge marked stale');
    await page.locator('.home-shared-sort').selectOption('most-upvoted');
    await page.waitForTimeout(250);
    const liveOrder = (await page.locator('.shared-row .hl-name-link').allInnerTexts()).map(norm);
    assert(liveOrder.join('|') === 'Smoke Blaze Evoker|Smoke Ember Evoker|Smoke Cleric Clean|Smoke Frost Evoker', `Most upvoted uses live votes: ${liveOrder.join(' | ')}`);
    await page.locator('.home-shared-sort').selectOption('default');

    // Detail modal live votes + Refresh votes endpoint.
    await blazeRow.locator('.lib-row-name').click();
    await page.waitForSelector('.modal-card .shared-detail');
    await page.waitForTimeout(250);
    const voteSection = page.locator('.modal-card .vote-section');
    assert(/Net \+12/i.test(norm(await voteSection.innerText())) && /live . GitHub reactions/i.test(norm(await voteSection.innerText())), 'live detail votes show Net +12 live');
    assert((await voteSection.locator('.vote-refresh-btn').count()) === 1, 'Refresh votes visible with API enabled');
    await voteSection.locator('.vote-refresh-btn').click();
    await page.waitForFunction(() => /Net \+19/i.test(document.querySelector('.modal-card .vote-section')?.textContent || ''), null, { timeout: 5000 });
    assert(apiMock.calls.includes('/v1/atlas/votes/4101?refresh=1'), `Refresh votes calls refresh endpoint: ${apiMock.calls.join(' | ')}`);
    assert(/Net \+19/i.test(norm(await voteSection.innerText())) && /20/.test(norm(await voteSection.innerText())), 'refreshed detail votes show Net +19/up 20');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);

    // In review pending rows + detail + refresh pending list.
    const pendingRows = page.locator('.hl-pending-row');
    assert((await pendingRows.count()) === 2, 'two in-review pending rows render');
    const pendingOne = page.locator('.hl-pending-row[data-issue-number="4201"]');
    const pText = norm(await pendingOne.innerText());
    assert(pText.includes('Pending Evoker Build') && pText.includes('In review') && pText.includes('Animator') && pText.includes('Pending Author'), `pending row meta: ${pText.slice(0, 220)}`);
    assert(pText.includes('2/6') && /RD 55/.test(pText) && pText.includes('Beginner-friendly') && pText.includes('Budget') && pText.includes('+1'), 'pending row party count/stage/RD/tags');
    assert((await pendingOne.locator('.hl-party .hl-mini:not(.is-empty)').count()) === 2, 'pending row shows party sprites/fusions');
    assert((await pendingOne.locator('.gi-img').count()) >= 1, 'pending row shows spec game icon');
    assert(/12/.test(norm(await pendingOne.locator('.vote-badge').innerText())), 'pending row vote badge shows net +12');
    await pendingOne.locator('.vote-badge').click();
    await page.waitForSelector('.modal-card .pending-detail');
    await page.waitForTimeout(250);
    const pendingDetail = norm(await page.locator('.modal-card .pending-detail').innerText());
    const pendingModalText = norm(await page.locator('.modal-card').innerText());
    assert(/Pending Evoker Build/i.test(pendingModalText), `pending detail modal opens with title: ${pendingModalText.slice(0, 120)}`);
    assert(/A short pending summary/.test(pendingDetail) && /Shield up, then burn/.test(pendingDetail) && /Shield first/.test(pendingDetail) && /Flashing effects/.test(pendingDetail), 'pending detail shows summary/strategy/commentary');
    assert(/Party preview/i.test(pendingDetail) && /Aegis Angel/.test(pendingDetail) && /Diamond Paragon/.test(pendingDetail), 'pending detail shows party preview');
    assert(/Community votes/i.test(pendingDetail) && /Votes are GitHub reactions/i.test(pendingDetail), 'pending detail shows votes section + carry-over note');
    assert((await page.locator('.modal-card .vote-refresh-btn').count()) === 1, 'pending detail exposes Refresh votes');
    assert((await page.locator('.modal-card .vote-open-issue-link').count()) === 1, 'pending detail has Open issue link');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
    const parseRow = page.locator('.hl-pending-row[data-issue-number="4202"]');
    assert(/Unreadable packet/.test(norm(await parseRow.innerText())) && (await parseRow.locator('.hl-party .hl-mini').count()) === 0, 'parse-error pending row marks unreadable packet');
    assert((await page.locator('.pending-refresh-btn').count()) === 1, 'pending list Refresh button present');
    const callsBeforeRefresh = apiMock.calls.length;
    await page.locator('.pending-refresh-btn').click();
    await page.waitForFunction(() => document.querySelectorAll('.hl-pending-row').length === 1, null, { timeout: 5000 });
    assert(apiMock.calls.slice(callsBeforeRefresh).some((c) => c === '/v1/atlas/pending?refresh=1'), 'Refresh pending calls refresh endpoint');
    assert((await page.locator('.hl-pending-row').count()) === 1, 'refresh pending updates section list');
    await shot(page, '01e-shared-live-api', false);
    await context.close();
    ok('Shared mocked API: config enables batch live votes + pending queue, badge/tooltip and Most upvoted use live votes + stale marker, detail Refresh votes updates net, In review rows (sprites/spec/author/votes/tags/parse error) + pending detail modal + Refresh pending list');
  }

  // ---------------------------------------------------------------- Save a copy from Shared + Playbook origin/edit
  if (want('shared-copy')) {
    const { context, page } = await newPage({ width: 1440, height: 1000 }, { sharedShard: SHARED_SHARD });
    await gotoHome(page);
    await page.locator('.home-tab', { hasText: 'Shared' }).click();
    await page.waitForSelector('.shared-row');
    await page.locator('.shared-row', { hasText: 'Smoke Blaze Evoker' }).locator('.lib-row-actions button', { hasText: 'Save a copy' }).click();
    await page.waitForSelector('.toast');
    await page.waitForTimeout(350);
    assert(/Saved .*Smoke Blaze.* to Builds/i.test(norm(await page.locator('.toast').innerText())), 'save copy toast');
    assert(/Builds 1/.test(norm(await page.locator('.home-tab.is-active').innerText())), 'Home switches to Builds with 1 copy');
    const copiedRow = page.locator('.hl-saved-row', { hasText: 'Evoker - Smoke Blaze' }).first();
    await copiedRow.waitFor();
    await page.waitForFunction((key) => {
      try {
        const list = JSON.parse(localStorage.getItem(key) || '[]');
        return Array.isArray(list) && list.length === 1 && list[0].originSharedId === 'shared:smoke-evoker-blaze';
      } catch { return false; }
    }, STORE_KEY, { timeout: 5000 });
    assert(/Shared . Smoke Author/.test(norm(await copiedRow.innerText())), `saved copy shows shared origin chip: ${norm(await copiedRow.innerText()).slice(0, 200)}`);
    const savedAfterCopy = await readStorageJson(page, STORE_KEY);
    assert(Array.isArray(savedAfterCopy) && savedAfterCopy.length === 1 && savedAfterCopy[0].originSharedId === 'shared:smoke-evoker-blaze', 'saved copy persists originSharedId');
    assert(!('originCommunityId' in savedAfterCopy[0]), 'no legacy origin field');
    sharedCopyId = savedAfterCopy[0].id;
    const copyName = savedAfterCopy[0].name;

    await gotoRoute(page, `/build/${sharedCopyId}/playbook`);
    await page.waitForSelector('.playbook-page .plan-page-sheet');
    await page.waitForTimeout(450);
    const sharedPbText = norm((await page.locator('.plan-sheet-summary').allInnerTexts()).join(' '));
    assert(sharedPbText.includes('Shared build') && sharedPbText.includes('Approved build'), 'shared-origin Playbook shows Shared/Approved badges');
    assert(new RegExp(`Where this build comes from:\\s*Shared build "Smoke Blaze Evoker" by Smoke Author`).test(sharedPbText), `shared attribution: ${sharedPbText.slice(0, 320)}`);
    assert(sharedPbText.includes('Reviewed & approved by IrulanSB') && !/license/i.test(sharedPbText), 'shared origin shows reviewer, no license');
    assert((await page.locator('.plan-sheet-summary .plan-origin-links a, .plan-sheet-summary .pb-cover-seal').count()) >= 1, 'shared-origin Playbook shows provenance/seal');
    await selectPlaybookSection(page, 'Author commentary');
    assert((await page.locator('.plan-page-sheet.plan-sheet-commentary').count()) === 1, 'pager navigates to commentary sheet');
    const commentaryText = norm(await page.locator('.plan-sheet-commentary').innerText());
    assert(/Author commentary & macros/i.test(commentaryText) && /Reviewer note/i.test(commentaryText) && commentaryText.includes('Legality, clarity and credit checked'), 'shared Playbook commentary shows reviewer note');
    assert(/Strategy & game plan/i.test(commentaryText) && commentaryText.includes('Setup note: fixture only'), 'commentary sheet includes shared author commentary');

    // Compare saved copy anchor: origin shared excluded; duplicate-origin disabled.
    await gotoRoute(page, '/compare');
    await page.waitForSelector('.compare-page');
    await page.waitForFunction(() => document.querySelectorAll('.compare-chip').length === 3 && document.querySelectorAll('.compare-arena-col').length >= 2, null, { timeout: 25000 });
    await page.waitForTimeout(900);
    const mixedTitles = (await page.locator('.compare-chip .compare-chip-title').allInnerTexts()).map(norm);
    assert(mixedTitles[0] === copyName, `saved copy is Compare anchor (${mixedTitles.join(' | ')})`);
    assert(!mixedTitles.includes('Smoke Blaze Evoker'), 'shared origin not suggested alongside saved copy');
    assert((await page.locator('.compare-chip.is-anchor .compare-badge.is-mine').innerText()) === 'Saved build', 'anchor chip marked Saved build');
    assert((await page.locator('.compare-chip.is-anchor .compare-badge.is-approved').count()) === 0, 'saved copy anchor not marked Approved');
    assert(/Based on a shared build/.test(norm(await page.locator('.compare-chip.is-anchor .compare-chip-meta').innerText())), 'saved copy chip notes shared origin');
    await page.locator('.compare-chip').nth(1).locator('.compare-swap-btn').click();
    await page.waitForSelector('.compare-picker-modal');
    await page.locator('.compare-picker-tab', { hasText: 'Shared builds' }).click();
    await page.waitForSelector('.compare-lib-row');
    const originRow = page.locator('.compare-lib-row', { hasText: 'Smoke Blaze Evoker' }).first();
    assert(await originRow.evaluate((el) => el.classList.contains('is-disabled')), 'shared origin row disabled in picker');
    assert(/Already included via saved build/i.test(norm(await originRow.innerText())), 'duplicate-origin reason shown');
    await page.locator('.compare-picker-modal .modal-foot button', { hasText: 'Close' }).click();
    await page.waitForSelector('.compare-picker-modal', { state: 'detached' });

    // Editing saved copy switches Playbook to locally-edited label.
    await gotoRoute(page, `/build/${sharedCopyId}`);
    await page.waitForSelector('.wb-head');
    await waitSaved(page);
    await page.locator('.wb-name-input').fill('Evoker - Smoke Blaze Edited');
    await waitSaved(page);
    await gotoRoute(page, `/build/${sharedCopyId}/playbook`);
    await page.waitForSelector('.playbook-page .plan-page-sheet');
    await page.waitForTimeout(450);
    const editedBadge = page.locator('.pb-edited-badge');
    assert((await editedBadge.count()) === 1 && /^Based on approved shared build . locally edited$/.test(norm(await editedBadge.innerText())), `edited shared copy badge: ${await editedBadge.innerText().catch(() => 'missing')}`);
    const editedPbText = norm((await page.locator('.plan-sheet-summary').allInnerTexts()).join(' '));
    assert(/locally edited copy/i.test(editedPbText) && !/Approved build/.test(editedPbText), 'edited copy attribution notes local edit');
    assert(/Shared build "Smoke Blaze Evoker" by Smoke Author/.test(editedPbText), 'edited copy still credits shared author');
    ok('Shared copy: Save a copy origin/chip, Playbook attribution/reviewer/commentary, Compare anchor dedupe/disabled origin, locally-edited Playbook label');
    await context.close();
  }

  // ---------------------------------------------------------------- legacy saved-build migration
  if (want('legacy')) {
    const legacyRaw = makeBuild({
      id: 'build_smoke_legacy', name: 'Legacy Migrated Build', gear: 'light',
      updatedAt: '2026-05-01T12:00:00.000Z',
      notes: `${LEGACY_NOTE}\n\nKeep this user note.\n\nAlso this line.`,
      originCommunityId: 'community:old-community-id', originPresetId: 'preset:old-preset',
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
      } catch { return false; }
    }, STORE_KEY, { timeout: 5000 });
    const stored = await readStorageJson(page, STORE_KEY);
    assert(Array.isArray(stored) && stored.length === 1, 'legacy build kept in storage');
    assert(!('originCommunityId' in stored[0]) && !('originPresetId' in stored[0]) && !('originSharedId' in stored[0]), 'legacy origins stripped');
    assert(stored[0].notes === 'Keep this user note.\n\nAlso this line.', `generated community note stripped, user notes kept: ${JSON.stringify(stored[0].notes)}`);
    assert(!/Community build by|originCommunityId/i.test(norm(await page.locator('body').innerText())), 'legacy generated copy absent from Home');
    const row = page.locator('.hl-saved-row', { hasText: 'Legacy Migrated Build' }).first();
    await row.waitFor();
    await row.locator('.home-open-link').click();
    await page.waitForSelector('.wb-head');
    await waitSaved(page);
    const checks = norm(await page.locator('.wb-legal-pill').innerText());
    assert(checks.includes('Legal'), `migrated build remains legal: ${checks}`);
    ok('legacy migration: dead community origin dropped, generated note stripped, user notes kept, legal in workbench');
    await context.close();
  }

  // ---------------------------------------------------------------- import share code / ?import=1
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
    await gotoRoute(page, '/?import=1');
    await page.waitForSelector('.home');
    await page.waitForSelector('.modal-card');
    await page.waitForTimeout(250);
    assert(norm(await page.locator('.modal-card .modal-title').innerText()) === 'Import build', '?import=1 opens Import build modal');
    assert(!/import=1/.test(page.url()), 'import query cleared after opening');
    assert((await page.locator('.import-drop').count()) === 1 && (await page.locator('#build-file[type=file]').count()) === 1, 'import modal has drop zone + file input');
    await page.locator('.import-textarea').fill(sharedCode);
    await page.locator('.modal-card').getByRole('button', { name: /Import build/i }).click();
    await page.waitForSelector('.wb-head', { timeout: 10000 });
    await waitSaved(page);
    assert((await page.locator('.wb-name-input').inputValue()).includes(MAIN_BUILD.name), 'imported build name');
    assert((await page.locator('.wb-legal-pill').innerText()).includes('Legal'), 'imported build legal');
    await gotoHome(page);
    await page.locator('.home-head-actions .home-import-btn').click();
    await page.waitForSelector('.modal-card');
    assert((await page.locator('.import-drop').count()) === 1, 'toolbar Import button opens modal');
    await page.locator('.import-textarea').fill('not a build code');
    await page.locator('.modal-card').getByRole('button', { name: /Import build/i }).click();
    await page.waitForTimeout(250);
    assert((await page.locator('.modal-card .form-error, .modal-card .import-error').count()) >= 1, 'invalid import shows error');
    ok('import: ?import=1 and toolbar Import modal with drop zone, share code imports into workbench, invalid input shows error');
    await context.close();
  }

  // ---------------------------------------------------------------- unified Workbench sheet (picker/inspector/More/team/shortcuts)
  if (want('workbench-main')) {
    const { context, page } = await newPage({ width: 1440, height: 1000 }, { seedBuilds: [MAIN_BUILD] });
    await openSavedBuildFromHome(page, MAIN_BUILD.name);
    const buildId = page.url().split('/build/')[1].split('/')[0];
    assert(buildId === MAIN_BUILD.id, 'opened main saved build');

    // Workspace header: 34px bar, six tabs, actions, saved status.
    assert((await page.locator('.build-nav .wb-head').count()) === 1, 'workbench header merges into single sticky workspace bar');
    const wbHeadHeight = Math.round((await page.locator('.build-nav').boundingBox()).height);
    assert(wbHeadHeight === 34, `workspace bar is 34px tall (${wbHeadHeight}px)`);
    const navTabs = (await page.locator('.build-nav-tab').allInnerTexts()).map((t) => norm(t).toUpperCase());
    assert(navTabs.join('|') === 'EDIT|NUMBERS|OPTIMIZE|UPGRADE|PLAYBOOK|COMPARE', `six workspace tabs, no Fusion tab: ${navTabs.join(', ')}`);
    assert((await page.locator('.wb-back').getAttribute('href')) === '#/', 'back icon links to Builds');
    assert((await page.locator('.wb-name-input').inputValue()) === MAIN_BUILD.name, 'saved build name loaded');
    assert((await page.locator('.wb-spec-chip-label').innerText()) === 'Evoker', 'header spec chip shows Evoker');
    const legalPill = norm(await page.locator('.wb-legal-pill').innerText());
    assert(legalPill === 'Legal', `legality pill shows Legal: ${legalPill}`);
    assert(await page.locator('.wb-head-undo button[aria-label="Undo last change"]').isDisabled(), 'Undo starts disabled');
    assert(await page.locator('.wb-head-undo button[aria-label="Redo last undone change"]').isDisabled(), 'Redo starts disabled');
    const savedText = norm(await page.locator('.wb-saved').innerText());
    assert(/^Saved/.test(savedText) && (await page.locator('.wb-saved').getAttribute('title') || '').includes('Changes save automatically'), 'saved ink status explains autosave');
    assert((await page.locator('.wb-head-share').getAttribute('aria-label')) === 'Share build', 'header Share button present');
    assert((await page.locator('.wb-head-maximize').count()) === 1, 'header Maximize menu present');
    assertNoBannedVisible(await page.locator('body').innerText(), 'Workbench');

    const moreTrigger = page.locator('.wb-head-more-btn');
    await moreTrigger.click();
    await page.waitForSelector('.wb-head-more-pop');
    const moreItems = (await page.locator('.wb-head-more-pop .wb-head-more-item').allInnerTexts()).map(norm);
    for (const label of ['Change specialization', 'Keyboard shortcuts', 'Export JSON', 'Duplicate build', 'Submit for review']) {
      assert(moreItems.some((t) => t.startsWith(label)), `More menu has ${label}: ${moreItems.join(' | ')}`);
    }
    for (const label of ['Share', 'Maximize', 'Undo', 'Redo']) {
      assert(!moreItems.some((t) => new RegExp(`^${label}\\b`).test(t)), `More menu has no duplicate ${label}`);
    }
    assert((await page.locator('.wb-head-more-pop a', { hasText: 'Submit for review' }).getAttribute('href')) === `#/build/${buildId}/submit`, 'More menu Submit targets build-context route');
    await moreTrigger.click();
    await page.waitForSelector('.wb-head-more-pop', { state: 'detached' });

    // Sheet default: six roster rows with three trait slots each + docked inspector.
    assert((await page.locator('.wb-mode-btn.is-active').innerText()).trim() === 'Sheet', 'Sheet mode active by default');
    assert((await page.locator('.wb-row').count()) === 6, 'roster renders six slot rows');
    const row0 = page.locator('.wb-row').first();
    assert((await row0.getAttribute('data-slot-index')) === '0' && (await row0.evaluate((el) => el.classList.contains('is-selected'))), 'Slot 01 selected by default');
    const row0Text = norm(await row0.innerText());
    assert(row0Text.includes('01') && row0Text.includes('Aegis Angel') && row0Text.includes('Life') && row0Text.includes('Angel'), `row 01 shows index/sprite/name/meta: ${row0Text.slice(0, 180)}`);
    assert((await row0.locator('.sprite').count()) >= 1, 'row shows creature sprite');
    assert((await row0.locator('.wb-tslot').count()) === 3, 'row has three trait slots');
    const kinds = await row0.locator('.wb-tslot').evaluateAll((els) => els.map((e) => e.getAttribute('data-trait-slot')));
    assert(kinds.join('|') === 'innate|fused|artifact', `trait slot kinds: ${kinds.join('|')}`);
    const slotTexts = (await row0.locator('.wb-tslot').allInnerTexts()).map((t) => norm(t).toUpperCase());
    assert(slotTexts[0].includes('INNATE') && slotTexts[1].includes('FUSED') && slotTexts[2].includes('ARTIFACT'), 'trait slot kickers Innate/Fused/Artifact');
    assert((await page.locator('.wb-tslot.is-cue').count()) === 1, 'one next-step cue shown on roster');
    assert((await row0.locator('.wb-row-markers .wb-legaldot').count()) === 1, 'row shows state marker');

    const dock = page.locator('.wb-dock');
    assert((await dock.getAttribute('aria-label')) === 'Inspector', 'docked side panel defaults to Inspector');
    const dockTabs = (await page.locator('.wb-dock-tab').allInnerTexts()).map((t) => norm(t).toUpperCase());
    assert(dockTabs.some((t) => t.startsWith('INSPECTOR')) && dockTabs.some((t) => t.startsWith('ADVISOR')) && dockTabs.some((t) => t.startsWith('CHECKS')) && dockTabs.some((t) => t.startsWith('SOURCES')), `dock tabs: ${dockTabs.join(' | ')}`);
    const inspText = norm(await page.locator('.wb-dock-body').innerText());
    assert(/Aegis Angel/i.test(inspText) && /Hand of Light/i.test(inspText) && /Health/i.test(inspText) && /Fusion pair/i.test(inspText) && /Warnings & legality/i.test(inspText), `Inspector shows stats, trait, fusion pair and warnings: ${inspText.slice(0, 260)}`);
    const traitBody = page.locator('.wb-insp-trait .obs-trait-text, .wb-insp-trait .wb-insp-trait-text, .wb-insp-trait').first();
    const traitClamp = await traitBody.evaluate((el) => {
      const target = el.querySelector('.obs-trait-text') || el;
      return { text: target.textContent || '', clamp: getComputedStyle(target).webkitLineClamp || 'none' };
    });
    assert(traitClamp.text.length > 60 && traitClamp.clamp === 'none', `Inspector trait text full/unclamped: ${JSON.stringify(traitClamp).slice(0, 120)}`);
    await shot(page, '10-workbench-desktop', false);

    // Help popover + slot keyboard shortcuts.
    await page.keyboard.press('?');
    await page.waitForSelector('.wb-help-pop');
    const helpText = norm(await page.locator('.wb-help-pop').innerText());
    assert(/Keyboard shortcuts/i.test(helpText) && /Previous slot/.test(helpText) && /Next slot/.test(helpText) && /Copy gear/.test(helpText) && /Paste gear/.test(helpText) && /Undo/.test(helpText) && /Ctrl\/.*Z/.test(helpText), `shortcuts popover lists keys: ${helpText.slice(0, 240)}`);
    await page.keyboard.press('Escape');
    await page.waitForSelector('.wb-help-pop', { state: 'detached' });
    await page.keyboard.press(']');
    await page.waitForTimeout(200);
    assert((await page.locator('.wb-row.is-selected').getAttribute('data-slot-index')) === '1', '] selects next slot');
    await page.keyboard.press('[');
    await page.waitForTimeout(200);
    assert((await page.locator('.wb-row.is-selected').getAttribute('data-slot-index')) === '0', '[ selects previous slot');

    // Fusion partner picker docked inside panel (not modal), live preview, apply + undo.
    await row0.locator('.wb-tslot[data-trait-slot="fused"]').click();
    await page.waitForSelector('.dp.wb-dock-picker');
    await page.waitForTimeout(350);
    assert((await page.locator('.picker-modal').count()) === 0 && (await page.locator('.wb-dock.is-picking').count()) === 1, 'fusion picker opens inside docked panel, not a modal');
    assert((await page.locator('.dp-title').innerText()) === 'Fusion partner for Aegis Angel', 'fusion picker header names slot creature');
    const pickerControls = norm(await page.locator('.dp-controls').innerText());
    for (const label of ['Class', 'Family', 'Race', 'Theme', 'Source']) {
      assert(await page.locator('.dp-filters select').evaluateAll((els, l) => els.some((e) => (e.options[e.selectedIndex]?.textContent || '').startsWith(`${l}: Any`)), label), `picker filter ${label} present`);
    }
    assert((await page.locator('.dp-filters select[aria-label="Filter by party usage"]').count()) === 1, 'picker usage filter present');
    assert((await page.locator('.dp-filters select').count()) >= 6, 'picker exposes full filter bar (Class/Family/Race/Theme/Source/Usage)');
    for (const minLabel of ['Minimum total stats', 'Minimum HP', 'Minimum attack', 'Minimum speed']) {
      assert((await page.locator(`.dp-mins input[aria-label="${minLabel}"]`).count()) === 1, `min stat filter ${minLabel}`);
    }
    const pickerSortOpts = (await page.locator('.dp-sort select option').allInnerTexts()).map(norm);
    assert(pickerSortOpts.includes('Relevance (auto)') && pickerSortOpts.includes('Name A–Z') && pickerSortOpts.some((t) => /Total stats/.test(t)), `picker sort options: ${pickerSortOpts.join(' | ')}`);
    assert((await page.locator('.dp-chip-row').count()) === 1 && (await page.locator('.dp-count').count()) === 1, 'quick chips + match count present');
    const firstCandText = norm(await page.locator('.dp-list .dp-row').first().innerText());
    assert((await page.locator('.dp-list .dp-row .dp-row-desc').count()) >= 1, 'candidate rows show innate trait text');
    const candDesc = page.locator('.dp-list .dp-row .dp-row-desc').first();
    const candClamp = await candDesc.evaluate((el) => getComputedStyle(el).webkitLineClamp || 'none');
    assert(candClamp === 'none' && norm(await candDesc.innerText()).length > 30, `candidate trait text full/unclamped: ${candClamp}`);
    assert((await page.locator('.dp-preview.is-fusion').count()) === 1, 'live fusion preview block rendered');
    const preview0 = norm(await page.locator('.dp-preview').innerText());
    assert(/Live fusion preview/i.test(preview0) && /Fused trait/i.test(preview0) && /Effective class/i.test(preview0) && /Averaged base stats/i.test(preview0), `fusion preview fields: ${preview0.slice(0, 260)}`);
    assert((await page.locator('.dp-preview-stats .dp-preview-stat').count()) === 6, 'preview shows averaged base stats grid');
    assert((await page.locator('.dp-use-next').count()) === 1, 'Use & next action available for creature pickers');

    const pickerSearch = page.locator('.dp-search input');
    await pickerSearch.fill('Abomination Brute');
    await page.waitForTimeout(400);
    assert((await page.locator('.dp-list .dp-row').count()) === 1, 'search narrows to Abomination Brute');
    const preview1 = norm(await page.locator('.dp-preview').innerText());
    assert(/Fused trait/i.test(preview1) && /Flesh Rot/i.test(preview1) && /After an enemy is afflicted with either Weak or Vulnerable/i.test(preview1), `preview shows full fused trait text: ${preview1.slice(0, 300)}`);
    assert(/Effective class/i.test(preview1) && /Death/i.test(preview1) && /Averaged base stats/i.test(preview1), 'preview derives effective class + averaged stats');
    await page.locator('.dp-list .dp-row').first().click();
    await page.waitForSelector('.dp.wb-dock-picker', { state: 'detached' });
    await waitStored(page, buildId, "b.party[0].fusionId === 'creature:abomination-brute'");
    await page.waitForTimeout(250);
    assert((await page.locator('.wb-dock').getAttribute('aria-label')) === 'Inspector', 'applying closes picker back to Inspector');
    assert(/Flesh Rot/.test(norm(await page.locator('.wb-row').first().innerText())) && /Abomination Brute/.test(norm(await page.locator('.wb-row').first().innerText())), 'row shows fused trait and partner');
    assert(/Death/.test(norm(await page.locator('.wb-insp-meta').innerText())), 'inspector effective class updates to Death');
    await page.locator('.wb-head-undo button[aria-label="Undo last change"]').click();
    await waitStored(page, buildId, 'b.party[0].fusionId === null');
    await page.waitForTimeout(200);

    // Esc closes picker back to inspector.
    await page.locator('.wb-row').first().locator('.wb-tslot[data-trait-slot="fused"]').click();
    await page.waitForSelector('.dp.wb-dock-picker');
    await page.keyboard.press('Escape');
    await page.waitForSelector('.dp.wb-dock-picker', { state: 'detached' });
    assert((await page.locator('.wb-dock').getAttribute('aria-label')) === 'Inspector', 'Escape closes docked picker');

    // Primary creature picker + apply (then undo).
    await page.locator('.wb-row').first().locator('.wb-tslot[data-trait-slot="innate"]').click();
    await page.waitForSelector('.dp.wb-dock-picker');
    await page.waitForTimeout(250);
    assert((await page.locator('.dp-title').innerText()) === 'Slot 01 · Replace Aegis Angel', 'innate click opens primary creature picker for Slot 01');
    await page.locator('.dp-search input').fill('Abomination Brute');
    await page.waitForTimeout(400);
    await page.locator('.dp-list .dp-row').first().click();
    await page.waitForSelector('.dp.wb-dock-picker', { state: 'detached' });
    await waitStored(page, buildId, "b.party[0].creatureId === 'creature:abomination-brute'");
    await page.locator('.wb-head-undo button[aria-label="Undo last change"]').click();
    await waitStored(page, buildId, "b.party[0].creatureId === 'creature:aegis-angel'");
    await page.waitForTimeout(200);

    // Artifact trait picker (locked until tier 15; Classic header context).
    await page.locator('.wb-row').first().locator('.wb-tslot[data-trait-slot="artifact"]').click();
    await page.waitForSelector('.dp.wb-dock-picker');
    await page.waitForTimeout(200);
    assert((await page.locator('.dp-title').innerText()) === 'Slot 01 · Artifact trait', 'artifact slot opens artifact trait picker');
    const artBanner = norm(await page.locator('.dp-banner').innerText());
    assert(/Artifact Trait Slot/i.test(artBanner) && /Locked/i.test(artBanner), `Artifact trait banner explains locked state: ${artBanner.slice(0, 160)}`);
    await page.keyboard.press('Escape');
    await page.waitForSelector('.dp.wb-dock-picker', { state: 'detached' });

    // More expander: Artifact editor, tier presets, artifact trait picker, Gem editor, Notes, slot ops.
    await page.locator('.wb-row').first().locator('.wb-row-more-btn').click();
    await page.waitForSelector('.wb-row-more');
    const more = page.locator('.wb-row').first().locator('.wb-row-more');
    const anchors = await more.locator('[data-wb-anchor]').evaluateAll((els) => els.map((e) => e.getAttribute('data-wb-anchor')));
    for (const a of ['artifact', 'artifactTrait', 'nether', 'gems', 'notes']) assert(anchors.includes(a), `More expander has ${a} anchor: ${anchors.join(', ')}`);
    assert((await more.locator('.wb-type-grid button').count()) === 5, 'Artifact editor offers five artifact types');
    const tierPresets = (await more.locator('.wb-tier-presets .wb-preset-chip').allInnerTexts()).map(norm);
    assert(['T1', 'T5', 'T15', 'T25', 'T50 · Max'].every((t) => tierPresets.includes(t)) && tierPresets.some((t) => /^T50 \+ post-50$/.test(t)), `artifact tier presets: ${tierPresets.join(', ')}`);
    assert((await more.locator('.wb-tier-of').innerText()) === '/ 50', 'artifact max tier 50 shown');
    assert((await more.locator('.wb-artslot').count()) === 8, 'Artifact slots list 8 slot descriptors');
    assert((await more.locator('.wb-gem').count()) === 3, 'Gem editor renders three gems');
    assert((await more.locator('.wb-nether-acc .obs-acc-head').getAttribute('aria-expanded')) === 'false', 'Nether Stone accordion starts collapsed');
    await more.locator('.wb-artslots-acc .obs-acc-head').click().catch(() => {});
    await page.waitForTimeout(250);
    // Ensure Artifact slots accordion open (it may start open).
    if ((await more.locator('.wb-artslots-acc .obs-acc-head').getAttribute('aria-expanded')) === 'false') {
      await more.locator('.wb-artslots-acc .obs-acc-head').click();
      await page.waitForTimeout(200);
    }
    await more.locator('.wb-type-grid button', { hasText: 'Staff' }).click();
    await page.waitForTimeout(200);
    await more.locator('.wb-tier-presets .wb-preset-chip').filter({ hasText: /^T25$/ }).click();
    await page.waitForTimeout(300);
    assert(norm(await more.locator('.wb-tier-big').innerText()) === '25', 'tier preset T25 sets artifact tier 25');
    assert((await more.locator('.wb-cost-breakdown .wb-cost-row.is-total').count()) === 1, 'artifact Brimstone cost breakdown rendered');

    const traitRow = more.locator('.wb-artslot').filter({ has: page.locator('.wb-artslot-label', { hasText: /^Trait Slot$/ }) });
    assert((await traitRow.count()) === 1, 'Trait Slot row exists');
    await traitRow.locator('button', { hasText: /Choose|Change/ }).click();
    await page.waitForSelector('.dp.wb-dock-picker');
    await page.waitForTimeout(250);
    assert((await page.locator('.dp-title').innerText()) === 'Slot 01 · Artifact trait', 'Trait Slot picker opens');
    assert(/Unlocked/i.test(norm(await page.locator('.dp-banner').innerText())), 'Artifact Trait picker context shows unlocked at tier 25');
    await page.locator('.dp-search input').fill('Flesh Rot');
    await page.waitForTimeout(350);
    await page.locator('.dp-list .dp-row').first().click();
    await page.waitForSelector('.dp.wb-dock-picker', { state: 'detached' });
    await waitStored(page, buildId, "b.party[0].artifact.typeId === 'staff' && b.party[0].artifact.tier === 25 && b.party[0].artifactTraitId === 'trait:flesh-rot'");
    await page.waitForTimeout(250);
    assert(/Flesh Rot/.test(norm(await traitRow.innerText())), 'Artifact Trait row shows selected trait');

    // Gem spell picker (docked, pinned recommended + sort + rows with why; applies).
    const gem1 = more.locator('.wb-gem').first();
    const openGemBtn = (await gem1.locator('.wb-pickbtn').count()) > 0
      ? gem1.locator('.wb-pickbtn').first()
      : gem1.locator('.wb-spellbox-actions button', { hasText: 'Change' }).first();
    await openGemBtn.click();
    await page.waitForSelector('.dp.wb-dock-picker');
    await page.waitForTimeout(350);
    assert((await page.locator('.dp-title').innerText()) === 'Slot 01 · Gem 1 spell', 'Gem 1 spell picker opens');
    const gemQuick = (await page.locator('.dp-chip-row .chip').allInnerTexts()).map(norm);
    assert(gemQuick.some((t) => /^All 747$/.test(t)) && gemQuick.some((t) => /^Recommended/.test(t)) && gemQuick.some((t) => /^Matching class/.test(t)) && gemQuick.some((t) => /^Damage/.test(t)), `gem picker quick chips: ${gemQuick.join(' | ')}`);
    assert((await page.locator('.dp-pinned').count()) === 1 && /pinned/i.test(norm(await page.locator('.dp-pinned').innerText())), 'gem picker pins recommended spells');
    assert((await page.locator('.dp-row-why').count()) >= 1, 'gem picker rows explain why recommended');
    const gemSort = page.locator('.dp-sort select');
    const gemSortOptions = (await gemSort.locator('option').allInnerTexts()).map(norm);
    assert(gemSortOptions.includes('Recommended') && gemSortOptions.includes('Default (A–Z)') && gemSortOptions.some((t) => /^Charges \(high/.test(t)), `gem picker sort options: ${gemSortOptions.join(' | ')}`);
    await page.locator('.dp-search input').fill('Fireball');
    await page.waitForTimeout(350);
    await page.locator('.dp-list .dp-row').first().click();
    await page.waitForSelector('.dp.wb-dock-picker', { state: 'detached' });
    await waitStored(page, buildId, "b.party[0].gems[0].spellId != null");
    await page.waitForTimeout(250);
    const gemSpellId = (await readStoredBuild(page, buildId)).party[0].gems[0].spellId;
    assert(!!gemSpellId, 'gem spell applied to storage');

    // Class mismatch warning in legal pill + Checks dock tab.
    const afterChecks = norm(await page.locator('.wb-legal-pill').innerText());
    assert(afterChecks.includes('Legal') && /1 warning/i.test(afterChecks), `off-class gem warning expected: ${afterChecks}`);
    await page.locator('.wb-dock-tab', { hasText: 'Checks' }).click();
    await page.waitForTimeout(250);
    const checksBody = norm(await page.locator('.wb-dock-body').innerText());
    assert(/Fireball/i.test(checksBody) && /Aegis Angel|Life|class/i.test(checksBody), `Checks names gem class warning: ${checksBody.slice(0, 260)}`);
    await page.locator('.wb-dock-tab', { hasText: 'Inspector' }).click();
    await page.waitForTimeout(150);

    // Gem tier presets + Properties accordion + property picker.
    const gemTierPresets = (await gem1.locator('.wb-gemtier-presets button').allInnerTexts()).map(norm);
    assert(['T1', 'T5', 'T10', 'T15'].every((t) => gemTierPresets.includes(t)), `gem tier presets: ${gemTierPresets.join(', ')}`);
    await gem1.locator('.wb-gemtier-presets button').filter({ hasText: /^T5$/ }).click();
    await page.waitForTimeout(250);
    assert(/1 of 3 property slots open/.test(norm(await gem1.locator('.wb-gemtier-status').innerText())), 'Gem T5 opens 1 property slot');
    const propsAcc = gem1.locator('.wb-gem-props-acc');
    assert((await propsAcc.locator('.obs-acc-head').getAttribute('aria-expanded')) === 'false', 'gem Properties accordion starts collapsed');
    await propsAcc.locator('.obs-acc-head').click();
    await page.waitForTimeout(250);
    assert((await propsAcc.locator('.wb-props-count').innerText()).includes('1 of 3 open') && (await propsAcc.locator('.wb-prop-row').count()) === 1 && (await propsAcc.locator('.wb-prop.is-locked').count()) === 2, 'gem properties shows 1 open + 2 locked slots');
    await propsAcc.locator('.wb-prop-row button', { hasText: /Choose property|Change/ }).click();
    await page.waitForSelector('.dp.wb-dock-picker');
    await page.waitForTimeout(250);
    assert((await page.locator('.dp-title').innerText()) === 'Slot 01 · Gem 1 property 1', 'gem property picker opens');
    await page.locator('.dp-search input').fill('Amplify');
    await page.waitForTimeout(350);
    const propRows = page.locator('.dp-list .dp-row');
    if ((await propRows.count()) > 0) {
      await propRows.first().click();
      await page.waitForSelector('.dp.wb-dock-picker', { state: 'detached' });
      await waitStored(page, buildId, 'b.party[0].gems[0].propertyIds[0] != null');
      await page.waitForTimeout(200);
    } else {
      await page.keyboard.press('Escape');
      await page.waitForSelector('.dp.wb-dock-picker', { state: 'detached' });
    }

    // Lower artifact tier below 15 -> Checks error + quick-fix Raise to tier 15.
    await more.locator('.wb-tier-presets .wb-preset-chip').filter({ hasText: /^T1$/ }).click();
    await page.waitForTimeout(350);
    assert(/1 error/i.test(norm(await page.locator('.wb-legal-pill').innerText())), 'lowering tier below 15 flags locked artifact trait error');
    await page.locator('.wb-legal-pill').click();
    await page.waitForTimeout(250);
    const raiseBtn = page.locator('.wb-quickfix', { hasText: /Raise to tier 15/i }).first();
    assert((await raiseBtn.count()) === 1, 'locked Artifact trait offers Raise to tier 15 quick fix');
    await raiseBtn.click();
    await page.waitForTimeout(350);
    assert(/Legal/i.test(norm(await page.locator('.wb-legal-pill').innerText())) && /1 warning/i.test(norm(await page.locator('.wb-legal-pill').innerText())), 'quick fix raises tier and restores Legal + warning');
    assert(norm(await more.locator('.wb-tier-big').innerText()) === '15', 'quick fix set artifact tier 15');
    await page.locator('.wb-dock-tab', { hasText: 'Inspector' }).click();
    await page.waitForTimeout(150);

    // Notes persist.
    await more.locator('.wb-notes').fill('Lead slot smoke note.');
    await waitStored(page, buildId, "b.party[0].notes === 'Lead slot smoke note.'");

    // Slot operations: Copy gear / Paste gear, Duplicate, Swap, Reset gems, Clear slot + Undo.
    await more.locator('.wb-more-ops button', { hasText: 'Copy gear' }).click();
    await page.locator('.wb-row').nth(1).locator('.wb-row-idx').click();
    await page.waitForTimeout(200);
    await page.locator('.wb-row').nth(1).locator('.wb-row-more-btn').click();
    await page.waitForTimeout(250);
    const more1 = page.locator('.wb-row').nth(1).locator('.wb-row-more');
    await more1.locator('.wb-more-ops button', { hasText: 'Paste gear' }).click();
    await waitStored(page, buildId, "b.party[1].artifact.typeId === 'staff' && b.party[1].artifact.tier === 15 && b.party[1].artifactTraitId === 'trait:flesh-rot' && b.party[1].gems[0].spellId != null");
    await page.locator('.wb-head-undo button[aria-label="Undo last change"]').click();
    await waitStored(page, buildId, "b.party[1].artifact.typeId === 'staff' && b.party[1].artifact.tier === 1 && b.party[1].artifactTraitId === null");
    await page.waitForTimeout(200);

    await page.locator('.wb-row').first().locator('.wb-row-idx').click();
    await page.waitForTimeout(150);
    const ops0 = page.locator('.wb-row').first().locator('.wb-more-select');
    await ops0.selectOption('duplicate');
    await page.waitForSelector('.wb-more-targets');
    await page.locator('.wb-more-targets .chip', { hasText: /^02$/ }).click();
    await waitStored(page, buildId, "b.party[1].creatureId === 'creature:aegis-angel' && b.party[1].artifactTraitId === 'trait:flesh-rot'");
    await page.locator('.wb-head-undo button[aria-label="Undo last change"]').click();
    await waitStored(page, buildId, "b.party[1].creatureId === 'creature:diamond-paragon' && b.party[1].artifactTraitId === null");
    await page.waitForTimeout(150);

    await page.locator('.wb-row').first().locator('.wb-more-select').selectOption('swap');
    await page.waitForSelector('.wb-more-targets');
    await page.locator('.wb-more-targets .chip', { hasText: /^02$/ }).click();
    await waitStored(page, buildId, "b.party[0].creatureId === 'creature:diamond-paragon' && b.party[1].creatureId === 'creature:aegis-angel'");
    await page.locator('.wb-head-undo button[aria-label="Undo last change"]').click();
    await waitStored(page, buildId, "b.party[0].creatureId === 'creature:aegis-angel' && b.party[1].creatureId === 'creature:diamond-paragon'");
    await page.waitForTimeout(150);

    await page.locator('.wb-row').first().locator('.wb-more-select').selectOption('resetGems');
    await waitStored(page, buildId, "b.party[0].gems.every(g => !g.spellId)");
    await page.locator('.wb-head-undo button[aria-label="Undo last change"]').click();
    await waitStored(page, buildId, "b.party[0].gems[0].spellId != null");
    await page.waitForTimeout(150);

    await page.locator('.wb-row').first().locator('.wb-more-select').selectOption('clearSlot');
    await waitStored(page, buildId, "b.party[0].creatureId === null && b.party[0].artifact.typeId === null && b.party[0].gems[0].spellId == null");
    await page.locator('.wb-head-undo button[aria-label="Undo last change"]').click();
    await waitStored(page, buildId, "b.party[0].creatureId === 'creature:aegis-angel' && b.party[0].artifact.typeId === 'staff' && b.party[0].artifact.tier === 15");
    await page.waitForTimeout(200);

    // Keyboard gear copy/paste + row reorder + undo/redo.
    await page.locator('.wb-roster-title').click();
    await page.evaluate(() => { if (document.activeElement instanceof HTMLElement) document.activeElement.blur(); });
    await page.keyboard.press('Alt+c');
    await page.waitForTimeout(150);
    await page.keyboard.press(']');
    await page.waitForTimeout(200);
    assert((await page.locator('.wb-row.is-selected').getAttribute('data-slot-index')) === '1', '] focused Slot 02 before paste');
    await page.keyboard.press('Alt+v');
    await waitStored(page, buildId, "b.party[1].artifact.typeId === 'staff' && b.party[1].artifactTraitId === 'trait:flesh-rot'");
    await page.keyboard.press('Control+z');
    await waitStored(page, buildId, "b.party[1].artifactTraitId === null");
    await page.waitForTimeout(150);
    await page.keyboard.press('[');
    await page.locator('.wb-row-grip').first().focus();
    await page.keyboard.press('Alt+ArrowDown');
    await waitStored(page, buildId, "b.party[0].creatureId === 'creature:diamond-paragon' && b.party[1].creatureId === 'creature:aegis-angel'");
    await page.locator('.wb-head-undo button[aria-label="Undo last change"]').click();
    await waitStored(page, buildId, "b.party[0].creatureId === 'creature:aegis-angel' && b.party[1].creatureId === 'creature:diamond-paragon'");
    await page.waitForTimeout(200);

    // Team mode: dense TeamPanel, perks order/max, anointments, relics, spec chooser change + undo.
    await page.locator('.wb-mode-btn', { hasText: 'Team' }).click();
    await page.waitForSelector('.team-panel');
    await page.waitForTimeout(300);
    const teamNav = (await page.locator('.team-nav-btn').allInnerTexts()).map((t) => norm(t).split(' ')[0]);
    for (const label of ['Spec', 'Perks', 'Anointments', 'Relics', 'Cards', 'Guilds', 'Notes']) {
      assert(teamNav.includes(label), `Team nav has ${label}: ${teamNav.join(' | ')}`);
    }
    assert((await page.locator('.team-nav-wrap').evaluate((el) => getComputedStyle(el).position)) === 'sticky', 'Team section nav sticky');
    await page.locator('.team-nav-btn', { hasText: 'Perks' }).click();
    await page.waitForTimeout(350);
    assert((await page.locator('.team-perk.is-picked').count()) === 1 && (await page.locator('.team-perk-divider').count()) === 1, 'ranked perk marked picked above divider');
    assert((await page.locator('.team-perk.is-picked').first().locator('.team-perk-drag').count()) === 1 && (await page.locator('.team-perk.is-picked').first().locator('.team-perk-move').count()) === 2, 'picked perk has drag handle + move buttons');
    const firstMax = page.locator('.team-perk:not(.is-picked) .team-max-btn:not([disabled])').first();
    assert((await firstMax.count()) === 1, 'unpicked perk offers enabled Max');
    await firstMax.click();
    await page.waitForTimeout(350);
    assert((await page.locator('.team-perk.is-picked').count()) === 2, 'Max ranks second perk');
    assert((await page.locator('.team-perk.is-picked').first().locator('.team-perk-move').nth(1).count()) === 1, 'picked perk can move down');
    await page.locator('.team-perk.is-picked').first().locator('.team-perk-move').nth(1).click();
    await waitStored(page, buildId, 'Array.isArray(b.perkOrder) && b.perkOrder.length === 2');
    await page.waitForTimeout(200);
    const order = (await readStoredBuild(page, buildId))?.perkOrder;
    assert(Array.isArray(order) && order.length === 2, `perkOrder persisted: ${JSON.stringify(order)}`);
    await page.locator('.wb-head-undo button[aria-label="Undo last change"]').click();
    await page.waitForTimeout(300);
    await page.locator('.wb-head-undo button[aria-label="Undo last change"]').click();
    await page.waitForTimeout(300);
    assert((await page.locator('.team-perk.is-picked').count()) === 1, 'Undo restores single picked perk');

    await page.locator('.team-nav-btn', { hasText: 'Anointments' }).click();
    await page.waitForTimeout(300);
    const beforeAnoints = await page.locator('.team-anoint').count();
    const quickAnoint = page.locator('.team-anoint-quick:not(.is-on)').first();
    await quickAnoint.scrollIntoViewIfNeeded();
    await quickAnoint.click();
    await page.waitForTimeout(250);
    assert((await page.locator('.team-anoint').count()) === beforeAnoints + 1, '+ Anoint quick toggle adds anointment row');
    await page.locator('.team-anoint').last().locator('button').first().click();
    await page.waitForTimeout(250);
    assert((await page.locator('.team-anoint').count()) === beforeAnoints, 'Remove clears added anointment');

    await page.locator('.team-nav-btn', { hasText: 'Relics' }).click();
    await page.waitForTimeout(400);
    assert((await page.locator('.team-relic').count()) === 1, 'fixture relic row rendered');
    await page.locator('#team-section-relics').getByRole('button', { name: /Add relic/i }).click();
    await page.waitForSelector('.picker-modal');
    assert(norm(await page.locator('.picker-modal .modal-title').innerText()) === 'Add a Relic', 'Add a Relic picker opens');
    await page.locator('.picker-modal .picker-row').nth(1).click();
    await page.waitForSelector('.picker-modal', { state: 'detached' });
    await page.waitForTimeout(300);
    assert((await page.locator('.team-relic').count()) === 2, 'Adding relic creates second relic row');
    const newRelic = page.locator('.team-relic').last();
    await newRelic.scrollIntoViewIfNeeded();
    await newRelic.locator('.team-bearer-btn', { hasText: 'Slot 1' }).click();
    await page.waitForTimeout(250);
    assert(/Aegis Angel/.test(norm(await newRelic.innerText())), 'relic bearer attunes to Slot 1 creature');
    await newRelic.locator('button', { hasText: /Remove/ }).click();
    await page.waitForTimeout(250);
    assert((await page.locator('.team-relic').count()) === 1, 'Removing added relic restores count');

    await page.locator('#team-section-spec').getByRole('button', { name: 'Change' }).click();
    await page.waitForSelector('.fsc-panel');
    await page.waitForTimeout(250);
    await page.locator('.fsc-search-input').fill('Antiquarian');
    await page.waitForTimeout(250);
    const antRow = page.locator('.fsc-row').filter({ has: page.locator('.fsc-row-name', { hasText: /^Antiquarian$/ }) }).first();
    await antRow.waitFor();
    await antRow.click();
    await page.waitForTimeout(150);
    await page.locator('.fsc-detail-actions .fsc-choose-inline').click();
    await page.waitForSelector('.fsc-layer', { state: 'detached' });
    await page.waitForTimeout(300);
    assert((await page.locator('.team-spec-name').innerText()) === 'Antiquarian', `Team Change specialization updates TeamPanel spec (got ${await page.locator('.team-spec-name').innerText()})`);
    await page.locator('.wb-head-undo button[aria-label="Undo last change"]').click();
    await page.waitForTimeout(400);
    assert((await page.locator('.team-spec-name').innerText()) === 'Evoker', 'Undo restores Evoker specialization');

    ok('Workbench main: 34px workspace bar 6 tabs + no Fusion, header actions/More menu, Sheet roster 6 rows/3 trait slots + cue, docked Inspector full text, fusion picker live preview/apply/undo/Esc, primary creature picker, artifact trait picker, More Artifact/Gem/Nether/Notes/slot ops, class warning Checks + quick fix, shortcuts [ ] ? Alt+C/V Ctrl+Z, row reorder, Team mode perks/anointments/relics/spec change + undo');
    await context.close();
  }

  // ---------------------------------------------------------------- fresh new build + compact SpecChooser + first picker flow
  if (want('spec-chooser')) {
    const { context, page } = await newPage({ width: 1440, height: 1000 });
    await gotoHome(page);
    await page.locator('.home-head-actions .home-new-btn').click();
    await page.waitForSelector('.fsc-panel');
    await page.waitForTimeout(300);
    const buildId = page.url().split('/build/')[1].split('/')[0];
    assert(/^build_/.test(buildId), 'new build opens in workbench route');
    assert(norm(await page.locator('.fsc-title').innerText()) === 'Choose specialization', 'first-run compact SpecChooser opens');
    assert(/Sets your team rules, perks and advisor/i.test(norm(await page.locator('.fsc-sub').innerText())), 'SpecChooser subtitle');
    const filters = (await page.locator('.fsc-filter').allInnerTexts()).map((t) => norm(t).replace(/\s+/g, ' '));
    assert(filters.join('|') === 'All 43|Starter 42|Advanced 3|Challenge 2', `SpecChooser filter chips/counts: ${filters.join(' | ')}`);
    assert((await page.locator('.fsc-row').count()) === 43, 'SpecChooser lists 43 compact rows');
    assert(/43 specializations/.test(norm(await page.locator('.fsc-head-count').innerText())), 'SpecChooser count reports 43');
    await page.locator('.fsc-filter', { hasText: 'Challenge' }).click();
    await page.waitForTimeout(200);
    assert((await page.locator('.fsc-row').count()) === 2, 'Challenge filter shows 2');
    await page.locator('.fsc-filter', { hasText: 'Advanced' }).click();
    await page.waitForTimeout(200);
    assert((await page.locator('.fsc-row').count()) === 3, 'Advanced filter shows 3');
    await page.locator('.fsc-filter', { hasText: /^All/ }).click();
    await page.waitForTimeout(150);
    await page.locator('.fsc-search-input').fill('Evoker');
    await page.waitForTimeout(250);
    assert((await page.locator('.fsc-row').count()) === 1, 'SpecChooser search narrows to Evoker');
    await page.locator('.fsc-row').first().click();
    await page.waitForTimeout(200);
    assert((await page.locator('.fsc-row.is-selected').count()) === 1 && norm(await page.locator('.fsc-detail-name').innerText()) === 'Evoker', 'selecting row highlights + updates detail panel');
    assert(/Evoker/.test(await page.locator('.fsc-detail').innerText()), 'detail panel shows Evoker perks/info');
    const chooseBtn = page.locator('.fsc-detail-actions .fsc-choose-inline');
    assert(/Choose Evoker/.test(norm(await chooseBtn.innerText())) && !(await chooseBtn.isDisabled()), 'Choose Evoker button enabled');
    await chooseBtn.click();
    await page.waitForSelector('.fsc-layer', { state: 'detached' });
    await page.waitForSelector('.dp.wb-dock-picker');
    await page.waitForTimeout(400);
    assert((await page.locator('.wb-mode-btn.is-active').innerText()).trim() === 'Sheet', 'post-spec flow lands on Sheet mode');
    assert((await page.locator('.wb-row.is-selected').getAttribute('data-slot-index')) === '0', 'post-spec selects Slot 01');
    assert((await page.locator('.dp-title').innerText()) === 'Slot 01 · Choose creature', 'post-spec auto-opens Slot 01 creature picker');
    assert((await page.locator('.wb-spec-chip-label').innerText()) === 'Evoker', 'header chip shows chosen Evoker');
    await waitSaved(page);
    assert((await readStoredBuild(page, buildId))?.specializationId === 'spec:evoker', 'chosen spec persisted');
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('.wb-head');
    await page.waitForTimeout(350);
    assert((await page.locator('.fsc-layer').count()) === 0 && (await page.locator('.wb-spec-chip-label').innerText()) === 'Evoker', 'existing build does not reopen SpecChooser after reload');
    await page.screenshot({ path: path.join(OUT, '10b-spec-chooser-workbench.png'), fullPage: false });

    // Skip path: create a second fresh build and Skip; Slot 01 picker opens; skip persists across reload.
    await gotoHome(page);
    await page.locator('.home-head-actions .home-new-btn').click();
    await page.waitForSelector('.fsc-panel');
    await page.waitForTimeout(200);
    const build2 = page.url().split('/build/')[1].split('/')[0];
    await page.locator('.fsc-panel .fsc-skip').click();
    await page.waitForSelector('.fsc-layer', { state: 'detached' });
    await page.waitForSelector('.dp.wb-dock-picker');
    await page.waitForTimeout(300);
    const titleAfterSkip = await page.locator('.dp-title').innerText();
    assert(/Slot 01 · Choose creature/.test(titleAfterSkip), `Skip also lands Sheet Slot 01 with creature picker: ${titleAfterSkip}`);
    assert((await page.locator('.wb-spec-chip-label').innerText()) === 'Choose specialization', 'header chip says Choose specialization when skipped');
    await page.keyboard.press('Escape');
    await waitSaved(page);
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('.wb-head');
    await page.waitForTimeout(350);
    assert((await page.locator('.fsc-layer').count()) === 0 && (await page.locator('.wb-spec-chip-label').innerText()) === 'Choose specialization', 'skipping persists across reload');
    assert((await page.locator('.wb-roster-spec-cue').count()) === 1, 'roster offers choose-specialization cue for unspecced build');
    await page.locator('.wb-roster-spec-cue').click();
    await page.waitForSelector('.fsc-panel');
    await page.locator('.fsc-search-input').fill('Evoker');
    await page.waitForTimeout(250);
    await page.locator('.fsc-row').first().click();
    await page.locator('.fsc-detail-actions .fsc-choose-inline').click();
    await page.waitForSelector('.fsc-layer', { state: 'detached' });
    await page.waitForTimeout(250);
    assert((await page.locator('.wb-spec-chip-label').innerText()) === 'Evoker', 'roster cue reopens Chooser and chooses Evoker');
    ok('fresh build SpecChooser: compact overlay 43 rows/4 filters/search/detail, choose/skip -> Sheet Slot 01 + auto creature picker, skip persists reload, roster cue reopens, chosen spec persists');
    await context.close();
  }

  // ---------------------------------------------------------------- Workbench fresh interactions (picker filters, preview, locks, persistence)
  if (want('workbench-fresh')) {
    const { context, page } = await newPage({ width: 1440, height: 1000 });
    await gotoHome(page);
    await page.locator('.home-head-actions .home-new-btn').click();
    await page.waitForSelector('.fsc-panel');
    await page.locator('.fsc-panel .fsc-skip').click();
    await page.waitForSelector('.dp.wb-dock-picker');
    await page.waitForTimeout(300);
    const buildId = page.url().split('/build/')[1].split('/')[0];
    await page.locator('.wb-name-input').fill('E2E Smoke Build');
    await waitStored(page, buildId, "b.name === 'E2E Smoke Build'");
    await waitSaved(page);
    assert((await page.locator('.wb-empty, .wb-row.is-empty').count()) >= 1, 'empty slots rendered');

    // Undo/redo name edit via header buttons and keyboard.
    await page.locator('.wb-name-input').fill('Smoke Undo Test');
    await waitStored(page, buildId, "b.name === 'Smoke Undo Test'");
    await page.locator('.wb-head-undo button[aria-label="Undo last change"]').click();
    await page.waitForTimeout(300);
    assert((await page.locator('.wb-name-input').inputValue()) === 'E2E Smoke Build', 'Undo reverts name edit');
    await page.locator('.wb-head-undo button[aria-label="Redo last undone change"]').click();
    await page.waitForTimeout(300);
    assert((await page.locator('.wb-name-input').inputValue()) === 'Smoke Undo Test', 'Redo restores name edit');
    await page.locator('.wb-head-undo button[aria-label="Undo last change"]').click();
    await page.waitForTimeout(300);

    // Auto-opened creature picker: full filter bar, min stats, sort relevance auto, highlights, preview, Use & next.
    const picker = page.locator('.dp.wb-dock-picker');
    await picker.waitFor();
    assert((await page.locator('.dp-title').innerText()) === 'Slot 01 · Choose creature', 'Slot 01 picker active for empty build');
    const search = page.locator('.dp-search input');
    await search.fill('Aegis Angel');
    await page.waitForTimeout(400);
    const row = page.locator('.dp-list .dp-row').first();
    await row.waitFor();
    assert(/Aegis Angel/.test(norm(await row.innerText())), 'creature search finds Aegis Angel');
    const descMetrics = await row.locator('.dp-row-desc').evaluate((el) => ({ text: el.textContent || '', clamp: getComputedStyle(el).webkitLineClamp || 'none' }));
    assert(descMetrics.text.length > 30 && descMetrics.clamp === 'none', `creature picker row shows full trait text: clamp=${descMetrics.clamp}`);
    assert(/Aegis Angel/.test(norm(await page.locator('.dp-preview').innerText())) && /Hand of Light/.test(norm(await page.locator('.dp-preview').innerText())), 'live creature preview shows trait/stats');
    assert((await page.locator('.dp-relevance').count()) === 1 || /Relevance/.test(norm(await page.locator('.dp-sort select').evaluate((el) => el.options[el.selectedIndex]?.textContent || ''))), 'relevance active during search');
    await row.click();
    await page.waitForSelector('.dp.wb-dock-picker', { state: 'detached' });
    await waitStored(page, buildId, "b.party[0].creatureId === 'creature:aegis-angel'");
    await page.waitForTimeout(250);
    assert((await page.locator('.wb-row').first().innerText()).includes('Aegis Angel'), 'Aegis Angel applied to Slot 01');

    // Use & next chooses and opens next empty slot? Reopen slot 1 empty and test.
    await page.locator('.wb-row').nth(1).locator('.wb-row-creature').click();
    await page.waitForSelector('.dp.wb-dock-picker');
    await page.waitForTimeout(200);
    assert((await page.locator('.dp-title').innerText()) === 'Slot 02 · Choose creature', 'Slot 02 empty creature opens Choose creature');
    await search.fill('Diamond Paragon');
    await page.waitForTimeout(350);
    await page.locator('.dp-use-next').click();
    await waitStored(page, buildId, "b.party[1].creatureId != null");
    await page.waitForTimeout(300);
    const secondId = (await readStoredBuild(page, buildId)).party[1].creatureId;
    assert(!!secondId && secondId !== 'creature:aegis-angel', 'Use & next applied selection to slot 2');
    if ((await page.locator('.dp.wb-dock-picker').count()) > 0) {
      await page.keyboard.press('Escape');
      await page.waitForSelector('.dp.wb-dock-picker', { state: 'detached' });
    }

    // Fusion picker full preview + conflict warnings + apply.
    await page.locator('.wb-row').first().locator('.wb-tslot[data-trait-slot="fused"]').click();
    await page.waitForSelector('.dp.wb-dock-picker');
    await page.waitForTimeout(200);
    await search.fill('Abomination Brute');
    await page.waitForTimeout(400);
    const fusionPreview = norm(await page.locator('.dp-preview').innerText());
    assert(/Fused trait/i.test(fusionPreview) && /Flesh Rot/i.test(fusionPreview) && /Effective class/i.test(fusionPreview) && /Averaged base stats/i.test(fusionPreview), 'fusion preview full block');
    await page.locator('.dp-list .dp-row').first().click();
    await page.waitForSelector('.dp.wb-dock-picker', { state: 'detached' });
    await waitStored(page, buildId, "b.party[0].fusionId === 'creature:abomination-brute'");
    assert(/Flesh Rot/.test(norm(await page.locator('.wb-row').first().innerText())), 'fused trait displayed on row');

    // More expander: Artifact editor tier/type + Gem editor + Notes; persistence reload.
    await page.locator('.wb-row').first().locator('.wb-row-more-btn').click();
    await page.waitForSelector('.wb-row-more');
    const more = page.locator('.wb-row').first().locator('.wb-row-more');
    await more.locator('.wb-type-grid button', { hasText: 'Sword' }).click();
    await page.waitForTimeout(200);
    await more.locator('.wb-tier-presets .wb-preset-chip').filter({ hasText: /^T25$/ }).click();
    await page.waitForTimeout(300);
    assert((await more.locator('.wb-tier-big').innerText()) === '25', 'tier T25 applied');
    const traitRow = more.locator('.wb-artslot').filter({ has: page.locator('.wb-artslot-label', { hasText: /^Trait Slot$/ }) });
    await traitRow.locator('button', { hasText: /Choose|Change/ }).click();
    await page.waitForSelector('.dp.wb-dock-picker');
    await page.locator('.dp-search input').fill('Flesh Rot');
    await page.waitForTimeout(300);
    await page.locator('.dp-list .dp-row').first().click();
    await page.waitForSelector('.dp.wb-dock-picker', { state: 'detached' });
    await waitStored(page, buildId, "b.party[0].artifact.typeId === 'sword' && b.party[0].artifact.tier === 25 && b.party[0].artifactTraitId === 'trait:flesh-rot'");
    const gem1 = more.locator('.wb-gem').first();
    await gem1.locator('.wb-pickbtn').click();
    await page.waitForSelector('.dp.wb-dock-picker');
    await page.locator('.dp-search input').fill('Fireball');
    await page.waitForTimeout(350);
    await page.locator('.dp-list .dp-row').first().click();
    await page.waitForSelector('.dp.wb-dock-picker', { state: 'detached' });
    await waitStored(page, buildId, 'b.party[0].gems[0].spellId != null');
    await more.locator('.wb-notes').fill('Persisted note text.');
    await waitStored(page, buildId, "b.party[0].notes === 'Persisted note text.'");
    await waitSaved(page);

    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('.wb-head');
    await page.waitForTimeout(350);
    await waitSaved(page);
    assert((await page.locator('.wb-name-input').inputValue()) === 'E2E Smoke Build', 'name persisted after reload');
    assert((await page.locator('.fsc-layer').count()) === 0, 'existing build does not auto-open SpecChooser');
    assert((await page.locator('.wb-row').first().innerText()).includes('Aegis Angel'), 'creature persisted after reload');
    assert((await page.locator('.wb-row').first().innerText()).includes('Flesh Rot'), 'fusion + artifact trait persisted after reload');
    await page.locator('.wb-row').first().locator('.wb-row-more-btn').click();
    await page.waitForTimeout(300);
    const moreReload = page.locator('.wb-row').first().locator('.wb-row-more');
    assert((await moreReload.locator('.wb-tier-big').innerText()) === '25', 'artifact tier persisted');
    assert(/Fireball/.test(norm(await moreReload.locator('.wb-gem').first().innerText())), 'gem spell persisted');
    assert((await moreReload.locator('.wb-notes').inputValue()) === 'Persisted note text.', 'slot notes persisted');
    assert((await moreReload.locator('.wb-nether-acc .obs-acc-head').getAttribute('aria-expanded')) === 'false', 'Nether accordion collapsed after reload');
    assert((await moreReload.locator('.wb-gem-props-acc .obs-acc-head').evaluateAll((els) => els.every((el) => el.getAttribute('aria-expanded') === 'false'))), 'gem Properties accordions collapsed after reload');

    // Duplicate gem tool + Undo.
    await moreReload.locator('.wb-gem').first().locator('.wb-gem-act', { hasText: /Duplicate/ }).click();
    await waitStored(page, buildId, 'b.party[0].gems.length === 4');
    assert((await page.locator('.wb-row').first().locator('.wb-gem').count()) === 4, 'Duplicate gem adds fourth gem');
    await page.locator('.wb-head-undo button[aria-label="Undo last change"]').click();
    await waitStored(page, buildId, 'b.party[0].gems.length === 3');
    ok('Workbench fresh: new build name undo/redo, auto creature picker full filters/min/sort/preview/apply/Use&next, fusion picker preview, More artifact type/tier/trait + gem picker + notes persisted reload, duplicate gem + undo');
    await context.close();
  }

  // ---------------------------------------------------------------- legacy Fusion route redirect + fused class/stats in sheet
  if (want('fusion-board')) {
    const { context, page } = await newPage({ width: 1440, height: 1000 }, { seedBuilds: [MAIN_BUILD] });
    await gotoRoute(page, `/build/${MAIN_BUILD.id}/fusion?slot=2`);
    await page.waitForSelector('.wb-head');
    await page.waitForSelector('.wb-row.is-selected');
    await page.waitForTimeout(350);
    assert(page.url().includes(`/build/${MAIN_BUILD.id}`) && !page.url().includes('/fusion'), `legacy /fusion?slot=2 redirects to unified /build/:id sheet: ${page.url()}`);
    assert((await page.locator('.wb-row.is-selected').getAttribute('data-slot-index')) === '1', 'legacy ?slot=2 selects Slot 02');
    assert((await page.locator('.wb-dock').getAttribute('aria-label')) === 'Inspector', 'legacy fusion redirect does not open a modal/picker');
    await page.locator('.wb-tslot[data-trait-slot="fused"]').nth(1).click();
    await page.waitForSelector('.dp.wb-dock-picker');
    await page.waitForTimeout(250);
    assert((await page.locator('.dp-title').innerText()) === 'Fusion partner for Diamond Paragon', 'Slot 02 fusion picker names primary creature');
    await page.locator('.dp-search input').fill('Abomination Brute');
    await page.waitForTimeout(400);
    const pv = norm(await page.locator('.dp-preview').innerText());
    assert(/Flesh Rot/.test(pv) && /Death/.test(pv) && /Averaged base stats/i.test(pv), 'fusion preview shows Flesh Rot, effective Death and averaged stats');
    await page.locator('.dp-list .dp-row').first().click();
    await page.waitForSelector('.dp.wb-dock-picker', { state: 'detached' });
    await waitStored(page, MAIN_BUILD.id, "b.party[1].fusionId === 'creature:abomination-brute'");
    await page.waitForTimeout(250);
    const insp = norm(await page.locator('.wb-dock-body').innerText());
    assert(/Flesh Rot/.test(insp) && /Abomination Brute/.test(insp) && /Death/.test(insp), 'inspector shows fused partner/trait/effective class');
    const statsAria = await page.locator('.wb-insp-stats').getAttribute('aria-label');
    assert(/Effective fused base stats/i.test(statsAria || ''), `inspector stats label fused averaged: ${statsAria}`);
    assert(/averaged/i.test(norm(await page.locator('.wb-insp-stat-note').innerText())), 'stats note explains averaged fusion base stats');
    ok('legacy Fusion route redirects to unified sheet ?slot=2, fusion picker preview/apply updates fused trait and averaged stats/effective class in Inspector');
    await context.close();
  }

  // ---------------------------------------------------------------- Numbers cockpit: auto-pick, scenario picker, replay, logs, coverage, settings
  if (want('numbers')) {
    const { context, page } = await newPage({ width: 1440, height: 1000 }, { seedBuilds: [MAIN_BUILD] });
    await gotoRoute(page, `/build/${MAIN_BUILD.id}/numbers`);
    await page.waitForSelector('.numbers-page .numbers-hero');
    await page.waitForTimeout(550);
    assert((await page.locator('.numbers-page .numbers-context').count()) === 1, 'Numbers renders scenario/context cockpit strip');
    assert(/Plan checks: legal/i.test(norm(await page.locator('.numbers-page .numbers-checks').innerText())), 'Numbers shows legal plan checks line');
    const sourceChip = page.locator('.numbers-source-chip');
    assert((await sourceChip.count()) === 1 && /Auto-picked/i.test(norm(await sourceChip.innerText())), `fresh Numbers auto-picks a scenario (${norm(await sourceChip.innerText())})`);
    const triggerText = norm(await page.locator('.numbers-context-trigger').innerText());
    assert(triggerText.length > 4 && !/Training Dummy/i.test(triggerText), `auto-picked scenario context: ${triggerText.slice(0, 200)}`);
    const why = page.locator('.numbers-why');
    assert((await why.count()) === 1 && /Why this scenario\?/i.test(norm(await why.locator('summary').innerText())), 'Why this scenario accordion present');
    await why.locator('summary').click();
    await page.waitForTimeout(200);
    assert((await why.locator('li').count()) >= 1 && norm(await why.locator('li').first().innerText()).length > 8, 'Why this scenario lists auto-pick reasons');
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
    assert((await page.locator('#numbers-tab-tab-breakdown').getAttribute('aria-selected')) === 'true', 'Breakdown is default tab');
    assert((await page.locator('#numbers-panel-breakdown .numbers-turn-table tbody tr').count()) >= 1 && (await page.locator('#numbers-panel-breakdown .numbers-party-table tbody tr').count()) === 6, 'Breakdown renders per-turn table + six party rows');
    assert((await page.locator('#numbers-panel-breakdown .numbers-enemies-panel').count()) === 1, 'Breakdown renders enemies panel');
    await shot(page, '11-numbers-desktop', true);
    ok('Numbers cockpit: auto-picked scenario + Why reasons, context meta, 6 hero StatTiles, Battle timeline lanes/dots, 5 tabs default Breakdown (turns/party/enemies)');

    // Timeline click switches to Replay; RNG/controls.
    await page.locator('.numbers-timeline-panel button.numbers-tl-dot').nth(2).click();
    await page.waitForSelector('#numbers-panel-replay .replay-panel');
    await page.waitForTimeout(350);
    assert((await page.locator('#numbers-tab-tab-replay').getAttribute('aria-selected')) === 'true', 'timeline event click switches to Replay tab');
    const replayPanel = page.locator('#numbers-panel-replay .replay-panel');
    const replayText = norm(await replayPanel.innerText());
    assert(/Battle replay/i.test(replayText) && /Simulated/i.test(replayText) && /Expected simulated run/i.test(replayText), `Replay panel shows simulated badge + mode: ${replayText.slice(0, 180)}`);
    assert(/Event 3 \//.test(norm(await replayPanel.innerText())), 'timeline click opens replay at Event 3');
    const rngBtns = replayPanel.locator('.replay-rng-btn');
    assert((await rngBtns.allInnerTexts()).map(norm).join('|') === 'Expected|Best|Worst', 'Replay exposes Expected/Best/Worst RNG modes');
    await rngBtns.nth(1).click();
    await page.waitForTimeout(200);
    assert((await replayPanel.getAttribute('data-rng')) === 'best' && /Best-case simulated run/i.test(norm(await replayPanel.innerText())), 'Best RNG mode switches trace');
    await rngBtns.nth(0).click();
    await page.waitForTimeout(200);
    assert((await replayPanel.getAttribute('data-rng')) === 'expected', 'Expected RNG mode restores');
    const posBefore = norm(await replayPanel.locator('.replay-event-pos').innerText());
    await replayPanel.locator('.replay-ctl-btn[aria-label="Next event"]').click();
    await page.waitForTimeout(200);
    const posAfter = norm(await replayPanel.locator('.replay-event-pos').innerText());
    assert(posAfter !== posBefore && /Event \d+ \/ \d+/.test(posAfter), 'Next event steps replay');
    await replayPanel.locator('.replay-ctl-btn[aria-label="Previous event"]').click();
    await page.waitForTimeout(150);
    assert(norm(await replayPanel.locator('.replay-event-pos').innerText()) === posBefore, 'Previous event steps back');
    await replayPanel.locator('.replay-speed-btn', { hasText: '2×' }).click();
    await page.waitForTimeout(100);
    assert((await replayPanel.locator('.replay-speed-btn', { hasText: '2×' }).getAttribute('aria-pressed')) === 'true', 'replay speed 2× selects');
    await replayPanel.locator('.replay-ctl-play').click();
    await page.waitForTimeout(250);
    assert((await replayPanel.locator('.replay-ctl-play').getAttribute('aria-label')) === 'Pause replay' || /is-playing/.test(await replayPanel.locator('.replay-ctl-play').getAttribute('class') || ''), 'Play toggles playback state');
    await replayPanel.locator('.replay-ctl-play').click();
    await page.waitForTimeout(150);
    const dots = replayPanel.locator('.replay-tl-dots .replay-dot');
    assert((await dots.count()) > 3, 'replay timeline renders event dots');
    await dots.nth(1).click();
    await page.waitForTimeout(200);
    assert(/Event 2 \//.test(norm(await replayPanel.locator('.replay-event-pos').innerText())), 'replay timeline dot seeks Event 2');
    await replayPanel.locator('.replay-assumptions-link').click();
    await page.waitForTimeout(250);
    assert((await page.locator('#numbers-tab-tab-coverage').getAttribute('aria-selected')) === 'true', 'assumptions link opens Coverage tab');

    // Coverage, Log, Advisor tabs.
    const covPanel = page.locator('#numbers-panel-coverage');
    const playerTiers = covPanel.locator('.numbers-cov-tiers').first();
    assert((await playerTiers.locator('.numbers-cov-tier').count()) === 3, 'Coverage renders three player clause tiers');
    const tierLabels = (await playerTiers.locator('.numbers-cov-tier .numbers-cov-tier-label').allInnerTexts()).map((t) => norm(t).toLowerCase());
    assert(tierLabels.join('|') === 'exact|approx|unmodeled', `coverage tiers exact/approx/unmodeled: ${tierLabels.join(' | ')}`);
    const covText = norm(await covPanel.innerText());
    assert(/Modeled coverage & gaps/i.test(covText) && /Assumption ids/i.test(covText), 'Coverage lists gaps + assumption ids');
    assert((await covPanel.locator('.numbers-enemy-coverage').count()) === 1 && /Enemy coverage & gaps/i.test(norm(await covPanel.locator('.numbers-enemy-coverage').innerText())), 'enemy coverage section rendered');
    await page.locator('#numbers-tab-tab-log').click();
    await page.waitForTimeout(200);
    const logPanel = page.locator('#numbers-panel-log');
    const logLines = await logPanel.locator('.numbers-log-line').count();
    assert(logLines > 0 && /Simulated turn log/i.test(norm(await logPanel.innerText())), `Log lists simulated lines (${logLines})`);
    await logPanel.locator('input[aria-label="Filter simulated turn log"]').fill('turn');
    await page.waitForTimeout(200);
    assert((await logPanel.locator('.numbers-log-line').count()) > 0, 'log filter narrows lines');
    await logPanel.locator('.search-clear').click();
    await page.waitForTimeout(150);
    await page.locator('#numbers-tab-tab-advisor').click();
    await page.waitForTimeout(250);
    assert((await page.locator('#numbers-panel-advisor .numbers-advisor-strip').count()) === 1 && /Advisor . measured next steps/i.test(norm(await page.locator('#numbers-panel-advisor').innerText())), 'Advisor tab renders measured next steps strip');
    ok('Numbers Replay/Coverage/Log/Advisor tabs: timeline->Event 3, RNG modes, controls, tier coverage, log filter, measured advisor');

    // Scenario picker: modal basics + Gate D10 + Compare handoff.
    await page.locator('.numbers-context-trigger').click();
    await page.waitForSelector('.scn-modal');
    const modalText = norm(await page.locator('.scn-modal').innerText());
    assert(/Pick the enemy encounter to simulate/i.test(modalText), 'scenario picker subtitle');
    const scnTabs = (await page.locator('.scn-modal .scn-tabs .scn-tab').allInnerTexts()).map(norm);
    assert(scnTabs.some((t) => t === 'Quick presets') && scnTabs.some((t) => /^Scenario library 708$/.test(t)) && scnTabs.some((t) => t === 'Custom encounter'), `scenario modal tabs: ${scnTabs.join(' | ')}`);
    await page.locator('.scn-modal .scn-tabs .scn-tab', { hasText: 'Quick presets' }).click();
    await page.waitForSelector('.scn-modal .scn-presets .scn-preset-card');
    assert((await page.locator('.scn-modal .scn-presets .scn-preset-card').count()) === 3, '3 quick preset cards');
    await page.locator('.scn-modal .scn-tabs .scn-tab', { hasText: 'Scenario library' }).click();
    await page.waitForSelector('.scn-modal .scn-cat-row');
    const cats = (await page.locator('.scn-modal .scn-cat-row .chip').allInnerTexts()).map(norm);
    for (const expected of ['All 708', 'Realm packs 116', 'Story 21', 'Nether 105', 'Gate of the Gods 300', 'Rodian Masters 156', 'False Gods 10']) {
      assert(cats.includes(expected), `scenario category "${expected}" present: ${cats.join(', ')}`);
    }
    await page.locator('.scn-modal .scn-cat-row .chip', { hasText: 'False Gods' }).click();
    await page.waitForTimeout(250);
    assert((await page.locator('.scn-modal .scn-list .scn-card.is-blocked').count()) === 10 && (await page.locator('.scn-modal .scn-list .scn-card-select:not(.is-blocked)').count()) === 0, 'False Gods 10 profile-only cards blocked');
    await page.locator('.scn-modal .scn-cat-row .chip', { hasText: 'Gate of the Gods' }).click();
    await page.waitForSelector('.scn-modal .scn-gate-controls');
    assert((await page.locator('.scn-modal .scn-gate-controls select').count()) === 2, 'Gate god/realm and difficulty filters');
    const gateStatus = norm(await page.locator('.scn-modal .scn-lib-status').innerText());
    assert(/^300 scenarios/.test(gateStatus) && /30 gods/.test(gateStatus) && /D1/.test(gateStatus), `Gate filter status: ${gateStatus}`);
    const gateCard = norm(await page.locator('.scn-modal .scn-list .scn-card').first().innerText());
    assert(/Proxy stats/i.test(gateCard) && /Avatar-backed/i.test(gateCard), 'Gate card shows proxy + Avatar-backed labels');
    const gateExtra = norm(await page.locator('.scn-modal .scn-gate-extra').innerText());
    assert(/65% indirect damage reduction/i.test(gateExtra), 'Gate extra indirect DR shown');
    await page.locator('.scn-modal .scn-cat-row .chip', { hasText: /^All/ }).click();
    await page.waitForTimeout(150);
    await page.locator('.scn-modal .scn-cat-row .chip', { hasText: 'Gate of the Gods' }).click();
    await page.waitForTimeout(200);
    await page.locator('.scn-modal .scn-gate-controls select').nth(1).selectOption('10');
    await page.waitForTimeout(300);
    await page.locator('.scn-modal .scn-search input').fill('Difficulty 10');
    await page.waitForTimeout(300);
    const gate10Card = page.locator('.scn-modal .scn-list .scn-card').filter({ hasText: 'Difficulty 10' }).first();
    await gate10Card.waitFor();
    await gate10Card.locator('.scn-card-select:not(.is-blocked)').click();
    await page.getByRole('button', { name: /Apply scenario/i }).click();
    await page.waitForSelector('.scn-modal', { state: 'detached' });
    await page.locator('#numbers-tab-tab-breakdown').click();
    await page.waitForTimeout(450);
    const gateSource = norm(await page.locator('.numbers-source-chip').innerText());
    assert(/Picked|Selected manually/i.test(gateSource) && (await page.locator('.numbers-autopick-reset').count()) === 1, `manual scenario updates source chip + Auto-pick reset (${gateSource})`);
    const gateTrigger = norm(await page.locator('.numbers-context-trigger').innerText());
    assert(/Gate of the Gods/.test(gateTrigger) && /Difficulty 10/i.test(gateTrigger), `Numbers trigger shows Gate D10: ${gateTrigger.slice(0, 240)}`);
    assert((await page.locator('.numbers-enemies-panel tbody tr').count()) === 6, 'Gate enemies list has six enemies');
    const gateEnemyText = norm(await page.locator('.numbers-enemies-panel').innerText());
    assert(/Gate god|Avatar-backed/i.test(gateEnemyText) && /Proxy stats/i.test(gateEnemyText) && /Boss/i.test(gateEnemyText), 'Gate enemy table marks proxy/boss tags');
    assert(/1,500/.test(gateEnemyText), 'Gate D10 enemy level shown in enemy table');
    const gateEnemyNote = norm(await page.locator('.numbers-enemy-note').innerText());
    assert(/Gate of the Gods/.test(gateEnemyNote) && /65% indirect DR/i.test(gateEnemyNote) && /approximations/i.test(gateEnemyNote), `Gate enemy note explains proxy pool/indirect DR/approximations: ${gateEnemyNote.slice(0, 260)}`);
    const gateHeroLabels = (await page.locator('.numbers-hero-tile .obs-tile-label').allInnerTexts()).map((t) => norm(t).toLowerCase());
    assert(gateHeroLabels.some((l) => l.includes('damage to clear')) && gateHeroLabels.some((l) => l.includes('turns to clear')), 'Gate uses clear-aware hero labels');
    {
      const gateCompareHref = await page.locator('.numbers-context-compare').getAttribute('href');
      const comparePage = await context.newPage();
      await comparePage.goto(`${BASE}${gateCompareHref}`, { waitUntil: 'networkidle' });
      await comparePage.waitForSelector('.compare-page');
      await comparePage.waitForFunction(() => document.querySelectorAll('.compare-chip').length === 1 && document.querySelectorAll('.compare-arena-col').length === 1 && document.querySelectorAll('.compare-scenario-tab').length >= 2, null, { timeout: 20000 });
      await comparePage.waitForTimeout(900);
      const cpHref = comparePage.url();
      assert(cpHref.includes(`#/build/${MAIN_BUILD.id}/compare?b=mine:${MAIN_BUILD.id}`) && /[?&]s=/.test(cpHref) && /[?&]set=/.test(cpHref), 'Numbers Compare handoff keeps build/settings/scenario set');
      assert(norm(await comparePage.locator('.compare-set-mode').innerText()) === 'Custom set', 'Numbers Compare handoff uses custom scenario set');
      const cpTabs = (await comparePage.locator('.compare-scenario-tab').allInnerTexts()).map(norm);
      assert(cpTabs.some((t) => /Gate of the Gods/i.test(t)) && cpTabs.some((t) => /Training Dummy/i.test(t)) && cpTabs.some((t) => /Enemy attack benchmark/i.test(t)), 'Compare handoff includes Gate + Dummy + Enemy attack');
      await comparePage.close();
    }
    ok('Numbers Gate D10: manual source chip + Auto-pick reset, 6 proxy enemies with note, Compare handoff custom set');

    // Custom encounter builder: validation + 2-wave clear.
    await page.locator('.numbers-context-trigger').click();
    await page.waitForSelector('.scn-modal');
    await page.locator('.scn-modal .scn-tabs .scn-tab', { hasText: 'Custom encounter' }).click();
    await page.waitForSelector('.scn-modal .enb');
    assert(/0 usable waves . 0 valid enemies/.test(norm(await page.locator('.scn-modal .enb-foot').innerText())), 'empty custom builder reports 0 usable');
    assert(await page.getByRole('button', { name: /Apply scenario/i }).isDisabled(), 'empty custom encounter cannot apply');
    await page.locator('.scn-modal .enb input[placeholder="Custom encounter"]').fill('Smoke multi-wave clear');
    const wave1 = page.locator('.scn-modal .enb-wave').nth(0);
    const combo1 = wave1.locator('input[role="combobox"][aria-label="Enemy 1 creature"]');
    await combo1.click();
    await combo1.fill('Aegis Angel');
    await page.waitForSelector('.scn-modal .enb-combo-option');
    await page.locator('.scn-modal .enb-combo-option', { hasText: 'Aegis Angel' }).first().click();
    await page.waitForTimeout(150);
    await wave1.locator('input[aria-label="Enemy 1 level override"]').fill('1500');
    await wave1.locator('input[aria-label="Enemy 1 level override"]').evaluate((el) => el.blur());
    await page.locator('.scn-modal .enb-foot button', { hasText: /Add wave/ }).click();
    await page.waitForTimeout(180);
    assert((await page.locator('.scn-modal .enb-wave').count()) === 2, 'second wave added');
    const wave2 = page.locator('.scn-modal .enb-wave').nth(1);
    const combo2 = wave2.locator('input[role="combobox"][aria-label="Enemy 1 creature"]');
    await combo2.click();
    await combo2.fill('Asura Blooddrinker');
    await page.waitForSelector('.scn-modal .enb-combo-option');
    await page.locator('.scn-modal .enb-combo-option', { hasText: 'Asura Blooddrinker' }).first().click();
    await wave2.locator('input[aria-label="Enemy 1 level override"]').fill('1500');
    await wave2.locator('input[aria-label="Enemy 1 level override"]').evaluate((el) => el.blur());
    await page.waitForTimeout(150);
    assert(/2 usable waves . 2 valid enemies/.test(norm(await page.locator('.scn-modal .enb-foot').innerText())), 'custom builder reports two usable waves / two enemies');
    await page.getByRole('button', { name: /Apply scenario/i }).click();
    await page.waitForSelector('.scn-modal', { state: 'detached' });
    await page.locator('#numbers-tab-tab-breakdown').click();
    await page.waitForTimeout(400);
    const customTrigger = norm(await page.locator('.numbers-context-trigger').innerText());
    assert(/Smoke multi-wave clear/.test(customTrigger) && /Custom/.test(customTrigger), `custom encounter applied: ${customTrigger.slice(0, 200)}`);
    assert((await page.locator('.numbers-enemies-panel tbody tr').count()) === 2, 'custom multi-wave encounter has two enemy rows');
    const customEnemyText = norm(await page.locator('.numbers-enemies-panel').innerText());
    assert(/Aegis Angel/.test(customEnemyText) && /Asura Blooddrinker/.test(customEnemyText), 'custom enemies Aegis Angel + Asura Blooddrinker');

    // Settings drawer: 20 turns + Max gear change local per-build; persists across reload; global SimOptions untouched.
    await page.locator('.numbers-settings-trigger').click();
    await page.waitForSelector('.numbers-drawer');
    await page.waitForTimeout(250);
    assert(norm(await page.locator('.numbers-drawer .numbers-drawer-title').innerText()) === 'Settings', 'Numbers settings slide-over opens');
    assert((await page.locator('.numbers-drawer .sim-settings').count()) === 1, 'settings drawer hosts simulator settings panel');
    const turnsInput = page.locator('.numbers-drawer input[aria-label="Turns"]');
    await turnsInput.fill('20');
    await turnsInput.press('Tab');
    await page.locator('.numbers-drawer select[aria-label="Gear assumed"]').selectOption('max');
    await page.waitForTimeout(400);
    await page.locator('.numbers-drawer-close').click();
    await page.waitForSelector('.numbers-drawer', { state: 'detached' });
    await page.waitForTimeout(200);
    assert((await page.locator('.numbers-context-meta').innerText()).includes('20 turns') && /Max gear/.test(norm(await page.locator('.numbers-context-meta').innerText())), 'context strip reflects 20 turns + Max gear');
    assert((await readStorageJson(page, SIM_OPTIONS_KEY)) == null, 'Numbers quick override does not overwrite global SimOptions');
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('.numbers-page .numbers-hero');
    await page.waitForTimeout(400);
    assert((await page.locator('.numbers-context-meta').innerText()).includes('5 turns') && /Benchmark gear/.test(norm(await page.locator('.numbers-context-meta').innerText())), 'reload returns to global default horizon/gear (quick override was local only)');
    const reloadTrigger = norm(await page.locator('.numbers-context-trigger').innerText());
    assert(/Smoke multi-wave clear/.test(reloadTrigger) && /2 waves|2 enemies/i.test(reloadTrigger), 'custom encounter persisted across reload');
    assert((await page.locator('.numbers-enemies-panel tbody tr').count()) === 2, 'custom encounter enemies persisted across reload');
    assert((await readStorageJson(page, SIM_OPTIONS_KEY)) == null, 'global SimOptions still untouched after reload');
    await page.locator('.numbers-settings-trigger').click();
    await page.waitForSelector('.numbers-drawer');
    await page.waitForTimeout(200);
    assert((await page.locator('.numbers-drawer input[aria-label="Turns"]').inputValue()) === '5' && (await page.locator('.numbers-drawer select[aria-label="Gear assumed"]').inputValue()) === 'benchmark', 'settings drawer reflects global defaults after reload');
    await page.locator('.numbers-drawer-close').click();
    await page.waitForSelector('.numbers-drawer', { state: 'detached' });
    await page.locator('.numbers-autopick-reset').click();
    await page.waitForTimeout(400);
    assert(/Auto-picked/i.test(norm(await page.locator('.numbers-source-chip').innerText())) && (await page.locator('.numbers-why').count()) === 1, 'Auto-pick reset restores auto-picked scenario + Why');
    ok('Numbers custom encounter builder (validation + 2-wave clear), settings drawer local quick override (20 turns/Max gear) does not overwrite globals or persist reload, custom scenario persists session, Auto-pick reset');
    await context.close();
  }

  // ---------------------------------------------------------------- Playbook (sticky rail, presets, print, check-offs, exports)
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
    assert((await page.locator('.build-nav-tab').count()) === 6, 'Playbook embeds the six-tab workspace nav');
    const presetChips = (await page.locator('.pb-preset-chip').allInnerTexts()).map(norm);
    assert(presetChips.some((t) => /^Compact . \d+ pages?$/.test(t)) && presetChips.some((t) => /^Full . \d+ pages?$/.test(t)), `toolbar preset chips show page counts: ${presetChips.join(' | ')}`);
    const fullCount = Number((presetChips.find((t) => /^Full/.test(t)) || '').match(/(\d+) page/)?.[1]);
    assert(fullCount >= 10, `Full preset has many pages (${fullCount})`);
    const toolbarBtns = (await page.locator('.pb-toolbar-actions button').allInnerTexts()).map(norm);
    for (const label of ['Share', 'Export', 'Print / Save PDF']) {
      assert(toolbarBtns.some((t) => t.includes(label)), `Playbook toolbar action ${label} present: ${toolbarBtns.join(' | ')}`);
    }
    assert(!toolbarBtns.some((t) => /Options/.test(t)), 'desktop toolbar has no Options toggle (rail is always visible)');
    assert((await page.locator('.pb-print-btn').count()) === 1, 'Print / Save PDF button present');

    // Desktop sticky right rail (292px) with pinned header/progress + groups; no inline accordion.
    const rail = page.locator('.pb-rail');
    assert((await rail.count()) === 1 && (await rail.isVisible()), 'desktop Playbook renders sticky right options rail');
    const railMetrics = await rail.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return { width: Math.round(r.width), position: getComputedStyle(el).position, rightOfMain: r.left > el.parentElement.querySelector('.pb-main').getBoundingClientRect().right - 2 };
    });
    assert(Math.abs(railMetrics.width - 292) <= 2, `Playbook rail is 292px wide (${railMetrics.width}px)`);
    assert(railMetrics.position === 'sticky' && railMetrics.rightOfMain, `Playbook rail is sticky right column: ${JSON.stringify(railMetrics)}`);
    assert((await page.locator('.pb-inline-options').count()) === 0, 'desktop hides inline options accordion');
    assert((await page.locator('.pb-options-toggle, .pb-options-backdrop, .pb-options').count()) === 0, 'no old options drawer/toggle/backdrop on desktop');
    assert((await rail.locator('.pb-rail-pinned .pb-options-progress').count()) === 1, 'rail pins header + progress checklist');
    const groupLabels = (await rail.locator('.pb-opt-group .pb-opt-label').allInnerTexts()).map((t) => norm(t).toLowerCase());
    for (const label of ['paper & print', 'detail levels', 'sections & order', 'defaults']) {
      assert(groupLabels.includes(label), `rail group ${label} present: ${groupLabels.join(' | ')}`);
    }
    assert(!/save.*global/i.test(norm(await rail.innerText()).replace(/Global defaults: Settings/gi, '')), 'rail has no Save-as-global action');
    assert((await rail.locator('.pb-preset-btn').count()) === 0, 'preset switcher lives in toolbar, not rail');
    const sizeLine = norm(await rail.locator('.pb-options-size').innerText());
    assert(new RegExp(`^${fullCount} A4 pages?$`).test(sizeLine), `rail reports ${fullCount} A4 pages: ${sizeLine}`);
    assert((await rail.locator('.pb-options-state').innerText()).includes('Using the global default for this build.'), 'defaults group reports global default state');

    // One active sheet; pager, TOC, summary; sections default.
    assert((await page.locator('.plan-page-sheet').count()) === 1, 'on-screen Playbook renders only active sheet');
    assert((await playbookTotalPages(page)) === fullCount, `pager total matches Full preset page count (${fullCount})`);
    assert(/^Page\s*1\s*\/\s*\d+$/.test(norm(await page.locator('.pb-pager-count').innerText())), 'pager starts at Page 1');
    assert((await page.locator('.pb-pager-btn').count()) === 2 && (await page.locator('.pb-pager-btn').first().isDisabled()), 'pager Prev disabled on first page + Next');
    assert((await page.locator('.pb-pager-select option').count()) >= 7, 'pager offers section jump select');
    assert(norm(await page.locator('.plan-page-foot-num').innerText()) === `Page 1 / ${fullCount}`, 'active sheet footer shows Page 1 / N');
    const tocText = norm(await page.locator('.pb-toc').innerText());
    assert(/p\. \d+/.test(tocText) && /Summary & overview/.test(tocText), `TOC lists sections with page numbers: ${tocText.slice(0, 160)}`);
    const summarySheet = norm(await page.locator('.plan-sheet-summary').first().innerText());
    assert(summarySheet.includes(MAIN_BUILD.name) && summarySheet.includes('Saved build'), 'cover shows build name + Saved build');
    assert(/Where this build comes from:\s*Saved build/.test(summarySheet), 'saved build provenance on cover');
    assert(summarySheet.includes('No legality issues') && !/Shared build|Approved build/.test(summarySheet), 'cover shows clean legality, no shared badges');
    assert((await page.locator('.plan-sheet-summary .pb-cover-seal').count()) >= 1, 'cover prints seal');
    assert((await page.locator('.pb-option').count()) === 11, 'Playbook offers 11 section toggles');
    assert((await page.locator('.pb-option input:checked').count()) === 8, '8 sections ON by default');
    assert(await page.locator('#pb-sec-commentary').isChecked(), 'Author commentary ON by default');
    assert((await page.locator('.plan-sheet-numbers').count()) === 0, 'Simulator summary off by default');
    const optionText = norm(await rail.locator('.pb-options-list').innerText());
    for (const label of [
      'Summary & legality', 'Party & team at a glance', 'Party slots', 'Team rules', 'Acquisition route', 'Shopping list',
      'Sources & evidence', 'Author commentary & macros', 'Build notes & optimizer record', 'Pilot notes', 'Simulator summary',
    ]) {
      assert(optionText.includes(label), `Playbook section option present: ${label}`);
    }
    const compactLabel = norm(await page.locator('.pb-preset-chip', { hasText: 'Compact' }).innerText());
    const compactCount = Number(compactLabel.match(/(\d+) page/)?.[1]);
    assert(compactCount >= 4 && compactCount <= 14, `Compact preset page count reasonable: ${compactLabel}`);
    await selectPlaybookSection(page, 'Party slots');
    assert(/^Page\s*2\s*\/\s*\d+$/.test(norm(await page.locator('.pb-pager-count').innerText())) && (await page.locator('.plan-page-sheet.plan-sheet-slot').count()) === 1, 'pager jump moves to Party slots sheet');
    await page.locator('.pb-pager-btn', { hasText: 'Prev' }).click();
    await page.waitForTimeout(300);
    assert(/^Page\s*1\s*\/\s*\d+$/.test(norm(await page.locator('.pb-pager-count').innerText())), 'Prev returns to page 1');
    await shot(page, '13-playbook-desktop', false);

    // Presets switch; paper/margins/colour/ticks; still 11/8 sections.
    await page.locator('.pb-preset-chip', { hasText: 'Compact' }).click();
    await page.waitForTimeout(450);
    assert((await playbookTotalPages(page)) === compactCount && /^Compact/.test(await page.locator('.pb-preset-chip.is-active').innerText()), 'Compact preset changes page count and is active');
    assert((await page.locator('.pb-option').count()) === 11 && (await page.locator('.pb-option input:checked').count()) === 8, 'Compact keeps 8/11 section checklist');
    await page.locator('.pb-preset-chip', { hasText: 'Full' }).click();
    await page.waitForTimeout(450);
    assert((await playbookTotalPages(page)) === fullCount && /^Full/.test(await page.locator('.pb-preset-chip.is-active').innerText()), 'Full preset restores page count');
    const pageSize = rail.locator('select[aria-label="Page size"]');
    await pageSize.selectOption('letter');
    await page.waitForTimeout(350);
    assert(/pb-letter/.test(await root.getAttribute('class')), 'US Letter adds pb-letter');
    const letterHeight = Math.round((await page.locator('.plan-page-sheet').first().boundingBox()).height);
    assert(Math.abs(letterHeight - 1056) <= 3, `US Letter height ~1056px: ${letterHeight}`);
    await pageSize.selectOption('a4');
    await page.waitForTimeout(350);
    const a4Height = Math.round((await page.locator('.plan-page-sheet').first().boundingBox()).height);
    assert(Math.abs(a4Height - 1123) <= 3, `A4 height ~1123px: ${a4Height}`);
    await rail.locator('select[aria-label="Page margins"]').selectOption('narrow');
    await page.waitForTimeout(200);
    assert(/pb-narrow/.test(await root.getAttribute('class')) && (await root.evaluate((el) => el.style.getPropertyValue('--pb-pad-x'))).trim() === '9mm', 'narrow margins 9mm applied');
    await rail.locator('select[aria-label="Page margins"]').selectOption('standard');
    await rail.locator('select[aria-label="Print colour style"]').selectOption('ink');
    await page.waitForTimeout(200);
    assert(/pb-ink/.test(await root.getAttribute('class')), 'ink-friendly style applied');
    await rail.locator('select[aria-label="Print colour style"]').selectOption('color');
    const printTicksCheck = rail.locator('.pb-opt-check', { hasText: 'Print current ticks' }).locator('input');
    assert(!(await printTicksCheck.isChecked()), 'Print current ticks defaults off');
    await printTicksCheck.check();
    await page.waitForTimeout(200);
    assert(/is-print-ticks/.test(await root.getAttribute('class')), 'Print current ticks toggles class');
    await printTicksCheck.uncheck();
    await page.waitForTimeout(150);

    // Section toggles, custom per-build override, use global default.
    await page.locator('#pb-sec-route').click();
    await page.waitForTimeout(250);
    assert(!(await page.locator('#pb-sec-route').isChecked()), 'Acquisition route toggles off');
    assert((await page.locator('.pb-pager-select option', { hasText: 'Acquisition route' }).count()) === 0, 'toggling Acquisition route removes its sheets');
    await page.locator('#pb-sec-shopping').click();
    await page.locator('#pb-sec-sources').click();
    await page.waitForTimeout(300);
    const fewerPages = await playbookTotalPages(page);
    assert(fewerPages < fullCount - 4, `toggling sections off removes pages: ${fullCount} -> ${fewerPages}`);
    const overrideText = norm(await rail.locator('.pb-options-state').innerText());
    assert(/custom saved override/i.test(overrideText) && /Build override/i.test(norm(await rail.locator('.pb-opt-summary-meta', { hasText: /Build override/ }).first().innerText().catch(() => 'Build override'))), `custom per-build override disclosed: ${overrideText}`);
    assert((await readStorageJson(page, PLAYBOOK_DEFAULTS_KEY)) == null, 'per-build Playbook edits do not overwrite global Playbook defaults');
    await rail.getByRole('button', { name: /Use global default/i }).click();
    await page.waitForTimeout(450);
    assert((await playbookTotalPages(page)) === fullCount && (await page.locator('.pb-option input:checked').count()) === 8, 'Use global default restores sections/page count');
    assert(/Using the global default/i.test(norm(await rail.locator('.pb-options-state').innerText())), 'state returns to global default');

    // Simulator summary + assumptions depth.
    await page.locator('#pb-sec-numbers').click();
    await page.waitForTimeout(550);
    const withNumbers = await playbookTotalPages(page);
    assert(withNumbers > fullCount, `Simulator summary adds sheets: ${fullCount} -> ${withNumbers}`);
    await selectPlaybookSection(page, 'Simulator summary');
    await page.waitForSelector('.plan-sheet-numbers');
    const numbersSheetText = norm(await page.locator('.plan-sheet-numbers').innerText());
    assert(/Simulator summary/i.test(numbersSheetText) && /Modeled coverage/i.test(numbersSheetText), 'Simulator summary sheet renders metrics/coverage');
    assert(/Modeled formulas & assumptions \(full appendix\)/i.test(numbersSheetText), 'Full preset includes full assumptions appendix');
    assert((await page.locator('.plan-sheet-numbers .pb-assumption-cat').count()) >= 3, 'assumptions appendix has categories');
    const assumpSelect = rail.locator('select[aria-label="Assumption depth"]');
    assert((await assumpSelect.inputValue()) === 'full', 'assumption depth defaults full');
    await assumpSelect.selectOption('summary');
    await page.waitForTimeout(400);
    const summaryAssumpText = norm(await page.locator('.plan-sheet-numbers').innerText());
    assert(/Modeled formulas & assumptions \(summary\)/i.test(summaryAssumpText), 'Summary assumptions heading shown');
    const summaryAssumpCount = await page.locator('.plan-sheet-numbers .pb-assumptions li').count();
    assert(summaryAssumpCount >= 5 && summaryAssumpCount <= 8, `summary assumptions 5-8 lines: ${summaryAssumpCount}`);
    await assumpSelect.selectOption('none');
    await page.waitForTimeout(350);
    assert(!/Modeled formulas & assumptions/i.test(norm(await page.locator('.plan-sheet-numbers').innerText())), 'assumptions none removes appendix');
    await assumpSelect.selectOption('full');
    await page.waitForTimeout(350);
    await selectPlaybookSection(page, 'Summary & overview');
    await page.waitForTimeout(250);

    // Print media: all pages present, fit A4, hide rail/toolbar/pager.
    const fullPages = await playbookTotalPages(page);
    await page.emulateMedia({ media: 'print' });
    await page.waitForFunction((n) => document.querySelectorAll('.plan-page-sheet').length === n, fullPages, { timeout: 8000 });
    await page.waitForTimeout(450);
    const fit = await playbookHeights(page);
    assert(fit.length === fullPages, `all pages present in print media: ${fit.length} vs ${fullPages}`);
    assert(fit.every((p) => !p.pageOverflow && !p.bodyOverflow && !p.footOverflow), `print pages fit A4 without clipping: ${JSON.stringify(fit.filter((p) => p.pageOverflow || p.bodyOverflow || p.footOverflow).slice(0, 3))}`);
    assert(fit.every((p) => Math.abs(p.height - 1123) <= 2), `print pages are A4 height: ${fit.map((p) => p.height).slice(0, 3).join(',')}`);
    assert((await page.locator('.plan-page-foot-num').count()) === fullPages, 'print media renders numbered footer for every page');
    assert((await page.locator('.plan-sheet-numbers').count()) >= 1, 'print media includes Simulator summary');
    assert(/Full turn log/i.test(norm((await page.locator('.plan-sheet-numbers').allInnerTexts()).join(' '))), 'print media includes full turn log');
    const printDisplay = await page.evaluate(() => ({
      rail: getComputedStyle(document.querySelector('.pb-rail')).display,
      toolbar: getComputedStyle(document.querySelector('.pb-toolbar')).display,
      pager: getComputedStyle(document.querySelector('.pb-pager')).display,
    }));
    assert(printDisplay.rail === 'none' && printDisplay.toolbar === 'none' && printDisplay.pager === 'none', `print hides rail/toolbar/pager: ${JSON.stringify(printDisplay)}`);
    await shot(page, '13b-playbook-print', false);
    await page.emulateMedia({ media: 'screen' });
    await page.waitForTimeout(300);
    assert((await page.locator('.plan-page-sheet').count()) === 1, 'screen returns to single active sheet');
    ok('Playbook: desktop 292px sticky right rail (pinned progress + Paper/Detail/Sections/Defaults, no toolbar Options/no Save-as-global), Full/Compact chips, one-sheet pager, A4/Letter/margins/ink/ticks, 11 sections/8 default, per-build override + Use global default (globals untouched), Simulator summary assumptions depth, print all pages fit A4 and hide chrome');

    // Check-offs persist locally, print ticks hidden, reset confirm + Undo.
    await selectPlaybookSection(page, 'Acquisition route');
    await page.waitForSelector('.plan-sheet-route .pb-step-row');
    const firstCheck = page.locator('.pb-step-row .pb-check').first();
    await firstCheck.scrollIntoViewIfNeeded();
    await firstCheck.click();
    await page.waitForTimeout(250);
    assert((await firstCheck.getAttribute('aria-checked')) === 'true' && (await firstCheck.evaluate((el) => el.classList.contains('motion-check-stamp'))), 'route check-off toggles on with stamp class');
    assert(/1 route step/.test(norm(await rail.locator('.pb-options-progress').innerText())), 'progress checklist counter updates');
    await page.emulateMedia({ media: 'print' });
    await page.waitForTimeout(250);
    const printSvgDisplay = await page.evaluate(() => {
      const svg = document.querySelector('.pb-step-row .pb-check svg');
      return svg ? getComputedStyle(svg).display : 'missing';
    });
    assert(printSvgDisplay === 'none', `printed check boxes hide ticks: ${printSvgDisplay}`);
    await page.emulateMedia({ media: 'screen' });
    await page.waitForTimeout(200);
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('.playbook-page .plan-page-sheet');
    await page.waitForTimeout(500);
    await selectPlaybookSection(page, 'Acquisition route');
    await page.waitForSelector('.plan-sheet-route .pb-step-row');
    assert((await page.locator('.pb-step-row .pb-check').first().getAttribute('aria-checked')) === 'true', 'check-off persists across reload');
    await rail.getByRole('button', { name: /Reset check-offs/i }).click();
    await page.waitForSelector('.pb-reset-confirm');
    assert(/Reset all check-offs for this build/i.test(norm(await page.locator('.pb-reset-confirm').innerText())), 'reset check-offs asks confirmation');
    await page.locator('.pb-reset-confirm button', { hasText: /^Reset$/ }).click();
    await page.waitForTimeout(250);
    assert((await page.locator('.pb-step-row .pb-check').first().getAttribute('aria-checked')) === 'false', 'reset clears check-offs');
    const undoResetBtn = page.locator('.pb-undo-btn, .pb-toast-undo').first();
    assert((await undoResetBtn.count()) === 1, 'reset offers Undo');
    await undoResetBtn.click();
    await page.waitForTimeout(300);
    assert((await page.locator('.pb-step-row .pb-check').first().getAttribute('aria-checked')) === 'true', 'Undo reset restores check-offs');
    await rail.getByRole('button', { name: /Reset check-offs/i }).click();
    await page.locator('.pb-reset-confirm button', { hasText: /^Reset$/ }).click();
    await page.waitForTimeout(220);
    ok('Playbook check-offs persist locally, motion-check-stamp, printed ticks hidden, reset confirm + Undo');

    // Print snapshot / stale refresh / Share snapshot / exports.
    await page.evaluate(() => { window.__smokePrint = 0; window.print = () => { window.__smokePrint += 1; }; });
    await page.locator('.pb-print-btn').click();
    await page.waitForTimeout(300);
    assert((await page.evaluate(() => window.__smokePrint)) === 1, 'Print / Save PDF invokes print');
    assert((await page.locator('.pb-snapshot-bar').count()) === 1 && /Snapshot captured/.test(norm(await page.locator('.pb-snapshot-bar').innerText())), 'printing captures snapshot bar');
    const snapshotRaw = await page.evaluate((id) => sessionStorage.getItem(`atlas.playbook.snapshot.v1.${id}`), MAIN_BUILD.id);
    assert(!!snapshotRaw && JSON.parse(snapshotRaw).meta.source === 'print', 'print snapshot stored in sessionStorage');
    await printTicksCheck.check();
    await page.waitForTimeout(300);
    assert((await page.locator('.pb-snapshot-bar.is-stale').count()) === 1 && (await page.locator('.pb-refresh-snapshot').count()) === 1, 'config change marks snapshot stale with refresh control');
    await page.locator('.pb-refresh-snapshot').click();
    await page.waitForTimeout(250);
    assert((await page.locator('.pb-snapshot-bar.is-stale').count()) === 0, 'Refresh from build refreshes snapshot');
    await printTicksCheck.uncheck();
    await page.waitForTimeout(250);
    assert((await page.locator('.pb-snapshot-bar.is-stale').count()) === 1, 'unchecking print ticks marks snapshot stale again');
    await page.locator('.pb-refresh-snapshot').click();
    await page.waitForTimeout(250);

    await page.locator('.pb-toolbar-actions button', { hasText: 'Share' }).click();
    await page.waitForSelector('.modal-card .share-modal');
    await page.waitForTimeout(250);
    const shareModalText = norm(await page.locator('.modal-card').innerText());
    assert(shareModalText.includes('Share this build') && shareModalText.includes('Saved builds stay on this device'), 'Playbook Share modal generic copy');
    assertNoBannedVisible(shareModalText, 'Playbook Share modal');
    const shareVals = await page.locator('.modal-card textarea').evaluateAll((els) => els.map((e) => e.value));
    assert(shareVals.some((v) => v.includes('#/import/SA1')), 'Share modal share link');
    sharedCode = shareVals.find((v) => v.startsWith('SA1')) || sharedCode;
    const shareSnapshotRaw = await page.evaluate((id) => sessionStorage.getItem(`atlas.playbook.snapshot.v1.${id}`), MAIN_BUILD.id);
    assert(JSON.parse(shareSnapshotRaw).meta.source === 'share', 'Share captures its own snapshot');
    await page.locator('.modal-card button', { hasText: 'Close' }).click();
    await page.waitForSelector('.modal-card', { state: 'detached' });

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
    await page.waitForTimeout(200);
    await openExportMenu();
    const [htmlDownload] = await Promise.all([
      page.waitForEvent('download', { timeout: 10000 }),
      page.locator('.pb-export-menu [role="menuitem"]', { hasText: 'Export HTML' }).click(),
    ]);
    assert(htmlDownload.suggestedFilename().endsWith('.playbook.html'), `HTML export filename: ${htmlDownload.suggestedFilename()}`);
    const htmlPath = await htmlDownload.path();
    if (htmlPath) {
      const html = fs.readFileSync(htmlPath, 'utf8');
      assert(html.includes(MAIN_BUILD.name) && /<html/i.test(html), 'standalone HTML contains build');
    }
    await rail.locator('.pb-opt-check', { hasText: 'Include Playbook config in JSON export' }).locator('input').check();
    await page.waitForTimeout(200);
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
    ok('Playbook: print/share snapshot capture + stale refresh, Share modal, Export menu Markdown copy/download, HTML download, JSON config envelope');

    await gotoRoute(page, `/build/${MAIN_BUILD.id}/guide`);
    await page.waitForSelector('.playbook-page');
    assert(page.url().includes(`/build/${MAIN_BUILD.id}/playbook`), 'legacy /guide redirects to Playbook');
    await gotoRoute(page, `/build/${MAIN_BUILD.id}/plan`);
    await page.waitForSelector('.playbook-page');
    assert(page.url().includes(`/build/${MAIN_BUILD.id}/playbook`), 'legacy /plan redirects to Playbook');
    ok('legacy plan/guide routes redirect to Playbook');
    await context.close();
  }

  // ---------------------------------------------------------------- build-context Submit (/build/:id/submit, 3 steps, duplicate in-review)
  if (want('submit')) {
    const { context, page } = await newPage(
      { width: 1440, height: 1000 },
      { seedBuilds: [MAIN_BUILD], permissions: ['clipboard-read', 'clipboard-write'], mockExternal: true },
    );
    await gotoHome(page);
    const homeRow = page.locator('.hl-saved-row', { hasText: MAIN_BUILD.name }).first();
    await homeRow.waitFor();
    await homeRow.locator('.card-menu-trigger').click();
    const submitLink = page.locator('.card-menu-pop a.home-submit-link');
    assert((await submitLink.count()) === 1 && (await submitLink.getAttribute('href')) === `#/build/${MAIN_BUILD.id}/submit`, 'saved row More menu Submit targets /build/:id/submit');
    await submitLink.click();
    await page.waitForSelector('.submit-page');
    await page.waitForTimeout(400);
    assert(page.url().includes(`/build/${MAIN_BUILD.id}/submit`), `Submit opened at build-context route: ${page.url()}`);
    assert((await page.locator('.submit-page .build-nav').count()) === 1 && (await page.locator('.submit-page .build-nav-tab').count()) === 6, 'build-context Submit embeds workspace bar');
    assert((await page.locator('#submit-step-1, #submit-mode-saved, #submit-mode-paste, #submit-source-saved').count()) === 0, 'build-context Submit has no Choose build step/source selector');

    const stepBtns = page.locator('.submit-stepper .submit-step-btn');
    assert((await stepBtns.count()) === 3, 'Submit stepper shows 3 steps');
    const stepTexts = (await stepBtns.allInnerTexts()).map((t) => norm(t));
    for (const label of ['Describe', 'Preview', 'Submit']) assert(stepTexts.some((t) => t.includes(label)), `stepper step ${label} present: ${stepTexts.join(' | ')}`);
    assert(!stepTexts.some((t) => /Choose build/i.test(t)), 'stepper has no Choose build step');
    assert((await stepBtns.nth(0).getAttribute('aria-current')) === 'step' && (await page.locator('.submit-step-controls button', { hasText: 'Back' }).isDisabled()), 'first step active + Back disabled');
    await page.locator('.submit-step-controls button', { hasText: 'Next' }).click();
    await page.waitForTimeout(200);
    assert((await stepBtns.nth(1).getAttribute('aria-current')) === 'step', 'Next advances to Preview');
    await page.locator('.submit-step-controls button', { hasText: 'Back' }).click();
    await page.waitForTimeout(200);
    assert((await stepBtns.nth(0).getAttribute('aria-current')) === 'step', 'Back returns to Describe');
    assert((await page.locator('#submit-step-2').isVisible()) && (await page.locator('#submit-step-3').isVisible()), 'all form sections remain visible with stepper');

    for (const id of [
      'submit-turn-order', 'submit-macros', 'submit-stat-priorities', 'submit-matchups', 'submit-weakness', 'submit-when-to-use',
      'submit-gate', 'submit-mandatory', 'submit-anoint-notes', 'submit-relic-notes', 'submit-changelog', 'submit-content-warnings',
      'submit-commentary-count', 'submit-slot-note-1', 'submit-slot-note-6',
    ]) {
      assert((await page.locator(`#${id}`).count()) === 1, `Submit form exposes #${id}`);
    }
    assert(/0\/12000 combined/.test(norm(await page.locator('#submit-commentary-count').innerText())), 'commentary counter starts 0/12000');
    const moreAcc = page.locator('.submit-more-acc');
    assert((await moreAcc.locator('.obs-acc-head').getAttribute('aria-expanded')) === 'true', 'More commentary accordion defaults open');
    const submitFormText = norm(await page.locator('.submit-page').innerText());
    assertNoBannedVisible(submitFormText, 'Submit page');
    assert(!/license|CC BY|declaration/i.test(submitFormText), 'Submit has no licensing/declaration copy');
    assert(/issue and packet are public/i.test(submitFormText) && /include no private details/i.test(submitFormText), 'Submit privacy copy present');
    assert(/Saved build/i.test(submitFormText) && /Shared builds/.test(submitFormText) && /owner-approved/i.test(submitFormText), 'Submit uses neutral Saved/Shared/approved copy');
    assert((await page.locator('input[type=checkbox][id*="license"], #submit-license').count()) === 0, 'no license checkbox');
    const previewText = norm(await page.locator('.submit-build-preview').innerText());
    assert(previewText.includes(MAIN_BUILD.name) && previewText.includes('6/6 creatures'), `selected build summary shown: ${previewText.slice(0, 180)}`);
    assert(/Legal build . 0 errors/.test(previewText), `saved build legal: ${previewText.slice(0, 200)}`);
    const specIcons = await iconImagesLoaded(page.locator('.submit-build-preview'), 1);
    assert(specIcons.ok, `Submit summary renders spec icon: ${JSON.stringify(specIcons)}`);
    assert(await page.locator('.submit-submit-btn').isDisabled(), 'submit disabled with blockers');
    const initialBlockers = (await page.locator('.submit-blocker-list li').allInnerTexts()).map(norm);
    assert(initialBlockers.length >= 4 && initialBlockers.some((t) => /Credit name is required/i.test(t)) && initialBlockers.some((t) => /Short summary is required/i.test(t)), 'missing metadata blockers listed');
    assert(/Ready|blocker|Checks/i.test(norm(await page.locator('.submit-rail-head').innerText())), 'checks rail reflects readiness');
    await shot(page, '30-submit-form', true);

    // Fill metadata + commentary.
    await fillSubmitForm(page, { title: 'Smoke Evoker Submission' });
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
    for (const [selector, value] of Object.entries(commentaryFixtures)) await page.locator(selector).fill(value);
    await page.waitForTimeout(300);
    const comboCount = norm(await page.locator('#submit-commentary-count').innerText());
    assert(/^\d+\/12000 combined$/.test(comboCount) && !/^0\//.test(comboCount), `commentary counter updates: ${comboCount}`);
    assert((await page.locator('#submit-tags .chip[aria-pressed="true"]').count()) === 2, 'two tags selected');

    // Live previews.
    const publicCard = page.locator('.submit-public-card');
    assert((await publicCard.count()) === 1, 'public card preview rendered');
    const publicText = norm(await publicCard.innerText());
    assert(publicText.includes('Smoke Evoker Submission') && publicText.includes('Smoke Submitter') && publicText.includes('Endgame') && !/license/i.test(publicText), 'public preview metadata');
    assert((await page.locator('.submit-public-party .submit-public-chip').count()) === 6, 'public preview renders six party chips');
    assert(/Flashing effects/.test(norm(await publicCard.innerText())) && /Lead slot commentary/.test(norm(await publicCard.innerText())), 'public preview shows warnings + slot commentary');
    await page.locator('.submit-preview-tabs .chip', { hasText: 'Reviewer view' }).click();
    await page.waitForSelector('.submit-reviewer');
    const reviewerText = norm(await page.locator('.submit-reviewer').innerText());
    assert(/smoke evoker submission/i.test(reviewerText) && /smoke submitter/i.test(reviewerText) && /guilds/i.test(reviewerText) && /rd 430/i.test(reviewerText), 'reviewer snapshot metadata');
    assert(/Party snapshot/i.test(reviewerText) && /0 errors/i.test(reviewerText) && /6\/6 creatures/i.test(reviewerText), 'reviewer snapshot party/preflight');
    assert((await page.locator('.submit-reviewer a[href="https://berated-bert.github.io/siralim-planner/?b=smoke-submit"]').count()) === 1, 'reviewer planner link');
    await page.locator('.submit-preview-tabs .chip', { hasText: 'Public card' }).click();
    await page.waitForTimeout(150);
    assert((await page.locator('.submit-rail-ok').count()) === 1 && /All checks pass/i.test(norm(await page.locator('.submit-rail-ok').innerText())), 'checks rail all checks pass');
    assert(!(await page.locator('.submit-submit-btn').isDisabled()), 'submit enabled when checks pass');

    const popupPromise = context.waitForEvent('page', { timeout: 2500 }).catch(() => null);
    await page.locator('.submit-submit-btn').click();
    await page.waitForSelector('.submit-confirm');
    await page.waitForTimeout(400);
    const popup = await popupPromise;
    if (popup) await popup.close().catch(() => {});
    const confirmHeading = norm(await page.locator('.submit-head h1').innerText());
    assert(/Packet copied|Packet ready/.test(confirmHeading), `confirmation heading shown: ${confirmHeading}`);
    assert(/Finish the submission on GitHub/.test(norm(await page.locator('.submit-confirm-head').innerText())), 'confirmation explains GitHub finish');
    assert((await page.locator('.submit-confirm .build-nav, .submit-page .build-nav').count()) === 1, 'confirmation screen keeps workspace bar for build context');
    const issueHref = await page.locator('.submit-confirm-actions a', { hasText: /Open GitHub Issue/ }).getAttribute('href');
    assert(issueHref.startsWith('https://github.com/IrulanSB/siralim-atlas/issues/new?template=submit-build.yml&title='), `GitHub issue link: ${issueHref}`);
    assert(/labels=submission,status:pending/.test(issueHref), `issue link includes labels submission,status:pending: ${issueHref}`);
    const issueParsed = new URL(issueHref);
    const issueTitle = issueParsed.searchParams.get('title') || '';
    assert(/^\[Build submission\] Evoker . Smoke Evoker Submission$/.test(issueTitle), `issue link prefills submission title with spec: ${issueTitle}`);
    assert(issueParsed.searchParams.get('labels') === 'submission,status:pending', 'issue labels param parsed');
    await page.locator('.submit-packet-details summary').click();
    await page.waitForTimeout(200);
    const packetText = await page.locator('.submit-packet-details textarea').inputValue();
    const packet = JSON.parse(packetText);
    assert(packet.format === 'siralim-atlas-submission' && packet.formatVersion === 2, 'packet format version 2');
    assert(/^sub_[a-z0-9]{6,40}$/.test(packet.submissionId), `packet submission id valid: ${packet.submissionId}`);
    assert(packet.content.title === 'Smoke Evoker Submission' && packet.content.credit === 'Smoke Submitter', 'packet metadata title/credit');
    assert(packet.content.stage === 'guilds' && packet.content.rd === 430 && packet.content.tags.includes('endgame') && packet.content.tags.includes('boss-killer'), 'packet stage/RD/tags');
    assert(packet.content.turnOrder === commentaryFixtures['#submit-turn-order'] && packet.content.macros === commentaryFixtures['#submit-macros'] && packet.content.statPriorities === commentaryFixtures['#submit-stat-priorities'], 'packet structured commentary');
    assert(packet.content.matchups === commentaryFixtures['#submit-matchups'] && packet.content.weakness === commentaryFixtures['#submit-weakness'] && packet.content.whenToUse === commentaryFixtures['#submit-when-to-use'], 'packet matchups/weakness/whenToUse');
    assert(packet.content.gate === commentaryFixtures['#submit-gate'] && packet.content.mandatory === commentaryFixtures['#submit-mandatory'] && packet.content.anointNotes === commentaryFixtures['#submit-anoint-notes'] && packet.content.relicNotes === commentaryFixtures['#submit-relic-notes'] && packet.content.changelog === commentaryFixtures['#submit-changelog'], 'packet gate/mandatory/anoint/relic/changelog');
    assert(packet.content.contentWarnings.join('|') === 'Flashing effects|Loud music', 'packet content warnings lines');
    assert(packet.content.build.party[0].notes === 'Lead slot commentary.', 'packet carries slot commentary');
    assert(!('license' in packet.content) && !('licenseAccepted' in packet.content) && !('declarationAccepted' in packet.content), 'packet has no license/declaration fields');
    assert(packet.content.plannerUrl === 'https://berated-bert.github.io/siralim-planner/?b=smoke-submit' && packet.content.sourceUrl === 'https://example.com/smoke-submit', 'packet provenance URLs');
    assert(packet.content.build.party.filter((s) => !!s.creatureId).length === 6, 'packet includes six creatures');
    assert(packet.clientChecks.preflight.errors === 0 && packet.clientChecks.preflight.creatures === 6, 'packet preflight checks attached');
    const issueTemplate = fs.readFileSync(path.resolve('.github', 'ISSUE_TEMPLATE', 'submit-build.yml'), 'utf8');
    assert(/formatVersion:\s*2/.test(issueTemplate) && /1.{1,3}6 creatures/.test(issueTemplate) && /Submission packet \(JSON\)/.test(issueTemplate), 'submit-build issue template documents v2 packet + partial parties');
    await page.waitForTimeout(250);
    if (confirmHeading.includes('Packet copied')) {
      await page.bringToFront();
      await page.waitForTimeout(150);
      const clip = await page.evaluate(() => navigator.clipboard.readText());
      assert(clip.replace(/\r\n/g, '\n') === packetText, 'packet JSON copied to clipboard');
    } else {
      assert((await page.locator('.submit-copy-fallback textarea').count()) === 1 && (await page.locator('.submit-copy-fallback textarea').inputValue()) === packetText, 'fallback textarea carries packet JSON');
    }
    let receiptRow = page.locator('.submit-receipts .submit-receipt').first();
    await receiptRow.waitFor();
    let receiptText = norm(await receiptRow.innerText());
    assert(receiptText.includes('Smoke Evoker Submission') && receiptText.includes(packet.submissionId) && /In review/i.test(receiptText), `receipt created and listed: ${receiptText.slice(0, 200)}`);
    const storedReceipts = await readStorageJson(page, RECEIPTS_KEY);
    assert(Array.isArray(storedReceipts) && storedReceipts.length === 1 && storedReceipts[0].id === packet.submissionId && storedReceipts[0].buildId === MAIN_BUILD.id && /^[a-f0-9]{16}$/.test(storedReceipts[0].buildHash || ''), `receipt saved with buildId + buildHash: ${JSON.stringify(storedReceipts?.[0])?.slice(0, 220)}`);
    await page.locator('.submit-receipts .submit-receipt button', { hasText: /Add thread link|Edit thread link/ }).click();
    await page.locator('.submit-receipt-editor input').fill('https://example.com/issue/1');
    await page.locator('.submit-receipt-editor button', { hasText: 'Save link' }).click();
    await page.waitForTimeout(200);
    assert(/must be a GitHub issue link/i.test(norm(await page.locator('.submit-field-error').innerText())), 'non-GitHub review URL rejected');
    const threadUrl = 'https://github.com/IrulanSB/siralim-atlas/issues/777';
    await page.locator('.submit-receipt-editor input').fill(threadUrl);
    await page.locator('.submit-receipt-editor button', { hasText: 'Save link' }).click();
    await page.waitForTimeout(250);
    assert((await receiptRow.locator('.submit-receipt-link').getAttribute('href')) === threadUrl, 'receipt shows review thread link');
    const storedReceipts2 = await readStorageJson(page, RECEIPTS_KEY);
    assert(storedReceipts2[0].issueUrl === threadUrl, 'review thread URL persisted to receipt');
    await shot(page, '30b-submit-confirmation', false);

    // Reload: receipt persists; returning to Submit shows In review status banner + duplicate block.
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('.submit-page');
    await page.waitForTimeout(350);
    receiptRow = page.locator('.submit-receipts .submit-receipt').first();
    await receiptRow.waitFor();
    assert(norm(await receiptRow.innerText()).includes(packet.submissionId) && (await receiptRow.locator('.submit-receipt-link').getAttribute('href')) === threadUrl, 'receipt + thread link persist after reload');
    await gotoRoute(page, `/build/${MAIN_BUILD.id}/submit`);
    await page.waitForSelector('.submit-page');
    await page.waitForTimeout(350);
    const statusBanner = page.locator('.submit-status-banner');
    assert((await statusBanner.count()) === 1 && (await statusBanner.evaluate((el) => el.classList.contains('is-in-review'))), 'build-context Submit shows In review status banner');
    assert(/In review/i.test(norm(await statusBanner.innerText())) && norm(await statusBanner.innerText()).includes(packet.submissionId), 'status banner names receipt id');
    const dupAlert = page.locator('.submit-duplicate-alert');
    assert((await dupAlert.count()) === 1 && /Duplicate submission blocked/i.test(norm(await dupAlert.innerText())) && /Exact duplicate of an in-review submission/i.test(norm(await dupAlert.innerText())), `in-review duplicate blocked message: ${norm(await dupAlert.innerText()).slice(0, 220)}`);
    assert(await page.locator('.submit-submit-btn').isDisabled(), 'submit disabled when exact in-review duplicate');
    assert((await page.locator('.submit-blocker-list li', { hasText: /Exact duplicate of an in-review submission/i }).count()) >= 1, 'duplicate blocker listed in rail');
    await gotoHome(page);
    const homeRowAfter = page.locator('.hl-saved-row', { hasText: MAIN_BUILD.name }).first();
    assert(/In review/.test(norm(await homeRowAfter.locator('.hl-submission-chip').innerText())), 'Home saved row shows In review status chip');
    ok('Submit build-context: 3-step Describe/Preview/Submit (no Choose build), v2 form/commentary IDs + open accordion, blockers, live previews, packet v2 + issue link labels/query, receipt buildId+buildHash+thread link persists, reload In review status banner + duplicate-in-review block/disabled, Home In review chip');
    await context.close();
  }

  // ---------------------------------------------------------------- partial-party submission (build-context, pristine empty slots)
  if (want('submit-partial')) {
    const { context, page } = await newPage(
      { width: 1440, height: 1000 },
      { seedBuilds: [PARTIAL_BUILD], permissions: ['clipboard-read', 'clipboard-write'], mockExternal: true },
    );
    await gotoRoute(page, `/build/${PARTIAL_BUILD.id}/submit`);
    await page.waitForSelector('.submit-page');
    await page.waitForTimeout(350);
    const partialPreview = norm(await page.locator('.submit-build-preview').innerText());
    assert(partialPreview.includes(PARTIAL_BUILD.name) && partialPreview.includes('2/6 creatures'), `partial preview shows 2/6: ${partialPreview.slice(0, 180)}`);
    assert(/Legal partial party . 0 errors, 2\/6 creatures/i.test(partialPreview) && /Partial parties of 1.6 creatures are allowed; empty slots stay pristine/i.test(partialPreview), `partial preview legal copy: ${partialPreview.slice(0, 260)}`);
    const partialRail = norm(await page.locator('.submit-rail').innerText());
    assert(/2\/6 creatures . partial party allowed/i.test(partialRail), `checks rail allows partial parties: ${partialRail.slice(0, 200)}`);
    assert((await page.locator('.submit-slot-notes textarea').count()) === 2, 'slot note inputs only for two filled slots');
    assert((await page.locator('#submit-slot-note-3').count()) === 0, 'empty slot has no slot commentary');
    const partialBlockersBefore = (await page.locator('.submit-blocker-list li').allInnerTexts()).map(norm);
    assert(!partialBlockersBefore.some((t) => /partial|creature|party/i.test(t)), `partial party adds no party blocker: ${partialBlockersBefore.join(' | ')}`);
    await fillSubmitForm(page, {
      title: 'Smoke Partial Submission', credit: 'Partial Author', stage: 'story', rd: '20', tags: ['Beginner-friendly'],
      summary: 'A legal two-creature partial party fixture submitted to verify format v2 rules.',
      strategy: 'Open with the Aegis Angel shield and Diamond Paragon support, keep the two-slot core alive, and scale into a full party later. This note satisfies the required strategy length for partial submissions.',
      plannerUrl: '', sourceUrl: '',
    });
    assert(!(await page.locator('.submit-submit-btn').isDisabled()) && (await page.locator('.submit-rail-ok').count()) === 1, 'partial build passes all blockers and can submit');
    await shot(page, '30c-submit-partial', false);
    const popupPromise = context.waitForEvent('page', { timeout: 2500 }).catch(() => null);
    await page.locator('.submit-submit-btn').click();
    await page.waitForSelector('.submit-confirm');
    await page.waitForTimeout(350);
    const popup = await popupPromise;
    if (popup) await popup.close().catch(() => {});
    await page.locator('.submit-packet-details summary').click();
    await page.waitForTimeout(150);
    const packet = JSON.parse(await page.locator('.submit-packet-details textarea').inputValue());
    assert(packet.formatVersion === 2 && packet.clientChecks.preflight.creatures === 2 && packet.clientChecks.preflight.errors === 0, 'partial packet v2 preflight creatures=2');
    assert(packet.content.build.party.length === 6 && packet.content.build.party.filter((s) => !!s.creatureId).length === 2, 'partial packet keeps six slots with two creatures');
    const emptySlots = packet.content.build.party.filter((s) => !s.creatureId);
    assert(emptySlots.every((s) => !s.fusionId && s.artifact.typeId == null && s.artifact.tier === 1 && !s.artifactTraitId && s.gems.every((g) => !g.spellId && g.tier === 1 && !g.propertyIds.some(Boolean)) && s.nether.enabled === false && !s.nether.note && !s.notes), 'empty slots stay pristine in partial packet');
    const partialReceipt = norm(await page.locator('.submit-receipts .submit-receipt').first().innerText());
    assert(partialReceipt.includes('Smoke Partial Submission') && partialReceipt.includes(packet.submissionId), 'partial receipt listed');
    ok('Submit partial party (build-context): 2/6 legal preview/rail, no blockers, slot inputs only filled, pristine empty slots in packet, receipt saved');
    await context.close();
  }

  // ---------------------------------------------------------------- approved duplicate + status banner/receipt flip
  if (want('approval-flip')) {
    const { context, page } = await newPage(
      { width: 1440, height: 1000 },
      {
        sharedShard: SHARED_SHARD,
        seedBuilds: [BLAZE_BUILD],
        seedStorage: {
          [RECEIPTS_KEY]: [{
            id: 'sub_smokeapproved0001', title: 'Smoke Blaze Evoker', slugHint: 'smoke-evoker-blaze',
            createdAt: '2026-12-10T10:00:00.000Z', status: 'in-review', buildId: BLAZE_BUILD.id,
          }],
        },
      },
    );
    await gotoHome(page);
    const row = page.locator('.hl-saved-row', { hasText: BLAZE_BUILD.name }).first();
    await row.waitFor();
    assert(/Approved/.test(norm(await row.locator('.hl-submission-chip').innerText())) && (await row.locator('.hl-submission-chip.is-approved').count()) === 1, 'Home saved row Approved chip when receipt matches shared submissionId');
    await gotoRoute(page, `/build/${BLAZE_BUILD.id}/submit`);
    await page.waitForSelector('.submit-page');
    await page.waitForTimeout(350);
    const banner = page.locator('.submit-status-banner');
    assert((await banner.count()) === 1 && (await banner.evaluate((el) => el.classList.contains('is-approved'))), 'build-context Submit shows Approved status banner');
    const bannerText = norm(await banner.innerText());
    assert(/Approved/i.test(bannerText) && /shared:smoke-evoker-blaze/.test(bannerText) && /revision 2/i.test(bannerText), `approved banner names published slug/revision: ${bannerText}`);
    assert((await banner.locator('a.submit-status-link', { hasText: /View shared build/i }).getAttribute('href')) === '#/?shared=smoke-evoker-blaze', 'approved banner links View shared build');
    const dup = page.locator('.submit-duplicate-alert');
    assert((await dup.count()) === 1 && /Exact duplicate of an approved Shared build/i.test(norm(await dup.innerText())) && /smoke-evoker-blaze/.test(norm(await dup.innerText())), `approved duplicate blocker explains match: ${norm(await dup.innerText()).slice(0, 220)}`);
    assert(await page.locator('.submit-submit-btn').isDisabled(), 'submit disabled for approved exact duplicate');
    await banner.locator('a', { hasText: /View shared build/i }).click();
    await page.waitForSelector('.home .modal-card .shared-detail');
    await page.waitForTimeout(250);
    assert(norm(await page.locator('.modal-card .modal-title').innerText()) === 'Smoke Blaze Evoker', 'View shared build opens shared detail modal');
    // Also verify standalone Submit receipts list flips Approved + link.
    const { context: c2, page: p2 } = await newPage(
      { width: 1440, height: 1000 },
      {
        sharedShard: SHARED_SHARD,
        seedBuilds: [MAIN_BUILD],
        seedStorage: {
          [RECEIPTS_KEY]: [{
            id: 'sub_smokeapproved0001', title: 'Smoke Blaze Evoker', slugHint: 'smoke-evoker-blaze',
            createdAt: '2026-12-10T10:00:00.000Z', status: 'in-review',
          }],
        },
      },
    );
    await gotoRoute(p2, `/build/${MAIN_BUILD.id}/submit`);
    await p2.waitForSelector('.submit-page');
    await p2.waitForSelector('.submit-receipts .submit-receipt');
    await p2.waitForTimeout(250);
    const rrow = p2.locator('.submit-receipts .submit-receipt').first();
    assert(await rrow.evaluate((el) => el.classList.contains('is-approved')), 'receipt row flips Approved when shard matches submissionId');
    const viewLink = rrow.locator('a', { hasText: 'View shared build' });
    assert((await viewLink.count()) === 1 && (await viewLink.getAttribute('href')) === '#/?shared=smoke-evoker-blaze', 'approved receipt links to shared build');
    await viewLink.click();
    await p2.waitForSelector('.home .modal-card .shared-detail');
    await p2.waitForTimeout(200);
    assert(norm(await p2.locator('.modal-card .modal-title').innerText()) === 'Smoke Blaze Evoker', 'receipt View shared build opens modal');
    await c2.close();
    ok('Approved receipt: Home Approved chip, build-context Approved banner with slug/revision + View shared, approved duplicate block, receipt list flips Approved with shared link/modal');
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
    assert(singleTabCount >= 3 && singleTabCount <= 4, `single-build Compare auto-picks 3ΓÇô4 benchmarks (${singleTabCount})`);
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

    // Compare's "Optimize ΓÇö Upgrade existing" link hands route state to Optimize with a notice + preselected gear policy.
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

    // Detailed metrics tables show Best ┬╖ tied only.
    const allMetrics = page.locator('.compare-arena-section .compare-all-metrics-acc');
    await setAccordion(allMetrics, 'All scenario focus metrics', true);
    assert((await page.locator('.compare-arena-section .compare-all-metrics-acc .compare-best-badge.is-tied').count()) > 0, 'detailed focus metrics show Best ┬╖ tied badges');
    assert((await page.locator('.compare-arena-section .compare-all-metrics-acc .compare-best-badge:not(.is-tied)').count()) === 0, 'no sole Best badge when all matched values tie');

    // Overview matrix accordion marks every cell best-tied.
    const matrixAcc = page.locator('.compare-overview-matrix-acc');
    await setAccordion(matrixAcc, 'At a glance matrix', true);
    await page.waitForTimeout(250);
    assert((await page.locator('.compare-matrix-row').count()) === 2, 'overview matrix has one row per build');
    assert((await page.locator('.compare-matrix-cell').count()) === 2 * tieScenarioCount, 'overview matrix has one cell per build ├ù scenario');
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
    ok('Compare tie semantics: arena best-tied columns + no leaders, Best ┬╖ tied badges only, matrix best-tied cells, verdict copy, Differences only empty notes');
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
    assert(scenarioCount >= 3 && scenarioCount <= 4, `Compare auto-picks 3ΓÇô4 benchmark scenarios (${scenarioCount})`);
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


  // ---------------------------------------------------------------- Settings hub: 9 sections, defaults, backup/tools/reset
  if (want('settings')) {
    const { context, page } = await newPage(
      { width: 1440, height: 1000 },
      { seedBuilds: [MAIN_BUILD, ALPHA_BUILD, BETA_BUILD], permissions: ['clipboard-read', 'clipboard-write'] },
    );

    // Populate Compare session picks/scenario set so Compare defaults can capture them.
    await gotoRoute(page, '/compare');
    await page.waitForSelector('.compare-page');
    await page.waitForFunction(() => document.querySelectorAll('.compare-chip').length === 3 && document.querySelectorAll('.compare-arena-col').length >= 3, null, { timeout: 30000 });
    await page.waitForTimeout(1200);
    const compareSessionBefore = await page.evaluate(() => Object.keys(sessionStorage).filter((k) => k.startsWith('atlas.compare.')).sort());
    assert(compareSessionBefore.includes('atlas.compare.picks.v1.global') && compareSessionBefore.includes('atlas.compare.set.v1.global'), `Compare populates session picks/set for defaults capture: ${compareSessionBefore.join(', ')}`);

    await gotoHome(page);
    await openSettings(page);
    assert(norm(await page.locator('.settings-title').innerText()) === 'Settings', 'Ctrl+, opens the Settings sheet');
    const settingsNav = (await page.locator('.settings-nav-btn').allInnerTexts()).map((t) => norm(t));
    assert(settingsNav.join('|') === 'DATA BACKUP|SIM & REPLAY|OPTIMIZER|PLAYBOOK|ADVISOR|COMPARE|DATA TOOLS|SHORTCUTS|APP & UPDATES', `Settings hub lists exactly 9 sections: ${settingsNav.join(' | ')}`);
    const sectionIds = await page.locator('.settings-body [data-section-id]').evaluateAll((els) => els.map((el) => el.getAttribute('data-section-id')));
    assert(sectionIds.join(',') === 'backup,sim,optimizer,playbook,advisor,compare,tools,shortcuts,app', `Settings section DOM ids: ${sectionIds.join(', ')}`);

    // Data backup: export download, invalid import, valid preview cancel, reset cancel.
    const backupSection = page.locator('[data-section-id="backup"]');
    const backupSummary = norm(await backupSection.innerText());
    assert(/3 saved builds/i.test(backupSummary) && /preference/i.test(backupSummary) && /about .* on this device/i.test(backupSummary), `Data backup summary shows counts/bytes: ${backupSummary.slice(0, 180)}`);
    const [backupDownload] = await Promise.all([
      page.waitForEvent('download', { timeout: 10000 }),
      backupSection.locator('button', { hasText: 'Export backup' }).click(),
    ]);
    assert(/^siralim-atlas-backup-\d{4}-\d{2}-\d{2}\.json$/.test(backupDownload.suggestedFilename()), `backup export filename: ${backupDownload.suggestedFilename()}`);
    const backupPath = await backupDownload.path();
    assert(!!backupPath, 'backup download has a readable temp path');
    const backupJson = JSON.parse(fs.readFileSync(backupPath, 'utf8'));
    assert(backupJson.format === 'siralim-atlas-backup' && backupJson.version === 1 && backupJson.appVersion === '3.0.0', `backup format/version/appVersion 3.0.0: ${JSON.stringify({ format: backupJson.format, version: backupJson.version, appVersion: backupJson.appVersion })}`);
    assert(Array.isArray(backupJson.builds) && backupJson.builds.length === 3 && backupJson.builds.some((b) => b.id === MAIN_BUILD.id), 'backup includes all saved builds');
    assert(backupJson.prefs && typeof backupJson.prefs === 'object', 'backup includes local preference map');
    await page.waitForSelector('[data-section-id="backup"] .settings-status');
    assert(/Backup exported: 3 builds/.test(norm(await backupSection.locator('.settings-status').first().innerText())), 'backup export status confirms 3 builds');
    const fileInput = backupSection.locator('input[type="file"]');
    await fileInput.setInputFiles({ name: 'bad-backup.json', mimeType: 'application/json', buffer: Buffer.from('{oops') });
    await backupSection.locator('.settings-error').waitFor();
    assert(/not valid JSON/i.test(norm(await backupSection.locator('.settings-error').innerText())), 'invalid backup file shows inline error');
    await fileInput.setInputFiles({
      name: 'one-build-backup.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify({ ...backupJson, builds: [ALPHA_BUILD], prefs: {} })),
    });
    await page.waitForSelector('.settings-preview');
    const previewText = norm(await page.locator('.settings-preview').innerText());
    assert(/one-build-backup\.json/.test(previewText) && /1 build/.test(previewText) && /Importing replaces all local builds and preferences/.test(previewText), `import preview summarizes the replacement: ${previewText.slice(0, 220)}`);
    await page.locator('.settings-preview button', { hasText: 'Cancel' }).click();
    await page.waitForSelector('.settings-preview', { state: 'detached' });
    assert((await readStorageJson(page, STORE_KEY))?.length === 3, 'canceling import preview keeps builds intact');
    await backupSection.locator('.settings-danger-row button').click();
    await page.waitForSelector('.modal-card');
    assert(norm(await page.locator('.modal-card .modal-title').innerText()) === 'Reset local data?', 'Reset opens confirmation modal');
    assert(/Delete all local builds and preferences/.test(norm(await page.locator('.modal-card').innerText())) && /cannot be undone/.test(norm(await page.locator('.modal-card').innerText())), 'reset modal explains destructive scope');
    await page.locator('.modal-card button', { hasText: /^Cancel$/ }).click();
    await page.waitForSelector('.modal-card', { state: 'detached' });
    assert((await page.locator('.settings-sheet').count()) === 1 && (await readStorageJson(page, STORE_KEY))?.length === 3, 'canceling reset keeps Settings open + builds intact');

    // App & updates + shortcut reference.
    const appSec = page.locator('#settings-sec-app');
    const factsText = norm(await appSec.locator('.settings-facts').innerText());
    assert(/Version\s+3\.0\.0/i.test(factsText) && /Data snapshot/i.test(factsText) && /Ruleset/i.test(factsText) && /Siralim Ultimate 2\.0/i.test(factsText), `App & updates facts show version 3.0.0/snapshot/ruleset: ${factsText}`);
    await appSec.locator('button', { hasText: /Check for updates/i }).click();
    await appSec.locator('.settings-status').waitFor({ timeout: 8000 });
    assert(/Offline cache|Up to date|Update found|not available|Could not check/i.test(norm(await appSec.locator('.settings-status').innerText())), `update check reports status: ${norm(await appSec.locator('.settings-status').innerText())}`);
    const shortcutGroups = await page.locator('.settings-shortcut-group').evaluateAll((els) => els.map((el) => ({ id: el.getAttribute('data-shortcut-group'), rows: el.querySelectorAll('tbody tr').length })));
    assert(shortcutGroups.map((g) => g.id).join(',') === 'global,builder,codex,replay' && shortcutGroups.every((g) => g.rows >= 4), `shortcut reference groups derived: ${JSON.stringify(shortcutGroups)}`);

    // Sim & replay defaults (7 turns / Max gear / 2x replay) + trimmed controls.
    const simSec = page.locator('#settings-sec-sim');
    assert((await simSec.locator('input[aria-label="Turns / horizon"]').inputValue()) === '5' && (await simSec.locator('select[aria-label="Gear assumed"]').inputValue()) === 'benchmark', 'Sim defaults start at 5 turns / benchmark gear');
    assert((await simSec.locator('[aria-label="Replay speed default"] button[aria-pressed="true"]').innerText()).trim().startsWith('1'), 'replay speed default starts 1x');
    assert(!/Search effort|Time budget|Max effort/i.test(norm(await page.locator('.settings-sheet').innerText())), 'Settings hub has no retired effort/time-budget controls');
    await simSec.locator('input[aria-label="Turns / horizon"]').fill('7');
    await simSec.locator('input[aria-label="Turns / horizon"]').press('Tab');
    await simSec.locator('select[aria-label="Gear assumed"]').selectOption('max');
    await simSec.locator('[aria-label="Replay speed default"] button').filter({ hasText: /^2/ }).first().click();
    await page.waitForTimeout(200);
    const simStored = await readStorageJson(page, SIM_OPTIONS_KEY);
    assert(simStored && simStored.horizon === 7 && simStored.gearMode === 'max', `Sim defaults persist to ${SIM_OPTIONS_KEY}: ${JSON.stringify(simStored && { horizon: simStored.horizon, gearMode: simStored.gearMode })}`);
    assert((await page.evaluate(() => localStorage.getItem('siralim-atlas.replay.speed.v1'))) === '2', 'replay speed default persists as 2');

    // Compare defaults: custom base copies Sim defaults, 11 turns + guild baseline; capture session picks/set.
    const compareSec = page.locator('#settings-sec-compare');
    assert(/Current session: 3 picks/.test(norm(await compareSec.innerText())), 'Compare defaults shows 3 session picks');
    assert((await compareSec.locator('select[aria-label="Compare default scenario mode"]').inputValue()) === 'auto' && (await compareSec.locator('select[aria-label="Compare base settings mode"]').inputValue()) === 'sim', 'Compare defaults start auto scenario + Sim base');
    await compareSec.locator('select[aria-label="Compare base settings mode"]').selectOption('custom');
    await page.waitForTimeout(280);
    assert((await compareSec.locator('input[aria-label="Turns / horizon"]').inputValue()) === '7' && (await compareSec.locator('select[aria-label="Gear assumed"]').inputValue()) === 'max', 'Custom Compare base copies current Sim defaults (7 turns / Max gear)');
    await compareSec.locator('input[aria-label="Turns / horizon"]').fill('11');
    await compareSec.locator('input[aria-label="Turns / horizon"]').press('Tab');
    await compareSec.locator('label.settings-check', { hasText: 'Guild bonuses' }).locator('input').check();
    await page.waitForTimeout(200);
    await compareSec.locator('button', { hasText: 'Save current session as default' }).click();
    await page.waitForTimeout(280);
    const saveSessionNote = norm(await compareSec.locator('.settings-action-note').innerText());
    assert(/Saved current session: 3 picks \+ custom set \(\d+ scenarios\)/.test(saveSessionNote), `Save current session note: ${saveSessionNote}`);
    assert((await compareSec.locator('select[aria-label="Compare default scenario mode"]').inputValue()) === 'custom', 'Capture sets Compare default scenario mode to custom');
    assert(/Custom/.test(norm(await compareSec.innerText())) && /scenario/.test(norm(await compareSec.innerText())), 'Compare defaults reports saved custom set');
    const compareDefaultsStored = await readStorageJson(page, COMPARE_DEFAULTS_KEY);
    assert(compareDefaultsStored?.scenarioMode === 'custom' && compareDefaultsStored?.baseMode === 'custom' && compareDefaultsStored?.baseSettings?.horizon === 11 && compareDefaultsStored?.baseSettings?.gearMode === 'max' && compareDefaultsStored?.baseSettings?.baseline?.guildBonuses === true, `Compare defaults stored: ${JSON.stringify({ scenarioMode: compareDefaultsStored?.scenarioMode, baseMode: compareDefaultsStored?.baseMode, horizon: compareDefaultsStored?.baseSettings?.horizon, gear: compareDefaultsStored?.baseSettings?.gearMode, guild: compareDefaultsStored?.baseSettings?.baseline?.guildBonuses })}`);
    assert((await readStorageJson(page, COMPARE_DEFAULT_PICKS_KEY))?.length === 3 && (await readStorageJson(page, COMPARE_DEFAULT_SET_KEY)) != null, 'Compare defaults store picks + custom scenario set');
    await page.evaluate(() => { for (const k of Object.keys(sessionStorage)) if (k.startsWith('atlas.compare.')) sessionStorage.removeItem(k); });
    const applyToSession = compareSec.locator('button', { hasText: 'Apply to session' });
    assert(!(await applyToSession.isDisabled()), 'Apply to session enabled once defaults are saved');
    await applyToSession.click();
    await page.waitForTimeout(250);
    assert(/Applied to the next Compare visit: 3 picks \+ saved scenario set/.test(norm(await compareSec.locator('.settings-action-note').innerText())), `Apply to session note: ${norm(await compareSec.locator('.settings-action-note').innerText())}`);
    const compareSessionAfter = await page.evaluate(() => Object.keys(sessionStorage).filter((k) => k.startsWith('atlas.compare.')).sort());
    assert(compareSessionAfter.includes('atlas.compare.picks.v1.global') && compareSessionAfter.includes('atlas.compare.set.v1.global'), `Apply to session writes session keys: ${compareSessionAfter.join(', ')}`);
    await page.evaluate(() => { for (const k of Object.keys(sessionStorage)) if (k.startsWith('atlas.compare.')) sessionStorage.removeItem(k); });

    // Playbook defaults: Compact preset + Letter/narrow/ink + notes section + JSON config; reorder + restore.
    const pbSec = page.locator('#settings-sec-playbook');
    assert((await pbSec.locator('[aria-label="Playbook default preset"] button[aria-pressed="true"]').innerText()).trim() === 'Full' && (await pbSec.locator('select[aria-label="Playbook default page size"]').inputValue()) === 'a4' && (await pbSec.locator('select[aria-label="Playbook default margins"]').inputValue()) === 'standard' && (await pbSec.locator('select[aria-label="Playbook default print style"]').inputValue()) === 'color' && (await pbSec.locator('select[aria-label="Playbook default assumption depth"]').inputValue()) === 'full', 'Playbook defaults start Full/A4/standard/colour/full assumptions');
    assert((await pbSec.locator('.settings-section-row input:checked').count()) === 8, 'Playbook 8/11 default sections on');
    await pbSec.locator('[aria-label="Playbook default preset"] button', { hasText: 'Compact' }).click();
    await pbSec.locator('select[aria-label="Playbook default page size"]').selectOption('letter');
    await pbSec.locator('select[aria-label="Playbook default margins"]').selectOption('narrow');
    await pbSec.locator('select[aria-label="Playbook default print style"]').selectOption('ink');
    await pbSec.locator('select[aria-label="Playbook default assumption depth"]').selectOption('summary');
    await pbSec.locator('label.settings-check', { hasText: 'Include config in JSON export' }).locator('input').check();
    await pbSec.locator('input[aria-label="Include Build notes & optimizer record by default"]').check();
    await pbSec.locator('button[aria-label="Move Summary & legality down"]').click();
    await page.waitForTimeout(220);
    let pbStored = await readStorageJson(page, PLAYBOOK_CONFIG_GLOBAL_KEY);
    assert(pbStored && pbStored.preset === 'compact' && pbStored.pageSize === 'letter' && pbStored.margins === 'narrow' && pbStored.colorMode === 'ink' && pbStored.assumptions === 'summary' && pbStored.includeConfigInJson === true, `Playbook defaults persisted: ${JSON.stringify({ preset: pbStored?.preset, pageSize: pbStored?.pageSize, margins: pbStored?.margins, colorMode: pbStored?.colorMode, assumptions: pbStored?.assumptions, includeConfigInJson: pbStored?.includeConfigInJson })}`);
    assert(pbStored.sections.includes('notes') && pbStored.sections[0] === 'overview' && pbStored.sections[1] === 'summary', `Playbook section order/toggle stored: ${pbStored.sections.join(', ')}`);
    assert((await readStorageJson(page, PLAYBOOK_DEFAULTS_KEY))?.join(',') === pbStored.sections.join(','), 'legacy Playbook defaults sections mirror saved order');
    await pbSec.locator('button[aria-label="Move Summary & legality up"]').click();
    await page.waitForTimeout(200);
    pbStored = await readStorageJson(page, PLAYBOOK_CONFIG_GLOBAL_KEY);
    assert(pbStored.sections[0] === 'summary' && pbStored.sections.includes('notes'), 'Playbook section reorder restores Summary first');

    // Optimizer defaults: preset/gear/fusion/partner/stage/spec/moves/bounds + named preset save/load/delete.
    const optSec = page.locator('#settings-sec-optimizer');
    assert((await optSec.locator('select[aria-label="Optimizer goal preset"]').inputValue()) === 'balanced' && (await optSec.locator('select[aria-label="Optimizer gear policy"]').inputValue()) === 'free' && (await optSec.locator('select[aria-label="Optimizer fusion policy"]').inputValue()) === 'prefer', 'Optimizer defaults start Balanced/free/prefer');
    assert((await optSec.locator('.settings-check-grid input[type="checkbox"]:checked').count()) >= 9, 'Optimizer move toggles all on by default');
    await optSec.locator('select[aria-label="Optimizer goal preset"]').selectOption('safe');
    await optSec.locator('select[aria-label="Optimizer gear policy"]').selectOption('upgrade');
    await optSec.locator('select[aria-label="Optimizer fusion policy"]').selectOption('require-all');
    await optSec.locator('select[aria-label="Optimizer partner pool scope"]').selectOption('any');
    await optSec.locator('select[aria-label="Optimizer stage caps preset"]').selectOption('mid');
    await optSec.locator('select[aria-label="Optimizer specialization mode"]').selectOption('choose');
    await optSec.locator('label.settings-check').filter({ hasText: 'Cards & Guilds' }).locator('input').uncheck();
    await optSec.locator('label.settings-check').filter({ hasText: 'Soft acquisition cost' }).locator('input').check();
    await optSec.locator('label.settings-check').filter({ hasText: 'Hard Realm Depth filter' }).locator('input').check();
    await optSec.locator('input[aria-label="Hard Realm Depth cap"]').fill('111');
    await optSec.locator('input[aria-label="Hard Realm Depth cap"]').press('Tab');
    await optSec.locator('label.settings-check').filter({ hasText: 'Max acquisition cost filter' }).locator('input').check();
    await optSec.locator('input[aria-label="Max acquisition cost"]').fill('2222');
    await optSec.locator('input[aria-label="Max acquisition cost"]').press('Tab');
    await page.waitForTimeout(220);
    const optStored = await readStorageJson(page, OPTIMIZE_CONFIG_GLOBAL_KEY);
    assert(optStored && optStored.preset === 'safe' && optStored.gearPolicy === 'upgrade' && optStored.fusionPolicy === 'require-all' && optStored.partnerPoolScope === 'any' && optStored.stageId === 'mid' && optStored.specMode === 'choose' && optStored.moves.cards === false && optStored.softCost === true && optStored.hardRdEnabled === true && optStored.hardRd === 111 && optStored.maxCostEnabled === true && optStored.maxCost === 2222, `Optimizer global config persisted: ${JSON.stringify({ preset: optStored?.preset, gear: optStored?.gearPolicy, fusion: optStored?.fusionPolicy, partner: optStored?.partnerPoolScope, stage: optStored?.stageId, spec: optStored?.specMode, cards: optStored?.moves?.cards, soft: optStored?.softCost, hardRd: optStored?.hardRd, maxCost: optStored?.maxCost })}`);
    assert(optStored.sim.horizon === 7 && optStored.sim.gearMode === 'max', 'Optimizer global config carries current Sim defaults snapshot');
    await optSec.locator('input[aria-label="Optimizer preset name"]').fill('Smoke Global Preset');
    await optSec.locator('button', { hasText: 'Save global as preset' }).click();
    await page.waitForSelector('.settings-preset-row');
    assert(/Smoke Global Preset/.test(norm(await optSec.locator('.settings-preset-list').innerText())), 'named optimizer preset saved');
    await optSec.locator('select[aria-label="Optimizer gear policy"]').selectOption('free');
    await optSec.locator('.settings-preset-row button', { hasText: /^Load$/ }).click();
    await page.waitForTimeout(200);
    assert((await optSec.locator('select[aria-label="Optimizer gear policy"]').inputValue()) === 'upgrade', 'loading named preset restores global config');
    await optSec.locator('.settings-preset-row button', { hasText: /Delete/ }).click();
    await optSec.locator('.settings-confirm-inline button', { hasText: /^Delete$/ }).click();
    await page.waitForTimeout(200);
    assert((await optSec.locator('.settings-preset-row').count()) === 0 && /No saved optimizer presets yet/.test(norm(await optSec.innerText())), 'named preset deleted via inline confirm');
    assert(!(await optSec.locator('input[aria-label="Search effort"], input[aria-label="Time budget"]').count()), 'Optimizer defaults expose no effort/time-budget fields');

    // Advisor defaults: scope, modeled-only, hidden category.
    const advSec = page.locator('#settings-sec-advisor');
    assert((await advSec.locator('select[aria-label="Advisor default scope"]').inputValue()) === 'all' && !(await advSec.locator('label.settings-check', { hasText: 'Modeled & rules only' }).locator('input').isChecked()), 'Advisor defaults start all scope / heuristic visible');
    await advSec.locator('select[aria-label="Advisor default scope"]').selectOption('team');
    await advSec.locator('label.settings-check', { hasText: 'Modeled & rules only' }).locator('input').check();
    await advSec.locator('.settings-check-grid label.settings-check').first().locator('input').uncheck();
    await page.waitForTimeout(200);
    const advStored = await readStorageJson(page, ADVISOR_PREFS_KEY);
    assert(advStored && advStored.scope === 'team' && advStored.modeledOnly === true && advStored.hiddenCategories.length === 1, `Advisor prefs persisted: ${JSON.stringify(advStored)}`);

    // Data tools breakdown + clearable groups.
    const toolsSec = page.locator('#settings-sec-tools');
    assert((await toolsSec.locator('.settings-breakdown-table tbody tr').count()) === 10, 'Data tools storage breakdown lists 10 groups');
    assert(/Total .* 3 saved build/i.test(norm(await toolsSec.locator('.settings-breakdown-table tfoot').innerText())), `Data tools breakdown total shows 3 saved builds: ${norm(await toolsSec.locator('.settings-breakdown-table tfoot').innerText())}`);
    assert((await toolsSec.locator('.settings-tool-row').count()) === 8, 'Data tools exposes 7 clearable groups + sprite cache');
    assert(/optimizer/i.test(norm(await toolsSec.locator('[data-tool-group="optimizer"]').innerText())) && !/0 entries/.test(norm(await toolsSec.locator('[data-tool-group="optimizer"]').innerText())), 'Data tools reports stored optimizer entries');
    await closeSettings(page);

    // Page integration: Compare / Numbers / Optimize / Playbook / Advisor inherit globals without page writes.
    await gotoRoute(page, '/compare');
    await page.waitForSelector('.compare-page');
    await page.waitForFunction(() => document.querySelectorAll('.compare-chip').length === 3 && document.querySelectorAll('.compare-arena-col').length >= 3, null, { timeout: 30000 });
    await page.waitForTimeout(1200);
    assert(norm(await page.locator('.compare-set-mode').innerText()) === 'Custom set', `Compare uses saved custom scenario set: ${norm(await page.locator('.compare-set-mode').innerText())}`);
    const compareSummary = norm(await page.locator('.compare-settings-summary').innerText());
    assert(/11 turns/.test(compareSummary) && /Max gear/.test(compareSummary) && /Guild bonuses/.test(compareSummary), `Compare inherits custom base settings (11 turns / Max gear / Guild bonuses): ${compareSummary}`);
    assert((await readStorageJson(page, COMPARE_DEFAULTS_KEY))?.baseSettings?.horizon === 11, 'Compare page does not overwrite stored Compare defaults');

    await gotoRoute(page, `/build/${MAIN_BUILD.id}/numbers`);
    await page.waitForSelector('.numbers-page .numbers-hero');
    await page.waitForTimeout(500);
    await page.locator('.numbers-settings-trigger').click();
    await page.waitForSelector('.numbers-drawer');
    await page.waitForTimeout(200);
    assert((await page.locator('.numbers-drawer input[aria-label="Turns"]').inputValue()) === '7' && (await page.locator('.numbers-drawer select[aria-label="Gear assumed"]').inputValue()) === 'max', 'Numbers inherits Sim defaults (7 turns / Max gear)');
    await page.locator('.numbers-drawer-close').click();
    await page.waitForSelector('.numbers-drawer', { state: 'detached' });
    assert((await readStorageJson(page, SIM_OPTIONS_KEY)).horizon === 7, 'Numbers quick overrides do not overwrite global Sim defaults');

    await gotoRoute(page, `/build/${MAIN_BUILD.id}/optimize`);
    await page.waitForSelector('.optimize-page');
    await page.waitForTimeout(600);
    assert((await page.locator('.opt-config input[aria-label="Turns"]').inputValue()) === '7' && (await page.locator('.opt-config select[aria-label="Gear assumed"]').inputValue()) === 'max', 'Optimize inherits Sim horizon/gear defaults');
    assert((await page.locator('.opt-preset-row .chip.is-active').innerText()).trim() === 'Safe', `Optimize inherits goal preset Safe: ${await page.locator('.opt-preset-row .chip.is-active').innerText()}`);
    assert((await page.locator('select[aria-label="Fusion policy"]').inputValue()) === 'require-all' && (await page.locator('select[aria-label="Specialization mode"]').inputValue()) === 'choose', 'Optimize inherits fusion policy + specialization mode');
    await page.locator('details.opt-advanced > summary').click();
    await page.waitForTimeout(250);
    assert((await page.locator('select[aria-label="Gear replacement policy"]').inputValue()) === 'upgrade' && (await page.locator('select[aria-label="Stage preset"]').inputValue()) === 'mid' && (await page.locator('select[aria-label="Partner fusion pool"]').inputValue()) === 'any', 'Optimize advanced inherits gear policy/Stage preset/partner pool');
    assert(/Active caps:/.test(norm(await page.locator('.opt-caps-line').innerText())), 'Optimize inherited Mid Stage preset shows caps line');
    assert((await page.locator('.opt-moves input:checked').count()) === 8, 'Optimize inherits 8/9 move groups (Cards & Guilds off)');
    assert((await page.locator('.opt-config input[aria-label="Config preset name"]').count()) === 0 && (await page.locator('.opt-config button', { hasText: 'Save preset' }).count()) === 0, 'Optimize has no inline config preset save (managed in Settings)');
    assert(/Defaults live in Settings/i.test(norm(await page.locator('.opt-defaults-hint').first().innerText())), 'Optimize points global defaults/presets to Settings');
    assert((await readStorageJson(page, OPTIMIZE_CONFIG_GLOBAL_KEY))?.gearPolicy === 'upgrade', 'Optimize page visit does not overwrite global optimizer defaults');

    await gotoRoute(page, `/build/${MAIN_BUILD.id}/playbook`);
    await page.waitForSelector('.playbook-page .plan-page-sheet');
    await page.waitForTimeout(650);
    const pbClass = await page.locator('.playbook-page').getAttribute('class');
    assert(/pb-letter/.test(pbClass) && /pb-narrow/.test(pbClass) && /pb-ink/.test(pbClass), `Playbook inherits page size/margins/ink defaults: ${pbClass}`);
    assert(/^Compact/.test(norm(await page.locator('.pb-preset-chip.is-active').innerText())), 'Playbook inherits Compact default preset');
    assert(/Using the global default for this build/.test(norm(await page.locator('.pb-rail .pb-options-state').innerText())), 'Playbook reports using global default');
    assert((await page.locator('.pb-options-list input:checked').count()) === 9 && await page.locator('#pb-sec-notes').isChecked(), 'Playbook inherits 9/11 sections including Build notes');
    assert((await page.locator('.pb-rail select[aria-label="Assumption depth"]').inputValue()) === 'summary', 'Playbook inherits summary assumption depth');
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('.playbook-page .plan-page-sheet');
    await page.waitForTimeout(500);
    assert(/pb-letter/.test(await page.locator('.playbook-page').getAttribute('class')) && /Using the global default for this build/.test(norm(await page.locator('.pb-rail .pb-options-state').innerText())), 'Playbook defaults survive reload');

    await gotoRoute(page, `/build/${MAIN_BUILD.id}`);
    await page.waitForSelector('.wb-head');
    await waitSaved(page);
    await page.locator('#wb-tab-advisor').click();
    await page.waitForSelector('.wb-advisor .adv-stat', { timeout: 15000 });
    await page.waitForTimeout(300);
    assert(/Team/.test(norm(await page.locator('[aria-label="Filter advisor by scope"] .chip.is-active').innerText())), 'Advisor panel starts at Team scope from Settings');
    assert(/Modeled/.test(norm(await page.locator('[aria-label="Filter advisor by confidence"] .chip.is-active').innerText())), 'Advisor panel starts modeled-only from Settings');
    assert((await page.locator('.adv-stat.is-fix').getAttribute('aria-pressed')) === 'false', 'Advisor panel hides the category disabled in Settings');

    // Reopen Settings to verify persisted values, then data tools clearing + defaults reset.
    await gotoHome(page);
    await openSettings(page);
    assert((await page.locator('#settings-sec-sim input[aria-label="Turns / horizon"]').inputValue()) === '7' && (await page.locator('#settings-sec-sim select[aria-label="Gear assumed"]').inputValue()) === 'max', 'Sim defaults persist across reload/reopen');
    assert((await page.locator('#settings-sec-compare input[aria-label="Turns / horizon"]').inputValue()) === '11' && (await page.locator('#settings-sec-compare select[aria-label="Compare base settings mode"]').inputValue()) === 'custom', 'Compare defaults persist across reload/reopen');
    assert((await page.locator('#settings-sec-optimizer select[aria-label="Optimizer gear policy"]').inputValue()) === 'upgrade', 'Optimizer defaults persist across reload/reopen');
    assert((await page.locator('#settings-sec-advisor select[aria-label="Advisor default scope"]').inputValue()) === 'team', 'Advisor defaults persist across reload/reopen');

    const tools = page.locator('#settings-sec-tools');
    const clearToolGroup = async (groupId) => {
      const row = tools.locator(`.settings-tool-row[data-tool-group="${groupId}"]`);
      await row.locator('button').first().click();
      await row.locator('.settings-confirm-inline').waitFor();
      assert(/Clear all\?/.test(norm(await row.locator('.settings-confirm-inline').innerText())), `Data tools ${groupId} asks inline confirm`);
      await row.locator('.settings-confirm-inline button', { hasText: /^Clear$/ }).click();
      await page.waitForTimeout(250);
    };
    await clearToolGroup('playbook');
    assert((await readStorageJson(page, PLAYBOOK_CONFIG_GLOBAL_KEY)) == null && (await readStorageJson(page, PLAYBOOK_DEFAULTS_KEY)) == null, 'Clearing Playbook data group removes global defaults keys');
    assert((await page.locator('#settings-sec-playbook [aria-label="Playbook default preset"] button[aria-pressed="true"]').innerText()).trim() === 'Full', 'Clearing Playbook group refreshes its defaults UI');
    assert(/Cleared \d+ entr/.test(norm(await tools.locator('.settings-action-note').first().innerText())), 'Data tools reports cleared entry count');
    await clearToolGroup('compare');
    assert((await readStorageJson(page, COMPARE_DEFAULT_PICKS_KEY)) == null && (await readStorageJson(page, COMPARE_DEFAULT_SET_KEY)) == null && (await readStorageJson(page, COMPARE_DEFAULTS_KEY)) != null, 'Clearing Compare group removes saved picks/set but keeps base defaults');
    assert(await page.evaluate(() => !Object.keys(sessionStorage).some((k) => k.startsWith('atlas.compare.'))), 'Clearing Compare group clears Compare session keys');
    assert((await page.locator('#settings-sec-compare select[aria-label="Compare default scenario mode"]').inputValue()) === 'auto', 'Compare scenario mode returns to auto after clearing saved set');
    const spriteRow = tools.locator('.settings-tool-row[data-tool-group="sprites"]');
    await spriteRow.locator('button').first().click();
    await spriteRow.locator('.settings-confirm-inline').waitFor();
    await spriteRow.locator('.settings-confirm-inline button', { hasText: /^Clear cache$/ }).click();
    await page.waitForTimeout(350);
    assert(/sprite/i.test(norm(await tools.locator('.settings-action-note').last().innerText())), `Sprite cache clear reports status: ${norm(await tools.locator('.settings-action-note').last().innerText())}`);

    // Section reset buttons restore built-in defaults + clear keys.
    await page.locator('#settings-sec-sim .settings-reset-btn').click();
    await page.waitForTimeout(220);
    assert((await page.locator('#settings-sec-sim input[aria-label="Turns / horizon"]').inputValue()) === '5' && (await page.locator('#settings-sec-sim select[aria-label="Gear assumed"]').inputValue()) === 'benchmark' && (await page.evaluate(() => localStorage.getItem('siralim-atlas.replay.speed.v1'))) === null, 'Sim Reset restores 5 turns/benchmark/1x and removes stored keys');
    await page.locator('#settings-sec-optimizer .settings-reset-btn').click();
    await page.waitForTimeout(220);
    assert((await page.locator('#settings-sec-optimizer select[aria-label="Optimizer gear policy"]').inputValue()) === 'free' && (await readStorageJson(page, OPTIMIZE_CONFIG_GLOBAL_KEY)) == null && /Using built-in defaults/.test(norm(await page.locator('#settings-sec-optimizer').innerText())), 'Optimizer Reset restores built-in defaults and clears global config');
    await page.locator('#settings-sec-compare .settings-reset-btn').click();
    await page.waitForTimeout(220);
    assert((await page.locator('#settings-sec-compare select[aria-label="Compare base settings mode"]').inputValue()) === 'sim' && (await readStorageJson(page, COMPARE_DEFAULTS_KEY)) == null && /Compare defaults reset/.test(norm(await page.locator('#settings-sec-compare').innerText())), 'Compare Reset restores Sim base + auto and removes defaults key');
    await page.locator('#settings-sec-advisor .settings-reset-btn').click();
    await page.waitForTimeout(220);
    assert((await page.locator('#settings-sec-advisor select[aria-label="Advisor default scope"]').inputValue()) === 'all' && !(await page.locator('#settings-sec-advisor label.settings-check', { hasText: 'Modeled & rules only' }).locator('input').isChecked()) && (await readStorageJson(page, ADVISOR_PREFS_KEY)) == null, 'Advisor Reset restores built-in prefs');
    await closeSettings(page);
    await shot(page, '18k-settings-hub', false);
    ok('Settings hub: 9 sections + trimmed effort controls, Data backup export/invalid/preview-cancel/reset-cancel, App version 3.0.0/update check, shortcuts, Sim/Compare/Playbook/Optimizer/Advisor defaults + named preset CRUD, Data tools breakdown/group clears/sprite clear, section resets, and Compare/Numbers/Optimize/Playbook/Advisor inheritance + persistence');
    await context.close();

    // Import backup replace (separate clean context).
    {
      const { context: ictx, page: ip } = await newPage({ width: 1440, height: 1000 }, { seedBuilds: [MAIN_BUILD] });
      await gotoHome(ip);
      await ip.waitForSelector('.build-card');
      await ip.locator('.topbar-settings').click();
      await ip.waitForSelector('.settings-sheet');
      await ip.waitForTimeout(250);
      const backupPayload = {
        format: 'siralim-atlas-backup', version: 1, exportedAt: new Date().toISOString(), appVersion: '3.0.0',
        builds: [ALPHA_BUILD],
        prefs: {
          [SIM_OPTIONS_KEY]: JSON.stringify({ ...simStored, horizon: 9, gearMode: 'max' }),
        },
      };
      await ip.locator('input[aria-label="Choose backup file"]').setInputFiles({
        name: 'smoke-import-backup.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backupPayload)),
      });
      await ip.waitForSelector('.settings-preview');
      const pv = norm(await ip.locator('.settings-preview').innerText());
      assert(/smoke-import-backup\.json/.test(pv) && /1 build/.test(pv) && /Importing replaces all local builds and preferences/.test(pv), `Import preview summarizes backup: ${pv.slice(0, 200)}`);
      const reload = ip.waitForEvent('load', { timeout: 10000 }).catch(() => null);
      await ip.locator('.settings-preview button', { hasText: 'Replace local data' }).click();
      await reload;
      await ip.waitForLoadState('networkidle');
      await ip.waitForSelector('.home', { timeout: 10000 });
      await ip.waitForTimeout(300);
      const importedBuilds = await readStorageJson(ip, STORE_KEY);
      assert(Array.isArray(importedBuilds) && importedBuilds.length === 1 && importedBuilds[0].name === ALPHA_BUILD.name, 'Import replaces local builds with backup build');
      assert((await ip.locator('.build-card').count()) === 1 && norm(await ip.locator('.build-card').innerText()).includes(ALPHA_BUILD.name), 'Imported build renders on Home');
      const importedSim = await readStorageJson(ip, SIM_OPTIONS_KEY);
      assert(importedSim && importedSim.horizon === 9 && importedSim.gearMode === 'max', 'Import restores backup preferences');
      await ictx.close();
    }

    // Reset local data confirmation (separate clean context without seed init script).
    {
      const { context: rctx, page: rp } = await newPage({ width: 1440, height: 1000 });
      await gotoHome(rp);
      await rp.evaluate((builds) => {
        localStorage.setItem('siralim-atlas.builds.v1', JSON.stringify(builds));
      }, [MAIN_BUILD, ALPHA_BUILD]);
      await rp.reload({ waitUntil: 'networkidle' });
      await rp.waitForSelector('.build-card');
      await rp.locator('.topbar-settings').click();
      await rp.waitForSelector('.settings-sheet');
      await rp.waitForTimeout(250);
      await rp.locator('.settings-danger-row button').click();
      await rp.waitForSelector('.modal-card');
      const reload = rp.waitForEvent('load', { timeout: 10000 }).catch(() => null);
      await rp.locator('.modal-card button', { hasText: 'Delete local data' }).click();
      await reload;
      await rp.waitForLoadState('networkidle');
      await rp.waitForSelector('.home', { timeout: 10000 });
      await rp.waitForTimeout(300);
      const afterReset = await readStorageJson(rp, STORE_KEY);
      assert(afterReset == null || (Array.isArray(afterReset) && afterReset.length === 0), 'Confirming reset clears saved builds');
      assert((await rp.locator('.build-card').count()) === 0 && (await rp.locator('.home-empty').count()) === 1 && /No builds yet/.test(norm(await rp.locator('.home-empty').innerText())), 'Reset returns to fresh empty Home');
      assert(/Builds/.test(norm(await rp.locator('.home-tab.is-active').innerText())), 'Reset Home defaults back to Builds');
      await rctx.close();
    }
    ok('Settings backup import replaces builds/prefs and reset confirmation clears all local data back to fresh Home');
  }

  // ---------------------------------------------------------------- removed Atlas guides + legacy redirects
  if (want('guides')) {
    const { context, page } = await newPage({ width: 1440, height: 1000 }, { seedBuilds: [MAIN_BUILD, ALPHA_BUILD, BETA_BUILD] });
    await gotoHome(page);
    await page.waitForSelector('.build-card');
    assert((await page.locator('.home-tab').allInnerTexts()).map((t) => norm(t).split(' ')[0]).join('|') === 'Builds|Shared', 'Home has only Builds + Shared tabs (no Guides tab)');
    assert((await page.locator('.atlas-row, .home-tutorial-card, .guide-page, .home-guides-link, a[href*="#/guides"]').count()) === 0, 'removed Atlas guide surfaces absent from Home');
    assert(!/\bGuides?\b/.test(norm(await page.locator('.home-head-actions').innerText())), 'Home toolbar has no Guides action');
    assertNoBannedVisible(await page.locator('.home').innerText(), 'Home without guides');

    for (const route of ['/guides', '/guides/hell-knight-infernal-vanguard', '/guides/hell-knight-infernal-vanguard/early']) {
      await gotoRoute(page, route);
      await page.waitForSelector('.home', { timeout: 10000 });
      await page.waitForTimeout(200);
      assert(new URL(page.url()).hash === '#/' || new URL(page.url()).hash === '', `${route} redirects to Home: ${page.url()}`);
      assert((await page.locator('.guide-page, .guide-head, .guide-stepper, .guide-loadout, .guide-save-stage').count()) === 0, `${route} does not render retired guide UI`);
      assert((await page.locator('.home-tab.is-active').innerText()).includes('Builds'), `${route} lands on Builds tab`);
    }
    await gotoRoute(page, '/?tab=guides');
    await page.waitForSelector('.home');
    await page.waitForTimeout(250);
    assert((await page.locator('.home-tab.is-active').innerText()).includes('Builds') && (await page.locator('.atlas-row').count()) === 0, 'legacy ?tab=guides falls back to Builds tab with no Atlas rows');

    await gotoRoute(page, '/submit');
    await page.waitForSelector('.home', { timeout: 10000 });
    assert(new URL(page.url()).hash === '#/' || new URL(page.url()).hash === '', `/submit redirects to Home: ${page.url()}`);
    await gotoRoute(page, '/data');
    await page.waitForSelector('.codex-data', { timeout: 10000 });
    assert(/#\/codex\?tab=data/.test(page.url()), `/data redirects to Codex Data tab: ${page.url()}`);
    assert((await page.locator('.codex-tab').count()) === 13, 'Codex keeps 13 tabs after legacy /data redirect');
    await gotoRoute(page, '/no-such-legacy-route');
    await page.waitForSelector('.home', { timeout: 10000 });
    assert(new URL(page.url()).hash === '#/' || new URL(page.url()).hash === '', `unknown route redirects Home: ${page.url()}`);
    ok('Removed Atlas guides: Home only Builds/Shared with no guide surfaces, /guides* + /?tab=guides + /submit redirect Home, /data redirects Codex?tab=data, unknown routes Home');
    await context.close();
  }

  // ---------------------------------------------------------------- App shell: palette, workspace bar, lazy Codex fallback
  if (want('shell')) {
    const { context, page } = await newPage({ width: 1440, height: 1000 }, { seedBuilds: [MAIN_BUILD, ALPHA_BUILD] });
    await gotoHome(page);
    await page.waitForSelector('.build-card');
    const initialResources = await page.evaluate(() => performance.getEntriesByType('resource').map((r) => r.name));
    assert(!initialResources.some((u) => /\/assets\/(CodexPage|TutorialPage|GuidePage|PlaybookPage|OptimizePage|ComparePage|UpgradePage|NumbersPage|WorkbenchPage|SubmitPage|FusionPage|DataPage)-/.test(u)), `Home does not eagerly load lazy route chunks (${initialResources.filter((u) => u.includes('/assets/')).map((u) => u.split('/assets/')[1]).join(', ')})`);

    const topnav = (await page.locator('.topnav-link').allInnerTexts()).map((t) => norm(t).toUpperCase());
    assert(topnav.join('|') === 'BUILDS|COMPARE|CODEX', `desktop top nav has 3 links: ${topnav.join(' | ')}`);
    const topbarH = Math.round((await page.locator('.topbar').boundingBox()).height);
    assert(topbarH === 36 && await page.locator('.topbar').evaluate((el) => getComputedStyle(el).position) === 'sticky', `topbar is 36px sticky (${topbarH}px)`);
    const footerLinks = (await page.locator('.footer-link').allInnerTexts()).map(norm);
    assert(footerLinks.join('|') === 'GitHub|Releases|Siralim Wiki', `footer has 3 links GitHub/Releases/Siralim Wiki: ${footerLinks.join(' | ')}`);
    const paletteTool = page.locator('.topbar-tool.cmdk-trigger');
    assert((await paletteTool.getAttribute('aria-label')) === 'Search and jump (Ctrl+K)' && (await paletteTool.locator('.kbd').allInnerTexts()).map(norm).join(' ') === 'Ctrl K', 'palette tool exposes accessible label + Ctrl K hint');
    assert((await page.locator('.topbar-settings').getAttribute('aria-label')) === 'Settings', 'topbar Settings gear exposed');

    // Command palette empty state: Jump to (3 pages), Commands, Recent builds; no Guides.
    await page.keyboard.press('Control+k');
    await page.waitForSelector('.cmdk-panel[role="dialog"]');
    await page.waitForTimeout(220);
    assert((await page.locator('.cmdk-panel').getAttribute('aria-label')) === 'Command palette', 'Ctrl+K opens Command palette dialog');
    assert(await page.locator('.cmdk-input').evaluate((el) => document.activeElement === el), 'command palette focuses its input');
    assert((await page.locator('.cmdk-input').getAttribute('aria-label')) === 'Search pages, builds, creatures, traits, spells', `palette input aria-label: ${await page.locator('.cmdk-input').getAttribute('aria-label')}`);
    const emptyGroups = (await page.locator('.cmdk-group-label').allInnerTexts()).map((t) => norm(t).toLowerCase());
    assert(emptyGroups.includes('jump to') && emptyGroups.includes('commands') && emptyGroups.includes('recent builds'), `empty palette groups Jump to/Commands/Recent builds: ${emptyGroups.join(' | ')}`);
    assert(!emptyGroups.some((t) => /guide/i.test(t)), 'palette empty state has no Guides group');
    const emptyRowsText = (await page.locator('.cmdk-row').allInnerTexts()).map(norm);
    assert(emptyRowsText.some((t) => /^Builds /.test(t)) && emptyRowsText.some((t) => /^Compare /.test(t)) && emptyRowsText.some((t) => /^Codex /.test(t)), `palette pages list Builds/Compare/Codex: ${emptyRowsText.slice(0, 5).join(' | ')}`);
    assert(!emptyRowsText.some((t) => /Tutorial|Guides|Data|Submit/i.test(t)), 'palette initial rows exclude retired Tutorial/Guides/Data/Submit pages');
    assert(emptyRowsText.some((t) => /^New build /.test(t)) && emptyRowsText.some((t) => /^Import build /.test(t)), `palette commands include New build + Import build: ${emptyRowsText.slice(0, 8).join(' | ')}`);
    assert((await page.locator('.cmdk-row .cmdk-ico > *').count()) >= (await page.locator('.cmdk-row').count()), 'every initial palette row renders an icon');
    await shot(page, '18h-command-palette', false);

    await page.locator('.cmdk-input').fill('burning');
    await page.waitForFunction(() => document.querySelectorAll('.cmdk-row').length >= 5, null, { timeout: 5000 });
    await page.waitForTimeout(250);
    const burningGroups = (await page.locator('.cmdk-group-label').allInnerTexts()).map((t) => norm(t).toLowerCase());
    assert(!burningGroups.some((t) => /guide/i.test(t)), `burning search has no Atlas guides group: ${burningGroups.join(' | ')}`);
    for (const expected of ['creatures', 'traits', 'spells', 'relics', 'perks', 'status effects']) {
      assert(burningGroups.includes(expected), `burning results include ${expected}: ${burningGroups.join(' | ')}`);
    }
    assert((await page.locator('.cmdk-row .obs-hl').count()) >= 3, 'burning results highlight matches');
    assert((await page.locator('.cmdk-row .sprite').count()) >= 1 && (await page.locator('.cmdk-row .gi-img').count()) >= 1, 'burning results use creature sprites and game icons');
    await page.keyboard.press('Escape');
    await page.waitForSelector('.cmdk-layer', { state: 'detached' });
    assert(new URL(page.url()).hash === '#/' || new URL(page.url()).hash === '', 'Escape closes palette without navigating');

    // Hell Knight search returns Perks (no guides), Enter opens the Codex perk detail.
    await paletteTool.click();
    await page.waitForSelector('.cmdk-panel');
    await page.locator('.cmdk-input').fill('hell knight');
    await page.waitForFunction(() => (document.querySelectorAll('.cmdk-group-label').length >= 1 && document.querySelector('.cmdk-row.is-active')?.textContent?.includes('Hell Knight')), null, { timeout: 5000 });
    await page.waitForTimeout(250);
    const hellGroups = (await page.locator('.cmdk-group-label').allInnerTexts()).map((t) => norm(t).toLowerCase());
    assert(hellGroups.includes('perks') && !hellGroups.some((t) => /guide/i.test(t)), `hell knight results are Perks only (no guides): ${hellGroups.join(' | ')}`);
    const hellRows = norm(await page.locator('.cmdk-body').innerText());
    assert(/Hell Knight/i.test(hellRows) && (await page.locator('.cmdk-row .obs-hl').count()) >= 2, 'hell knight results highlight matched text');
    assert((await page.locator('.cmdk-row .cmdk-ico .gi, .cmdk-row .cmdk-ico svg').count()) >= 2, 'hell knight result rows render icons');
    assert(/\d+ results?$/.test(norm(await page.locator('.cmdk-foot-meta').innerText())), `palette footer reports result count: ${norm(await page.locator('.cmdk-foot-meta').innerText())}`);
    await page.keyboard.press('Enter');
    await page.waitForSelector('.codex-page', { timeout: 10000 });
    await page.waitForSelector('.codex-modal', { timeout: 10000 });
    await page.waitForTimeout(300);
    assert(/#\/codex\?.*tab=perks/.test(page.url()) && /entry=perk/.test(page.url()), `Enter opens the Hell Knight perk deep link: ${page.url()}`);
    assert(/Hell Knight/i.test(norm(await page.locator('.codex-modal').innerText())), 'Enter opens the Codex perk detail sheet');
    await page.waitForSelector('.cmdk-layer', { state: 'detached' });
    await page.keyboard.press('Escape');
    await page.waitForSelector('.codex-modal', { state: 'detached' });

    // "Open settings" command opens Settings and closes palette.
    await page.keyboard.press('Control+k');
    await page.waitForSelector('.cmdk-panel');
    await page.locator('.cmdk-input').fill('open settings');
    await page.waitForFunction(() => document.querySelector('.cmdk-row.is-active')?.textContent?.includes('Open settings'), null, { timeout: 5000 });
    await page.keyboard.press('Enter');
    await page.waitForSelector('.settings-sheet[role="dialog"]');
    await page.waitForTimeout(250);
    assert((await page.locator('.cmdk-panel').count()) === 0, 'Open settings command closes the palette');
    await closeSettings(page);

    // Redirects: removed /guides, /submit -> Home; /data -> Codex Data; unknown -> Home.
    for (const route of ['/guides/hell-knight-infernal-vanguard/endgame', '/submit']) {
      await gotoRoute(page, route);
      await page.waitForSelector('.home', { timeout: 10000 });
      assert(new URL(page.url()).hash === '#/' || new URL(page.url()).hash === '', `${route} redirects to Home: ${page.url()}`);
    }
    await gotoRoute(page, '/data');
    await page.waitForSelector('.codex-data', { timeout: 10000 });
    assert(/#\/codex\?tab=data/.test(page.url()), `/data redirects to Codex Data tab: ${page.url()}`);
    await gotoRoute(page, '/no-such-route');
    await page.waitForSelector('.home', { timeout: 10000 });
    assert(new URL(page.url()).hash === '#/' || new URL(page.url()).hash === '', `unknown route redirects Home: ${page.url()}`);

    // Build workspace shell: topbar static, 34px sticky workspace bar with 6 tabs, no footer/mobile nav.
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
    assert(buildShell.topbarBuild && buildShell.topbarPos === 'static' && buildShell.navPos === 'sticky' && buildShell.navH === 34, `build route scrolls topbar away and pins 34px workspace bar: ${JSON.stringify(buildShell)}`);
    assert(buildShell.footerCount === 0 && buildShell.mobileNavCount === 0 && buildShell.mainBuildClass, 'build workspace omits site footer + mobile nav');
    assert((await page.locator('.wb-name-input').inputValue()) === MAIN_BUILD.name && (await page.locator('.build-nav .wb-head').count()) === 1 && (await page.locator('.build-nav-tab').count()) === 6, 'workspace bar merges build header + 6 tabs');
    const shellBuildTabs = (await page.locator('.build-nav-tab').allInnerTexts()).map(norm);
    assert(shellBuildTabs.join('|') === 'Edit|Numbers|Optimize|Upgrade|Playbook|Compare', `workspace bar tabs: ${shellBuildTabs.join(' | ')}`);
    assert((await page.locator('.build-nav-tab.is-active').innerText()).trim() === 'Edit' && (await page.locator('.build-nav-tab.is-active').count()) === 1, 'Edit tab is active on /build/:id');
    ok('Shell: 36px sticky topbar/3 links/footer 3 links, lazy Home chunks, command palette pages/commands/search/burning sprites/hell knight perk Enter/open settings/no guides, legacy redirects, static topbar + 34px sticky 6-tab workspace bar');
    await context.close();

    // Lazy route fallback while holding the Codex chunk (direct Codex Data route).
    {
      const { context: fctx, page: fallbackPage } = await newPage({ width: 1440, height: 1000 });
      let releaseCodex;
      const codexGate = new Promise((resolve) => { releaseCodex = resolve; });
      let codexIntercepted = false;
      await fctx.route(/\/assets\/CodexPage-.*\.js$/, async (route) => {
        codexIntercepted = true;
        await codexGate;
        await route.continue();
      });
      await fallbackPage.goto(`${BASE}#/codex?tab=data`, { waitUntil: 'domcontentloaded' });
      await fallbackPage.waitForSelector('.route-fallback', { timeout: 8000 });
      assert(codexIntercepted, 'holding the CodexPage chunk intercepted the lazy route load');
      assert(await fallbackPage.locator('.route-fallback').isVisible(), 'RouteFallback is visible while lazy chunk loads');
      assert((await fallbackPage.locator('.route-fallback').getAttribute('role')) === 'status' && (await fallbackPage.locator('.route-fallback').getAttribute('aria-label')) === 'Loading view', 'RouteFallback exposes role=status + Loading view label');
      const fallbackText = norm(await fallbackPage.locator('.route-fallback').innerText());
      assert(fallbackText.includes('Siralim Atlas') && /Loading view/i.test(fallbackText), `RouteFallback is branded + concise: ${fallbackText}`);
      assert((await fallbackPage.locator('.route-fallback .route-fallback-mark svg').count()) === 1 && (await fallbackPage.locator('.route-fallback .route-fallback-mark .rf-orbit').count()) >= 1 && (await fallbackPage.locator('.route-fallback-bar').count()) === 1, 'RouteFallback renders sigil svg + orbit + progress bar');
      assert(await fallbackPage.locator('.topbar').isVisible() && await fallbackPage.locator('.site-footer').isVisible(), 'shell topbar + footer remain mounted during route fallback');
      await fallbackPage.screenshot({ path: path.join(OUT, '18g-shell-route-fallback.png'), fullPage: false });
      releaseCodex();
      await fallbackPage.waitForSelector('.codex-data', { timeout: 10000 });
      assert((await fallbackPage.locator('.route-fallback').count()) === 0, 'RouteFallback clears after the chunk resolves');
      assert(/#\/codex\?tab=data/.test(fallbackPage.url()), `Codex Data route stays on #/codex?tab=data: ${fallbackPage.url()}`);
      const afterResources = await fallbackPage.evaluate(() => performance.getEntriesByType('resource').map((r) => r.name));
      assert(afterResources.some((u) => /\/assets\/CodexPage-.*\.js$/.test(u)), 'CodexPage chunk loads on demand');
      assert(!afterResources.some((u) => /\/assets\/(DataPage|GuidePage|FusionPage)-/.test(u)), 'removed DataPage/GuidePage/FusionPage chunks are not loaded');
      await fctx.close();
    }
    ok('Lazy route fallback: #/codex?tab=data holds CodexPage chunk -> branded RouteFallback with sigil/bar/shell -> loads Codex Data, no removed DataPage/GuidePage/FusionPage chunks');
  }

  // ---------------------------------------------------------------- Tutorial (dynamic structure, player, chapters, transcript, deep links)
  if (want('tutorial')) {
    const { context, page } = await newPage(
      { width: 1440, height: 1000 },
      {
        initScript: () => {
          window.__smokePlayCalls = 0;
          if (window.HTMLMediaElement?.prototype) {
            window.HTMLMediaElement.prototype.play = function smokePlay() {
              window.__smokePlayCalls += 1;
              return Promise.resolve();
            };
          }
        },
      },
    );
    await gotoRoute(page, '/tutorial');
    await page.waitForSelector('.tutorial-page');
    await page.waitForTimeout(550);
    assert(page.url().includes('#/tutorial?cut=highlight'), `Tutorial canonical default cut URL: ${page.url()}`);
    const tutHead = norm(await page.locator('.tut-head').innerText());
    assert(/Tutorial/i.test(tutHead) && /Two cuts .* music \+ captions/i.test(tutHead), `Tutorial heading/two-cut promise: ${tutHead.slice(0, 180)}`);
    const cutCards = page.locator('.tut-cuts .tut-cut-card');
    assert((await cutCards.count()) === 2, 'Tutorial renders two cut cards');
    const cutTexts = (await cutCards.allInnerTexts()).map(norm);
    assert(cutTexts.some((t) => /Feature Tour/.test(t) && /Quick tour/.test(t) && /\d+:\d{2}/.test(t)), `Feature Tour card: ${cutTexts[0]}`);
    assert(cutTexts.some((t) => /Complete Tutorial/.test(t) && /Full walkthrough/.test(t) && /\d+:\d{2}/.test(t)), `Complete Tutorial card: ${cutTexts[1]}`);
    assert((await page.locator('#cut-tab-highlight').getAttribute('aria-selected')) === 'true' && (await page.locator('#cut-tab-full').getAttribute('aria-selected')) === 'false', 'Feature Tour cut selected by default');

    const video = page.locator('video.tut-video');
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
    assert(videoFacts.controls && !videoFacts.autoplay && videoFacts.preload === 'metadata' && videoFacts.paused, `Tutorial video has controls, no autoplay, metadata preload, starts paused: ${JSON.stringify(videoFacts)}`);
    assert(videoFacts.cut === 'highlight' && Number(videoFacts.duration) > 0, `highlight cut data metadata: ${videoFacts.cut}/${videoFacts.duration}`);
    assert(/poster-highlight\.jpg$/.test(videoFacts.poster) && videoFacts.sources.length === 2 && videoFacts.sources.every((s) => s.type === 'video/mp4') && videoFacts.sources[0].src.includes('tutorial-highlight-1080p.mp4') && videoFacts.sources[1].src.includes('tutorial-highlight-720p.mp4'), `highlight poster + 1080p/720p sources: ${JSON.stringify(videoFacts.sources)}`);
    assert(videoFacts.trackKind === 'captions' && videoFacts.trackSrc.includes('tutorial-highlight.en.vtt') && videoFacts.trackLang === 'en' && videoFacts.trackDefault, 'English VTT caption track is default');
    const highlightDurationLabel = (() => {
      const total = Math.floor(Number(videoFacts.duration) + 1e-6);
      return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
    })();
    assert(cutTexts[0].includes(highlightDurationLabel), `highlight card duration matches player metadata (${highlightDurationLabel}): ${cutTexts[0]}`);
    assert((await page.locator('.tut-bigplay').count()) === 1 && (await page.locator('.tut-bigplay').getAttribute('aria-label')) === 'Play Feature Tour', 'large Play overlay labelled for Feature Tour');

    const highlightChapters = await page.locator('.tut-chapters .tut-chapter').evaluateAll((els) => els.map((li) => ({
      id: li.getAttribute('data-chapter-id'),
      title: (li.querySelector('.tut-chapter-title')?.textContent || '').replace(/\s+/g, ' ').trim(),
    })));
    assert(highlightChapters.length >= 6 && (await page.locator('.tut-rail .tut-rail-seg').count()) === highlightChapters.length, `highlight cut rail segments match chapter rows (${highlightChapters.length})`);
    assert(new Set(highlightChapters.map((c) => c.id)).size === highlightChapters.length && highlightChapters.every((c) => c.title.length > 2), `highlight chapter ids unique + titled: ${highlightChapters.map((c) => c.id).join(', ')}`);
    assert((await page.locator('.tut-chapters .tut-chapter.is-active').count()) === 1 && norm(await page.locator('.tut-now-title').innerText()) === highlightChapters[0].title, 'active chapter starts on the first chapter');
    assert(norm(await page.locator('.tut-now-time').innerText()) === '0:00', 'player clock starts at 0:00');
    assert((await page.locator('.tut-quick .tut-step').count()) === 5, 'Quick start lists 5 steps');
    assert((await page.locator('.tut-quick .tut-step').first().innerText()).length > 10, 'Quick start step has copy');
    const dlChips = page.locator('.tut-dls .tut-dl');
    const dlHrefs = await dlChips.evaluateAll((els) => els.map((el) => el.getAttribute('href') || ''));
    assert((await dlChips.allInnerTexts()).map(norm).join('|') === '1080p MP4|720p MP4|VTT|SRT', `highlight download chips: ${(await dlChips.allInnerTexts()).map(norm).join(' | ')}`);
    assert(dlHrefs[0].endsWith('tutorial-highlight-1080p.mp4') && dlHrefs[1].endsWith('tutorial-highlight-720p.mp4') && dlHrefs[2].endsWith('tutorial-highlight.en.vtt') && dlHrefs[3].endsWith('tutorial-highlight.en.srt'), `highlight download hrefs point at cut media: ${dlHrefs.join(' | ')}`);
    assert(dlHrefs[0] === videoFacts.sources[0].src && dlHrefs[1] === videoFacts.sources[1].src && dlHrefs[2] === videoFacts.trackSrc, 'download chip hrefs match player source/track paths');
    const tutorialHrefs = await page.locator('.tutorial-page a').evaluateAll((els) => els.map((el) => el.getAttribute('href') || ''));
    assert(!tutorialHrefs.some((h) => /#\/(?:guides|submit|data)(?:[\/?#]|$)/.test(h)), `tutorial links avoid retired guide/data/submit routes: ${tutorialHrefs.filter((h) => /#\//.test(h)).join(' | ')}`);
    assert(!/Atlas build guide/i.test(norm(await page.locator('.tut-quick').innerText())), 'quick start uses neutral current-app wording');
    await assertNoOverflow(page, 'tutorial desktop');

    // Transcript details collapsed by default; expands dynamically; chapter/timestamp seek.
    const transcript = page.locator('details.tut-transcript');
    assert(!(await transcript.evaluate((el) => el.open)), 'transcript starts collapsed');
    await transcript.locator('summary.tut-tx-summary').click();
    await page.waitForTimeout(280);
    assert(await transcript.evaluate((el) => el.open), 'transcript summary expands details');
    const transcriptSections = await page.locator('.tut-transcript-section').count();
    const transcriptLines = await page.locator('.tut-ts').count();
    assert(transcriptSections === highlightChapters.length && transcriptLines > 0, `highlight transcript renders sections per chapter + timestamp buttons (${transcriptSections} sections, ${transcriptLines} timestamps)`);
    const playsBeforeTranscript = await page.evaluate(() => window.__smokePlayCalls);
    const txSectionIndex = Math.min(2, transcriptSections - 1);
    await page.locator('.tut-transcript-section h3 button').nth(txSectionIndex).click();
    await page.waitForTimeout(280);
    const txChapterId = highlightChapters[txSectionIndex].id;
    assert(page.url().includes(`chapter=${encodeURIComponent(txChapterId)}`) && (await page.evaluate(() => window.__smokePlayCalls)) > playsBeforeTranscript, 'transcript chapter timestamp seeks + updates URL');
    await transcript.locator('summary.tut-tx-summary').click();
    await page.waitForTimeout(200);
    assert(!(await transcript.evaluate((el) => el.open)), 'second transcript summary click collapses it');

    // Chapter seek updates URL + title and keeps video paused with stubbed play (no autoplay).
    const seekIndex = Math.min(2, highlightChapters.length - 1);
    await page.locator('.tut-chapter-btn').nth(seekIndex).click();
    await page.waitForTimeout(280);
    assert(page.url().includes(`chapter=${encodeURIComponent(highlightChapters[seekIndex].id)}`), `chapter button updates deep-link URL: ${page.url()}`);
    assert(norm(await page.locator('.tut-now-title').innerText()) === highlightChapters[seekIndex].title, 'chapter seek activates matching chapter title');
    assert((await page.evaluate(() => window.__smokePlayCalls)) >= playsBeforeTranscript + 1, 'chapter seek asks the player to play');
    assert(await video.evaluate((v) => v.paused), 'video remains paused with stubbed play (no autoplay)');

    // Switch to Complete Tutorial, verify its metadata + media dynamically.
    await page.locator('#cut-tab-full').click();
    await page.waitForFunction(() => location.hash.includes('cut=full'), null, { timeout: 5000 });
    await page.waitForTimeout(300);
    assert(page.url().includes('cut=full') && (await page.locator('#cut-tab-full').getAttribute('aria-selected')) === 'true', 'Complete Tutorial cut becomes active');
    const fullVideo = page.locator('video.tut-video');
    const fullFacts = await fullVideo.evaluate((v) => ({
      cut: v.getAttribute('data-cut'), duration: v.getAttribute('data-duration'), poster: v.getAttribute('poster') || '',
      paused: v.paused,
      sources: Array.from(v.querySelectorAll('source')).map((s) => s.getAttribute('src') || ''),
      track: v.querySelector('track')?.getAttribute('src') || '',
    }));
    assert(fullFacts.cut === 'full' && Number(fullFacts.duration) > 0 && fullFacts.paused, `Complete Tutorial metadata + paused: ${JSON.stringify(fullFacts)}`);
    assert(/poster-full\.jpg$/.test(fullFacts.poster) && fullFacts.sources.some((s) => s.includes('tutorial-full-1080p.mp4')) && fullFacts.sources.some((s) => s.includes('tutorial-full-720p.mp4')) && fullFacts.track.includes('tutorial-full.en.vtt'), 'full cut loads full poster/MP4s/VTT assets');
    const fullChapters = await page.locator('.tut-chapters .tut-chapter').evaluateAll((els) => els.map((li) => ({
      id: li.getAttribute('data-chapter-id'),
      title: (li.querySelector('.tut-chapter-title')?.textContent || '').replace(/\s+/g, ' ').trim(),
    })));
    assert(fullChapters.length >= 6 && (await page.locator('.tut-rail .tut-rail-seg').count()) === fullChapters.length, `full cut rail segments match chapters (${fullChapters.length})`);
    const fullDurationLabel = (() => {
      const total = Math.floor(Number(fullFacts.duration) + 1e-6);
      return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
    })();
    assert(cutTexts[1].includes(fullDurationLabel), `full cut card duration matches metadata (${fullDurationLabel})`);
    const fullDlHrefs = await page.locator('.tut-dls .tut-dl').evaluateAll((els) => els.map((el) => el.getAttribute('href') || ''));
    assert((await page.locator('.tut-dls .tut-dl').allInnerTexts()).map(norm).join('|') === '1080p MP4|720p MP4|VTT|SRT' && fullDlHrefs[0].endsWith('tutorial-full-1080p.mp4') && fullDlHrefs[1].endsWith('tutorial-full-720p.mp4'), `full cut download chips link full assets: ${fullDlHrefs.join(' | ')}`);

    // Pick a shared chapter to verify cut switch keeps the active chapter mapping.
    const commonNonFirst = highlightChapters.slice(2).reverse().find((c) => fullChapters.some((f) => f.id === c.id));
    const sharedChapter = commonNonFirst ?? highlightChapters.slice(2).find((c) => fullChapters.some((f) => f.id === c.id)) ?? highlightChapters[0];
    const sharedInFull = fullChapters.find((f) => f.id === sharedChapter.id) ?? fullChapters[0];
    await page.locator(`.tut-chapter[data-chapter-id="${sharedInFull.id}"] .tut-chapter-btn`).click();
    await page.waitForFunction((chapterId) => location.hash.includes('cut=full') && location.hash.includes(`chapter=${chapterId}`), sharedInFull.id, { timeout: 5000 });
    await page.waitForTimeout(220);
    await page.locator('#cut-tab-highlight').click();
    await page.waitForFunction((title) => location.hash.includes('cut=highlight') && (document.querySelector('.tut-now-title')?.textContent || '').replace(/\s+/g, ' ').trim() === title, sharedChapter.title, { timeout: 5000 });
    assert(page.url().includes('cut=highlight') && norm(await page.locator('.tut-chapter.is-active .tut-chapter-title').innerText()) === sharedChapter.title, `cut switch keeps mapped chapter active (${sharedChapter.title})`);

    // Keyboard cut tabs: ArrowRight/ArrowLeft switches cuts and focuses the active tab.
    await page.locator('#cut-tab-highlight').focus();
    await page.keyboard.press('ArrowRight');
    await page.waitForFunction(() => location.hash.includes('cut=full'), null, { timeout: 5000 });
    await page.waitForTimeout(200);
    assert(page.url().includes('cut=full') && await page.locator('#cut-tab-full').evaluate((el) => document.activeElement === el), `ArrowRight switches to Complete Tutorial and focuses its tab (${page.url()})`);
    await page.keyboard.press('ArrowLeft');
    await page.waitForFunction(() => location.hash.includes('cut=highlight'), null, { timeout: 5000 });
    await page.waitForTimeout(200);
    assert(page.url().includes('cut=highlight') && await page.locator('#cut-tab-highlight').evaluate((el) => document.activeElement === el), `ArrowLeft returns to Feature Tour and focuses its tab (${page.url()})`);
    await shot(page, '18-tutorial-desktop', true);

    // Deep links: direct chapter, cross-cut chapter, legacy aliases, video remains paused.
    const deepChapter = fullChapters[Math.min(2, fullChapters.length - 1)];
    await gotoRoute(page, `/tutorial?cut=full&chapter=${encodeURIComponent(deepChapter.id)}`);
    await page.waitForSelector('.tutorial-page');
    await page.waitForTimeout(450);
    assert((await page.locator('#cut-tab-full').getAttribute('aria-selected')) === 'true' && norm(await page.locator('.tut-now-title').innerText()) === deepChapter.title, `deep link lands on Complete Tutorial chapter: ${deepChapter.title}`);
    assert((await page.locator('video.tut-video').getAttribute('data-cut')) === 'full' && await page.locator('video.tut-video').evaluate((v) => v.paused), 'deep-linked video stays paused');
    assert(!(await page.locator('.tut-transcript').evaluate((el) => el.open)), 'deep-linked page starts with transcript collapsed');
    const fullOnly = fullChapters.find((c) => !highlightChapters.some((h) => h.id === c.id));
    assert(!!fullOnly, `Complete Tutorial contains at least one chapter exclusive to it (${fullChapters.map((c) => c.id).join(', ')})`);
    await gotoRoute(page, `/tutorial?cut=highlight&chapter=${encodeURIComponent(fullOnly.id)}`);
    await page.waitForSelector('.tutorial-page');
    await page.waitForFunction((chapterId) => location.hash.includes('cut=full') && location.hash.includes(`chapter=${chapterId}`), fullOnly.id, { timeout: 5000 });
    assert((await page.locator('#cut-tab-full').getAttribute('aria-selected')) === 'true' && norm(await page.locator('.tut-now-title').innerText()) === fullOnly.title, 'cross-cut chapter deep link switches to Complete Tutorial and canonical URL');
    await gotoRoute(page, '/tutorial?cut=tour');
    await page.waitForSelector('.tutorial-page');
    await page.waitForFunction(() => location.hash.includes('cut=highlight'), null, { timeout: 5000 });
    assert(page.url().includes('cut=highlight') && (await page.locator('#cut-tab-highlight').getAttribute('aria-selected')) === 'true', 'legacy ?cut=tour alias canonicalizes to highlight');
    await gotoRoute(page, '/tutorial?cut=complete');
    await page.waitForSelector('.tutorial-page');
    await page.waitForFunction(() => location.hash.includes('cut=full'), null, { timeout: 5000 });
    assert(page.url().includes('cut=full') && (await page.locator('#cut-tab-full').getAttribute('aria-selected')) === 'true', 'legacy ?cut=complete alias canonicalizes to full');
    ok(`Tutorial: 2 cuts, paused video controls/metadata/two MP4 sources/VTT, ${highlightChapters.length}+${fullChapters.length} chapters/rail segments, 4 download chips, quick start, collapsed dynamic transcript (${transcriptSections} sections/${transcriptLines} timestamps), chapter/cut keyboard switch + deep/cross-cut/legacy links`);
    await context.close();
  }

  // ---------------------------------------------------------------- Upgrade: saved/shared/paste targets, diff cards, presets, apply/undo
  if (want('upgrade')) {
    const { context, page } = await newPage(
      { width: 1440, height: 1000 },
      { seedBuilds: [MAIN_BUILD, ALPHA_BUILD, PARTIAL_BUILD], sharedShard: SHARED_SHARD },
    );

    // Produce a real SA1 share code + import link from ALPHA via the Workbench share modal.
    await gotoRoute(page, `/build/${ALPHA_BUILD.id}`);
    await page.waitForSelector('.wb-head');
    await waitSaved(page);
    await page.locator('.wb-head-share').click();
    await page.waitForSelector('.modal-card .share-modal');
    await page.waitForTimeout(200);
    const alphaShareCode = await page.locator('.share-modal textarea[aria-label="Share code"]').inputValue();
    const alphaShareLink = await page.locator('.share-modal textarea[aria-label="Share link"]').inputValue();
    assert(alphaShareCode.startsWith('SA1') && alphaShareCode.length > 100 && alphaShareLink.includes(`#/import/${alphaShareCode.slice(0, 24)}`), 'Share modal yields SA1 code + import link for paste tests');
    await page.locator('.share-modal button', { hasText: 'Close' }).click();
    await page.waitForSelector('.modal-card', { state: 'detached' });

    await gotoRoute(page, `/build/${MAIN_BUILD.id}/upgrade`);
    await page.waitForSelector('.upgrade-page');
    await page.waitForTimeout(450);
    const targetSelect = page.locator('select[aria-label="Target saved or shared build"]');
    const targetGroups = await targetSelect.locator('optgroup').evaluateAll((els) => els.map((el) => el.label));
    assert(targetGroups.includes('Saved builds') && targetGroups.includes('Shared builds'), `Upgrade target offers Saved + Shared optgroups: ${targetGroups.join(' | ')}`);
    assert((await page.locator('.upgrade-empty').count()) === 1 && /Choose an upgrade target/.test(norm(await page.locator('.upgrade-empty').innerText())), 'Upgrade starts with Choose an upgrade target empty state');

    // Shared target: Approved Shared fixture.
    const frostValue = await targetSelect.locator('option').evaluateAll((opts) => {
      const hit = opts.find((o) => (o.textContent || '').includes('Smoke Frost Evoker'));
      return hit ? hit.getAttribute('value') : null;
    });
    assert(!!frostValue && frostValue.startsWith('shared:'), `Shared target option present: ${frostValue}`);
    await targetSelect.selectOption(String(frostValue));
    await page.waitForSelector('.up-diff');
    await page.waitForTimeout(550);
    assert((await page.locator('.up-target-summary').getAttribute('data-target-kind')) === 'shared', 'Shared target summary marked data-target-kind shared');
    const sharedSummary = norm(await page.locator('.up-target-summary').innerText());
    assert(/shared/i.test(sharedSummary) && sharedSummary.includes('Smoke Frost Evoker') && /Evoker/.test(sharedSummary) && /Legal/.test(sharedSummary), `Shared target summary: ${sharedSummary.slice(0, 220)}`);
    assert((await page.locator('.up-diff-card').count()) === 7 && (await page.locator('.up-grade-action, .upgrade-action').count()) > 0, `Shared target shows 7 diff cards + actions (${await page.locator('.upgrade-action').count()})`);
    await shot(page, '18d-upgrade-shared-target', false);

    // Saved target ALPHA → full diff cards, changes-only, slot filter, grouped collapsible actions, presets.
    await targetSelect.selectOption(`saved:${ALPHA_BUILD.id}`);
    await page.waitForSelector('.upgrade-preview-line');
    await page.waitForTimeout(550);
    assert((await page.locator('.up-target-summary').getAttribute('data-target-kind')) === 'saved', 'Saved target summary marked data-target-kind saved');
    const savedSummary = norm(await page.locator('.up-target-summary').innerText());
    assert(/saved/i.test(savedSummary) && savedSummary.includes('Smoke Cleric Ward') && /Cleric/.test(savedSummary) && /Legal/.test(savedSummary), `Saved target summary: ${savedSummary.slice(0, 220)}`);
    const diffMetadata = await page.locator('.up-diff-card').evaluateAll((els) => els.map((el) => ({
      key: el.getAttribute('data-slot-key'),
      changed: Number(el.getAttribute('data-changed')),
      label: (el.querySelector('h3')?.textContent || '').trim(),
    })));
    assert(diffMetadata.map((d) => d.key).join(',') === 'slot-1,slot-2,slot-3,slot-4,slot-5,slot-6,team', `7 diff cards Slot I–VI + Team: ${diffMetadata.map((d) => d.key).join(', ')}`);
    assert(diffMetadata.map((d) => d.label).join(',') === 'Slot I,Slot II,Slot III,Slot IV,Slot V,Slot VI,Team', `diff card labels: ${diffMetadata.map((d) => d.label).join(', ')}`);
    assert(diffMetadata.reduce((n, d) => n + d.changed, 0) > 0 && (await page.locator('.up-diff-field').count()) > diffMetadata.length, 'diff cards contain changed + unchanged fields');
    const totalActions = await page.locator('.upgrade-action').count();
    assert(totalActions > 0 && (await page.locator('.upgrade-action[data-checked="true"]').count()) === totalActions, `all ${totalActions} upgrade actions selected by default`);
    assert((await page.locator('[data-testid="selected-count"]').innerText()).replace(/\s+/g, ' ').trim() === `${totalActions} / ${totalActions} selected`, 'sticky apply bar shows all actions selected');
    const stickyBox = await page.locator('[data-testid="upgrade-apply-bar"]').evaluate((el) => ({ position: getComputedStyle(el).position, visible: el.getBoundingClientRect().height > 10 }));
    assert(stickyBox.position === 'sticky' && stickyBox.visible, `sticky apply bar is position sticky: ${JSON.stringify(stickyBox)}`);
    const presetLabels = (await page.locator('.up-preset').allInnerTexts()).map(norm);
    assert(presetLabels.join('|') === 'All|Non-destructive|Gear|Creatures+team|None', `Upgrade selection presets: ${presetLabels.join(' | ')}`);
    const warningText = norm(await page.locator('.upgrade-warning-strip').innerText());
    assert(/destructive/i.test(warningText) && /downgrade/i.test(warningText) && /confirm before applying/i.test(warningText), `Plan warns about destructive/downgrade actions: ${warningText}`);
    const previewAll = norm(await page.locator('.upgrade-preview-line').innerText());
    assert(new RegExp(`Preview: ${totalActions} actions? .* matches target .* legality OK`).test(previewAll), `Preview line reports ${totalActions} actions + matches target + legality OK: ${previewAll}`);
    assert((await page.locator('.up-sticky-costs').innerText()).trim().length > 0, 'sticky bar shows selected cost totals or No modeled cost');

    // Presets change selection counts; None disables Apply selected; All restores.
    const selectPreset = async (id) => {
      await page.locator(`.up-preset[data-preset="${id}"]`).click();
      await page.waitForTimeout(280);
      const countText = norm(await page.locator('[data-testid="selected-count"]').innerText());
      const selected = Number((countText.match(/^(\d+)\s*\/\s*(\d+)/) || [])[1] ?? NaN);
      const checked = await page.locator('.upgrade-action[data-checked="true"]').count();
      assert(selected === checked, `preset ${id} selected count matches checked rows (${countText}, ${checked})`);
      return selected;
    };
    const nonDestructiveCount = await selectPreset('non-destructive');
    assert(nonDestructiveCount >= 0 && nonDestructiveCount <= totalActions, `Non-destructive preset count in range (${nonDestructiveCount}/${totalActions})`);
    assert((await page.locator('.upgrade-warning-strip').count()) === (nonDestructiveCount > 0 ? 0 : 1) || nonDestructiveCount === 0, 'non-destructive preset removes destructive warning when actions remain');
    await selectPreset('gear');
    await selectPreset('creatures-team');
    assert(!(await page.locator('.upgrade-apply-selected').isDisabled()), 'Creatures+team preset keeps Apply selected enabled');
    const zeroCount = await selectPreset('none');
    assert(zeroCount === 0 && await page.locator('.upgrade-apply-selected').isDisabled() && (await page.locator('.upgrade-action[data-checked="true"]').count()) === 0, 'None clears all actions and disables Apply selected');
    const restoredCount = await selectPreset('all');
    assert(restoredCount === totalActions && !(await page.locator('.upgrade-apply-selected').isDisabled()), 'All restores every action + Apply selected');

    // Slot filter + changes-only + grouped collapse/expand.
    await page.locator('.up-slot-chip[data-slot-filter="slot-2"]').click();
    await page.waitForTimeout(300);
    const filteredSlots = await page.locator('.up-diff-card').evaluateAll((els) => els.map((el) => el.getAttribute('data-slot-key')));
    assert(filteredSlots.join(',') === 'slot-2', `slot-2 filter narrows diff cards: ${filteredSlots.join(', ')}`);
    assert(/Slot 2/.test(norm(await page.locator('[data-testid="upgrade-changes"] .up-section-count').innerText())), 'slot filter labels action count');
    await page.locator('.up-slot-chip[data-slot-filter="all"]').click();
    await page.waitForTimeout(220);
    await page.locator('.up-changes-only input').check();
    await page.waitForTimeout(260);
    assert((await page.locator('.up-diff-field').count()) > 0 && (await page.locator('.up-diff-field.is-unchanged').count()) === 0, 'Changes only hides unchanged diff fields');
    await page.locator('.up-changes-only input').uncheck();
    await page.waitForTimeout(220);
    assert((await page.locator('.up-diff-field.is-unchanged').count()) > 0, 'Unchecking Changes only restores unchanged fields');
    const firstGroup = page.locator('.up-group').first();
    const firstGroupCat = await firstGroup.getAttribute('data-category');
    const firstGroupActions = await firstGroup.locator('.upgrade-action').count();
    await firstGroup.locator('.up-group-head').click();
    await page.waitForTimeout(220);
    assert((await page.locator(`.up-group[data-category="${firstGroupCat}"]`).getAttribute('data-open')) === 'false' && (await page.locator(`.up-group[data-category="${firstGroupCat}"] .upgrade-action`).count()) === 0, 'clicking group head collapses its action rows');
    await page.locator('.up-groups-toggle', { hasText: 'Expand all' }).click();
    await page.waitForTimeout(220);
    assert((await page.locator(`.up-group[data-category="${firstGroupCat}"]`).getAttribute('data-open')) === 'true' && (await page.locator(`.up-group[data-category="${firstGroupCat}"] .upgrade-action`).count()) === firstGroupActions, 'Expand all restores collapsed group actions');
    assertNoBannedVisible(await page.locator('.upgrade-page').innerText(), 'Upgrade page');

    // Paste: empty error, invalid code error, JSON, SA1 code, import link.
    const openPaste = async () => {
      await page.locator('.up-paste-toggle').click();
      await page.waitForSelector('.up-paste-row');
      await page.waitForSelector('[data-testid="upgrade-paste-input"]');
    };
    const pasteLoad = async (value) => {
      await page.locator('[data-testid="upgrade-paste-input"]').fill(value);
      await page.locator('[data-testid="upgrade-paste-load"]').click();
    };
    await openPaste();
    await page.locator('[data-testid="upgrade-paste-load"]').click();
    await page.locator('[data-testid="upgrade-paste-error"]').waitFor();
    assert(/Paste a share code, import link, or build JSON first/.test(norm(await page.locator('[data-testid="upgrade-paste-error"]').innerText())), 'empty paste shows validation error');
    await pasteLoad('not a valid code');
    await page.waitForFunction(() => /could not be decoded/i.test(document.querySelector('[data-testid="upgrade-paste-error"]')?.textContent || ''), null, { timeout: 5000 });
    assert(/truncated or incomplete/i.test(norm(await page.locator('[data-testid="upgrade-paste-error"]').innerText())), 'invalid paste shows decode error');
    await pasteLoad(JSON.stringify(PARTIAL_BUILD));
    await page.waitForFunction(() => document.querySelector('.up-target-summary')?.getAttribute('data-target-kind') === 'pasted', null, { timeout: 5000 });
    await page.waitForTimeout(450);
    let pastedSummary = norm(await page.locator('.up-target-summary').innerText());
    assert(/pasted/i.test(pastedSummary) && pastedSummary.includes('Smoke Partial Pair') && /Evoker/.test(pastedSummary), `Paste JSON target summary: ${pastedSummary.slice(0, 180)}`);
    assert((await page.locator('.up-paste-row').count()) === 0 && (await targetSelect.inputValue()) === '', 'successful paste closes paste row and clears select');
    assert((await page.locator('.up-diff-card').count()) === 7 && (await page.locator('.upgrade-action').count()) > 0, 'pasted JSON target renders diff + actions');
    await openPaste();
    await pasteLoad(alphaShareCode);
    await page.waitForFunction(() => (document.querySelector('.up-target-summary')?.textContent || '').includes('Smoke Cleric Ward'), null, { timeout: 5000 });
    await page.waitForTimeout(400);
    pastedSummary = norm(await page.locator('.up-target-summary').innerText());
    assert(/pasted/i.test(pastedSummary) && pastedSummary.includes('Smoke Cleric Ward') && /Cleric/.test(pastedSummary), 'Paste SA1 share code resolves target');
    await openPaste();
    await pasteLoad(alphaShareLink);
    await page.waitForFunction(() => (document.querySelector('.up-target-summary')?.textContent || '').includes('Smoke Cleric Ward') && !document.querySelector('.up-paste-row'), null, { timeout: 5000 });
    await page.waitForTimeout(400);
    pastedSummary = norm(await page.locator('.up-target-summary').innerText());
    assert(/pasted/i.test(pastedSummary) && pastedSummary.includes('Smoke Cleric Ward'), 'Paste import link resolves target');

    // Save as new build keeps original untouched; copy lands on target loadout.
    const beforeCopy = await readStorageJson(page, STORE_KEY);
    await page.locator('.up-sticky .upgrade-save-new').click();
    await page.waitForSelector('.wb-head');
    await waitSaved(page);
    await page.waitForTimeout(400);
    const afterCopy = await readStorageJson(page, STORE_KEY);
    assert(afterCopy.length === beforeCopy.length + 1, 'Save as new build adds one saved build and keeps existing builds');
    const createdCopy = afterCopy.find((b) => !beforeCopy.some((x) => x.id === b.id));
    assert(createdCopy && createdCopy.id !== MAIN_BUILD.id && createdCopy.name !== MAIN_BUILD.name && createdCopy.specializationId === ALPHA_BUILD.specializationId, `upgrade copy has distinct id/name + target spec: ${createdCopy?.name}`);
    assert(createdCopy.party[0].creatureId === ALPHA_BUILD.party[0].creatureId, 'upgrade copy adopts target slot 1 creature');
    assert(afterCopy.find((b) => b.id === MAIN_BUILD.id)?.specializationId === 'spec:evoker' && afterCopy.find((b) => b.id === MAIN_BUILD.id)?.party[0].creatureId === SET_A[0], 'original build remains untouched after Save as new');
    assert(page.url().includes(`/build/${createdCopy.id}`), 'Save as new navigates to the new build');

    // Apply all on MAIN: cancel → confirm → applied banner + on-target; Undo restores plan + loadout.
    await gotoRoute(page, `/build/${MAIN_BUILD.id}/upgrade`);
    await page.waitForSelector('.upgrade-page');
    await page.waitForTimeout(400);
    await targetSelect.selectOption(`saved:${ALPHA_BUILD.id}`);
    await page.waitForSelector('.up-sticky');
    await page.waitForTimeout(400);
    await page.locator('.upgrade-apply-all').click();
    await page.waitForSelector('.modal-card');
    await page.waitForTimeout(220);
    assert(norm(await page.locator('.modal-card .modal-title').innerText()) === 'Confirm destructive upgrades?', 'destructive plan requires confirmation modal');
    const confirmText = norm(await page.locator('.modal-card').innerText());
    assert(/Existing build content will be replaced or removed/.test(confirmText) && /You can Undo after applying/.test(confirmText) && (await page.locator('.upgrade-confirm-list li').count()) >= 1, `confirm modal explains destructive scope + lists rows: ${confirmText.slice(0, 220)}`);
    await page.locator('.upgrade-confirm-actions button', { hasText: /^Cancel$/ }).click();
    await page.waitForSelector('.modal-card', { state: 'detached' });
    assert((await page.locator('.up-sticky').count()) === 1 && (await readStoredBuild(page, MAIN_BUILD.id)).party[0].creatureId === SET_A[0], 'Cancel keeps plan and leaves build untouched');
    await page.locator('.upgrade-apply-all').click();
    await page.waitForSelector('.upgrade-confirm-apply');
    const confirmApplyLabel = norm(await page.locator('.upgrade-confirm-apply').innerText());
    assert(/^Apply \d+ actions?$/.test(confirmApplyLabel), `confirm modal primary button label: ${confirmApplyLabel}`);
    await page.locator('.upgrade-confirm-apply').click();
    await page.waitForSelector('.up-applied-banner');
    await page.waitForTimeout(600);
    const appliedBanner = norm(await page.locator('.up-applied-banner').innerText());
    assert(new RegExp(`Applied ${totalActions} actions? — now on target\\.`).test(appliedBanner) || new RegExp(`Applied ${totalActions} actions .* now on target\\.`).test(appliedBanner), `applied banner reports ${totalActions} actions + now on target: ${appliedBanner.slice(0, 220)}`);
    assert((await page.locator('.up-applied-banner .upgrade-notice-undo').count()) === 1 && (await page.locator('.up-applied-change').count()) >= 1, 'applied banner shows changed chips + Undo');
    assert((await page.locator('.upgrade-on-target').count()) === 1 && /On target/.test(norm(await page.locator('.upgrade-on-target').innerText())) && (await page.locator('.up-sticky').count()) === 0, 'build marked On target after applying');
    assert((await page.locator('.up-undo-btn').count()) === 1 && !(await page.locator('.up-undo-btn').isDisabled()), 'header Undo enabled after applying');
    const appliedStore = await readStoredBuild(page, MAIN_BUILD.id);
    assert(appliedStore.specializationId === ALPHA_BUILD.specializationId && appliedStore.party[0].creatureId === ALPHA_BUILD.party[0].creatureId, 'applied build stores target loadout');
    await shot(page, '18f-upgrade-applied', false);
    await page.locator('.up-applied-banner .upgrade-notice-undo').click();
    await page.waitForFunction(() => (document.querySelector('.up-applied-banner')?.textContent || '').includes('Last upgrade undone'), null, { timeout: 5000 });
    await page.waitForTimeout(500);
    assert((await page.locator('.up-sticky').count()) === 1 && (await page.locator('.upgrade-action').count()) === totalActions, 'Undo restores upgrade plan actions');
    const undoneStore = await readStoredBuild(page, MAIN_BUILD.id);
    assert(undoneStore.specializationId === 'spec:evoker' && undoneStore.party[0].creatureId === SET_A[0], 'Undo restores original loadout + spec');

    // Re-apply, reload, re-select target → Still on target persists.
    await page.locator('.upgrade-apply-all').click();
    await page.waitForSelector('.upgrade-confirm-apply');
    await page.locator('.upgrade-confirm-apply').click();
    await page.waitForSelector('.upgrade-on-target');
    await page.waitForTimeout(600);
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('.upgrade-page');
    await page.waitForTimeout(450);
    await targetSelect.selectOption(`saved:${ALPHA_BUILD.id}`);
    await page.waitForSelector('.upgrade-on-target');
    await page.waitForTimeout(350);
    const onTargetText = norm(await page.locator('.upgrade-on-target').innerText());
    assert(/On target/.test(onTargetText) && /matches the selected target snapshot/.test(onTargetText) && (await page.locator('.upgrade-on-target .upgrade-save-new').count()) === 1 && (await page.locator('.up-sticky').count()) === 0, `On target state persists after reload with Save copy action: ${onTargetText.slice(0, 160)}`);
    assert((await readStoredBuild(page, MAIN_BUILD.id)).party[0].creatureId === ALPHA_BUILD.party[0].creatureId, 'applied loadout persists after reload');
    ok(`Upgrade: Saved/Shared target select, 7 diff cards Slot I–VI+Team + changes-only/slot filter, grouped collapsible actions, presets All/Non-destructive/Gear/Creatures+team/None, sticky apply bar, paste SA1/import link/JSON + validation errors, save as new keeps original, destructive confirm cancel/apply + banner chips + Undo, on-target persists across reload`);
    await context.close();
  }

  // ---------------------------------------------------------------- Optimize: pool, config, background jobs/queue/strip, full run, results, replay
  if (want('optimize')) {
    const { context, page } = await newPage(
      { width: 1440, height: 1000 },
      {
        seedBuilds: [MAIN_BUILD, ALPHA_BUILD, BETA_BUILD],
        sharedShard: SHARED_SHARD,
        permissions: ['clipboard-read', 'clipboard-write'],
      },
    );
    await gotoRoute(page, `/build/${MAIN_BUILD.id}/optimize`);
    await page.waitForSelector('.optimize-page');
    await page.waitForTimeout(500);
    const runBtn = page.locator('.opt-runbar .opt-run-btn');
    await runBtn.waitFor({ state: 'visible' });
    assert((await runBtn.count()) === 1 && /Run optimizer/i.test(norm(await runBtn.innerText())) && await inViewport(page, runBtn), 'primary run bar has visible Run optimizer in viewport');
    assert((await page.locator('.optimize-page .scn-trigger-field, .optimize-page .opt-runbar .scn-trigger').count()) === 0, 'Optimize has no scenario target/picker UI');
    const runbarText = norm(await page.locator('.opt-runbar').innerText());
    assert(!/scenario/i.test(runbarText), `Optimize run bar has no scenario target: ${runbarText.slice(0, 200)}`);
    const configText = norm(await page.locator('.opt-config').innerText());
    assert(!/Max effort|Search effort|time budget|\bQuick\b|\bStandard\b|\bDeep\b/i.test(runbarText + ' ' + configText), 'Optimize has no retired effort/time-budget/max-effort options');
    assert((await page.locator('select[aria-label="Specialization mode"]').count()) === 1, 'run bar carries specialization selector');
    const policySelect = page.locator('.opt-fusion-policy select[aria-label="Fusion policy"]');
    assert((await policySelect.count()) === 1 && (await policySelect.inputValue()) === 'prefer', 'Fusion policy defaults to Prefer fusions');
    const policyOptions = (await policySelect.locator('option').allInnerTexts()).map(norm);
    for (const label of ['Prefer fusions', 'Any (pure score)', 'Require all slots fused', 'Preserve existing fusions']) {
      assert(policyOptions.includes(label), `Fusion policy option present: ${label}`);
    }
    const moveLabels = (await page.locator('.opt-moves .opt-move strong').allInnerTexts()).map(norm);
    assert((await page.locator('.opt-moves input[type=checkbox]').count()) === 9 && moveLabels.includes('Replace creatures') && moveLabels.includes('Fusion partners'), `optimizer shows 9 move toggles incl roster/fusions: ${moveLabels.join(', ')}`);
    assert(/9 of 9 move groups enabled/.test(configText), 'all 9 move groups enabled by default');
    assert(!(await page.locator('details.opt-advanced').evaluate((el) => el.open)), 'Advanced settings start collapsed');
    const advancedSummary = norm(await page.locator('details.opt-advanced > summary').innerText());
    assert(/Advanced .* gear \(Optimize freely\) & rules/i.test(advancedSummary), `Advanced summary names current gear policy: ${advancedSummary}`);
    assert((await page.locator('.opt-preset-row button').count()) === 5, 'five goal preset buttons rendered');
    assert((await page.locator('.opt-config input[aria-label="Config preset name"], .opt-config button').filter({ hasText: 'Save preset' }).count()) === 0, 'no inline config preset save on Optimize');
    assert(/Defaults live in Settings/.test(configText), 'Optimize config notes that defaults live in Settings');
    assert((await readStorageJson(page, OPTIMIZE_CONFIG_GLOBAL_KEY)) == null, 'Optimize starts from built-in defaults without writing global config');
    await shot(page, '15-optimize-config', false);

    // Creature pool modal: tabs, groups, archetypes, required/banned, locks & gear.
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
    assert(/Dodge/.test(archetypeText) && /cand/.test(archetypeText) && /E\d+\/A\d+\/U\d+/.test(archetypeText), `archetype readiness counts shown: ${archetypeText.slice(0, 160)}`);
    const burningRow = page.locator('.cnp-group[aria-label="Status themes"] .cnp-row', { hasText: 'Burning + Efreet' }).first();
    assert(norm(await burningRow.locator('.cnp-count').innerText()) === '27', 'Burning + Efreet pool count is 27');
    await burningRow.click();
    await page.waitForTimeout(300);
    assert((await burningRow.getAttribute('aria-pressed')) === 'true' && norm(await burningRow.locator('.cnp-count').innerText()) === '27', 'Burning + Efreet selected with count 27');
    assert(/Burning theme . 27 eligible/.test(norm(await page.locator('.cnp-active').innerText())), 'pool active summary names Burning theme 27 eligible');
    assert(/Burning theme . 27 eligible/.test(norm(await page.locator('.cnp-foot').innerText())), 'pool footer preview shows 27 eligible');
    assert(/Theme pool: tag-driven/.test(norm(await page.locator('.cnp-note').first().innerText())), 'theme pool note explains tag-driven scoping');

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
    assert((await page.locator('.cnp-tab-badge').first().innerText()).trim() === '1', 'constraint tab badge shows 1');
    await constraintInput.fill('Efreet');
    await page.waitForTimeout(350);
    const firstEfreet = page.locator('.cnp-cresult').first();
    const bannedName = norm(await firstEfreet.locator('.cnp-cresult-main strong').innerText());
    await firstEfreet.locator('.cnp-toggle.is-ban').click();
    await page.waitForTimeout(200);
    groupsText = norm(await page.locator('.cnp-active-groups').innerText());
    assert(/Required creatures 1/i.test(groupsText) && /Banned creatures 1/i.test(groupsText) && groupsText.includes(bannedName), `banned creature added: ${groupsText}`);
    assert((await page.locator('.cnp-tab-badge').first().innerText()).trim() === '2', 'constraint tab badge shows 2');
    await page.locator('.cnp-active-groups .cnp-chip-x').first().click();
    await page.waitForTimeout(200);
    await page.locator('.cnp-active-groups .cnp-chip-x').first().click();
    await page.waitForTimeout(200);
    assert(/No required or banned items yet/.test(norm(await page.locator('.cnp-panel').innerText())), 'constraint chips remove items');
    assert((await page.locator('.cnp-tab-badge').count()) === 0, 'constraint badge clears when empty');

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

    // Reload restores per-build config; stage presets/caps; no inline preset save; global config untouched.
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('.optimize-page');
    await page.waitForTimeout(600);
    assert(/Burning theme/.test(norm(await page.locator('.opt-pool-card').innerText())) && /27 eligible/.test(norm(await page.locator('.opt-pool-card').innerText())), 'pool selection auto-restores after reload');
    assert(!(await page.locator('details.opt-advanced').evaluate((el) => el.open)), 'Advanced settings stay collapsed after reload');
    await page.locator('details.opt-advanced > summary').click();
    await page.waitForTimeout(200);
    assert(await page.locator('details.opt-advanced').evaluate((el) => el.open), 'Advanced settings expand on summary click');
    const stagePreset = page.locator('select[aria-label="Stage preset"]');
    assert((await stagePreset.count()) === 1 && (await stagePreset.inputValue()) === '', 'Stage preset defaults to None (uncapped planning)');
    const stageOptions = (await stagePreset.locator('option').allInnerTexts()).map(norm);
    assert(stageOptions.length === 6 && /^None/.test(stageOptions[0]) && stageOptions.some((t) => /^Early/.test(t)) && stageOptions.some((t) => /^Mid/.test(t)) && stageOptions.some((t) => /^Late/.test(t)) && stageOptions.some((t) => /^Gate of the Gods/.test(t)) && stageOptions.some((t) => /^Endgame/.test(t)), `generic stage preset options: ${stageOptions.join(' | ')}`);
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
    assert((await page.locator('.opt-advanced input[aria-label="Config preset name"], .opt-advanced button', { hasText: 'Save preset' }).count()) === 0, 'no inline preset save in Advanced');
    assert(/named config presets are managed there too/i.test(norm(await page.locator('.opt-advanced').innerText())), 'Advanced points named presets to Settings');
    const perBuildConfig = await readStorageJson(page, `atlas.optimize.config.build.${MAIN_BUILD.id}.v1`);
    assert(perBuildConfig && perBuildConfig.candidateMode === 'theme:burning' && (await readStorageJson(page, OPTIMIZE_CONFIG_GLOBAL_KEY)) == null, 'Optimize saves per-build config override only (global defaults untouched)');
    await page.locator('details.opt-advanced > summary').click();
    await page.waitForTimeout(200);

    // Background jobs: dedupe, FIFO queue across builds, strip cancellations (queued + active), global strip.
    const navHash = async (hash) => { await page.evaluate((h) => { location.hash = h; }, hash); };
    await navHash(`#/build/${ALPHA_BUILD.id}/optimize`);
    await page.waitForSelector('.optimize-page');
    await page.waitForTimeout(500);
    assert((await page.locator('.opt-pool-card').innerText()).includes('All creatures'), 'ALPHA optimize defaults to All creatures pool');
    await page.locator('.opt-runbar .opt-run-btn').evaluate((el) => { el.click(); el.click(); });
    await page.waitForSelector('.opt-jobstrip .opt-job-item.is-active', { timeout: 5000 });
    await page.waitForSelector('.toast');
    assert(/already active/i.test(norm(await page.locator('.toast').innerText())), `duplicate Run click dedupes with notice: ${norm(await page.locator('.toast').innerText())}`);
    assert((await page.locator('.opt-jobstrip .opt-job-item.is-active').count()) === 1 && (await page.locator('.opt-jobstrip .opt-job-queue').count()) === 0, 'dedupe keeps exactly one active job');
    const activeJobAria = await page.locator('.opt-jobstrip .opt-job-cancel').getAttribute('aria-label');
    assert(/Cancel optimization for Smoke Cleric Ward/.test(activeJobAria || ''), `active strip job names ALPHA build: ${activeJobAria}`);
    assert((await page.locator('.opt-jobstrip').getAttribute('data-worker-limit')) !== null, 'job strip exposes worker limit');

    await navHash(`#/build/${MAIN_BUILD.id}/optimize`);
    await page.waitForSelector('.optimize-page');
    await page.waitForFunction(() => /Burning theme/.test(document.querySelector('.opt-pool-card')?.textContent || ''), null, { timeout: 5000 });
    await page.waitForTimeout(350);
    await page.locator('.opt-runbar .opt-run-btn').click();
    await page.waitForSelector('.opt-jobstrip .opt-job-queue');
    await page.waitForFunction(() => /Smoke Evoker Squad/.test(document.querySelector('.opt-jobstrip .opt-job-queue')?.textContent || ''), null, { timeout: 5000 });
    assert(/Queued|Cancel queued/i.test(norm(await page.locator('.opt-runbar .opt-run-btn').innerText())), 'MAIN run bar shows Cancel queued while queued behind active job');
    assert(/Queued/i.test(norm(await page.locator('.opt-progress').innerText())), 'MAIN progress card reports Queued behind active job');

    await navHash(`#/build/${BETA_BUILD.id}/optimize`);
    await page.waitForSelector('.optimize-page');
    await page.waitForTimeout(450);
    await page.locator('.opt-runbar .opt-run-btn').click();
    await page.waitForFunction(() => document.querySelectorAll('.opt-jobstrip .opt-job-queued').length === 2, null, { timeout: 5000 });
    const queuedNames = (await page.locator('.opt-jobstrip .opt-job-queue-name').allInnerTexts()).map(norm);
    assert(queuedNames.join('|') === 'Smoke Evoker Squad|Smoke Animator Pack', `queued jobs display in FIFO order: ${queuedNames.join(' | ')}`);
    await page.locator('.opt-jobstrip button[aria-label="Cancel queued optimization for Smoke Animator Pack"]').click();
    await page.waitForFunction(() => document.querySelectorAll('.opt-jobstrip .opt-job-queued').length === 1, null, { timeout: 5000 });
    await page.locator('.opt-jobstrip button[aria-label="Cancel queued optimization for Smoke Evoker Squad"]').click();
    await page.waitForSelector('.opt-jobstrip .opt-job-queue', { state: 'detached' });
    assert((await page.locator('.opt-jobstrip .opt-job-item.is-active').count()) === 1 && /Smoke Cleric Ward/.test(norm(await page.locator('.opt-jobstrip .opt-job-item.is-active').innerText())), 'active job survives queued cancellations');
    assert(/Run optimizer/i.test(norm(await page.locator('.opt-runbar .opt-run-btn').innerText())) && !(await page.locator('.opt-runbar .opt-run-btn').isDisabled()), 'BETA run bar returns to Run optimizer after its queued job is cancelled');
    await page.locator('.opt-jobstrip .opt-job-cancel').click();
    await page.waitForSelector('.opt-jobstrip', { state: 'detached', timeout: 5000 });
    await page.waitForTimeout(350);
    assert(!(await page.evaluate(() => document.body.classList.contains('has-opt-jobstrip'))), 'body jobstrip class clears after active job cancel');

    // Cancel a MAIN run from the progress card; Run optimizer returns enabled.
    await navHash(`#/build/${MAIN_BUILD.id}/optimize`);
    await page.waitForSelector('.optimize-page');
    await page.waitForFunction(() => /Burning theme/.test(document.querySelector('.opt-pool-card')?.textContent || ''), null, { timeout: 5000 });
    await page.waitForTimeout(350);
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

    // Full optimizer run on the 27-creature Burning pool.
    const runStart = Date.now();
    await page.locator('.opt-runbar .opt-run-btn').click();
    await page.waitForSelector('.opt-job-toast', { timeout: 120000 });
    const runSeconds = ((Date.now() - runStart) / 1000).toFixed(1);
    const toastText = norm(await page.locator('.opt-job-toast').innerText());
    assert(/Optimization complete for .*Smoke Evoker Squad.* results ready/.test(toastText), `completion toast names build: ${toastText}`);
    const toastOpen = page.locator('.opt-job-toast .opt-job-toast-open');
    assert((await toastOpen.count()) === 1 && (await toastOpen.getAttribute('href')) === `#/build/${MAIN_BUILD.id}/optimize`, 'toast offers Open results link');
    const stripDone = page.locator('.opt-jobstrip .opt-job-item.is-done');
    assert((await stripDone.count()) === 1 && /Results ready/i.test(norm(await stripDone.innerText())) && /Smoke Evoker Squad/.test(norm(await stripDone.innerText())), `job strip shows done job Results ready + build name: ${norm(await stripDone.innerText())}`);
    assert((await stripDone.locator('.opt-job-open').getAttribute('href')) === `#/build/${MAIN_BUILD.id}/optimize`, 'done strip Open results links to Optimize');
    await page.locator('.opt-job-toast .opt-job-x').click();
    await page.waitForSelector('.opt-job-toast', { state: 'detached' });
    await page.locator('.opt-jobstrip button[aria-label="Dismiss results ready notice for Smoke Evoker Squad"]').click();
    await page.waitForSelector('.opt-jobstrip', { state: 'detached' });
    await page.waitForSelector('.opt-results .opt-result-head', { timeout: 120000 });
    await page.waitForTimeout(500);
    assert((await page.locator('.opt-error').count()) === 0, `optimizer error: ${await page.locator('.opt-error').innerText().catch(() => '')}`);
    assert((await page.locator('.opt-progress').count()) === 0, 'progress card gone after run completes');

    const resultHeadText = norm(await page.locator('.opt-result-head').innerText());
    assert(/Results/i.test(resultHeadText) && /Training Dummy \+ Enemy attack/.test(resultHeadText) && /Pool . Burning theme/.test(resultHeadText) && /Fusion . Prefer fusions/.test(resultHeadText) && /Gear . Optimize freely/.test(resultHeadText) && /Spec . Evoker/.test(resultHeadText), `result header shows benchmark + pool/fusion/gear/spec chips: ${resultHeadText.slice(0, 280)}`);
    const optMeta = norm(await page.locator('.opt-meta').innerText());
    assert(/candidates evaluated/i.test(optMeta) && /creatures scored/i.test(optMeta) && /27 in pool/.test(optMeta) && /3 real benchmark enemies/.test(optMeta), `result meta shows candidates/pool/enemies: ${optMeta}`);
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
      const before = changeRows;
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
    assert(/Next steps/i.test(nextText) && /Open Advisor/i.test(nextText) && /Numbers/i.test(nextText) && /Coverage details/i.test(nextText), `next steps offers Advisor/Numbers/Coverage details: ${nextText.slice(0, 220)}`);
    assert((await page.locator('.opt-next-steps .opt-next-links a, .opt-next-steps .opt-next-links button').count()) === 3, 'next steps has three navigation controls');
    assert(/Unmodeled \d+/i.test(nextText) && /Inert \d+/i.test(nextText) && /Approx \d+/i.test(nextText), `next steps shows unmodeled/inert/approx flags: ${nextText.slice(0, 200)}`);
    assert(/Measured|No measured red flags/i.test(nextText), 'next steps carries measured notes or empty state');
    await shot(page, '15c-optimize-result', true);

    // Made-build comparison panel (Original / Saved / Approved Shared groups).
    const madeSelect = page.locator('.opt-made-select select[aria-label="Made build to compare"]');
    const optgroups = await madeSelect.locator('optgroup').evaluateAll((els) => els.map((e) => e.label));
    assert(optgroups.includes('Original (source build)') && optgroups.includes('Saved builds') && optgroups.includes('Approved Shared builds'), `made build groups: ${optgroups.join(' | ')}`);
    let madeText = norm(await page.locator('.opt-made-panel').innerText());
    assert(/Optimized vs made build/.test(madeText) && /Verdict:/.test(madeText) && /Leads \d+.*\d+ .* \d+ tied/.test(madeText), `made panel verdict + leads: ${madeText.slice(0, 280)}`);
    assert(/Training Dummy benchmark/.test(madeText) && /Enemy attack benchmark/.test(madeText), 'made panel compares both benchmarks');
    const originalValue = await madeSelect.locator('option').first().getAttribute('value');
    const sharedOption = madeSelect.locator('option', { hasText: 'Smoke Blaze Evoker' }).first();
    assert((await sharedOption.count()) === 1, 'made selector lists approved Shared build');
    await madeSelect.selectOption(await sharedOption.getAttribute('value'));
    await page.waitForTimeout(500);
    madeText = norm(await page.locator('.opt-made-panel').innerText());
    assert(/Smoke Blaze Evoker/.test(madeText) && /Approved shared build/i.test(madeText) && /Verdict:/.test(madeText), 'made panel compares an Approved Shared build');
    await madeSelect.selectOption(originalValue);
    await page.waitForTimeout(400);
    assert(/Source build \(snapshot\)/.test(norm(await page.locator('.opt-made-panel').innerText())), 'made selector returns to Original snapshot');

    // Pin candidate + Details (score math, coverage, sources, notes, logs).
    await page.locator('.opt-actions-row .opt-pin-toggle').click();
    await page.waitForTimeout(300);
    assert((await page.locator('.opt-actions-row .opt-pin-toggle').getAttribute('aria-pressed')) === 'true' && /Pinned/.test(norm(await page.locator('.opt-actions-row .opt-pin-toggle').innerText())), 'Pin candidate button switches to Pinned');
    assert((await page.locator('.opt-alt-card.is-pinned').count()) >= 1 && /Pinned/.test(norm(await page.locator('.opt-alt-card.is-pinned').first().innerText())), 'pinned row marked in alternatives cards');
    await page.locator('.opt-next-steps button', { hasText: 'Coverage details' }).click();
    await page.waitForFunction(() => document.querySelector('details.opt-details')?.open === true, null, { timeout: 5000 });
    await page.waitForFunction(() => document.querySelectorAll('.opt-details .opt-log-details').length === 2, null, { timeout: 10000 });
    assert(await page.locator('details.opt-details').evaluate((el) => el.open), 'Coverage details opens the Details accordion');
    const detailsText = norm(await page.locator('details.opt-details').textContent());
    assert(/Score math \(objective = .* weight . quality\)/.test(detailsText) && /Coverage .* clause-level exact \/ approx \/ unmodeled/.test(detailsText) && /Enemy clauses: exact/.test(detailsText), `details include score math + clause coverage: ${detailsText.slice(0, 320)}`);
    assert(/Benchmarks, sources & searched fields/.test(detailsText) && /Assumptions & formulas/.test(detailsText) && /Optimizer notes/.test(detailsText) && /Per-effect contribution/.test(detailsText) && /Turn logs/.test(detailsText), 'details include sources, assumptions, notes, contribution and turn logs');
    assert((await page.locator('.opt-score-table tbody tr').count()) >= 7, 'score table lists weighted components');
    assert((await page.locator('.opt-cov-table tbody tr').count()) >= 2, 'coverage table lists active effects');
    assert((await page.locator('.opt-log-details').count()) === 2 && /Dummy turn log/.test(detailsText) && /Enemy attack turn log/.test(detailsText), 'details include dummy + enemy turn log blocks');

    // Persist selected candidate + pins across reload.
    await page.locator('.opt-alt-card').nth(1).locator('.opt-alt-select').click();
    await page.waitForTimeout(500);
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('.optimize-page .opt-results .opt-result-head', { timeout: 15000 });
    await page.waitForTimeout(700);
    const reloadedSelected = page.locator('.opt-alt-card.is-selected');
    assert((await reloadedSelected.count()) === 1 && /^#2/.test(norm(await reloadedSelected.innerText())), 'selected alternative persists across reload');
    assert((await page.locator('.opt-alt-card.is-pinned').count()) >= 1 && /Pinned/.test(norm(await page.locator('.opt-alt-card.is-pinned').first().innerText())), 'pinned candidate persists across reload');
    assert(/Burning theme/.test(norm(await page.locator('.opt-pool-card').innerText())), 'pool card still restores Burning config after results reload');

    // Replay sim opens on-demand full simulation ReplayModal.
    const replayBtn = page.locator('.opt-bench-tile.is-dummy .opt-replay-btn');
    assert((await replayBtn.count()) === 1 && !(await replayBtn.isDisabled()), 'Replay sim button enabled on Training Dummy tile');
    await replayBtn.click();
    await page.waitForSelector('.replay-modal .replay-panel', { timeout: 30000 });
    await page.waitForTimeout(350);
    const optReplayText = norm(await page.locator('.replay-modal').innerText());
    assert(/Battle replay . Training Dummy/i.test(optReplayText) && /SIMULATED/i.test(optReplayText) && /Expected.*Best.*Worst/i.test(optReplayText), `Optimize Replay sim opens battle replay: ${optReplayText.slice(0, 220)}`);
    assert(Number(await page.locator('.replay-modal .replay-panel').getAttribute('data-beats')) > 0, 'Optimize replay has events');
    await page.keyboard.press('Escape');
    await page.waitForSelector('.replay-modal', { state: 'detached' });
    await page.waitForTimeout(250);

    // Stale snapshot after local Turns change; global SimOptions stays untouched.
    const turnsInput = page.locator('.opt-config input[aria-label="Turns"]');
    assert((await turnsInput.inputValue()) === '5', 'optimizer snapshot horizon starts at 5');
    const factBefore = norm(await page.locator('.opt-facts').innerText());
    await turnsInput.fill('9');
    await turnsInput.press('Tab');
    await page.waitForTimeout(650);
    const staleText = norm(await page.locator('.opt-stale').innerText());
    assert(/Settings changed since this run/.test(staleText) && /5 turns/.test(staleText), `stale banner shows snapshot horizon: ${staleText.slice(0, 260)}`);
    assert(/Burning theme/.test(staleText) && /Prefer fusions/.test(staleText) && /Optimize freely/.test(staleText), 'stale banner names snapshot pool/fusion policy/gear policy');
    assert(!/9 turns/.test(staleText), 'stale banner does not use the changed horizon');
    assert(norm(await page.locator('.opt-facts').innerText()) === factBefore, 'result metrics stay on snapshot horizon after Turns changes');
    assert((await page.locator('.opt-actions-note').count()) === 1 && /snapshot settings/i.test(norm(await page.locator('.opt-actions-note').innerText())), 'stale note warns save/export use snapshot');
    assert((await readStorageJson(page, SIM_OPTIONS_KEY)) == null, 'Optimize local settings do not overwrite global SimOptions');
    assert((await page.locator('.opt-save-global').count()) === 0, 'no Save settings globally control on Optimize (Settings owns defaults)');
    await shot(page, '15d-optimize-stale', false);

    // Export menu Copy JSON + Save as new build stays on Optimize + snapshot notice.
    await page.locator('.opt-export-menu > button').click();
    const exportItems = (await page.locator('.opt-export-pop [role="menuitem"]').allInnerTexts()).map(norm);
    assert(exportItems.includes('Download JSON file') && exportItems.includes('Copy JSON'), `Optimize Export menu offers JSON download/copy: ${exportItems.join(' | ')}`);
    await page.locator('.opt-export-pop [role="menuitem"]', { hasText: 'Copy JSON' }).click();
    await page.waitForTimeout(400);
    const copiedOptJson = await page.evaluate(() => navigator.clipboard.readText());
    assert(copiedOptJson.trim().startsWith('{') && copiedOptJson.includes('"name"'), 'Copy JSON copies optimized build JSON');
    const beforeSaveList = await readStorageJson(page, STORE_KEY);
    await page.locator('.opt-result-head .opt-actions-row button', { hasText: /Save as new build|Save separate build anyway/ }).click();
    await page.waitForTimeout(650);
    assert(/\/build\/[^/]+\/optimize/.test(page.url()), `Save copy stays on Optimize: ${page.url()}`);
    assert(await page.locator('.opt-results .opt-result-head').isVisible(), 'Optimize results remain visible after Save copy');
    const saveToast = norm(await page.locator('.toast').innerText());
    assert(/Saved/.test(saveToast) && /original untouched/i.test(saveToast) && /Snapshot settings stay with this result/i.test(saveToast) && /global SimOptions were not overwritten/i.test(saveToast), `Save copy toast explains snapshot behavior: ${saveToast}`);
    const afterSaveList = await readStorageJson(page, STORE_KEY);
    assert(afterSaveList.length === beforeSaveList.length + 1, 'Save copy creates one Saved build');
    const savedCopy = afterSaveList.find((b) => !beforeSaveList.some((x) => x.id === b.id));
    assert(savedCopy?.name.includes('Optimized'), `optimized copy named distinctly: ${savedCopy?.name}`);

    // Save & Compare opens Compare with embedded optimized + made build + snapshot settings.
    await page.locator('.opt-result-head .opt-actions-row button', { hasText: 'Save & Compare' }).click();
    await page.waitForURL(/\/compare/, { timeout: 15000 });
    await page.waitForSelector('.compare-page');
    await page.waitForFunction(() => document.querySelectorAll('.compare-chip').length === 2 && document.querySelectorAll('.compare-arena-col').length === 2, null, { timeout: 20000 });
    await page.waitForTimeout(1300);
    const cmpParams = new URLSearchParams(page.url().split('#')[1]?.split('?')[1] || '');
    assert(/mine:embed_0/.test(cmpParams.get('b') || '') && /mine:embed_1/.test(cmpParams.get('b') || '') && !!cmpParams.get('s') && !!cmpParams.get('set') && !!cmpParams.get('sc'), `Save & Compare URL carries embedded picks + settings + scenario set + share codes: ${page.url().slice(0, 220)}`);
    const optCompareTitles = (await page.locator('.compare-chip .compare-chip-title').allInnerTexts()).map(norm);
    assert(optCompareTitles.length === 2 && /Optimized/.test(optCompareTitles[0]) && optCompareTitles[1] === MAIN_BUILD.name, `Compare shows optimized copy + made build: ${optCompareTitles.join(' | ')}`);
    assert((await page.locator('.compare-chip .compare-badge.is-embedded').count()) === 2, 'both Compare chips marked embedded link copy');
    assert(norm(await page.locator('.compare-chip.is-anchor .compare-badge.is-anchor').innerText()) === 'Starting build', 'optimized copy is starting build');
    const bannerText = norm(await page.locator('.compare-link-banner').innerText());
    assert(/Using settings from this link/.test(bannerText) && /5 turns/.test(bannerText) && /Benchmark gear/.test(bannerText) && /nothing was saved/.test(bannerText), `Compare link settings banner: ${bannerText}`);
    const optCompareTabs = await page.locator('.compare-scenario-tab').count();
    assert(optCompareTabs >= 3 && /Auto-picked/i.test(norm(await page.locator('.compare-set-mode').innerText())), `Save & Compare arrives with auto-picked benchmark scenarios (${optCompareTabs})`);
    await setAccordion(page.locator('.compare-arena-section .compare-all-metrics-acc'), 'All scenario focus metrics', true);
    assert((await page.locator('.compare-arena-section .compare-all-metrics-acc .compare-metrics-table').first().locator('thead th').count()) === 3, 'Compare shows metric + 2 columns for optimized/made');
    const beforeUseSettings = norm(await page.locator('.compare-settings-summary').innerText());
    assert(/5 turns/.test(beforeUseSettings) && /Benchmark gear/.test(beforeUseSettings), `Compare uses snapshot benchmark settings (5 turns): ${beforeUseSettings}`);
    await page.locator('.compare-link-banner button', { hasText: 'Use my settings' }).click();
    await page.waitForTimeout(450);
    assert((await page.locator('.compare-link-banner').count()) === 0, 'Use my settings dismisses link snapshot banner');
    const afterUseSettings = norm(await page.locator('.compare-settings-summary').innerText());
    assert(/5 turns/.test(afterUseSettings) && /Benchmark gear/.test(afterUseSettings), `Use my settings switches to saved local SimOptions defaults: ${afterUseSettings}`);
    await shot(page, '15e-optimize-compare', false);

    // Original untouched and Saved builds now has original + two optimized copies.
    await gotoHome(page);
    assert(/Builds 5/.test(norm(await page.locator('.home-tab', { hasText: 'Builds' }).innerText())), 'Saved builds shows original + 3 fixtures + two optimized copies');
    const savedTitles = (await page.locator('.build-card-title').allInnerTexts()).map(norm);
    assert(savedTitles.some((t) => t === MAIN_BUILD.name) && savedTitles.filter((t) => t.includes('Optimized')).length >= 2, `Saved builds titles include original + optimized copies: ${savedTitles.join(' | ')}`);
    await gotoRoute(page, `/build/${MAIN_BUILD.id}`);
    await page.waitForSelector('.wb-head');
    await waitSaved(page);
    assert((await page.locator('.wb-name-input').inputValue()) === MAIN_BUILD.name, 'original build name untouched');
    const origChecks = norm(await page.locator('.wb-legal-pill').innerText());
    const origChecksLabel = await page.locator('.wb-legal-pill').getAttribute('aria-label') || '';
    assert(origChecks.includes('Legal') && /^0 errors, 0 warnings/.test(origChecksLabel), `original checks untouched: ${origChecks} (${origChecksLabel})`);
    ok(`Optimize (${runSeconds}s full run): pool modal 7 groups/14 archetypes/Burning 27 + required/banned + locks, config restore + generic Stage presets/caps, background jobs dedupe + FIFO queue + strip queued/active cancel + toast/Open results, progress/scrying orb cancel, full results/facts/changes/why/alts/made panel/pin/Details/replay, selected+pins reload persistence, stale snapshot/Turns, Copy JSON, Save copy, Save & Compare snapshot + Use my settings, original untouched`);

    // Reset config returns to global defaults; Clear saved results removes persisted snapshot.
    await gotoRoute(page, `/build/${MAIN_BUILD.id}/optimize`);
    await page.waitForSelector('.optimize-page .opt-results .opt-result-head', { timeout: 15000 });
    await page.waitForTimeout(400);
    await page.locator('details.opt-advanced > summary').click();
    await page.waitForTimeout(250);
    await page.locator('.opt-advanced button', { hasText: /^Reset config$/ }).click();
    await page.waitForTimeout(350);
    assert(/Optimizer config reset to global defaults/i.test(norm(await page.locator('.toast').innerText())) && /All creatures/.test(norm(await page.locator('.opt-pool-card').innerText())), 'Reset config clears build override back to global defaults');
    assert(await page.locator('.opt-results .opt-result-head').isVisible(), 'Reset config keeps saved optimizer results');
    await page.locator('.opt-advanced button', { hasText: 'Clear saved results & pins' }).click();
    await page.waitForTimeout(400);
    assert((await page.locator('.opt-results .opt-result-head').count()) === 0 && (await page.locator('.opt-placeholder').count()) === 1, 'Clear saved results removes result panel back to placeholder');
    const clearedState = await readStorageJson(page, `atlas.optimize.result.build.${MAIN_BUILD.id}.v1`);
    assert(!clearedState || (clearedState.snapshot == null && (clearedState.pins || []).length === 0), 'Clear saved results removes snapshot + pins from per-build storage');
    ok('Optimize reset config (returns to global defaults, keeps results) + Clear saved results & pins (placeholder + storage cleared)');
    await context.close();
  }

  // ---------------------------------------------------------------- mobile 390: Home, Codex, Workbench, Numbers, Playbook, Compare, Optimize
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
    assert(mobileNav.length === 3 && mobileNav[0] === 'Builds' && mobileNav[1] === 'Compare' && mobileNav[2] === 'Codex', `mobile nav shows 3 links Builds/Compare/Codex: ${mobileNav.join(', ')}`);
    const mobileNavH = await page.locator('.mobile-nav').evaluate((el) => Math.round(el.getBoundingClientRect().height));
    assert(mobileNavH === 44, `mobile nav is 44px tall (${mobileNavH}px)`);
    assert(await page.locator('.mobile-nav').isVisible() && !(await page.locator('.topnav').isVisible()), 'mobile nav visible while desktop topnav is hidden');
    assert(/Builds 3/.test(norm(await page.locator('.home-tab.is-active').innerText())) && (await page.locator('.build-card').count()) === 3, 'mobile Home renders Builds 3 saved rows');
    assert((await page.locator('.hl-saved-row').count()) === 3, 'mobile Home keeps dense saved rows');
    await page.locator('.home-tab', { hasText: 'Shared' }).click();
    await page.waitForSelector('.home-empty');
    assert(/No shared builds yet/.test(norm(await page.locator('.home-empty').innerText())), 'mobile Shared tab empty state works');
    await page.locator('.home-tab', { hasText: 'Builds' }).click();
    await page.waitForSelector('.build-card');
    ok('mobile home (390px): 3-link 44px mobile nav, dense saved rows/tabs, no overflow');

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
      const a = active.getBoundingClientRect();
      const s = strip.getBoundingClientRect();
      return a.left >= s.left - 1 && a.right <= s.right + 1;
    });
    assert(activeTabVisible, 'deep-linked Codex tab visible in the mobile tab strip');
    await assertNoOverflow(page, 'mobile codex perks');
    ok('mobile Codex: 30/page shelf, deep-link active tab centered/visible, no overflow');

    await openSavedBuildFromHome(page, MAIN_BUILD.name);
    await shot(page, '14-workbench-mobile', false);
    await assertNoOverflow(page, 'mobile workbench');
    assert((await page.locator('.build-nav-tab').count()) === 6, 'mobile workspace tabs count 6');
    const mobileWorkspaceTabs = (await page.locator('.build-nav-tab').allInnerTexts()).map(norm);
    assert(mobileWorkspaceTabs.join('|') === 'Edit|Numbers|Optimize|Upgrade|Playbook|Compare', `mobile workspace tabs: ${mobileWorkspaceTabs.join(' | ')}`);
    assert((await page.locator('.wb-row').count()) === 6 && await page.locator('.wb-roster').isVisible(), 'mobile Workbench renders six roster rows + roster visible');
    assert(await page.locator('.wb-dock').isVisible() && (await page.locator('.wb-dock').getAttribute('aria-label')) === 'Inspector', 'mobile Workbench docks the Inspector below the roster');
    assert((await page.locator('.wb-mode-btn').allInnerTexts()).map(norm).join('|').startsWith('Sheet|Team'), 'mobile mode switch offers Sheet/Team');
    await page.locator('.wb-row-idx').nth(1).click();
    await page.waitForTimeout(300);
    assert((await page.locator('.wb-row.is-selected .wb-row-name').innerText()).includes('Diamond Paragon') && (await page.locator('.wb-insp-title').innerText()).includes('Diamond Paragon'), 'selecting slot 2 updates roster + Inspector');
    await assertNoOverflow(page, 'mobile workbench slot 2');
    await page.locator('.wb-row-more-btn').nth(1).click();
    await page.waitForSelector('.wb-row-more');
    await page.waitForTimeout(250);
    const moreText = norm(await page.locator('.wb-row-more').innerText());
    assert(/Slot 02/i.test(moreText) && /Artifact/i.test(moreText) && /Spell Gems/i.test(moreText) && /Notes/i.test(moreText), `mobile More expander opens Artifact/Spell Gems/Notes: ${moreText.slice(0, 160)}`);
    await assertNoOverflow(page, 'mobile workbench more');
    await page.locator('.wb-row-more-btn').nth(1).click();
    await page.waitForSelector('.wb-row-more', { state: 'detached' });
    await page.locator('.wb-row-creature').nth(1).click();
    await page.waitForSelector('.dp');
    await page.waitForTimeout(300);
    assert((await page.locator('.wb-dock').getAttribute('aria-label')) === 'Docked picker', 'creature button opens docked picker state');
    const dpText = norm(await page.locator('.dp').innerText());
    assert(/Slot 02/i.test(dpText) && /Live preview|Live fusion preview/i.test(dpText), `mobile docked picker renders slot context + preview: ${dpText.slice(0, 140)}`);
    await assertNoOverflow(page, 'mobile workbench picker');
    await page.locator('.dp-close').click();
    await page.waitForSelector('.dp', { state: 'detached' });
    await page.waitForTimeout(200);
    assert((await page.locator('.wb-dock').getAttribute('aria-label')) === 'Inspector', 'closing docked picker returns to Inspector');
    await page.locator('.wb-mode-btn', { hasText: 'Team' }).click();
    await page.waitForSelector('.team-panel');
    assert((await page.locator('.team-nav-btn').count()) === 7, 'mobile Team panel exposes 7 section nav buttons');
    await assertNoOverflow(page, 'mobile workbench team');
    await page.locator('.wb-mode-btn', { hasText: 'Sheet' }).click();
    await page.waitForSelector('.wb-row');
    await page.waitForTimeout(200);
    ok('mobile Workbench: 6 tabs, 6 roster rows + docked Inspector, slot select, More expander, docked picker open/close, Team panel, no overflow');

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
    assert(!(await page.locator('.pb-rail').isVisible().catch(() => false)), 'mobile Playbook hides desktop rail');
    assert((await page.locator('.pb-inline-options').count()) === 1 && !(await page.locator('.pb-inline-options').evaluate((el) => el.open)), 'mobile Playbook inline options start collapsed');
    await page.locator('.pb-inline-options-summary').click();
    await page.waitForTimeout(280);
    assert(await page.locator('.pb-inline-options').evaluate((el) => el.open) && await page.locator('.pb-inline-options-body').isVisible(), 'mobile inline options expand');
    await assertNoOverflow(page, 'mobile playbook options open');
    await page.locator('.pb-inline-options-summary').click();
    await page.waitForTimeout(220);
    assert(!(await page.locator('.pb-inline-options').evaluate((el) => el.open)), 'mobile inline options collapse again');
    assert(await page.locator('.pb-pager').isVisible() && /^Page\s*1\s*\/\s*\d+$/.test(norm(await page.locator('.pb-pager-count').innerText())), 'mobile Playbook keeps one-sheet pager');
    assert(await page.locator('.pb-pager-select').isVisible() && (await page.locator('.pb-pager-select option').count()) >= 6, 'mobile Playbook keeps section jump select');
    assert((await page.locator('.plan-page-sheet').count()) === 1, 'mobile Playbook renders one active sheet');
    const firstToggle = page.locator('.pb-sheet-toggle').first();
    assert(await firstToggle.isVisible() && /Collapse page/i.test(norm(await firstToggle.innerText())), 'mobile page collapse control visible');
    await firstToggle.click();
    await page.waitForTimeout(250);
    assert((await page.locator('.plan-page-sheet.is-collapsed').count()) === 1 && /Expand page/i.test(norm(await firstToggle.innerText())), 'mobile page collapses');
    await firstToggle.click();
    await page.waitForTimeout(200);
    assert((await page.locator('.plan-page-sheet.is-collapsed').count()) === 0, 'mobile page expands again');
    await shot(page, '15-playbook-mobile', false);
    ok('mobile Playbook: inline options open/collapse, jump select, one-sheet pager, collapse/expand page, no overflow');

    await page.locator('.build-nav-tab', { hasText: 'Compare' }).click();
    await page.waitForSelector('.compare-page');
    await page.waitForFunction(() => document.querySelectorAll('.compare-chip').length === 3 && document.querySelectorAll('.compare-arena-col').length === 3 && document.querySelectorAll('.compare-scenario-tab').length >= 3, null, { timeout: 25000 });
    await page.waitForTimeout(1500);
    assert((await page.locator('.compare-chip').count()) === 3, 'mobile Compare auto-fills 3 saved builds');
    assert(await page.locator('.compare-tray').isVisible(), 'mobile Compare tray visible');
    await assertNoOverflow(page, 'mobile compare');
    assert((await page.locator('.compare-mobile-builds').count()) === 0, 'no legacy separate mobile build cards');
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
    assert((await metricsWrap.locator('.compare-best-badge, .compare-metrics-table .best-badge, .compare-metrics-table .is-best').count()) >= 1, 'mobile detailed metrics table highlights winners');
    await assertNoOverflow(page, 'mobile compare metrics open');
    await page.locator('.compare-chip').nth(1).locator('.compare-remove-btn').click();
    await page.waitForTimeout(450);
    assert((await page.locator('.compare-chip').count()) === 2, 'mobile Compare tray remove works');
    assert((await page.locator('.compare-add-card').count()) === 1, 'mobile Compare offers Add build slot');
    await page.getByRole('button', { name: /Reset picks/i }).click();
    await page.waitForTimeout(900);
    assert((await page.locator('.compare-chip').count()) === 3, 'mobile Reset picks restores 3 saved chips');
    await assertNoOverflow(page, 'mobile compare after tray changes');
    await shot(page, '15b-compare-mobile', false);
    ok('mobile Compare: scenario tabs -> ArenaBoard cards/metric bars/winners, scrollable detailed metrics, auto-fill 3, tray remove/reset, no overflow');

    await page.locator('.build-nav-tab', { hasText: 'Optimize' }).click();
    await page.waitForSelector('.optimize-page');
    await page.waitForTimeout(700);
    await assertNoOverflow(page, 'mobile optimize');
    assert(await page.locator('.opt-dock').isVisible(), 'mobile Optimize dock visible');
    assert(!(await page.locator('details.opt-advanced').evaluate((el) => el.open)), 'mobile Optimize advanced settings stay collapsed');
    assert(!(await page.locator('.opt-runbar-action').isVisible().catch(() => false)), 'mobile Optimize hides inline run action in favor of dock');
    const dockRun = page.locator('.opt-dock .opt-dock-run');
    assert(/Run optimizer/i.test(norm(await dockRun.innerText())) && await inViewport(page, dockRun), 'mobile docked Run optimizer visible in viewport');
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await page.waitForTimeout(350);
    const dockVisibleAfterScroll = await page.locator('.opt-dock').isVisible();
    const dockBox = await page.locator('.opt-dock').boundingBox();
    assert(dockVisibleAfterScroll && !!dockBox && dockBox.y + dockBox.height <= 845 && dockBox.y >= 0, `mobile Optimize dock stays fixed in viewport after scroll: ${JSON.stringify(dockBox)}`);
    await shot(page, '15c-optimize-mobile', false);
    ok('mobile Optimize: fixed dock Run in viewport at top + after scroll, inline action hidden, advanced collapsed, no overflow');
    await context.close();
  }

  // ---------------------------------------------------------------- mobile Shared builds (390px)
  if (want('mobile-shared')) {
    const { context, page } = await newPage({ width: 390, height: 844 }, { sharedShard: SHARED_SHARD });
    await gotoHome(page);
    await page.locator('.home-tab', { hasText: 'Shared' }).click();
    await page.waitForSelector('.shared-row');
    await page.waitForTimeout(400);
    await assertNoOverflow(page, 'mobile shared');
    assert((await page.locator('.shared-row').count()) === 4, 'mobile Shared renders four shared rows');
    assert(/Shared 4/.test(norm(await page.locator('.home-tab.is-active').innerText())), 'mobile Shared tab count 4');
    const firstShared = page.locator('.shared-row', { hasText: 'Smoke Blaze Evoker' }).first();
    const sharedRowText = norm(await firstShared.innerText());
    assert(/Smoke Blaze Evoker/.test(sharedRowText) && /Approved/i.test(sharedRowText) && /Details/i.test(sharedRowText) && /Save a copy/i.test(sharedRowText), `mobile shared row keeps name/approved/actions: ${sharedRowText.slice(0, 180)}`);
    assert(await firstShared.locator('.lib-row-actions button', { hasText: 'Details' }).isVisible(), 'mobile shared Details button visible');
    assert((await page.locator('.mobile-nav-link').allInnerTexts()).map(norm).join('|') === 'Builds|Compare|Codex' && await page.locator('.mobile-nav').isVisible(), 'mobile Shared keeps 3-link mobile nav');
    await shot(page, '05b-shared-mobile', false);
    await firstShared.locator('.lib-row-name').click();
    await page.waitForSelector('.modal-card .shared-detail');
    await page.waitForTimeout(300);
    const detailText = norm(await page.locator('.modal-card .shared-detail').innerText());
    assert(/Approved build/i.test(detailText) && /Community votes/i.test(detailText) && /Simulated summary/i.test(detailText), 'mobile shared detail modal opens with votes + evidence');
    const modalOverflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert(modalOverflow <= 1, `mobile shared detail modal has no horizontal overflow (${modalOverflow}px)`);
    await page.keyboard.press('Escape');
    await page.waitForSelector('.modal-card', { state: 'detached' });
    await assertNoOverflow(page, 'mobile shared after modal');
    ok('mobile Shared (390px): 4 dense shared rows, Approved + votes/evidence detail modal fits, 3-link nav, no overflow');
    await context.close();
  }

  // ---------------------------------------------------------------- tablet 820: labels, 6 tabs, inline Optimize run
  if (want('tablet')) {
    const { context, page } = await newPage({ width: 820, height: 1000 }, { seedBuilds: [MAIN_BUILD] });
    await gotoHome(page);
    await page.waitForSelector('.build-card');
    const navNamed = await page.evaluate(() => Array.from(document.querySelectorAll('.topnav-link')).every((a) => (a.textContent || '').trim().length > 0 && getComputedStyle(a).display !== 'none'));
    assert(navNamed && !(await page.locator('.mobile-nav').isVisible().catch(() => false)), 'tablet top nav keeps visible text labels and mobile nav hidden');
    await assertNoOverflow(page, 'tablet home');
    await openSavedBuildFromHome(page, MAIN_BUILD.name);
    assert((await page.locator('.build-nav-tab').count()) === 6, 'tablet workspace tabs count 6');
    assert((await page.locator('.wb-row').count()) === 6 && await page.locator('.wb-roster').isVisible(), 'tablet workbench renders six roster rows');
    await assertNoOverflow(page, 'tablet workbench');
    ok('tablet 820px: labelled top nav, 6-tab workspace, Workbench roster fits without overflow');

    await page.locator('.build-nav-tab', { hasText: 'Optimize' }).click();
    await page.waitForSelector('.optimize-page');
    await page.waitForTimeout(500);
    await assertNoOverflow(page, 'tablet optimize');
    const tabletRun = page.locator('.opt-runbar .opt-run-btn');
    assert(await tabletRun.isVisible() && /Run optimizer/i.test(norm(await tabletRun.innerText())) && await inViewport(page, tabletRun), 'tablet Optimize shows inline Run optimizer in viewport at top');
    assert((await page.locator('.opt-dock').count()) === 0, 'tablet Optimize hides mobile dock');
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await page.waitForTimeout(250);
    await tabletRun.scrollIntoViewIfNeeded();
    await page.waitForTimeout(200);
    assert(await inViewport(page, tabletRun), 'tablet inline Run optimizer reachable after scroll');
    await shot(page, '16-optimize-tablet', false);
    ok('tablet Optimize: inline Run optimizer in viewport at top and reachable, no dock, no overflow');
    await context.close();
  }

  // ---------------------------------------------------------------- PWA offline: dynamic precache + routes + no tutorial media
  if (want('pwa')) {
    const offlineResourceConsole = (m) => {
      const url = m.location().url || '';
      if (/\/media\/tutorial\//.test(url) || /\/sprites\//.test(url)) return true;
      if (/\.(png|jpe?g|gif|webp|svg|mp4|webm|vtt|srt)(\?.*)?$/i.test(url)) return true;
      const text = m.text();
      if (/Failed to load resource/i.test(text) && /(sprites|media\/tutorial|\.(png|jpe?g|gif|webp|svg|mp4|vtt|srt))/i.test(text)) return true;
      return false;
    };
    const { context, page } = await newPage(
      { width: 1280, height: 900 },
      { serviceWorkers: 'allow', ignoreConsole: offlineResourceConsole },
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
    let expectedPrecache = 0;
    let swText = '';
    if (fs.existsSync(swPath)) {
      swText = fs.readFileSync(swPath, 'utf8');
      expectedPrecache = [...swText.matchAll(/\{url:"([^"]+)"/g)].length;
    }
    assert(expectedPrecache >= 60, `dynamic sw.js precache count found (${expectedPrecache})`);
    assert(precache.urls.length === expectedPrecache, `precache holds ${precache.urls.length} entries (expected dynamic ${expectedPrecache})`);
    const dataShardFiles = fs.readdirSync(path.resolve('public', 'data')).filter((f) => f.endsWith('.json'));
    for (const required of [
      '/index.html', '/manifest.webmanifest', '/icon-192.png', '/icon-512.png',
      '/data/meta.json', '/data/creatures.json', '/data/traits.json', '/data/spells.json', '/data/specs.json',
      '/data/scenarios.json', '/data/sharedBuilds.json', '/data/materials.json', '/data/artifactMods.json',
    ]) {
      assert(precache.urls.includes(required), `precache includes ${required}`);
    }
    for (const file of dataShardFiles) {
      assert(precache.urls.includes(`/data/${file}`), `precache includes data shard /data/${file}`);
    }
    assert(!precache.urls.some((u) => /atlasGuides/i.test(u) || /\/data\/guides/i.test(u)), 'precache has no retired Atlas guides shard');
    for (const chunk of [
      'CodexPage', 'TutorialPage', 'UpgradePage', 'PlaybookPage', 'OptimizePage', 'ComparePage',
      'NumbersPage', 'WorkbenchPage', 'SubmitPage', 'optimizer.worker',
    ]) {
      assert(precache.urls.some((u) => u.startsWith(`/assets/${chunk}-`) && u.endsWith('.js')), `precache includes lazy chunk ${chunk}`);
    }
    assert(!precache.urls.some((u) => /\/assets\/(DataPage|GuidePage|FusionPage)-/.test(u)), 'precache has no removed DataPage/GuidePage/FusionPage chunks');
    assert(!precache.urls.some((u) => u.includes('/media/tutorial/')), 'tutorial videos/captions/posters are excluded from precache');
    assert(!initialCaches.some((c) => c.urls.some((u) => u.includes('/media/tutorial/'))), 'no cache holds tutorial media after install');

    // Warm routes online with three saved builds so lazy chunks + data are exercised.
    await page.evaluate((builds) => {
      localStorage.setItem('siralim-atlas.builds.v1', JSON.stringify(builds));
    }, [MAIN_BUILD, ALPHA_BUILD, BETA_BUILD]);
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('.build-card');
    for (const [route, selector] of [
      ['/tutorial', '.tutorial-page'],
      ['/compare', '.compare-page'],
      ['/codex', '.codex-page'],
      ['/codex?tab=materials', '.codex-material-row'],
      ['/codex?tab=scenarios', '.codex-scenario-row'],
      ['/codex?tab=data', '.codex-data'],
      [`/build/${MAIN_BUILD.id}`, '.wb-head'],
      [`/build/${MAIN_BUILD.id}/playbook`, '.playbook-page .plan-page-sheet'],
    ]) {
      await gotoRoute(page, route);
      await page.waitForSelector(selector, { timeout: 15000 });
      await page.waitForTimeout(route === '/compare' ? 1500 : 500);
    }
    await page.evaluate(() => { localStorage.removeItem('siralim-atlas.builds.v1'); });
    await context.setOffline(true);

    // Offline fresh Home → empty Builds diorama.
    await page.goto(BASE, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.home', { timeout: 15000 });
    await page.waitForSelector('.home-empty', { timeout: 15000 });
    await page.waitForTimeout(250);
    assert(/No builds yet/.test(norm(await page.locator('.home-empty').innerText())) && /Builds/.test(norm(await page.locator('.home-tab.is-active').innerText())), 'offline fresh Home shows empty Builds diorama');
    assert((await page.locator('.build-card').count()) === 0 && (await page.locator('.mobile-nav-link').count()) === 3, 'offline fresh Home has no saved builds and keeps shell nav');
    await shot(page, '17-pwa-offline-home', false);

    // Restore saved builds offline; Home + Workbench.
    await page.evaluate((builds) => {
      localStorage.setItem('siralim-atlas.builds.v1', JSON.stringify(builds));
    }, [MAIN_BUILD, ALPHA_BUILD, BETA_BUILD]);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.home', { timeout: 15000 });
    await page.waitForSelector('.build-card', { timeout: 15000 });
    assert((await page.locator('.build-card').count()) === 3 && (await page.locator('.build-card-title').allInnerTexts()).map(norm).includes(MAIN_BUILD.name), 'offline Home renders three saved builds');
    await page.evaluate((id) => { location.hash = `#/build/${id}`; }, MAIN_BUILD.id);
    await page.waitForSelector('.wb-head', { timeout: 15000 });
    await waitSaved(page);
    assert((await page.locator('.wb-name-input').inputValue()) === MAIN_BUILD.name && (await page.locator('.build-nav-tab').count()) === 6, 'offline Workbench renders build + six workspace tabs');

    // Offline Playbook.
    await page.evaluate((id) => { location.hash = `#/build/${id}/playbook`; }, MAIN_BUILD.id);
    await page.waitForSelector('.playbook-page .plan-page-sheet', { timeout: 15000 });
    await page.waitForTimeout(500);
    assert(norm(await page.locator('.plan-sheet-summary').first().innerText()).includes(MAIN_BUILD.name), 'offline Playbook renders build sheet');

    // Offline Compare (three saved builds, scenarios, arena, matrix).
    await page.evaluate(() => { location.hash = '#/compare'; });
    await page.waitForSelector('.compare-page', { timeout: 15000 });
    await page.waitForFunction(() => document.querySelectorAll('.compare-chip').length === 3 && document.querySelectorAll('.compare-arena-col').length === 3 && document.querySelectorAll('.compare-scenario-tab').length >= 3, null, { timeout: 30000 });
    await page.waitForTimeout(1300);
    const offlineCompareTitles = (await page.locator('.compare-chip .compare-chip-title').allInnerTexts()).map(norm);
    assert(offlineCompareTitles.includes(MAIN_BUILD.name) && (await page.locator('.compare-chip').count()) === 3, `offline Compare shows three saved builds: ${offlineCompareTitles.join(' | ')}`);
    assert((await page.locator('.compare-scenario-tab').count()) >= 3 && (await page.locator('.compare-arena-section .arena-metric-row').count()) > 0 && (await page.locator('.compare-alert').count()) === 0, 'offline Compare evaluates scenarios + arena without errors');
    await setAccordion(page.locator('.compare-overview-matrix-acc'), 'At a glance matrix', true);
    assert((await page.locator('.compare-matrix-cell').count()) > 0, 'offline Compare overview matrix renders');
    await setAccordion(page.locator('.compare-arena-section .compare-all-metrics-acc'), 'All scenario focus metrics', true);
    assert((await page.locator('.compare-arena-section .compare-all-metrics-acc .compare-metrics-table tbody tr').count()) > 0, 'offline Compare active scenario metrics render');

    // Offline Codex: Materials, Scenarios, Data + /data redirect.
    await page.evaluate(() => { location.hash = '#/codex?tab=materials'; });
    await page.waitForSelector('.codex-page .codex-material-row', { timeout: 15000 });
    await page.waitForTimeout(350);
    const offlineMaterials = norm(await page.locator('.codex-shelf-summary').innerText());
    assert(/1,738 trait materials/.test(offlineMaterials) && (await page.locator('.codex-material-row').count()) >= 1, `offline Codex Materials renders 1,738 archive: ${offlineMaterials}`);
    await page.evaluate(() => { location.hash = '#/codex?tab=scenarios'; });
    await page.waitForSelector('.codex-page .codex-scenario-row', { timeout: 15000 });
    await page.waitForTimeout(350);
    const offlineScenarios = norm(await page.locator('.codex-shelf-summary').innerText());
    assert(/708 scenarios/.test(offlineScenarios) && (await page.locator('.codex-scenario-row').count()) >= 1, `offline Codex Scenarios renders 708 archive: ${offlineScenarios}`);
    await page.evaluate(() => { location.hash = '#/codex?tab=data'; });
    await page.waitForSelector('.codex-data', { timeout: 15000 });
    await page.waitForTimeout(450);
    assert((await page.locator('.coverage-row').count()) === 13 && /99\.5%/.test(norm(await page.locator('.data-stats').innerText())), 'offline Codex Data renders coverage table + 99.5% stats');
    await page.evaluate(() => { location.hash = '#/data'; });
    await page.waitForSelector('.codex-data', { timeout: 15000 });
    assert(/#\/codex\?tab=data/.test(page.url()), 'offline /data redirects to Codex?tab=data');
    await page.evaluate(() => { location.hash = '#/guides/hell-knight-infernal-vanguard'; });
    await page.waitForSelector('.home', { timeout: 15000 });
    await page.waitForTimeout(200);
    assert((await page.evaluate(() => location.hash)) === '#/' && (await page.locator('.guide-page').count()) === 0, 'offline retired /guides route redirects to Home');

    // Offline Tutorial (two cuts, paused player, transcript).
    await page.evaluate(() => { location.hash = '#/tutorial'; });
    await page.waitForSelector('.tutorial-page', { timeout: 15000 });
    await page.waitForTimeout(450);
    const offlineTutorialChapters = await page.locator('.tut-chapters .tut-chapter').count();
    assert((await page.locator('.tut-cut-card').count()) === 2 && (await page.locator('video.tut-video').getAttribute('controls')) !== null && await page.locator('video.tut-video').evaluate((v) => v.paused), 'offline Tutorial renders both cuts + paused video UI');
    await page.locator('details.tut-transcript summary').click();
    await page.waitForTimeout(250);
    assert(await page.locator('details.tut-transcript').evaluate((el) => el.open) && (await page.locator('.tut-transcript-section').count()) === offlineTutorialChapters && offlineTutorialChapters >= 6, `offline Tutorial transcript toggles and renders all ${offlineTutorialChapters} chapter sections`);
    await shot(page, '17b-pwa-offline-tutorial', false);

    // Offline use never caches excluded tutorial media; precache stays stable.
    const afterCaches = await readCaches();
    const afterPrecache = afterCaches.find((c) => c.name.startsWith('workbox-precache-v2-'));
    assert(afterPrecache && afterPrecache.urls.length === expectedPrecache, 'precache entry count remains stable after offline use');
    assert(!afterCaches.some((c) => c.urls.some((u) => u.includes('/media/tutorial/'))), 'tutorial media is never cached by offline use');
    await context.setOffline(false);
    ok(`PWA offline: ${expectedPrecache}-entry dynamic precache (all ${dataShardFiles.length} data shards + lazy chunks incl Codex/Workbench/Playbook/Optimize/Compare/Upgrade/Submit, no retired guides/DataPage chunks, no tutorial media), fresh/saved offline Home, Workbench, Playbook, Compare arena/matrix/metrics, Codex Materials/Scenarios/Data + /data & /guides redirects, Tutorial transcript; precache stable`);
    await context.close();
  }

  // ---------------------------------------------------------------- Codex traits full coverage regression
  if (want('bugs')) {
    const { context, page } = await newPage({ width: 1440, height: 1000 });
    await gotoRoute(page, '/codex?tab=traits');
    await page.waitForSelector('.codex-page');
    await page.waitForTimeout(500);
    const traitTabLabel = await page.locator('#codex-tab-traits').getAttribute('aria-label');
    assert(/^Traits, 1,780 entries$/.test(traitTabLabel || ''), `Codex Traits tab aria-label reports all 1,780 entries (${traitTabLabel})`);
    assert(/^Traits\s+1,780$/.test(norm(await page.locator('#codex-tab-traits').innerText())), `Codex Traits tab label/count shows 1,780: ${norm(await page.locator('#codex-tab-traits').innerText())}`);
    const shelfSummary = norm(await page.locator('.codex-shelf-summary').innerText());
    assert(/Showing 1–30 of 1,780 traits . Page 1 of 60/.test(shelfSummary), `Traits shelf paginates all 1,780 (60 pages): ${shelfSummary}`);
    const expectedNoStack = TRAITS.filter((t) => t.doesNotStack).length;
    const expectedNoStackPages = Math.ceil(expectedNoStack / 30);
    const noStackChip = page.locator('.codex-shelf-filters .codex-chip', { hasText: /No-stack/i });
    assert((await noStackChip.count()) === 1 && norm(await noStackChip.innerText()).includes(expectedNoStack.toLocaleString('en-US')), `Codex No-stack facet reports ${expectedNoStack.toLocaleString('en-US')} traits: ${norm(await noStackChip.innerText())}`);
    await noStackChip.click();
    await page.waitForTimeout(350);
    const filteredSummary = norm(await page.locator('.codex-shelf-summary').innerText());
    assert(new RegExp(`Showing 1–30 of ${expectedNoStack.toLocaleString('en-US')} traits .* Page 1 of ${expectedNoStackPages}`).test(filteredSummary), `No-stack filter narrows to ${expectedNoStack} traits: ${filteredSummary}`);
    assert((await page.locator('.codex-trait-row').count()) === 30 && /tNoStack=1/.test(page.url()), 'filtered trait rows render 30 per page + URL filter');
    await noStackChip.click();
    await page.waitForTimeout(300);
    assert(/Showing 1–30 of 1,780 traits/.test(norm(await page.locator('.codex-shelf-summary').innerText())), 'clearing Does not stack restores all 1,780 traits');
    await page.locator('.codex-search-clear').click().catch(() => {});
    await page.waitForTimeout(200);
    await gotoRoute(page, '/codex?tab=traits&page=60');
    await page.waitForSelector('.codex-page');
    await page.waitForTimeout(500);
    const lastPageSummary = norm(await page.locator('.codex-shelf-summary').innerText());
    assert(/Showing 1,771–1,780 of 1,780 traits .* Page 60 of 60/.test(lastPageSummary), `last traits page reachable with all entries: ${lastPageSummary}`);
    assert((await page.locator('.codex-trait-row').count()) === 10, 'last traits page renders final 10 rows');
    ok(`Codex traits full coverage regression: tab reports 1,780 entries + 60 pages, No-stack facet ${expectedNoStack.toLocaleString('en-US')}/${expectedNoStackPages} pages, last page 1,771–1,780 reachable (shadowing bug stays fixed)`);
    await context.close();
  }

  // __SMOKE_SECTIONS__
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

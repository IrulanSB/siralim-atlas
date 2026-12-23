// End-to-end smoke checks and screenshots for Siralim Atlas v4.0.0:
// Home (lean saved menu, Shared Approved/In review segments, /shared/:slug pages + API voting + Turnstile),
// Workbench (7-tab workspace, Sheet/Team/Setup), Numbers (4 hero tiles + Run overrides), Replay route,
// Optimize (config/All jobs/stage), Playbook (Compact default + Export sheet), Submit (3 steps + direct backend),
// Compare arena/Details drawer, Codex (categories/sub-tabs/pinned Data), Upgrade (Paste + Non-destructive),
// Tutorial, full-page Settings hub + Storage table, responsive layouts, PWA offline and 11px/copy guards.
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
// v4 fixtures, browser helpers and API/Turnstile mocks
// ---------------------------------------------------------------------------
const TURNSTILE_SITE_KEY = '0x4AAAAAAG9UkVAenfInN-2U';
const LIVE_API_BASE = 'https://iru-api.iru-api.workers.dev';
const LAST_EXPORT_KEY = 'siralim.atlas.settings.lastExport';
const DEFAULT_SIM_OPTIONS = {
  level: 100, horizon: 5, scenario: 'dummy', gearMode: 'benchmark',
  baseline: { guildBonuses: false, mastery: false, knowledge: false, personality: false },
  dummy: { hp: null, defense: null }, scenarioId: null, realmDepth: 1, enemyLevel: null, encounter: null,
  difficulty: 0, instability: 0, objective: 'clear', survivalTurns: 5,
};
const UPGRADE_TARGET = makeBuild({
  id: 'build_smoke_upgrade_target', name: 'Smoke Evoker Upgraded Target', specId: 'spec:evoker',
  creatureIds: SET_A, gear: 'full', updatedAt: '2026-06-04T12:00:00.000Z',
});
for (const slot of UPGRADE_TARGET.party) {
  slot.artifact.tier = 10;
  for (const gem of slot.gems) gem.tier = 5;
}
if (UPGRADE_TARGET.relics[0]) UPGRADE_TARGET.relics[0].rank = 10;
for (const key of Object.keys(UPGRADE_TARGET.cardTargets)) UPGRADE_TARGET.cardTargets[key] = 2;
for (const key of Object.keys(UPGRADE_TARGET.guildTargets)) UPGRADE_TARGET.guildTargets[key] = 2;

const MOCK_PENDING_V4 = [
  {
    id: 'sub_pending001',
    submissionId: 'sub_pending001',
    title: 'Pending Evoker Build',
    url: '',
    htmlUrl: '',
    author: 'Pending Author',
    createdAt: '2026-12-20T12:00:00.000Z',
    updatedAt: '2026-12-21T12:00:00.000Z',
    labels: [],
    status: 'in_review',
    slug: null,
    votes: { id: 'sub_pending001', up: 14, down: 2, heart: 3, laugh: 1, hooray: 2, confused: 0, rocket: 4, eyes: 1, total: 27, net: 12, capturedAt: '2026-12-22T12:00:00.000Z', stale: false },
    preview: {
      formatVersion: 2,
      submissionId: 'sub_pending001',
      title: 'Pending Evoker',
      name: 'Pending Evoker Build',
      credit: 'Pending Author',
      author: 'Pending Author',
      stage: 'story',
      specializationId: 'spec:animator',
      specName: 'Animator',
      rd: 55,
      testedRd: 55,
      tags: ['beginner-friendly', 'budget', 'combo'],
      experimental: false,
      summary: 'A short pending summary for smoke tests.',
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
    id: 'sub_pending_bad',
    submissionId: 'sub_pending_bad',
    title: 'Unreadable pending packet',
    url: '',
    htmlUrl: '',
    author: 'brokenpacket',
    createdAt: '2026-12-19T12:00:00.000Z',
    updatedAt: '2026-12-19T12:00:00.000Z',
    labels: [],
    status: 'in_review',
    parseError: 'No readable preview.',
    votes: { id: 'sub_pending_bad', up: 0, down: 0, heart: 0, laugh: 0, hooray: 0, confused: 0, rocket: 0, eyes: 0, total: 0, net: 0, capturedAt: '2026-12-22T12:00:00.000Z', stale: false },
  },
];

const MOCK_PENDING_DETAIL = {
  id: 'sub_pending001',
  status: 'in_review',
  slug: null,
  meta: {
    title: 'Pending Evoker Build',
    credit: 'Pending Author',
    era: 'story',
    summary: 'A short pending summary for smoke tests.',
    strategy: 'Shield up, then burn the boss down.',
    tags: ['beginner-friendly', 'budget', 'combo'],
    realmDepth: 55,
    turnOrder: 'Shield first.',
    macros: 'Cast twice.',
  },
  preview: MOCK_PENDING_V4[0].preview,
  votes: MOCK_PENDING_V4[0].votes,
  createdAt: '2026-12-20T12:00:00.000Z',
  updatedAt: '2026-12-21T12:00:00.000Z',
};

const V4_ID_VOTES = {
  sub_smokeapproved0001: { id: 'sub_smokeapproved0001', up: 14, down: 2, heart: 3, laugh: 1, hooray: 2, confused: 0, rocket: 4, eyes: 1, total: 27, net: 12, capturedAt: '2026-12-22T12:00:00.000Z', stale: false },
  'smoke-evoker-blaze': { id: 'sub_smokeapproved0001', up: 14, down: 2, heart: 3, laugh: 1, hooray: 2, confused: 0, rocket: 4, eyes: 1, total: 27, net: 12, capturedAt: '2026-12-22T12:00:00.000Z', stale: false },
  'smoke-evoker-ember': { id: 'smoke-evoker-ember', up: 8, down: 1, heart: 2, laugh: 1, hooray: 0, confused: 1, rocket: 1, eyes: 0, total: 14, net: 7, capturedAt: '2026-12-22T12:00:00.000Z', stale: false },
  'smoke-evoker-frost': { id: 'smoke-evoker-frost', up: 2, down: 3, heart: 0, laugh: 0, hooray: 0, confused: 0, rocket: 0, eyes: 0, total: 5, net: -1, capturedAt: '2026-12-21T12:00:00.000Z', stale: true, warning: 'serving stale cache' },
  'smoke-cleric-clean': { id: 'smoke-cleric-clean', up: 3, down: 1, heart: 1, laugh: 0, hooray: 0, confused: 0, rocket: 0, eyes: 0, total: 5, net: 2, capturedAt: '2026-12-22T12:00:00.000Z', stale: false },
};

function mockVoteEntry(id, patch = {}) {
  const base = { id, up: 5, down: 1, heart: 0, laugh: 0, hooray: 0, confused: 0, rocket: 0, eyes: 0, capturedAt: '2026-12-22T12:00:00.000Z', stale: false, ...patch };
  const total = REACTION_FIELDS.reduce((n, f) => n + (base[f] || 0), 0);
  return { ...base, total, net: (base.up || 0) - (base.down || 0) };
}

const REACTION_FIELDS = ['up', 'down', 'heart', 'laugh', 'hooray', 'confused', 'rocket', 'eyes'];

const TURNSTILE_SCRIPT_STUB = `window.turnstile = {
  render: function (el, opts) {
    el.innerHTML = '<div class="fake-turnstile">Verification widget</div>';
    window.__turnstileSites = window.__turnstileSites || [];
    window.__turnstileSites.push(opts && opts.sitekey);
    window.setTimeout(function () { try { opts && opts.callback && opts.callback('smoke-turnstile-token'); } catch (e) {} }, 30);
    return 'widget-' + window.__turnstileSites.length;
  },
  remove: function () {},
  reset: function () {}
};`;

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

async function serveMockApi(route, api) {
  const req = route.request();
  const method = req.method();
  const u = new URL(req.url());
  const key = `${method} ${u.pathname}${u.search}`;
  api.calls.push(key);
  const refresh = u.searchParams.get('refresh') === '1';
  const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
  if (u.pathname === '/health') {
    return json({
      ok: true,
      service: 'iru-api',
      turnstileRequired: api.turnstileRequired ?? true,
      turnstileSiteKey: api.siteKey ?? TURNSTILE_SITE_KEY,
    });
  }
  if (u.pathname === '/v1/atlas/votes' && method === 'GET') {
    const idsParam = u.searchParams.get('ids');
    const issuesParam = u.searchParams.get('issues');
    if (idsParam) {
      const votes = {};
      for (const id of idsParam.split(',').map((s) => s.trim()).filter(Boolean)) {
        const source = (api.idVotes && api.idVotes[id]) || (V4_ID_VOTES && V4_ID_VOTES[id] && api.useDefaultIdVotes ? V4_ID_VOTES[id] : null);
        if (source) votes[id] = { ...source, id: source.id || id };
        else if (api.defaultIdVote) votes[id] = mockVoteEntry(id);
      }
      return json({ ok: true, votes });
    }
    if (issuesParam) {
      const votes = {};
      for (const n of issuesParam.split(',').filter(Boolean)) {
        const source = (refresh ? api.refreshVotes?.[n] : null) ?? api.votes?.[n];
        if (source) votes[n] = source;
      }
      return json({ ok: true, votes });
    }
    return json({ ok: true, votes: {} });
  }
  if (/^\/v1\/atlas\/votes\/\d+$/.test(u.pathname) && method === 'GET') {
    const n = u.pathname.split('/').pop();
    const source = (refresh ? api.refreshVotes?.[n] : null) ?? api.votes?.[n];
    return json({ ok: true, votes: source ? { [n]: source } : {} });
  }
  if (u.pathname === '/v1/atlas/pending' && method === 'GET') {
    const list = refresh ? (api.refreshPending ?? api.pending ?? []) : (api.pending ?? []);
    return json({ ok: true, pending: list, generatedAt: '2026-12-22T12:00:00.000Z', stale: api.pendingStale === true, cached: false, repo: 'IrulanSB/siralim-atlas' });
  }
  if (u.pathname === '/v1/atlas/submissions' && method === 'GET') {
    const status = u.searchParams.get('status') || '';
    const list = status === 'approved' ? (api.approvedSubmissions ?? []) : (api.submissions ?? []);
    return json({ ok: true, submissions: list });
  }
  if (u.pathname === '/v1/atlas/submissions' && method === 'POST') {
    let body = {};
    try { body = JSON.parse(req.postData() || '{}'); } catch { body = {}; }
    api.lastSubmit = body;
    const meta = body.meta || {};
    const id = api.submissionId ?? 'sub_smokecreated01';
    const detail = {
      id,
      status: 'in_review',
      slug: null,
      meta: { ...meta, title: meta.title || 'Smoke submission', credit: meta.credit || 'Smoke Submitter' },
      build: body.build,
      preview: {
        formatVersion: 2, submissionId: id, title: meta.title || 'Smoke submission', name: meta.title || 'Smoke submission',
        credit: meta.credit || 'Smoke Submitter', author: meta.credit || 'Smoke Submitter', stage: meta.era || '', rd: meta.realmDepth ?? null,
        tags: meta.tags || [], summary: meta.summary || '', strategy: meta.strategy || '',
        partyCount: Array.isArray(body.build?.party) ? body.build.party.filter((s) => s?.creatureId).length : 0,
        party: Array.isArray(body.build?.party) ? body.build.party.map((s) => ({ creatureId: s?.creatureId ?? null, fusionId: s?.fusionId ?? null })) : [],
      },
      votes: mockVoteEntry(id, { up: 0, down: 0 }),
      createdAt: '2026-12-22T12:00:00.000Z',
      updatedAt: '2026-12-22T12:00:00.000Z',
    };
    api.createdDetails = api.createdDetails || {};
    api.createdDetails[id] = detail;
    return json({ ok: true, submission: detail });
  }
  const voteMatch = /^\/v1\/atlas\/submissions\/([^/]+)\/vote$/.exec(u.pathname);
  if (voteMatch && method === 'POST') {
    const id = decodeURIComponent(voteMatch[1]);
    let body = {};
    try { body = JSON.parse(req.postData() || '{}'); } catch { body = {}; }
    api.voteRequests = api.voteRequests || [];
    api.voteRequests.push({ id, body });
    const votes = api.voteResponse?.votes ?? mockVoteEntry(id, { up: 15, down: 2, heart: 3, laugh: 1, hooray: 2, confused: 0, rocket: 4, eyes: 1 });
    return json({ ok: true, ballotToken: api.ballotToken ?? 'ballot_smoke_1', votes, ballot: api.voteResponse?.ballot ?? { vote: body.vote ?? 'up', reaction: null } });
  }
  const detailMatch = /^\/v1\/atlas\/submissions\/([^/]+)$/.exec(u.pathname);
  if (detailMatch && method === 'GET') {
    const id = decodeURIComponent(detailMatch[1]);
    const found = api.details?.[id]
      ?? api.createdDetails?.[id]
      ?? (api.pending || []).find((p) => p.id === id || p.submissionId === id || p.slug === id)
      ?? null;
    if (found) {
      if (found.preview || found.status) return json({ ok: true, submission: found });
      return json({ ok: true, submission: MOCK_PENDING_DETAIL });
    }
    if (id === 'sub_pending001') return json({ ok: true, submission: MOCK_PENDING_DETAIL });
    if (api.defaultDetail) return json({ ok: true, submission: { id, status: 'in_review', meta: { title: id, credit: 'Smoke Author', era: 'guilds', summary: 'Smoke detail', strategy: 'Smoke strategy detail for backend sync.' }, votes: mockVoteEntry(id) } });
    return json({ ok: false, error: 'not_found' }, 404);
  }
  return json({ ok: false, error: 'not_found' }, 404);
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
  let apiMockRef = null;
  if (opts.apiMock) {
    const api = opts.apiMock;
    api.calls = api.calls || [];
    apiMockRef = api;
    const configBase = api.enabled === false ? '' : (api.baseUrl ?? 'https://mock-api.test');
    await context.route(/\/api-config\.json(\?.*)?$/, (route) => route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        apiBaseUrl: configBase,
        turnstileSiteKey: configBase ? (api.siteKey ?? TURNSTILE_SITE_KEY) : '',
      }),
    }));
    if (configBase) {
      await context.route(`${configBase}/**`, (route) => serveMockApi(route, api));
    }
  } else {
    // Default context: mock the configured live Worker so smoke runs offline and fast.
    const defaultApi = {
      calls: apiCalls,
      pending: [],
      refreshPending: [],
      votes: {},
      refreshVotes: {},
      approvedSubmissions: [],
      defaultDetail: true,
    };
    await context.route(`${LIVE_API_BASE}/**`, (route) => serveMockApi(route, defaultApi));
  }
  await context.route('https://challenges.cloudflare.com/**', (route) => route.fulfill({
    status: 200,
    contentType: 'application/javascript',
    body: TURNSTILE_SCRIPT_STUB,
  }));
  if (opts.mockExternal) {
    const baseOrigin = new URL(BASE).origin;
    const skipOrigins = new Set([baseOrigin, LIVE_API_BASE, 'https://mock-api.test']);
    await context.route(/^https?:\/\//, (route) => {
      const requestUrl = new URL(route.request().url());
      if (skipOrigins.has(requestUrl.origin) || requestUrl.hostname === 'challenges.cloudflare.com') return route.fallback();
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
          if (window.localStorage.getItem(key) == null) window.localStorage.setItem(key, typeof value === 'string' ? value : JSON.stringify(value));
        }
        for (const [key, value] of Object.entries(seed.session || {})) {
          if (window.sessionStorage.getItem(key) == null) window.sessionStorage.setItem(key, typeof value === 'string' ? value : JSON.stringify(value));
        }
      } catch {
        // Seeding is best effort; assertions catch failed seed flows.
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
      if (u.pathname.startsWith('/v1/atlas/')) apiCalls.push(`${req.method()} ${u.pathname}${u.search}`);
    } catch {
      // ignore malformed URLs
    }
  });
  return { context, page, apiCalls, api: apiMockRef };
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
    } catch { return false; }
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

async function assertFontFloor(page, label) {
  const bad = await page.evaluate(() => {
    const out = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      const text = (node.textContent || '').trim();
      if (!text) continue;
      const el = node.parentElement;
      if (!el) continue;
      if (el.closest('[aria-hidden="true"], svg, style, script, noscript, option, .sr-only, .class-glyph, .sprite-fallback, .motion-print-seal-text')) continue;
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0') continue;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) continue;
      const size = parseFloat(cs.fontSize);
      if (size < 10.99) out.push(`${size}px ${el.tagName}.${String(el.className).slice(0, 40)} "${text.slice(0, 30)}"`);
    }
    return [...new Set(out)].slice(0, 12);
  });
  assert(bad.length === 0, `${label}: sub-11px visible text found: ${bad.join(' | ')}`);
}

async function assertNoStaleCopy(page, label) {
  const text = await page.evaluate(() => {
    const out = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      const el = node.parentElement;
      if (!el) continue;
      if (el.closest('[aria-hidden="true"], script, style, .sr-only, .tut-transcript')) continue;
      const t = (node.textContent || '').trim();
      if (t) out.push(t);
    }
    return out.join(' ');
  });
  const stale = /\b(?:2\.0 Build Planner &(?:amp;)? Sourcebook|Vote on GitHub|Submit on GitHub|Never invented|Legacy preset|Verified)\b/i;
  const match = text.match(stale);
  assert(!match, `${label}: stale wording "${match?.[0]}" in visible text`);
  assert((await page.locator('[data-onboarding], .onboarding, [class*="onboarding"]').count()) === 0, `${label}: onboarding UI present`);
  assert(/onboarding/i.test(text) === false, `${label}: onboarding copy present`);
  assert((await page.locator('a, button').filter({ hasText: /Vote on GitHub|Submit on GitHub/i }).count()) === 0, `${label}: GitHub vote/submit button present`);
}

async function readApiConfig(page) {
  const res = await page.request.get(`${BASE}api-config.json`);
  assert(res.ok(), `api-config.json reachable (${res.status()})`);
  return res.json();
}

// ---------------------------------------------------------------------------
// Run all requested sections
// ---------------------------------------------------------------------------
try {
  // ---------------------------------------------------------------- fresh Home / shell basics / api-config / footer
  if (want('home-empty')) {
    const { context, page } = await newPage({ width: 1440, height: 1000 });
    await gotoHome(page);
    await shot(page, '01-home-desktop');
    const title = await page.title();
    assert(title === 'Siralim Atlas \u2014 Siralim Ultimate Build Planner', `document title canonical brand: ${title}`);
    const servedConfig = await readApiConfig(page);
    assert(servedConfig.apiBaseUrl === LIVE_API_BASE && servedConfig.turnstileSiteKey === TURNSTILE_SITE_KEY, `public/api-config.json wired to live Worker + Turnstile site key: ${JSON.stringify(servedConfig)}`);

    const topnav = (await page.locator('.topnav-link').allInnerTexts()).map((t) => norm(t).toUpperCase());
    assert(topnav.join('|') === 'BUILDS|COMPARE|CODEX', `top nav has 3 links Builds/Compare/Codex: ${topnav.join(', ')}`);
    assert((await page.locator('.topbar, .topnav-link').count()) === 4, 'no extra topnav links');
    const topbarH = Math.round((await page.locator('.topbar').boundingBox()).height);
    assert(topbarH === 36, `topbar is 36px tall (${topbarH}px)`);
    const paletteBtn = page.locator('.topbar-tool.cmdk-trigger');
    assert((await paletteBtn.getAttribute('aria-label')) === 'Search and jump (Ctrl+K)', 'topbar exposes command palette button');
    assert(norm(await paletteBtn.innerText()).includes('Search'), 'palette button shows Search label');
    assert((await paletteBtn.locator('.kbd').allInnerTexts()).map(norm).join(' ') === 'Ctrl K', 'palette button shows Ctrl K hint');
    assert((await page.locator('.topbar-settings').getAttribute('aria-label')) === 'Settings', 'topbar exposes Settings gear');

    // Fresh Home: concise toolbar, Builds + Shared always shown, compact empty panel.
    assert((await page.locator('.home-tab').count()) === 2, 'fresh Home shows Builds + Shared tabs');
    const tabTexts = (await page.locator('.home-tab').allInnerTexts()).map((t) => norm(t));
    assert(tabTexts[0] === 'Builds 0' && tabTexts[1] === 'Shared 0', `fresh tab labels: ${tabTexts.join(' | ')}`);
    assert((await page.locator('.home-tab.is-active').innerText()).includes('Builds'), 'fresh Home defaults to Builds');
    const headActions = norm(await page.locator('.home-head-actions').innerText());
    assert(/Tutorial/.test(headActions) && /Import/.test(headActions) && /New build/.test(headActions), `toolbar has Tutorial/Import/New build: ${headActions}`);
    assert((await page.locator('.home-head-actions a.home-tutorial-link').getAttribute('href')) === '#/tutorial', 'toolbar Tutorial links to /tutorial');
    assert((await page.locator('.home-head-actions .home-import-btn').count()) === 1 && (await page.locator('.home-head-actions .home-new-btn').count()) === 1, 'toolbar Import + New build buttons present');

    const emptyText = norm(await page.locator('.home-empty').innerText());
    assert(emptyText.includes('No builds yet'), 'fresh empty state title');
    assert(emptyText.includes('Start blank or import a build.') && emptyText.includes('Saved builds stay on this device'), `empty state device copy: ${emptyText}`);
    assert((await page.locator('.home-empty .home-empty-panel').count()) === 1, 'empty state uses compact panel');
    assert((await page.locator('.home-empty-actions, .home-tutorial-card, .home-steps, .atlas-row').count()) === 0, 'no legacy tutorial card / Atlas rows on fresh Home');
    assert((await page.locator('.lib-table, .hl-shared-table, .home-search').count()) === 0, 'no search/table chrome on completely fresh Home');

    await page.locator('.home-tab', { hasText: 'Shared' }).click();
    await page.waitForSelector('.home-empty');
    await page.waitForTimeout(250);
    const sharedSegments = (await page.locator('.shared-segment').allInnerTexts()).map(norm);
    assert(sharedSegments.join('|') === 'Approved 0|In review 0', `Shared shows Approved|In review segments with counts: ${sharedSegments.join(' | ')}`);
    const sharedEmpty = norm(await page.locator('.home-empty').innerText());
    assert(/No approved builds yet/.test(sharedEmpty) && /Approved community builds appear here/.test(sharedEmpty), `Shared empty state: ${sharedEmpty}`);
    assert(page.url().includes('tab=shared'), 'Shared tab updates URL ?tab=shared');
    assert((await page.locator('.home-submissions-btn').count()) === 1, 'Shared toolbar offers Submissions');
    await page.locator('.home-tab', { hasText: 'Builds' }).click();
    await page.waitForTimeout(150);

    const footerText = norm(await page.locator('.site-footer').innerText());
    assert(/unofficial fan-made planner/i.test(footerText) && /Not affiliated with or endorsed by Thylacine Studios/i.test(footerText), 'fan disclaimer present');
    assert(/Snapshot/.test(footerText) && /20548371|build/i.test(footerText), 'footer shows snapshot/build');
    assert(/No accounts\. No tracking\. Saved builds stay on this device\./.test(footerText), 'footer device note present');
    const footerLinks = (await page.locator('.footer-link').allInnerTexts()).map(norm);
    assert(footerLinks.join('|') === 'GitHub|Releases|Siralim Wiki|Tutorial|Data|Settings', `footer links GitHub/Releases/Siralim Wiki/Tutorial/Data/Settings: ${footerLinks.join(', ')}`);
    assert((await page.locator('.footer-link[href="#/tutorial"]').count()) === 1 && (await page.locator('.footer-link[href="#/codex?tab=data"]').count()) === 1 && (await page.locator('.footer-link[href="#/settings"]').count()) === 1, 'footer in-app links target Tutorial/Data/Settings');
    const footerPinned = await page.evaluate(() => {
      const shell = document.querySelector('.app-shell');
      const main = document.querySelector('.app-main');
      const footer = document.querySelector('.site-footer');
      if (!shell || !main || !footer) return null;
      const fr = footer.getBoundingClientRect();
      return {
        display: getComputedStyle(shell).display,
        dir: getComputedStyle(shell).flexDirection,
        mainGrow: getComputedStyle(main).flexGrow,
        footerGrow: getComputedStyle(footer).flexGrow,
        footerPos: getComputedStyle(footer).position,
        bottom: fr.bottom,
        vh: window.innerHeight,
      };
    });
    assert(footerPinned && footerPinned.display === 'flex' && footerPinned.dir === 'column' && footerPinned.footerGrow === '0' && footerPinned.footerPos !== 'fixed' && Math.abs(footerPinned.bottom - footerPinned.vh) <= 2, `footer is pinned to the bottom of the shell on short pages: ${JSON.stringify(footerPinned)}`);
    await assertNoStaleCopy(page, 'Home');
    await assertFontFloor(page, 'Home');
    assertNoBannedVisible(await page.locator('body').innerText(), 'Home');
    await shot(page, '01b-home-fresh', false);
    ok('fresh Home: canonical title/brand, api-config live wiring, 36px topbar 3 links + Search/Settings, Builds|Shared with Approved|In review segments, compact empty panel, footer 6 links + pinned shell, 11px floor, no stale/onboarding copy');
    await context.close();

    // Static fallback when apiBaseUrl is empty: no network calls, no In review segment.
    {
      const { context: sctx, page: sp, api } = await newPage({ width: 1440, height: 1000 }, { apiMock: { enabled: false } });
      await gotoHome(sp);
      await sp.locator('.home-tab', { hasText: 'Shared' }).click();
      await sp.waitForSelector('.shared-segments');
      await sp.waitForTimeout(250);
      const seg = await sp.locator('.shared-segment').allInnerTexts();
      assert(seg.length === 1 && norm(seg[0]) === 'Approved 0', `empty apiBaseUrl hides In review segment: ${seg.join(' | ')}`);
      const empty = norm(await sp.locator('.home-empty').innerText());
      assert(/No shared builds yet/.test(empty) && /Approved builds ship in the data snapshot/.test(empty), `static Shared empty copy: ${empty}`);
      assert(api.calls.length === 0, `static fallback makes no API calls: ${api.calls.join(', ')}`);
      await sctx.close();
    }
  }

  // ---------------------------------------------------------------- Home Saved builds (dense rows, lean menu, receipts)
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
    await page.waitForTimeout(350);
    assert((await page.locator('.build-card').count()) === 3, 'three saved rows listed');
    assert(/Builds 3/.test(norm(await page.locator('.home-tab', { hasText: 'Builds' }).innerText())), 'Builds tab shows 3');
    assert((await page.locator('.home-tab', { hasText: 'Shared' }).count()) === 1, 'Shared tab always present');
    assert((await page.locator('.build-list.view-cards, .home-view-btn, .h-saved-card').count()) === 0, 'no Cards/Rows view toggle or cards');
    assert((await page.locator('.hl-table.hl-saved-table').count()) === 1 && (await page.locator('.hl-saved-row').count()) === 3, 'dense saved table rows');
    const rowH = Math.round((await page.locator('.hl-saved-row').first().boundingBox()).height);
    assert(rowH >= 28 && rowH <= 44, `saved rows dense (~32px): ${rowH}px`);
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
    assert((await heroRow.locator('.home-open-link').count()) === 1 && (await heroRow.locator('.card-menu-trigger').count()) === 1, 'row actions Open + More menu');
    assert((await heroRow.locator('.home-playbook-link, .home-numbers-link, a.home-submit-link').count()) === 0, 'lean row has no Playbook/Numbers links and Submit lives in More menu');
    await shot(page, '01c-home-saved-desktop', false);

    // Lean More menu (5 actions).
    const menuTrigger = heroRow.locator('.card-menu-trigger');
    await menuTrigger.click();
    const menu = page.locator('.card-menu-pop');
    await menu.waitFor();
    const menuItems = (await menu.locator('.card-menu-item').allInnerTexts()).map(norm);
    assert(menuItems.length === 5 && menuItems[0].startsWith('Share') && menuItems[1] === 'Export JSON' && menuItems[2] === 'Duplicate build' && menuItems[3].startsWith('Submit build') && menuItems[4].startsWith('Delete build'), `lean More menu has 5 items: ${menuItems.join(' | ')}`);
    assert((await menu.locator('.home-submit-link').getAttribute('href')) === `#/build/${MAIN_BUILD.id}/submit`, 'More menu Submit targets build-context route');
    assert((await menu.locator('.home-upgrade-link, .home-optimize-link, .home-compare-link').count()) === 0, 'More menu has no Optimize/Upgrade/Compare items');
    await menu.locator('.card-menu-item', { hasText: /^Share/ }).click();
    await page.waitForSelector('.modal-card .share-modal');
    const shareText = norm(await page.locator('.modal-card').innerText());
    assert(shareText.includes('Share this build') && shareText.includes('Saved builds stay on this device'), 'Share modal neutral copy');
    const shareVals = await page.locator('.modal-card textarea').evaluateAll((els) => els.map((e) => e.value));
    assert(shareVals.some((v) => v.includes('#/import/SA1')), 'Share modal has share link');
    sharedCode = shareVals.find((v) => v.startsWith('SA1')) || sharedCode;
    assert(sharedCode.length > 200, 'Share code present');
    await page.locator('.modal-card button', { hasText: 'Close' }).click();
    await page.waitForSelector('.modal-card', { state: 'detached' });

    // Search/filter/sort.
    const searchSaved = page.locator('input[aria-label="Search builds"]');
    await searchSaved.fill('Cleric');
    await page.waitForTimeout(250);
    assert((await page.locator('.build-card').count()) === 1 && norm(await page.locator('.build-card').innerText()).includes(ALPHA_BUILD.name), 'saved search filters by name/creature/spec');
    await searchSaved.fill('');
    await page.waitForTimeout(200);
    await page.locator('.home-filters-btn').click();
    await page.waitForSelector('.home-filters-pop');
    const savedSpec = page.locator('.home-filters-pop select[aria-label="Filter saved builds by specialization"]');
    await savedSpec.selectOption('spec:animator');
    await page.waitForTimeout(250);
    assert((await page.locator('.build-card').count()) === 1 && norm(await page.locator('.build-card').innerText()).includes(BETA_BUILD.name), 'specialization filter works');
    await savedSpec.selectOption('all');
    await page.locator('.home-filters-pop select[aria-label="Filter saved builds by legality"]').selectOption('legal');
    await page.waitForTimeout(200);
    assert((await page.locator('.build-card').count()) === 3, 'legality filter Legal includes all 3');
    await page.locator('.home-filters-pop select[aria-label="Filter saved builds by legality"]').selectOption('all');
    await page.locator('.home-filters-btn').click();
    await page.waitForSelector('.home-filters-pop', { state: 'detached' });
    const savedSort = page.locator('select[aria-label="Sort saved builds"]');
    const sortLabels = (await savedSort.locator('option').allInnerTexts()).map(norm);
    assert(sortLabels.join('|') === 'Recently updated|Name (A\u2013Z)', `saved sort options: ${sortLabels.join(' | ')}`);
    await savedSort.selectOption('name');
    await page.waitForTimeout(250);
    let order = (await page.locator('.hl-saved-row .build-card-title').allInnerTexts()).map(norm);
    assert(order.join('|') === 'Smoke Animator Pack|Smoke Cleric Ward|Smoke Evoker Squad', `name sort A-Z: ${order.join(' | ')}`);
    await savedSort.selectOption('updated');
    await page.waitForTimeout(250);

    // Rename and rename back.
    let mainRow = page.locator('.hl-saved-row', { hasText: MAIN_BUILD.name }).first();
    await mainRow.locator('.build-rename-btn').click();
    await page.locator('.build-card-title-input').fill('Smoke Evoker Renamed');
    await page.locator('.build-card-title-input').press('Enter');
    await page.waitForTimeout(400);
    assert((await readStoredBuild(page, MAIN_BUILD.id))?.name === 'Smoke Evoker Renamed', 'rename persists locally');
    const renamedRow = page.locator('.hl-saved-row', { hasText: 'Smoke Evoker Renamed' }).first();
    await renamedRow.locator('.build-rename-btn').click();
    await page.locator('.build-card-title-input').fill(MAIN_BUILD.name);
    await page.locator('.build-card-title-input').press('Enter');
    await page.waitForTimeout(400);
    assert((await readStoredBuild(page, MAIN_BUILD.id))?.name === MAIN_BUILD.name, 'rename back saved');

    // Duplicate -> Delete cancel/confirm -> reload persistence.
    await page.locator(`[aria-label="More actions for ${MAIN_BUILD.name}"]`).click();
    await page.locator('.card-menu-pop .card-menu-item', { hasText: 'Duplicate build' }).click();
    await page.waitForTimeout(400);
    assert((await page.locator('.build-card').count()) === 4, 'Duplicate adds fourth row');
    const copyTitle = norm(await page.locator('.hl-saved-row').first().locator('.build-card-title').innerText());
    assert(/Smoke Evoker Squad \(copy\)/.test(copyTitle), `duplicate named (copy): ${copyTitle}`);
    await page.locator('[aria-label="More actions for Smoke Evoker Squad (copy)"]').click();
    await page.locator('.card-menu-pop .card-menu-item', { hasText: /^Delete build/ }).click();
    await page.waitForSelector('.modal-card');
    assert(/Delete this build\?/.test(norm(await page.locator('.modal-card .modal-title').innerText())), 'delete confirmation opens');
    await page.locator('.modal-card button', { hasText: 'Cancel' }).click();
    await page.waitForSelector('.modal-card', { state: 'detached' });
    assert((await page.locator('.build-card').count()) === 4, 'Cancel keeps build');
    await page.locator('[aria-label="More actions for Smoke Evoker Squad (copy)"]').click();
    await page.locator('.card-menu-pop .card-menu-item', { hasText: /^Delete build/ }).click();
    await page.waitForSelector('.modal-card');
    await page.locator('.modal-card button', { hasText: 'Delete build' }).click();
    await page.waitForTimeout(400);
    assert((await page.locator('.build-card').count()) === 3, 'delete removes duplicate');
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('.build-card');
    await page.waitForTimeout(300);
    assert((await page.locator('.build-card').count()) === 3 && (await page.locator('.build-card-title', { hasText: '(copy)' }).count()) === 0, 'deleted build stays gone after reload');

    // Local receipts panel (Submissions lives in the Shared toolbar).
    await page.locator('.home-tab', { hasText: 'Shared' }).click();
    await page.waitForSelector('.home-submissions-btn');
    await page.locator('.home-submissions-btn').click();
    await page.waitForSelector('.submissions-panel');
    const receiptRows = page.locator('.submissions-panel .receipt-row');
    assert((await receiptRows.count()) === 2, 'Submissions panel lists two local receipts');
    assert(/Approved/.test(norm(await receiptRows.filter({ hasText: 'Smoke Blaze Evoker' }).innerText())) && /In review/.test(norm(await receiptRows.filter({ hasText: 'Smoke Cleric Pending' }).innerText())), 'receipts show Approved + In review chips');
    await page.locator('.modal-card button', { hasText: 'Close' }).click();
    await page.waitForSelector('.modal-card', { state: 'detached' });
    await assertNoStaleCopy(page, 'Home saved');
    await assertFontFloor(page, 'Home saved');
    ok('Saved Home: Builds/Shared tabs, dense rows + 6 sprites/spec/status/origin/date, Approved + In review chips, lean 5-item More menu (Share/Export/Duplicate/Submit/Delete), search/filters/sort/rename, share code, duplicate/delete cancel+confirm persistence, receipts panel');
    await context.close();
  }

  // ---------------------------------------------------------------- Codex v4 (categories, sub-tabs, pinned Data, visual grid, drawer, Filters)
  if (want('codex')) {
    const { context, page } = await newPage({ width: 1440, height: 1000 }, { permissions: ['clipboard-read', 'clipboard-write'] });
    await gotoRoute(page, '/codex');
    await page.waitForSelector('.codex-page');
    await page.waitForTimeout(600);
    await shot(page, '03-codex-desktop');
    assert((await page.locator('.codex-page.is-compact').count()) === 1, 'Codex renders compact layout');
    const cats = (await page.locator('.codex-cats .codex-cat').allInnerTexts()).map(norm);
    assert(cats.join('|') === 'Creatures|Equipment|World', `Codex categories Creatures/Equipment/World: ${cats.join(' | ')}`);
    assert((await page.locator('.codex-cats .codex-cat.is-active').innerText()).trim() === 'Creatures', 'Creatures category active by default');
    const tabTexts = (await page.locator('.codex-tabs .codex-tab').allInnerTexts()).map((t) => norm(t));
    for (const expected of [/^Creatures 1,362$/, /^Traits 1,780$/, /^Spells 747$/, /^Relics 31$/, /^Specializations 43$/, /^Perks 661$/]) {
      assert(tabTexts.some((t) => expected.test(t)), `Creatures category tab ${expected} present: ${tabTexts.join(' | ')}`);
    }
    const pinText = norm(await page.locator('#codex-tab-data').innerText());
    assert(/Data 7,612$/.test(pinText) && (await page.locator('#codex-tab-data').getAttribute('aria-label')) === 'Data, 7,612 indexed records', `pinned Data tab shows 7,612 indexed records: ${pinText}`);
    assert(/Showing 1\u201330 of 1,362 creatures . Page 1 of 46/.test(norm(await page.locator('.codex-shelf-summary').innerText())), `creature pagination summary: ${norm(await page.locator('.codex-shelf-summary').innerText())}`);
    assert((await page.locator('.codex-creature-grid').count()) === 1 && (await page.locator('.codex-creature-row').count()) === 30, 'visual creature stat grid renders 30 rows');
    const headCols = (await page.locator('.codex-grid-head [role="columnheader"]').allInnerTexts()).map((t) => norm(t).toUpperCase());
    assert(headCols.join('|') === 'CREATURE|HP|ATK|INT|DEF|SPD|TOTAL|TRAIT', `visual creature grid columns: ${headCols.join(' | ')}`);
    const firstCreatureRow = page.locator('.codex-creature-row').first();
    const firstRowText = norm(await firstCreatureRow.innerText());
    assert(/Abomination Brute/.test(firstRowText) && /Flesh Rot/.test(firstRowText) && /Brute Stitches/.test(firstRowText), `first creature row content: ${firstRowText.slice(0, 160)}`);
    const rowIcons = await iconImagesLoaded(firstCreatureRow, 1);
    assert(rowIcons.ok, `Codex creature row icons load: ${JSON.stringify(rowIcons)}`);

    // Trait hover preview (dialog, Esc closes).
    const traitTrigger = firstCreatureRow.locator('.codex-trait-trigger');
    await traitTrigger.hover();
    const previewCard = page.locator('.codex-trait-preview');
    await previewCard.waitFor({ timeout: 4000 });
    await page.waitForTimeout(200);
    const fleshTrait = TRAITS.find((t) => t.name === 'Flesh Rot');
    assert(!!fleshTrait && norm(await previewCard.innerText()).includes(norm(fleshTrait.text).slice(0, 40)), 'hover preview renders full trait text');
    assert((await previewCard.getAttribute('role')) === 'dialog', 'trait preview is a dialog');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
    assert((await page.locator('.codex-trait-preview').count()) === 0, 'Escape closes trait preview');

    // Filters panel + quick chips.
    const filtersBtn = page.locator('.codex-shelf-tools .codex-chip', { hasText: 'Filters' });
    await filtersBtn.click();
    await page.waitForSelector('#codex-filters-panel');
    const fpText = norm(await page.locator('#codex-filters-panel').innerText());
    for (const label of ['Family', 'Race', 'Realm depth', 'Source', 'Release']) assert(fpText.toLowerCase().includes(label.toLowerCase()), `Filters panel section ${label} present: ${fpText.slice(0, 160)}`);
    await page.locator('.codex-filters-close').click();
    await page.waitForSelector('#codex-filters-panel', { state: 'detached' });
    const chaosChip = page.locator('.codex-quickchips .codex-chip', { hasText: /^Chaos/ }).first();
    await chaosChip.click();
    await page.waitForTimeout(350);
    assert(/of 260 creatures/.test(norm(await page.locator('.codex-shelf-summary').innerText())) && (await page.locator('.codex-activechips .codex-activechip').count()) === 1, `quick class chip narrows to Chaos 260 + active chip: ${norm(await page.locator('.codex-shelf-summary').innerText())}`);
    await page.locator('.codex-chip-reset').click();
    await page.waitForTimeout(300);
    assert(/of 1,362 creatures/.test(norm(await page.locator('.codex-shelf-summary').innerText())), 'Reset filters restores all creatures');
    const sortSelect = page.locator('select[aria-label="Sort creatures"]');
    assert((await sortSelect.inputValue()) === 'family', 'creatures default sort is Family A-Z');

    // Detail drawer: favorite, next entry, Escape clears deep link.
    await firstCreatureRow.locator('.codex-creature-open').click();
    const dialog = page.locator('.codex-drawer.codex-modal');
    await dialog.waitFor();
    await page.waitForTimeout(300);
    assert(/Abomination Brute/.test(norm(await dialog.innerText())) && (await dialog.getAttribute('role')) === 'dialog', 'creature detail drawer opens');
    assert(/entry=/.test(page.url()) && /entryTab=/.test(page.url()), 'detail persists in URL');
    const favBtn = dialog.locator('button', { hasText: /^(Favorite|Favorited)$/ }).first();
    assert((await favBtn.count()) === 1, 'creature detail has Favorite toggle');
    await favBtn.click();
    await page.waitForTimeout(200);
    assert(/Favorited/.test(norm(await favBtn.innerText())), 'Favorite toggle switches to Favorited');
    const nextBtn = dialog.locator('button[aria-label="Next entry"]').first();
    assert((await nextBtn.count()) === 1 && !(await nextBtn.isDisabled()), 'drawer exposes Next entry');
    await nextBtn.click();
    await page.waitForTimeout(250);
    assert(/entry=/.test(page.url()), 'Next entry navigates');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(250);
    assert((await page.locator('.codex-drawer').count()) === 0 && !/entryTab=|&entry=/.test(page.url()), 'closing clears entry params');

    // Persistent search across tabs.
    await page.locator('#codex-tab-traits').click();
    await page.waitForTimeout(350);
    await page.locator('#codex-search').fill('whichever of these debuffs');
    await page.waitForTimeout(500);
    assert((await page.locator('.codex-trait-row').count()) >= 1 && (await page.locator('.codex-hl').count()) >= 1, 'trait text search returns highlighted rows');
    assert(/Search results|matches/.test(norm(await page.locator('.codex-search-count').innerText())) || /\d/.test(norm(await page.locator('.codex-search-count').innerText())), 'search count shown');
    assert(new URLSearchParams(page.url().split('#')[1]?.split('?')[1] || '').get('q') === 'whichever of these debuffs', 'query persisted in URL');
    await page.locator('#codex-tab-creatures').click();
    await page.waitForTimeout(300);
    assert((await page.locator('#codex-search').inputValue()) === 'whichever of these debuffs', 'query persists across tabs');
    await page.locator('.codex-search-clear').click();
    await page.waitForTimeout(250);

    // Spells: sort + Filters panel facet.
    await page.locator('#codex-tab-spells').click();
    await page.waitForTimeout(350);
    assert(/Showing 1\u201330 of 747 spells . Page 1 of 25/.test(norm(await page.locator('.codex-shelf-summary').innerText())), 'spells 747 paginated 30/page');
    await page.locator('.codex-shelf-tools .codex-chip', { hasText: 'Filters' }).click();
    await page.waitForSelector('#codex-filters-panel');
    const spellGroup = page.locator('#codex-more-panel .spell-facet-group[aria-label="Role"]');
    assert((await spellGroup.count()) === 1, 'Spell Role facet group present in Filters panel');
    await spellGroup.locator('.spell-facet-chip', { hasText: /^Damage/ }).first().click();
    await page.waitForTimeout(350);
    assert(/spRole=damage/.test(page.url()) && /of 339 spells/.test(norm(await page.locator('.codex-shelf-summary').innerText())), 'Role Damage facet narrows spells to 339 and persists in URL');
    await page.locator('.codex-filters-close').click();
    await page.locator('.codex-chip-reset').click();
    await page.waitForTimeout(300);
    assert(/of 747 spells/.test(norm(await page.locator('.codex-shelf-summary').innerText())), 'Reset restores all spells');

    // Equipment category sub-tabs + Artifacts.
    await page.locator('.codex-cats .codex-cat', { hasText: 'Equipment' }).click();
    await page.waitForTimeout(350);
    const equipTabs = (await page.locator('.codex-tabs .codex-tab').allInnerTexts()).map((t) => norm(t));
    for (const expected of [/^Artifacts 64$/, /^Gem properties 28$/, /^Cards 155$/, /^Materials 1,738$/]) {
      assert(equipTabs.some((t) => expected.test(t)), `Equipment tab ${expected} present: ${equipTabs.join(' | ')}`);
    }
    await page.locator('#codex-tab-artifacts').click();
    await page.waitForTimeout(300);
    assert(/of 64 artifact properties/.test(norm(await page.locator('.codex-shelf-summary').innerText())), 'Artifacts shows 64 properties');
    await page.locator('.codex-shelf-tools .codex-chip', { hasText: 'Filters' }).click();
    await page.waitForSelector('#codex-filters-panel');
    const artifactRulesHref = await page.locator('#codex-filters-panel a.codex-shelf-link').getAttribute('href');
    assert(/codex\?tab=data&dataView=overview$/.test(artifactRulesHref || ''), `Artifact rules links to Codex Data overview: ${artifactRulesHref}`);
    await page.locator('.codex-filters-close').click();
    await page.waitForSelector('#codex-filters-panel', { state: 'detached' });

    // World category: Scenarios 1,003 + Reference 324.
    await page.locator('.codex-cats .codex-cat', { hasText: 'World' }).click();
    await page.waitForTimeout(350);
    const worldTabs = (await page.locator('.codex-tabs .codex-tab').allInnerTexts()).map((t) => norm(t));
    assert(worldTabs.some((t) => /^Scenarios 1,003$/.test(t)) && worldTabs.some((t) => /^Reference 324$/.test(t)), `World tabs Scenarios 1,003 + Reference 324: ${worldTabs.join(' | ')}`);
    await page.locator('#codex-tab-scenarios').click();
    await page.waitForTimeout(400);
    assert(/Showing 1\u201330 of 1,003 scenarios . Page 1 of 34/.test(norm(await page.locator('.codex-shelf-summary').innerText())), `Scenarios 1,003 paginated: ${norm(await page.locator('.codex-shelf-summary').innerText())}`);
    await page.locator('.codex-shelf-tools .codex-chip', { hasText: 'Filters' }).click();
    await page.waitForSelector('#codex-filters-panel');
    const catGroup = page.locator('#codex-filters-panel .codex-chipgroup[aria-label="Filter scenarios by category"]');
    const catLabels = (await catGroup.locator('.codex-chip').allInnerTexts()).map(norm);
    for (const expected of ['All 1,003', 'Realm 296', 'Story 21', 'Nether 210', 'Gate 300', 'Master 156', 'False God 20']) {
      assert(catLabels.includes(expected), `Scenario filter chip ${expected} present: ${catLabels.join(' | ')}`);
    }
    await catGroup.locator('.codex-chip', { hasText: /^False God/ }).click();
    await page.waitForTimeout(400);
    assert((await page.locator('.codex-scenario-row').count()) === 20, 'False Gods filter lists 20 scenarios');
    await page.locator('.codex-filters-close').click();
    const firstScenario = page.locator('.codex-scenario-row').first();
    await firstScenario.locator('.codex-row-open').click();
    await page.waitForSelector('.codex-drawer.codex-modal');
    await page.waitForTimeout(250);
    assert((await page.locator('.codex-drawer .codex-simulate-btn').count()) === 1, 'scenario drawer exposes Simulate control');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
    await page.locator('.codex-chip-reset').click();
    await page.waitForTimeout(250);

    // Pinned Data tab: explorer + Overview trust counts.
    await page.locator('#codex-tab-data').click();
    await page.waitForSelector('.codex-data');
    await page.waitForTimeout(450);
    assert((await page.locator('.codex-title').innerText()) === 'Data', 'pinned Data tab renders Data heading');
    const dataToolbar = norm(await page.locator('.codex-data-toolbar').innerText());
    assert(/Overview/.test(dataToolbar) && /Data explorer/.test(dataToolbar) && /7,612/.test(dataToolbar), `Data views + 7,612 count: ${dataToolbar}`);
    const explorerText = norm(await page.locator('.codex-data').innerText());
    assert(/7,612 indexed records = 6,609 catalog records \+ 1,003 scenarios/.test(explorerText), 'Data explorer explains 7,612 = 6,609 catalog + 1,003 scenarios');
    assert(/All sources/.test(explorerText) && /Game 235/.test(norm(explorerText)) && /Wiki 6,153/.test(norm(explorerText)) && /Game \+ Wiki 1,190/.test(norm(explorerText)) && /Unknown 34/.test(norm(explorerText)), 'Data explorer source totals present');
    await page.locator('#codex-data-view-tab-overview').click();
    await page.waitForSelector('.data-trust-tile');
    await page.waitForTimeout(350);
    const trustTiles = (await page.locator('.data-trust-tile').allInnerTexts()).map(norm);
    const tile = (cls) => norm(trustTiles.find((t) => t.startsWith(cls)) || '');
    const sourcedTile = tile('SOURCED');
    const simTile = tile('SIMULATABLE');
    const profileTile = tile('PROFILE-ONLY');
    const recordsTile = tile('RECORDS');
    const creaturesTile = tile('CREATURES');
    const scenariosTile = tile('SCENARIOS');
    assert(/99\.6%/.test(sourcedTile) && /7,578 of 7,612 records list a source/.test(sourcedTile), `Data trust Sourced 99.6% / 7,578 of 7,612: ${sourcedTile}`);
    assert(/\b867\b/.test(simTile) && /272 data-backed . 595 proxy/.test(simTile), `Data trust Simulatable 867 / 272+595: ${simTile}`);
    assert(/\b136\b/.test(profileTile) && /No waves/.test(profileTile), `Data trust Profile-only 136: ${profileTile}`);
    assert(/\b7,612\b/.test(recordsTile) && /6,609 catalog . 1,003 scenarios/.test(recordsTile), `Data trust Records 7,612 / 6,609+1,003: ${recordsTile}`);
    assert(/\b1,362\b/.test(creaturesTile) && /160 new in 2\.0/.test(creaturesTile), `Data trust Creatures 1,362: ${creaturesTile}`);
    assert(/\b1,003\b/.test(scenariosTile), `Data trust Scenarios 1,003: ${scenariosTile}`);
    assertNoBannedVisible(norm(await page.locator('.codex-indexbar').innerText()), 'Codex chrome');
    await assertNoStaleCopy(page, 'Codex');
    await assertFontFloor(page, 'Codex');
    await shot(page, '03b-codex-data-overview', false);
    ok('Codex v4: 3 categories + per-category sub-tabs + pinned Data 7,612, visual creature stat grid (30/page), trait preview, Filters panel + quick chips/reset, detail drawer favorite/next/Esc, persistent search, Spells facet, Artifacts 64, Scenarios 1,003 + category counts + drawer Simulate, Data explorer + Overview trust (99.6% sourced, 867 simulatable, 136 profile-only, 7,612 records / 1,003 scenarios)');
    await context.close();
  }

  // ---------------------------------------------------------------- Shared offline snapshot + full /shared/:slug page
  if (want('shared-home')) {
    const { context, page, apiCalls } = await newPage(
      { width: 1440, height: 1000 },
      { sharedShard: SHARED_SHARD, apiMock: { enabled: false } },
    );
    await gotoHome(page);
    assert((await page.locator('.home-tab', { hasText: 'Shared' }).count()) === 1, 'Shared tab shown even with 0 saved builds');
    await page.locator('.home-tab', { hasText: 'Shared' }).click();
    await page.waitForSelector('.shared-row');
    await page.waitForTimeout(350);
    assert(/Shared 4/.test(norm(await page.locator('.home-tab.is-active').innerText())), 'Shared tab shows 4 recorded builds');
    assert((await page.locator('.shared-row').count()) === 4, 'four shared rows render');
    assert((await page.locator('.home-tab.is-active').innerText()).length > 0, 'Shared tab active');
    const segs = (await page.locator('.shared-segment').allInnerTexts()).map(norm);
    assert(segs.length === 1 && segs[0] === 'Approved 4', `static/blob-only mode shows Approved segment only: ${segs.join(' | ')}`);
    assert(apiCalls.length === 0, `static mode makes no API calls: ${apiCalls.join(', ')}`);
    assert((await page.locator('.home-shared-sort').locator('option').allInnerTexts()).map(norm).join('|') === 'Curated order|Most upvoted', 'Shared sort select offers Curated order / Most upvoted');
    assert((await page.locator('.home-shared-sort').inputValue()) === 'default', 'Shared default sort is Curated order');

    const blazeRow = page.locator('.shared-row', { hasText: 'Smoke Blaze Evoker' }).first();
    const blazeText = norm(await blazeRow.innerText());
    assert(blazeText.includes('Approved') && blazeText.includes('Smoke Author'), 'shared row has Approved badge + submitter');
    assert(/Guilds/i.test(blazeText) && /RD 430/.test(blazeText), `shared row shows stage/RD: ${blazeText.slice(0, 240)}`);
    assert(blazeText.includes('Endgame') && blazeText.includes('Boss killer') && blazeText.includes('+2'), 'shared row caps tags at 2 +2');
    assert(blazeText.includes('Revision 2'), 'shared row shows Revision 2 badge');
    assert((await blazeRow.locator('.vote-badge').count()) === 1, 'shared row includes Votes badge');
    const badgeTitle = await blazeRow.locator('.vote-badge').getAttribute('title') || '';
    assert(/Net \+3/.test(badgeTitle) && /Up 5/.test(badgeTitle) && /Down 2/.test(badgeTitle) && /Total 8/.test(badgeTitle) && /snapshot/i.test(badgeTitle), `vote badge tooltip: ${badgeTitle}`);
    assert((await blazeRow.locator('.lib-row-actions a.shared-open-link').count()) === 1 && (await blazeRow.locator('.lib-row-actions button', { hasText: 'Save a copy' }).count()) === 1, 'shared row has Open + Save a copy');

    await page.locator('.home-shared-sort').selectOption('most-upvoted');
    await page.waitForTimeout(250);
    const upvotedOrder = (await page.locator('.shared-row .hl-name-link').allInnerTexts()).map(norm);
    assert(upvotedOrder.join('|') === 'Smoke Ember Evoker|Smoke Cleric Clean|Smoke Blaze Evoker|Smoke Frost Evoker', `Most upvoted snapshot order: ${upvotedOrder.join(' | ')}`);
    await page.locator('.home-shared-sort').selectOption('default');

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
    assert((await page.locator('.shared-row').count()) === 0 && /No shared builds match/.test(norm(await page.locator('.home-empty').innerText())), 'empty filtered shared state');
    await page.getByRole('button', { name: 'Clear filters' }).click().catch(async () => { await page.locator('.home-empty button', { hasText: 'Clear filters' }).click(); });
    await page.waitForTimeout(250);
    assert((await page.locator('.shared-row').count()) === 4, 'Clear filters restores shared builds');

    // Full shared build page (not modal): hero, votes, evidence, revision timeline, details & sources.
    await page.locator('.shared-row', { hasText: 'Smoke Blaze Evoker' }).locator('.lib-row-name').click();
    await page.waitForSelector('.shared-page');
    await page.waitForTimeout(450);
    assert(/\/shared\/smoke-evoker-blaze$/.test(page.url()), `row opens full /shared/:slug page: ${page.url()}`);
    const sharedPageText = norm(await page.locator('.shared-page').innerText());
    assert((await page.locator('.shared-title').innerText()) === 'Smoke Blaze Evoker' && /Approved/.test(norm(await page.locator('.shared-status-chip').innerText())), 'shared page hero shows title + Approved status');
    assert(/Revision 2/.test(norm(await page.locator('.shared-hero').innerText())) && /RD 430/.test(norm(await page.locator('.shared-hero').innerText())) && /Smoke Author/.test(norm(await page.locator('.shared-hero').innerText())), 'shared hero shows revision, RD, submitter');
    assert(/Endgame/.test(sharedPageText) && /Boss killer/.test(sharedPageText) && /Combo/.test(sharedPageText) && /Speed farm/.test(sharedPageText), 'shared page lists all tags');
    const voteBar = page.locator('.vote-bar');
    assert(/community votes/i.test(norm(await voteBar.locator('.vote-bar-title').innerText())) && /Snapshot/i.test(norm(await voteBar.innerText())), 'offline VotingBar shows Community votes + Snapshot source');
    assert(/Net \+3/.test(norm(await voteBar.innerText())) && /Up 5/.test(norm(await voteBar.innerText())) && /Down 2/.test(norm(await voteBar.innerText())), 'VotingBar shows snapshot net +3 / up 5 / down 2');
    assert((await voteBar.locator('.vote-choice.is-up').isDisabled()) && (await voteBar.locator('.vote-choice.is-down').isDisabled()), 'offline vote buttons disabled');
    assert((await voteBar.locator('.vote-reaction-chip').count()) === 6, 'VotingBar exposes 6 optional reaction chips');
    assert((await voteBar.locator('.vote-github-link, a[href*="github.com"]').count()) === 0 && !/Vote on GitHub/.test(sharedPageText), 'no Vote on GitHub handoff in VotingBar');
    assert((await page.locator('.turnstile-box').count()) === 0, 'offline page does not render Turnstile widget');
    assert((await page.locator('.shared-evidence-card .ev-charts').count()) === 1, 'Simulated evidence charts render');
    const evText = norm(await page.locator('.shared-evidence-card').innerText());
    assert(/Simulated evidence/i.test(evText) && /Simulated/.test(evText) && /Model estimate from the deterministic engine/i.test(evText), 'evidence chart disclaimer copy');
    assert(/123,456/.test(evText) && /4\.3 turns/.test(evText) && /77\.8%/.test(evText) && /91\.5%/.test(evText), 'evidence metrics shown');
    assert(/64\.3%/.test(evText) && /21\.4%/.test(evText) && /14\.3%/.test(evText), 'evidence coverage tiers shown');
    assert((await page.locator('.shared-page .rev-timeline').count()) === 1 && /v1/.test(norm(await page.locator('.shared-page .rev-timeline').innerText())) && /v2/.test(norm(await page.locator('.shared-page .rev-timeline').innerText())), 'revision timeline shows v1 -> v2');
    const details = page.locator('.shared-details');
    assert(!(await details.evaluate((el) => el.open)), 'Details & sources starts collapsed');
    await details.locator('summary').click();
    await page.waitForTimeout(250);
    const detailText = norm(await details.innerText());
    assert(/Party loadout/i.test(detailText) && /Team setup/i.test(detailText) && /Sources/i.test(detailText) && /Source link/.test(detailText) && /Planner link/.test(detailText), 'details expands party loadout, team setup, sources');
    assert(/Revision/i.test(detailText) && /v2/i.test(detailText) && /supersedes smoke-evoker-ember/i.test(detailText), `details show revision + supersedes: ${detailText.slice(-260)}`);
    assert((await page.locator('.shared-details a[href="https://example.com/smoke-blaze"]').count()) === 1 && (await page.locator('.shared-details a[href*="berated-bert.github.io/siralim-planner"]').count()) === 1, 'detail source + planner links');
    assert((await page.locator('.shared-hero .shared-save-copy-btn').count()) === 1 && (await page.locator('.shared-copy-link-btn').count()) === 1, 'shared page hero offers Save a copy + Copy link');
    assert(!/Vote on GitHub|Submit on GitHub|Official|Verified/.test(sharedPageText), 'shared page avoids stale GitHub/verified wording');
    await assertNoStaleCopy(page, 'Shared build page');
    await assertFontFloor(page, 'Shared build page');
    await shot(page, '01d-shared-page', true);
    ok('Shared offline snapshot + /shared/:slug page: static mode no API calls, Approved-only segment, rows with votes/revision/actions, sort/filter/search, full page hero + VotingBar snapshot (6 reaction chips, no GitHub handoff) + EvidenceCharts + revision timeline + collapsed Details & sources');
    await context.close();
  }

  // ---------------------------------------------------------------- Shared copy -> Builds -> Playbook attribution
  if (want('shared-copy')) {
    const { context, page } = await newPage({ width: 1440, height: 1000 }, { sharedShard: SHARED_SHARD, apiMock: { enabled: false } });
    await gotoHome(page);
    await page.locator('.home-tab', { hasText: 'Shared' }).click();
    await page.waitForSelector('.shared-row');
    await page.locator('.shared-row', { hasText: 'Smoke Blaze Evoker' }).locator('.shared-save-copy-btn').click();
    await page.waitForSelector('.toast');
    await page.waitForTimeout(350);
    assert(/Saved .*Evoker - Smoke Blaze.* to Builds/i.test(norm(await page.locator('.toast').innerText())), `save copy toast: ${norm(await page.locator('.toast').innerText())}`);
    assert(/Builds 1/.test(norm(await page.locator('.home-tab', { hasText: 'Builds' }).innerText())), 'Home Builds tab shows 1 copy');
    await page.locator('.home-tab', { hasText: 'Builds' }).click();
    const copiedRow = page.locator('.hl-saved-row', { hasText: 'Evoker - Smoke Blaze' }).first();
    await copiedRow.waitFor();
    await page.waitForFunction((key) => {
      try {
        const list = JSON.parse(localStorage.getItem(key) || '[]');
        return Array.isArray(list) && list.length === 1 && list[0].originSharedId === 'shared:smoke-evoker-blaze';
      } catch { return false; }
    }, STORE_KEY, { timeout: 5000 });
    const savedAfterCopy = await readStorageJson(page, STORE_KEY);
    assert(Array.isArray(savedAfterCopy) && savedAfterCopy.length === 1 && savedAfterCopy[0].originSharedId === 'shared:smoke-evoker-blaze', 'saved copy persists originSharedId');
    sharedCopyId = savedAfterCopy[0].id;
    assert(/Shared . Smoke Author/.test(norm(await copiedRow.innerText())), `saved copy shows shared origin chip: ${norm(await copiedRow.innerText()).slice(0, 200)}`);
    await gotoRoute(page, `/build/${sharedCopyId}/playbook`);
    await page.waitForSelector('.playbook-page .plan-page-sheet');
    await page.waitForTimeout(500);
    const sharedPbText = norm(await page.locator('.playbook-page').innerText());
    assert(/Shared build/.test(sharedPbText) && /Smoke Blaze Evoker/.test(sharedPbText) && /Smoke Author/.test(sharedPbText), 'shared-origin Playbook shows shared attribution');
    assert(/Approved build/.test(sharedPbText) && /Reviewed & approved by IrulanSB/.test(sharedPbText), 'Playbook attribution includes reviewer + approved badge');
    assert(!/license/i.test(norm(await page.locator('.plan-sheet-summary').innerText())), 'Playbook summary avoids license wording');
    ok('Shared copy: Save a copy toast + originSharedId persisted, saved row shared origin chip, Playbook shared/approved attribution with author/reviewer');
    await context.close();
  }

  // ---------------------------------------------------------------- Shared live mocked API + in-review queue + vote + Turnstile
  if (want('shared-api')) {
    const api = {
      pending: MOCK_PENDING_V4,
      idVotes: V4_ID_VOTES,
      useDefaultIdVotes: true,
      details: { sub_pending001: MOCK_PENDING_DETAIL },
    };
    const { context, page, apiCalls } = await newPage(
      { width: 1440, height: 1000 },
      { sharedShard: SHARED_SHARD, apiMock: api, permissions: ['clipboard-read', 'clipboard-write'] },
    );
    await gotoHome(page);
    await page.locator('.home-tab', { hasText: 'Shared' }).click();
    await page.waitForSelector('.shared-row');
    await page.waitForSelector('.shared-segment');
    await page.waitForFunction(() => {
      const segments = [...document.querySelectorAll('.shared-segment')].map((el) => el.textContent || '').join(' ');
      return /Approved 4/.test(segments) && /In review 2/.test(segments);
    }, null, { timeout: 7000 });
    await page.waitForFunction(() => {
      const row = Array.from(document.querySelectorAll('.shared-row')).find((el) => el.textContent?.includes('Smoke Blaze Evoker'));
      return !!row && /12/.test(row.querySelector('.vote-badge')?.textContent || '');
    }, null, { timeout: 7000 });
    await page.waitForTimeout(300);
    assert(api.calls.some((c) => c.startsWith('GET /v1/atlas/votes?ids=')), `fetches id-based live votes: ${api.calls.join(' | ')}`);
    assert(api.calls.some((c) => c === 'GET /v1/atlas/pending'), 'fetches pending list when API enabled');
    const liveSegs = (await page.locator('.shared-segment').allInnerTexts()).map(norm);
    assert(liveSegs.join('|') === 'Approved 4|In review 2', `Shared segments Approved 4 | In review 2: ${liveSegs.join(' | ')}`);
    const blazeRow = page.locator('.shared-row', { hasText: 'Smoke Blaze Evoker' }).first();
    assert(/12/.test(norm(await blazeRow.locator('.vote-badge').innerText())) && /Net \+12/.test(await blazeRow.locator('.vote-badge').getAttribute('title') || ''), 'Blaze row shows live net +12');
    const frostRow = page.locator('.shared-row', { hasText: 'Smoke Frost Evoker' }).first();
    assert(await frostRow.locator('.vote-badge').evaluate((el) => el.classList.contains('is-stale')), 'stale live vote badge marked stale');

    await page.locator('.shared-segment', { hasText: 'In review' }).click();
    await page.waitForSelector('.hl-pending-row');
    await page.waitForTimeout(300);
    const pendingRows = page.locator('.hl-pending-row');
    assert((await pendingRows.count()) === 2, 'two in-review pending rows render');
    const pendingOne = page.locator('.hl-pending-row[data-pending-id="sub_pending001"]');
    const pText = norm(await pendingOne.innerText());
    assert(pText.includes('Pending Evoker Build') && pText.includes('In review') && pText.includes('Animator') && pText.includes('Pending Author'), `pending row meta: ${pText.slice(0, 220)}`);
    assert(pText.includes('2/6') && /RD 55/.test(pText) && pText.includes('Beginner-friendly') && pText.includes('Budget') && pText.includes('+1'), 'pending row party count/stage/RD/tags');
    assert(/12/.test(norm(await pendingOne.locator('.vote-badge').innerText())), 'pending row vote badge shows net +12');
    const badRow = page.locator('.hl-pending-row[data-pending-id="sub_pending_bad"]');
    assert((await badRow.count()) === 1 && /Unreadable pending packet/.test(norm(await badRow.innerText())), 'parse-error pending row renders title');

    // Pending detail page with live voting + Turnstile widget.
    await pendingOne.locator('.shared-open-link').click();
    await page.waitForSelector('.shared-page');
    await page.waitForSelector('.shared-title');
    await page.waitForTimeout(500);
    assert(/\/shared\/sub_pending001$/.test(page.url()), `pending Open navigates to /shared/:id: ${page.url()}`);
    const pendingPageText = norm(await page.locator('.shared-page').innerText());
    assert(pendingPageText.includes('Pending Evoker Build') && /In review/.test(norm(await page.locator('.shared-status-chip').innerText())), 'pending shared page shows title + In review status');
    assert(/Submitted by Pending Author/i.test(pendingPageText) && /Shield up, then burn the boss down/.test(pendingPageText), 'pending shared page shows author + strategy preview');
    assert((await page.locator('.shared-party-card .shared-lineup-slot:not(.is-empty)').count()) === 2, 'pending shared page renders 2-creature party preview');
    const voteBar2 = page.locator('.vote-bar');
    assert((await page.locator('.turnstile-box').count()) === 1 && (await page.locator('.fake-turnstile').count()) === 1, 'configured Turnstile site key renders Turnstile widget');
    const sites = await page.evaluate(() => window.__turnstileSites || []);
    assert(sites.includes(TURNSTILE_SITE_KEY), `Turnstile rendered with configured site key: ${JSON.stringify(sites)}`);
    assert(!(await voteBar2.locator('.vote-choice.is-up').isDisabled()), 'live voting enabled for backend pending id');
    await voteBar2.locator('.vote-choice.is-up').click();
    await page.waitForFunction(() => /Vote saved\./.test(document.querySelector('.vote-bar-notice')?.textContent || ''), null, { timeout: 5000 });
    assert(/Net \+13/.test(norm(await voteBar2.innerText())), `vote updates net to +13: ${norm(await voteBar2.innerText()).slice(0, 180)}`);
    assert(api.calls.some((c) => c === 'POST /v1/atlas/submissions/sub_pending001/vote'), `vote POST called: ${api.calls.join(' | ')}`);
    const ballotRaw = await page.evaluate(() => localStorage.getItem('siralim-atlas.iru.ballots.v1:sub_pending001'));
    assert(ballotRaw && JSON.parse(ballotRaw).token === 'ballot_smoke_1', 'ballot token persisted under iru api cache prefix');
    assert(api.voteRequests?.[0]?.body?.turnstileToken === 'smoke-turnstile-token', 'vote request carried Turnstile token');
    await assertNoStaleCopy(page, 'Shared API page');
    await assertFontFloor(page, 'Shared API page');
    await shot(page, '01e-shared-live-api', false);
    ok('Shared mocked API: id-based live votes + pending queue, Approved 4 | In review 2 segments, stale marker, pending rows (meta/tags/party/votes/parse error), pending detail page with live VotingBar, Turnstile widget from config key, vote POST updates net +13 + ballot token persistence');
    await context.close();
  }

  // ---------------------------------------------------------------- Workbench v4 (7-tab workspace, Sheet/Team/Setup, roster, picker, save/undo)
  if (want('workbench')) {
    const { context, page } = await newPage({ width: 1440, height: 1000 }, { seedBuilds: [MAIN_BUILD] });
    await openSavedBuildFromHome(page, MAIN_BUILD.name);
    const buildId = page.url().split('/build/')[1].split('/')[0];
    assert(buildId === MAIN_BUILD.id, 'opened main saved build');
    const navTabs = (await page.locator('.build-nav-tab').allInnerTexts()).map((t) => norm(t));
    assert(navTabs.join('|') === 'Edit|Numbers|Optimize|Upgrade|Playbook|Compare|Submit', `workspace bar 7 tabs incl Submit: ${navTabs.join(' | ')}`);
    assert((await page.locator('.wb-name-input').inputValue()) === MAIN_BUILD.name, 'saved build name loaded');
    assert((await page.locator('.wb-spec-chip-label').innerText()) === 'Evoker', 'header spec chip shows Evoker');
    assert(/^Saved/.test(norm(await page.locator('.wb-saved').innerText())), 'saved status visible');
    assert((await page.locator('.wb-head-more-btn').count()) === 1 && (await page.locator('.wb-head-maximize, .wb-head-undo').count()) === 0, 'header uses Build actions menu and drops legacy Maximize/Undo chrome');
    const modeBtns = (await page.locator('.wb-mode-btn').allInnerTexts()).map(norm);
    assert(modeBtns.join('|') === 'Sheet|Team|Setup' && (await page.locator('.wb-mode-btn.is-active').innerText()).trim() === 'Sheet', 'Sheet mode active with Team/Setup available');
    assert((await page.locator('.wb-row').count()) === 6, 'roster renders six slot rows');
    const row0 = page.locator('.wb-row').first();
    assert(norm(await row0.innerText()).includes('Aegis Angel') && (await row0.locator('.wb-tslot').count()) === 3, 'row 0 shows Aegis Angel + three trait slots');
    assert((await page.locator('.wb-dock').getAttribute('aria-label')) === 'Inspector', 'docked side panel defaults to Inspector');
    const inspText = norm(await page.locator('.wb-insp').innerText());
    assert(/Aegis Angel/i.test(inspText) && /Hand of Light/i.test(inspText), 'Inspector shows selected creature + trait');
    assert((await page.locator('.wb-dock-tab').count()) >= 3, 'dock exposes Inspector/Advisor/Checks/Sources tabs');
    await shot(page, '10-workbench-desktop', false);

    // Select slot 2, open primary creature picker, search, apply, undo.
    const row1 = page.locator('.wb-row').nth(1);
    await row1.locator('.wb-row-idx').click();
    await page.waitForTimeout(250);
    assert(/Diamond Paragon/i.test(norm(await page.locator('.wb-insp-title').innerText())), 'selecting slot 2 updates Inspector');
    await row1.locator('.wb-tslot[data-trait-slot="innate"]').click();
    await page.waitForSelector('.dp.wb-dock-picker');
    await page.waitForTimeout(300);
    assert((await page.locator('.picker-modal').count()) === 0 && (await page.locator('.wb-dock').getAttribute('aria-label')) === 'Docked picker', 'picker opens docked in panel, not modal');
    assert((await page.locator('.dp-title').innerText()).includes('Replace Diamond Paragon'), `picker header names slot: ${await page.locator('.dp-title').innerText()}`);
    await page.locator('.dp-search input').fill('Abomination Brute');
    await page.waitForTimeout(350);
    assert((await page.locator('.dp-list .dp-row').count()) === 1, 'picker search narrows to one creature');
    await page.locator('.dp-list .dp-row').first().click();
    await page.waitForSelector('.dp.wb-dock-picker', { state: 'detached' });
    await waitStored(page, buildId, "b.party[1].creatureId === 'creature:abomination-brute'");
    await page.waitForTimeout(250);
    assert(/Abomination Brute/.test(norm(await row1.innerText())), 'applying picker updates roster row');
    await page.keyboard.press('Control+z');
    await waitStored(page, buildId, "b.party[1].creatureId === 'creature:diamond-paragon'");
    await page.waitForTimeout(250);

    // Team + Setup workspaces.
    await page.locator('.wb-mode-btn', { hasText: 'Team' }).click();
    await page.waitForSelector('.teamw');
    assert((await page.locator('.teamw-tab').count()) >= 4, 'Team workspace exposes Relics/Cards/Guilds/Notes tabs');
    await page.locator('.teamw-tab', { hasText: 'Relics' }).click();
    assert((await page.locator('.teamw-relic').count()) >= 1, 'Team Relics tab lists planned relics');
    await page.locator('.wb-mode-btn', { hasText: 'Setup' }).click();
    await page.waitForSelector('.setup');
    assert((await page.locator('.setup-row').count()) >= 10, 'Setup workspace renders specialization list');
    await page.locator('.wb-mode-btn', { hasText: 'Sheet' }).click();
    await page.waitForSelector('.wb-row');
    await page.waitForTimeout(200);
    assert((await page.locator('.wb-row').count()) === 6, 'returning to Sheet restores roster');
    await assertNoStaleCopy(page, 'Workbench');
    await assertFontFloor(page, 'Workbench');
    ok('Workbench v4: 7-tab workspace bar, Build actions menu (no legacy Maximize/Undo chrome), Sheet/Team/Setup modes, 6 roster rows + docked Inspector/dock tabs, docked creature picker search/apply/toast undo + save, Team Workspace tabs/relics, Setup workspace specialization list');
    await context.close();
  }

  // ---------------------------------------------------------------- Numbers v4 (4 hero tiles, scenario chip, sequence, tabs, Run overrides)
  if (want('numbers')) {
    const { context, page } = await newPage({ width: 1440, height: 1000 }, { seedBuilds: [MAIN_BUILD] });
    await gotoRoute(page, `/build/${MAIN_BUILD.id}/numbers`);
    await page.waitForSelector('.numbers-page .numbers-hero');
    await page.waitForTimeout(500);
    assert((await page.locator('.numbers-page .numbers-context').count()) === 1, 'Numbers renders scenario/context strip');
    const sourceChip = page.locator('.numbers-scenario-chip');
    assert((await sourceChip.count()) === 1 && /Auto-picked/.test(norm(await sourceChip.innerText())), `fresh Numbers auto-picks a scenario (${norm(await sourceChip.innerText())})`);
    await sourceChip.click();
    await page.waitForSelector('.numbers-scenario-pop');
    const popText = norm(await page.locator('.numbers-scenario-pop').innerText());
    assert(/Why this scenario/i.test(popText) && (await page.locator('.numbers-scenario-pop .numbers-pop-why li').count()) >= 1, 'scenario chip popover explains why this scenario');
    assert((await page.locator('.numbers-scenario-pop .numbers-fit-badge').count()) === 1, 'scenario popover shows fit score');
    await sourceChip.click();
    await page.waitForTimeout(150);
    const compareHref = await page.locator('.numbers-context-compare').getAttribute('href');
    assert(compareHref.startsWith(`#/build/${MAIN_BUILD.id}/compare?b=`) && /[?&]s=/.test(compareHref) && /[?&]set=/.test(compareHref), `Compare link carries build route + settings + scenario set: ${(compareHref || '').slice(0, 120)}`);
    const ctxMeta = norm(await page.locator('.numbers-context-meta').innerText());
    assert(ctxMeta.includes('5 turns') && /Benchmark/.test(ctxMeta), `context meta shows horizon + gear mode: ${ctxMeta}`);
    assert((await page.locator('.numbers-hero-tile').count()) === 4, 'Numbers shows four hero StatTiles');
    const heroLabels = (await page.locator('.numbers-hero-tile .obs-tile-label').allInnerTexts()).map((t) => norm(t).toLowerCase());
    assert(heroLabels.some((l) => /damage/.test(l)) && heroLabels.some((l) => /turn|time to kill/.test(l)) && heroLabels.some((l) => /survivability/.test(l)) && heroLabels.some((l) => /consistency/.test(l)), `hero tiles cover damage/turns/survivability/consistency: ${heroLabels.join(' | ')}`);
    assert((await page.locator('.numbers-tl-strip').count()) === 1 && /events? .*turn/.test(norm(await page.locator('.numbers-tl-strip-meta').innerText())), 'sequence strip shows event/turn counts');
    await page.locator('.numbers-tl-open-btn').click();
    await page.waitForSelector('.numbers-replay-tab .replay-panel', { timeout: 10000 });
    await page.waitForTimeout(250);
    assert((await page.locator('#numbers-tab-tab-replay').getAttribute('aria-selected')) === 'true' && Number(await page.locator('.numbers-replay-tab .replay-panel').getAttribute('data-beats')) > 0, 'Open replay switches to Replay tab with events');
    await page.locator('#numbers-tab-tab-breakdown').click();
    await page.waitForTimeout(300);

    const tabs = page.locator('.numbers-tabsbar .obs-tab');
    assert((await tabs.count()) === 5, 'Numbers has 5 tabs: Breakdown/Replay/Log/Advisor/Coverage');
    assert((await page.locator('#numbers-tab-tab-breakdown').getAttribute('aria-selected')) === 'true', 'Breakdown is default tab');
    assert((await page.locator('.numbers-chart-panel').count()) === 1 && (await page.locator('.numbers-party-row').count()) === 6, 'Breakdown renders turn chart + six party rows');
    assert((await page.locator('.numbers-enemies-panel').count()) === 1, 'Breakdown renders enemies panel');
    await shot(page, '11-numbers-desktop', true);
    await page.locator('#numbers-tab-tab-replay').click();
    await page.waitForSelector('.numbers-replay-tab .replay-panel');
    const replayPanel = page.locator('.numbers-replay-tab .replay-panel');
    const rngBtns = replayPanel.locator('.replay-rng-btn');
    assert((await rngBtns.allInnerTexts()).map(norm).join('|') === 'Expected|Best|Worst', 'Replay exposes Expected/Best/Worst RNG modes');
    await rngBtns.nth(1).click();
    await page.waitForTimeout(200);
    assert((await replayPanel.getAttribute('data-rng')) === 'best', 'Best RNG mode switches trace');
    await rngBtns.nth(0).click();
    const posBefore = norm(await replayPanel.locator('.replay-event-pos').innerText());
    await replayPanel.locator('.replay-ctl-btn[aria-label="Next event"]').click();
    await page.waitForTimeout(150);
    assert(norm(await replayPanel.locator('.replay-event-pos').innerText()) !== posBefore, 'Next event steps replay');
    await page.locator('#numbers-tab-tab-coverage').click();
    await page.waitForSelector('.numbers-cov-panel');
    const covText = norm(await page.locator('.numbers-coverage-tab').innerText());
    assert(/Coverage/i.test(covText) && /exact/i.test(covText), 'Coverage tab renders coverage panels');
    await page.locator('#numbers-tab-tab-log').click();
    await page.waitForTimeout(200);
    const logLines = await page.locator('.numbers-log-line').count();
    assert(logLines > 0, `Log lists simulated lines (${logLines})`);
    await page.locator('input[aria-label="Filter simulated turn log"]').fill('turn');
    await page.waitForTimeout(200);
    assert((await page.locator('.numbers-log-line').count()) > 0, 'log filter narrows lines');
    await page.locator('.numbers-log-search .search-clear').click();
    await page.locator('#numbers-tab-tab-advisor').click();
    await page.waitForTimeout(250);
    assert((await page.locator('.numbers-advisor-strip').count()) === 1, 'Advisor tab renders measured next steps strip');

    // Scenario library modal (1,003 scenarios, categories, Gate controls, custom).
    await page.locator('.numbers-scenario-chip').click();
    await page.waitForSelector('.numbers-scenario-pop');
    await page.locator('.numbers-pop-actions button', { hasText: 'Change scenario' }).click();
    await page.waitForSelector('.scn-modal');
    await page.waitForTimeout(200);
    const scnTabs = (await page.locator('.scn-modal .scn-tabs .scn-tab').allInnerTexts()).map(norm);
    assert(scnTabs.some((t) => t === 'Quick presets') && scnTabs.some((t) => /^Scenario library 1003$/.test(t)) && scnTabs.some((t) => t === 'Custom encounter'), `scenario modal tabs: ${scnTabs.join(' | ')}`);
    await page.locator('.scn-modal .scn-tabs .scn-tab', { hasText: 'Scenario library' }).click();
    await page.waitForSelector('.scn-modal .scn-cat-row');
    const cats = (await page.locator('.scn-modal .scn-cat-row .chip').allInnerTexts()).map(norm);
    for (const expected of ['All 1003', 'Realm packs 296', 'Story 21', 'Nether 210', 'Gate of the Gods 300', 'Rodian Masters 156', 'False Gods 20']) {
      assert(cats.includes(expected), `scenario category "${expected}" present: ${cats.join(', ')}`);
    }
    await page.locator('.scn-modal .scn-cat-row .chip', { hasText: 'False Gods' }).click();
    await page.waitForTimeout(300);
    assert((await page.locator('.scn-modal .scn-list .scn-card').count()) === 20 && (await page.locator('.scn-modal .scn-list .scn-card.is-blocked').count()) === 10, 'False Gods 20 cards (10 profile-only blocked)');
    await page.locator('.scn-modal .scn-cat-row .chip', { hasText: 'Gate of the Gods' }).click();
    await page.waitForSelector('.scn-modal .scn-gate-controls');
    assert((await page.locator('.scn-modal select[aria-label="Filter Gate of the Gods by god or realm"]').count()) === 1 && (await page.locator('.scn-modal select[aria-label="Filter Gate of the Gods by difficulty"]').count()) === 1, 'Gate god/realm and difficulty filters');
    const gateStatus = norm(await page.locator('.scn-modal .scn-lib-status').innerText());
    assert(/300 scenarios/.test(gateStatus) && /30 gods/.test(gateStatus), `Gate filter status: ${gateStatus}`);
    await page.keyboard.press('Escape');
    await page.waitForSelector('.scn-modal', { state: 'detached' });

    // Run overrides drawer (local-only, Settings link, no global writes).
    await page.locator('.numbers-settings-trigger').click();
    await page.waitForSelector('.numbers-drawer');
    await page.waitForTimeout(200);
    assert(norm(await page.locator('.numbers-drawer-title').innerText()) === 'Run overrides', 'Numbers Run overrides drawer opens');
    assert((await page.locator('.numbers-drawer .numbers-settings-link').getAttribute('href')) === '#/settings?section=sim', 'Run overrides links to Sim & replay settings');
    assert((await page.locator('.numbers-drawer input[aria-label="Turns"]').inputValue()) === '5' && (await page.locator('.numbers-drawer select[aria-label="Gear assumed"]').inputValue()) === 'benchmark', 'Run overrides starts at global defaults 5 turns / benchmark');
    assert(/Difficulty 0/.test(norm(await page.locator('.numbers-drawer').innerText())) && /Objective/.test(norm(await page.locator('.numbers-drawer').innerText())) && /Instability/.test(norm(await page.locator('.numbers-drawer').innerText())), 'Run overrides expose difficulty/objective/instability');
    await page.locator('.numbers-drawer input[aria-label="Turns"]').fill('20');
    await page.locator('.numbers-drawer input[aria-label="Turns"]').press('Tab');
    await page.locator('.numbers-drawer select[aria-label="Gear assumed"]').selectOption('max');
    await page.waitForTimeout(350);
    await page.locator('.numbers-drawer-close').click();
    await page.waitForSelector('.numbers-drawer', { state: 'detached' });
    await page.waitForTimeout(200);
    assert(/20 turns/.test(norm(await page.locator('.numbers-context-meta').innerText())) && /Max/.test(norm(await page.locator('.numbers-context-meta').innerText())), 'context strip reflects 20 turns + Max gear');
    assert((await readStorageJson(page, SIM_OPTIONS_KEY)) == null, 'Numbers one-off override does not overwrite global SimOptions');
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('.numbers-page .numbers-hero');
    await page.waitForTimeout(350);
    assert(/5 turns/.test(norm(await page.locator('.numbers-context-meta').innerText())) && /Benchmark/.test(norm(await page.locator('.numbers-context-meta').innerText())), 'reload returns to global defaults (5 turns / Benchmark)');
    assert((await readStorageJson(page, SIM_OPTIONS_KEY)) == null, 'global SimOptions untouched after reload');
    await assertNoStaleCopy(page, 'Numbers');
    await assertFontFloor(page, 'Numbers');
    ok('Numbers v4: scenario chip popover + Compare handoff, 4 hero tiles, sequence strip + ReplayModal, 5 tabs Breakdown/Replay/Log/Advisor/Coverage, scenario library modal 1,003 + categories + Gate controls, Run overrides drawer (difficulty/objective/instability/Turns/Gear + Settings link) local-only + reload reset');
    await context.close();
  }

  // ---------------------------------------------------------------- Direct /build/:id/replay route with query params
  if (want('replay')) {
    const { context, page } = await newPage({ width: 1440, height: 1000 }, { seedBuilds: [MAIN_BUILD] });
    await gotoRoute(page, `/build/${MAIN_BUILD.id}/replay?beat=2&rng=best`);
    await page.waitForSelector('.replay-page .replay-panel');
    await page.waitForTimeout(450);
    assert(page.url().includes(`/build/${MAIN_BUILD.id}/replay?beat=2&rng=best`), `replay deep link keeps query params: ${page.url()}`);
    const headText = norm(await page.locator('.replay-page-head').innerText());
    assert(/Replay/i.test(headText) && headText.includes(MAIN_BUILD.name), `replay page heading shows Replay + build: ${headText.slice(0, 160)}`);
    assert((await page.locator('.build-nav-tab').count()) === 7, 'replay route keeps 7-tab workspace bar');
    const panel = page.locator('.replay-page .replay-panel');
    assert((await panel.getAttribute('data-rng')) === 'best' && (await panel.locator('.replay-rng-btn.is-active').innerText()).trim() === 'Best', 'rng=best selects Best trace on direct load');
    assert(Number(await panel.getAttribute('data-beats')) > 0, 'direct replay route renders events');
    assert(/Event \d+ \/ \d+/.test(norm(await panel.locator('.replay-event-pos').innerText())), 'replay position shown');
    await panel.locator('.replay-rng-btn', { hasText: 'Worst' }).click();
    await page.waitForTimeout(250);
    assert(/rng=worst/.test(page.url()), `RNG switch updates URL: ${page.url()}`);
    const posBefore = norm(await panel.locator('.replay-event-pos').innerText());
    await panel.locator('.replay-ctl-btn[aria-label="Next event"]').click();
    await page.waitForTimeout(250);
    assert(norm(await panel.locator('.replay-event-pos').innerText()) !== posBefore && /beat=\d+/.test(page.url()), 'stepping event updates URL beat param');
    assert((await page.locator('.replay-page-head a', { hasText: 'Numbers' }).getAttribute('href') || '').startsWith(`#/build/${MAIN_BUILD.id}/numbers`), 'replay header links back to Numbers');
    await assertNoStaleCopy(page, 'Replay');
    await assertFontFloor(page, 'Replay');
    await shot(page, '11b-replay-page', true);
    ok('Replay route deep-link: /build/:id/replay?beat=2&rng=best direct load, 7-tab workspace, Best trace, events, RNG/beat URL updates, Numbers link');
    await context.close();
  }

  // ---------------------------------------------------------------- Playbook v4 (Compact default, rail, Export sheet, print fit, overrides)
  if (want('playbook')) {
    const { context, page } = await newPage(
      { width: 1440, height: 1000 },
      { seedBuilds: [MAIN_BUILD], permissions: ['clipboard-read', 'clipboard-write'] },
    );
    await gotoRoute(page, `/build/${MAIN_BUILD.id}/playbook`);
    await page.waitForSelector('.playbook-page .plan-page-sheet');
    await page.waitForTimeout(600);
    const root = page.locator('.playbook-page');
    const rootClass = await root.getAttribute('class');
    assert(/pb-a4/.test(rootClass) && /pb-margins-standard/.test(rootClass) && /pb-color/.test(rootClass), `Playbook defaults A4/standard/colour: ${rootClass}`);
    const presetChips = (await page.locator('.pb-preset-chip').allInnerTexts()).map(norm);
    assert(/^Compact . \d+ pages?$/.test(presetChips[0]) && /^Full . \d+ pages?$/.test(presetChips[1]), `toolbar preset chips show page counts: ${presetChips.join(' | ')}`);
    const compactCount = Number(presetChips[0].match(/(\d+) page/)?.[1]);
    const fullCount = Number(presetChips[1].match(/(\d+) page/)?.[1]);
    assert(compactCount >= 4 && fullCount >= 10 && fullCount >= compactCount + 5, `Compact/Full page counts reasonable: ${compactCount}/${fullCount}`);
    assert((await page.locator('.pb-preset-chip.is-active').getAttribute('data-testid')) === 'pb-preset-compact', 'Compact preset active by default');
    assert((await page.locator('.pb-toolbar-actions .pb-share-btn').count()) === 1 && (await page.locator('.pb-export-btn').count()) === 1 && (await page.locator('.pb-print-btn').count()) === 1, 'toolbar has Share/Export/Print buttons');
    const snapshotChip = page.locator('[data-testid="pb-snapshot-chip"]');
    assert((await snapshotChip.count()) === 1 && /Snapshot/.test(norm(await snapshotChip.locator('summary').innerText())), 'snapshot chip present');
    const rail = page.locator('.pb-rail');
    assert((await rail.count()) === 1 && (await rail.isVisible()), 'desktop Playbook renders sticky right options rail');
    const railMetrics = await rail.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return { width: Math.round(r.width), position: getComputedStyle(el).position, rightOfMain: r.left > el.parentElement.querySelector('.pb-main').getBoundingClientRect().right - 2 };
    });
    assert(railMetrics.width >= 280 && railMetrics.width <= 320 && railMetrics.position === 'sticky' && railMetrics.rightOfMain, `Playbook rail sticky right column: ${JSON.stringify(railMetrics)}`);
    assert((await rail.locator('.pb-rail-pinned .pb-options-progress').count()) === 1, 'rail pins header + progress checklist');
    const groupLabels = (await rail.locator('.pb-opt-group .pb-opt-label').allInnerTexts()).map((t) => norm(t).toLowerCase());
    for (const label of ['paper & print', 'detail levels', 'sections & order', 'defaults']) assert(groupLabels.includes(label), `rail group ${label} present: ${groupLabels.join(' | ')}`);
    assert((await rail.locator('[data-testid="pb-page-count"]').innerText()).startsWith(`${compactCount} A4 pages`), 'rail reports Compact page count');
    assert(/Global default/.test(norm(await rail.locator('.pb-rail-head').innerText())), 'rail reports Global default state');
    assert((await rail.locator('[data-testid="pb-settings-link"]').count()) === 1, 'rail links Settings -> Playbook');
    assert((await page.locator('.pb-inline-options').count()) === 0, 'desktop hides inline options toggle');

    assert((await page.locator('.plan-page-sheet').count()) === 1, 'on-screen Playbook renders only active sheet');
    assert((await playbookTotalPages(page)) === compactCount, `pager total matches Compact page count (${compactCount})`);
    assert(/^Page 1 \/ \d+$/.test(norm(await page.locator('.pb-pager-count').innerText())), 'pager starts at Page 1');
    assert((await page.locator('.pb-pager-btn').count()) === 2 && (await page.locator('.pb-pager-btn').first().isDisabled()), 'pager Prev disabled on first page + Next');
    const summarySheetText = norm(await page.locator('.plan-sheet-summary').first().innerText());
    assert(summarySheetText.includes(MAIN_BUILD.name) && summarySheetText.includes('Saved build') && /Where this build comes from:\s*Saved build/.test(summarySheetText), 'cover shows build name + saved provenance');
    assert((await page.locator('.pb-preset-chip', { hasText: 'Full' }).click(), page.waitForTimeout(500), true), 'switched to Full preset');
    assert((await playbookTotalPages(page)) === fullCount && /^Full/.test(norm(await page.locator('.pb-preset-chip.is-active').innerText())), 'Full preset changes page count and is active');
    const overrideChip = page.locator('[data-testid="pb-override-chip"]');
    assert((await overrideChip.count()) === 1 && /Build override/.test(norm(await overrideChip.innerText())), 'preset switch marks Build override');
    await page.locator('.pb-override-clear').click();
    await page.waitForTimeout(450);
    assert((await playbookTotalPages(page)) === compactCount && /^Compact/.test(norm(await page.locator('.pb-preset-chip.is-active').innerText())), 'Clear override returns to Global default Compact');
    assert((await readStorageJson(page, PLAYBOOK_CONFIG_GLOBAL_KEY)) == null, 'Playbook per-build override never writes global config');

    // Sections & order group + toggle route off/on + Clear override.
    await page.locator('.pb-sections-group > summary').click();
    await page.waitForTimeout(150);
    assert((await page.locator('.pb-option').count()) === 11, 'Playbook offers 11 section toggles');
    const checkedCount = await page.locator('.pb-option input:checked').count();
    assert(checkedCount >= 6 && checkedCount <= 9, `default sections checked reasonable: ${checkedCount}`);
    await page.locator('#pb-sec-route').click();
    await page.waitForTimeout(300);
    assert((await page.locator('.pb-pager-select option', { hasText: 'Acquisition route' }).count()) === 0 && (await page.locator('[data-testid="pb-override-chip"]').count()) === 1, 'toggling Acquisition route off removes its sheets + shows override');
    await page.locator('.pb-override-clear').click();
    await page.waitForTimeout(450);
    assert((await page.locator('.pb-pager-select option', { hasText: 'Acquisition route' }).count()) >= 1 && (await playbookTotalPages(page)) === compactCount, 'Clear override restores default sections + pages');
    await page.locator('.pb-sections-group > summary').click();

    // Export sheet.
    await page.locator('.pb-export-btn').click();
    await page.waitForSelector('[data-testid="pb-export-sheet"]');
    const exportText = norm(await page.locator('[data-testid="pb-export-sheet"]').innerText());
    for (const label of ['HTML', 'Markdown', 'Build JSON', 'Playbook bundle', 'Download HTML', 'Download Markdown', 'Download Build JSON', 'Download bundle']) {
      assert(exportText.includes(label), `Export sheet offers ${label}: ${exportText.slice(0, 260)}`);
    }
    assert((await page.locator('[data-testid="pb-export-sheet"] [data-export-option]').count()) === 4, 'Export sheet lists 4 formats');
    await page.keyboard.press('Escape');
    await page.waitForSelector('[data-testid="pb-export-sheet"]', { state: 'detached' });

    // Settings link navigates to ?section=playbook.
    await page.locator('[data-testid="pb-settings-link"]').click();
    await page.waitForSelector('.settings-page');
    assert(/\/settings\?section=playbook$/.test(page.url()), `Playbook Settings link lands on Playbook section: ${page.url()}`);
    await gotoRoute(page, `/build/${MAIN_BUILD.id}/playbook`);
    await page.waitForSelector('.playbook-page .plan-page-sheet');
    await page.waitForTimeout(500);

    // Check-offs persist + reset + undo.
    await selectPlaybookSection(page, 'Acquisition route');
    await page.waitForSelector('.plan-sheet-route .pb-step-row');
    const firstCheck = page.locator('.pb-step-row .pb-check').first();
    await firstCheck.scrollIntoViewIfNeeded();
    await firstCheck.click();
    await page.waitForTimeout(250);
    assert((await firstCheck.getAttribute('aria-checked')) === 'true', 'route check-off toggles on');
    assert(/1.*steps|1\//.test(norm(await rail.locator('.pb-options-progress').innerText())), 'progress checklist counter updates');
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('.playbook-page .plan-page-sheet');
    await page.waitForTimeout(500);
    await selectPlaybookSection(page, 'Acquisition route');
    await page.waitForSelector('.plan-sheet-route .pb-step-row');
    assert((await page.locator('.pb-step-row .pb-check').first().getAttribute('aria-checked')) === 'true', 'check-off persists across reload');
    await rail.getByRole('button', { name: /Reset/i }).first().click();
    await page.waitForSelector('.pb-reset-confirm');
    assert(/Reset check-offs\?/i.test(norm(await page.locator('.pb-reset-confirm').innerText())), 'reset check-offs asks confirmation');
    await page.locator('.pb-reset-confirm button', { hasText: /^Reset$/ }).click();
    await page.waitForTimeout(250);
    assert((await page.locator('.pb-step-row .pb-check').first().getAttribute('aria-checked')) === 'false', 'reset clears check-offs');
    const undoBtn = page.locator('.pb-undo-btn, .pb-toast-undo').first();
    assert((await undoBtn.count()) === 1, 'Undo reset control shown');
    await undoBtn.click();
    await page.waitForTimeout(250);
    assert((await page.locator('.pb-step-row .pb-check').first().getAttribute('aria-checked')) === 'true', 'Undo restores check-offs');

    // Print media: all pages fit without clipping; chrome hidden.
    await selectPlaybookSection(page, 'Summary & overview');
    const fullPages = await playbookTotalPages(page);
    await page.emulateMedia({ media: 'print' });
    await page.waitForFunction((n) => document.querySelectorAll('.plan-page-sheet').length === n, fullPages, { timeout: 8000 });
    await page.waitForTimeout(450);
    const fit = await playbookHeights(page);
    assert(fit.length === fullPages, `all pages present in print media: ${fit.length} vs ${fullPages}`);
    assert(fit.every((p) => !p.pageOverflow && !p.bodyOverflow && !p.footOverflow), `print pages fit without clipping: ${JSON.stringify(fit.filter((p) => p.pageOverflow || p.bodyOverflow || p.footOverflow).slice(0, 2))}`);
    const printDisplay = await page.evaluate(() => ({
      rail: getComputedStyle(document.querySelector('.pb-rail')).display,
      toolbar: getComputedStyle(document.querySelector('.pb-toolbar')).display,
      pager: getComputedStyle(document.querySelector('.pb-pager')).display,
    }));
    assert(printDisplay.rail === 'none' && printDisplay.toolbar === 'none' && printDisplay.pager === 'none', `print hides rail/toolbar/pager: ${JSON.stringify(printDisplay)}`);
    await page.emulateMedia({ media: 'screen' });
    await page.waitForTimeout(300);
    await assertNoStaleCopy(page, 'Playbook');
    await assertFontFloor(page, 'Playbook');
    await shot(page, '13-playbook-desktop', false);
    ok('Playbook v4: Compact default + Full preset counts, 292px sticky rail (pinned progress, Paper/Detail/Sections/Defaults, Settings link), single-sheet pager, Export sheet 4 formats, per-build override + Clear override (global untouched), section toggles, check-off persistence/reset/Undo, print all pages fit with chrome hidden');
    await context.close();
  }

  // ---------------------------------------------------------------- Submit v4 (3 steps, direct backend, Turnstile, receipts, no GitHub handoff)
  if (want('submit')) {
    const api = { pending: [], turnstileRequired: true, siteKey: TURNSTILE_SITE_KEY, submissionId: 'sub_smokecreated01' };
    const { context, page } = await newPage(
      { width: 1440, height: 1000 },
      { seedBuilds: [MAIN_BUILD], permissions: ['clipboard-read', 'clipboard-write'], apiMock: api },
    );
    await gotoHome(page);
    const homeRow = page.locator('.hl-saved-row', { hasText: MAIN_BUILD.name }).first();
    await homeRow.waitFor();
    await homeRow.locator('.card-menu-trigger').click();
    const submitLink = page.locator('.card-menu-pop a.home-submit-link');
    assert((await submitLink.count()) === 1 && (await submitLink.getAttribute('href')) === `#/build/${MAIN_BUILD.id}/submit`, 'saved row More menu Submit targets /build/:id/submit');
    await submitLink.click();
    await page.waitForSelector('.submit-page');
    await page.waitForTimeout(450);
    assert(page.url().includes(`/build/${MAIN_BUILD.id}/submit`), `Submit opened at build-context route: ${page.url()}`);
    assert((await page.locator('.submit-page .build-nav').count()) === 1 && (await page.locator('.submit-page .build-nav-tab').count()) === 7, 'build-context Submit embeds 7-tab workspace bar');
    const stepBtns = page.locator('.submit-stepper .submit-step-btn');
    assert((await stepBtns.count()) === 3, 'Submit stepper shows 3 steps');
    const stepTexts = (await stepBtns.allInnerTexts()).map((t) => norm(t));
    for (const label of ['Describe', 'Preview', 'Submit']) assert(stepTexts.some((t) => t.includes(label)), `stepper step ${label} present: ${stepTexts.join(' | ')}`);
    assert((await stepBtns.nth(0).getAttribute('aria-current')) === 'step' && (await page.locator('.submit-step-controls button', { hasText: 'Back' }).isDisabled()), 'first step active + Back disabled');
    assert((await page.locator('#submit-step-describe').count()) === 1 && (await page.locator('#submit-step-preview').count()) === 0, 'Describe step shown alone');
    const submitText = norm(await page.locator('.submit-page').innerText());
    assertNoBannedVisible(submitText, 'Submit page');
    assert(!/\bGitHub\b/i.test(submitText) && !/license|CC BY|declaration/i.test(submitText), 'Submit has no GitHub handoff or licensing copy');
    assert(/Shared builds/i.test(submitText) && /Five required fields/.test(submitText), 'Submit uses faithful Describe copy');
    const moreAcc = page.locator('.submit-more-acc');
    assert((await moreAcc.locator('.obs-acc-head').getAttribute('aria-expanded')) === 'false', 'More detail (optional) accordion starts collapsed');
    await moreAcc.locator('.obs-acc-head').click();
    await page.waitForTimeout(200);
    for (const id of ['submit-turn-order', 'submit-macros', 'submit-stat-priorities', 'submit-realm-depth', 'submit-tags']) {
      assert((await page.locator(`#${id}`).count()) === 1, `More detail exposes #${id}`);
    }
    const initialRail = norm(await page.locator('.submit-rail').innerText());
    assert(/LIVE PREVIEW/i.test(initialRail) && /blockers/.test(initialRail), `live preview rail shows blockers: ${initialRail.slice(0, 200)}`);
    assert((await page.locator('.submit-build-preview').innerText()).includes(MAIN_BUILD.name) && (await page.locator('.submit-build-preview').innerText()).includes('6/6 creatures'), 'build summary shows name + 6/6 creatures');
    const specIcons = await iconImagesLoaded(page.locator('.submit-build-preview'), 1);
    assert(specIcons.ok, `Submit summary renders spec icon: ${JSON.stringify(specIcons)}`);
    await shot(page, '30-submit-describe', true);

    // Fill required + optional fields.
    await page.locator('#submit-title').fill('Smoke Evoker Submission');
    await page.locator('#submit-credit').fill('Smoke Submitter');
    await page.locator('#submit-era').selectOption('guilds');
    await page.locator('#submit-summary').fill('A six-creature Evoker fixture build submitted by the automated smoke test.');
    await page.locator('#submit-strategy').fill('Open with the Evoker spell chain, keep the party alive through the first wave, and use the tested guild-era setup. This strategy note describes the plan clearly.');
    await page.locator('#submit-turn-order').fill('Turn 1: buff, Turn 2: shield, then grind.');
    await page.locator('#submit-macros').fill('Repeat the Evoker chain each wave.');
    await page.locator('#submit-stat-priorities').fill('Intelligence, then Speed.');
    await page.locator('#submit-realm-depth').fill('430');
    for (const label of ['Endgame', 'Boss killer']) {
      await page.locator('#submit-tags .chip', { hasText: new RegExp(`^${label}$`) }).click();
    }
    await page.waitForTimeout(300);
    const railReady = norm(await page.locator('.submit-rail').innerText());
    assert(/Ready/.test(railReady) && /0 errors/.test(railReady), `live preview rail switches to Ready: ${railReady.slice(0, 160)}`);
    assert((await page.locator('#submit-step-describe .submit-foot-note').innerText()).includes('No blockers'), 'Describe footer reports no blockers');
    await page.locator('.submit-next-btn').click();
    await page.waitForSelector('#submit-step-preview');
    await page.waitForTimeout(350);
    assert((await stepBtns.nth(1).getAttribute('aria-current')) === 'step', 'Next advances to Preview');
    const publicCard = page.locator('.submit-public-card');
    assert((await publicCard.count()) === 1, 'Preview renders public card');
    const publicText = norm(await publicCard.innerText());
    assert(publicText.includes('Smoke Evoker Submission') && publicText.includes('Smoke Submitter') && publicText.includes('Guilds') && publicText.includes('RD 430') && !/license/i.test(publicText), `public card preview metadata: ${publicText.slice(0, 220)}`);
    assert((await page.locator('.submit-preview-step .ev-charts').count()) === 1, 'Preview renders live Simulated evidence charts');
    const checkRows = (await page.locator('.submit-check-row').allInnerTexts()).map(norm);
    for (const label of ['Roster', 'Spec', 'Legal', 'Duplicate', 'Evidence']) {
      assert(checkRows.some((row) => row.startsWith(label)), `Checks row ${label} present: ${checkRows.join(' | ')}`);
    }
    assert((await page.locator('.submit-check-row.is-ok').count()) >= 4 && /0 blockers/.test(norm(await page.locator('.submit-checks-head').innerText())), `Preview checks all ok / 0 blockers: ${checkRows.join(' | ')}`);
    assert(!(await page.locator('.submit-zero-blocker-cta').isDisabled()), 'Continue to Submit enabled when ready');
    await page.locator('.submit-zero-blocker-cta').click();
    await page.waitForSelector('#submit-step-submit');
    await page.waitForTimeout(350);
    assert((await stepBtns.nth(2).getAttribute('aria-current')) === 'step', 'Continue advances to Submit');
    const finalText = norm(await page.locator('#submit-step-submit').innerText());
    assert(/Sends directly to review/.test(finalText) && /Smoke Submission|Smoke Evoker Submission/.test(finalText) && /430/.test(finalText), `Submit step facts show title/credit/RD: ${finalText.slice(0, 220)}`);
    assert((await page.locator('.submit-turnstile .turnstile-box').count()) === 1 && (await page.locator('.submit-turnstile .fake-turnstile').count()) === 1, 'Submit renders Turnstile widget when site key configured');
    const sites = await page.evaluate(() => window.__turnstileSites || []);
    assert(sites.includes(TURNSTILE_SITE_KEY), `Turnstile configured with public site key: ${JSON.stringify(sites)}`);
    const submitBtn = page.locator('.submit-submit-btn');
    assert(!(await submitBtn.isDisabled()), 'Submit build button enabled');
    await submitBtn.click();
    await page.waitForSelector('.submit-confirm', { timeout: 6000 });
    await page.waitForTimeout(350);
    assert((await page.locator('.submit-head h1').innerText()) === 'Submission received', 'confirmation heading shown');
    const confirmText = norm(await page.locator('.submit-confirm').innerText());
    assert(/In review/.test(confirmText) && /Smoke Evoker Submission/.test(confirmText) && /sub_smokecreated01/.test(confirmText), `confirmation shows In review + title + id: ${confirmText.slice(0, 220)}`);
    assert((await page.locator('.submit-confirm .submit-open-detail-link').getAttribute('href')) === '#/shared/sub_smokecreated01', 'confirmation Open submission links /shared/:id');
    assert((await page.locator('.submit-confirm .submit-copy-link-btn').count()) === 1 && (await page.locator('.submit-confirm button', { hasText: 'Submit another' }).count()) === 1, 'confirmation offers Copy link + Submit another');
    assert(!/GitHub|issue|Copy packet/i.test(confirmText), 'confirmation has no GitHub issue handoff copy');
    const lastSubmit = api.lastSubmit;
    assert(lastSubmit && lastSubmit.meta && lastSubmit.meta.title === 'Smoke Evoker Submission' && lastSubmit.meta.credit === 'Smoke Submitter' && lastSubmit.meta.era === 'guilds' && lastSubmit.meta.strategy.includes('Open with the Evoker spell chain'), 'backend POST carries submitted meta');
    assert(lastSubmit.turnstileToken === 'smoke-turnstile-token', 'backend POST carries Turnstile token');
    assert(Array.isArray(lastSubmit.build?.party) && lastSubmit.build.party.filter((s) => !!s.creatureId).length === 6, 'backend POST carries canonical 6-creature build');
    assert(api.calls.some((c) => c === 'POST /v1/atlas/submissions'), 'submit called backend POST /v1/atlas/submissions');
    const storedReceipts = await readStorageJson(page, RECEIPTS_KEY);
    assert(Array.isArray(storedReceipts) && storedReceipts.length === 1 && storedReceipts[0].id === 'sub_smokecreated01' && storedReceipts[0].buildId === MAIN_BUILD.id && /^[a-f0-9]{16}$/.test(storedReceipts[0].buildHash || ''), `receipt saved with buildId + buildHash: ${JSON.stringify(storedReceipts?.[0])?.slice(0, 220)}`);
    await assertNoStaleCopy(page, 'Submit confirmation');
    await assertFontFloor(page, 'Submit confirmation');
    await shot(page, '30b-submit-confirmation', false);

    // Reload -> receipt persists, home shows In review chip.
    await gotoHome(page);
    const rowAfter = page.locator('.hl-saved-row', { hasText: MAIN_BUILD.name }).first();
    assert(/In review/.test(norm(await rowAfter.locator('.hl-submission-chip').innerText())), 'Home saved row shows In review status chip from receipt');
    await page.locator('.home-tab', { hasText: 'Shared' }).click();
    await page.waitForSelector('.home-submissions-btn');
    await page.locator('.home-submissions-btn').click();
    await page.waitForSelector('.submissions-panel');
    const receiptRow = page.locator('.submissions-panel .receipt-row').first();
    assert(/Smoke Evoker Submission/.test(norm(await receiptRow.innerText())) && /sub_smokecreated01/.test(norm(await receiptRow.innerText())) && /In review/.test(norm(await receiptRow.innerText())), 'Submissions panel lists new In review receipt');
    await page.locator('.modal-card button', { hasText: 'Close' }).click();
    await assertFontFloor(page, 'Submit');
    await assertNoStaleCopy(page, 'Submit');
    ok('Submit v4: home row Submit -> 3-step Describe/Preview/Submit, collapsed More detail, 5 required fields + tags/RD, no GitHub/license copy, Preview public card + evidence + 5 checks / 0 blockers, Submit step Turnstile widget from config key, POST backend meta+build+token, confirmation In review + receipt buildId/buildHash persisted, Home In review chip + Submissions panel');
    await context.close();
  }

  // ---------------------------------------------------------------- Partial-party Submit (2/6 allowed, pristine empties)
  if (want('submit-partial')) {
    const api = { pending: [], turnstileRequired: false, siteKey: TURNSTILE_SITE_KEY, submissionId: 'sub_smokepartial01' };
    const { context, page } = await newPage(
      { width: 1440, height: 1000 },
      { seedBuilds: [PARTIAL_BUILD], permissions: ['clipboard-read', 'clipboard-write'], apiMock: api },
    );
    await gotoRoute(page, `/build/${PARTIAL_BUILD.id}/submit`);
    await page.waitForSelector('.submit-page');
    await page.waitForTimeout(400);
    const preview = norm(await page.locator('.submit-build-preview').innerText());
    assert(preview.includes(PARTIAL_BUILD.name) && preview.includes('2/6 creatures'), `partial summary shows 2/6: ${preview.slice(0, 180)}`);
    await page.locator('#submit-title').fill('Smoke Partial Submission');
    await page.locator('#submit-credit').fill('Partial Author');
    await page.locator('#submit-era').selectOption('story');
    await page.locator('#submit-summary').fill('A legal two-creature partial party fixture submitted to verify validation rules.');
    await page.locator('#submit-strategy').fill('Open with the Aegis Angel shield and Diamond Paragon support, keep the two-slot core alive, and scale into a full party later. This note satisfies the required strategy length for partial submissions.');
    await page.waitForTimeout(300);
    assert((await page.locator('.submit-rail-blockers-btn').count()) === 0 && /Ready/.test(norm(await page.locator('.submit-rail').innerText())), 'partial party clears blockers and is ready');
    await page.locator('.submit-next-btn').click();
    await page.waitForSelector('#submit-step-preview');
    await page.waitForTimeout(250);
    const rosterRow = norm(await page.locator('.submit-check-row', { hasText: 'Roster' }).innerText());
    assert(/2\/6 creatures/.test(rosterRow), `partial Preview checks report 2/6 creatures: ${rosterRow}`);
    assert(!(await page.locator('.submit-zero-blocker-cta').isDisabled()), 'partial continues to Submit');
    await page.locator('.submit-zero-blocker-cta').click();
    await page.waitForSelector('#submit-step-submit');
    await page.waitForTimeout(250);
    await page.locator('.submit-submit-btn').click();
    await page.waitForSelector('.submit-confirm', { timeout: 6000 });
    await page.waitForTimeout(250);
    assert(/2\/6 creatures/.test(norm(await page.locator('.submit-confirm').innerText())), 'partial confirmation reports 2/6 creatures');
    const body = api.lastSubmit;
    assert(body.build.party.length === 6 && body.build.party.filter((s) => !!s.creatureId).length === 2, 'partial POST keeps six slots with two creatures');
    const empties = body.build.party.filter((s) => !s.creatureId);
    assert(empties.every((s) => !s.fusionId && s.artifact.typeId == null && s.artifact.tier === 1 && !s.artifactTraitId && s.gems.every((g) => !g.spellId && g.tier === 1 && !g.propertyIds.some(Boolean)) && s.nether.enabled === false && !s.nether.note && !s.notes), 'empty slots stay pristine in partial POST');
    ok('Submit partial party: 2/6 creatures allowed (no party blocker), Preview check reports 2/6, confirmation 2/6, backend POST keeps 6 slots with pristine empties');
    await context.close();
  }

  // ---------------------------------------------------------------- Compare v4 (arena, raw/deltas, Details drawer, share, missing)
  if (want('compare')) {
    const { context, page } = await newPage(
      { width: 1440, height: 1000 },
      { seedBuilds: [MAIN_BUILD, ALPHA_BUILD, BETA_BUILD], permissions: ['clipboard-read', 'clipboard-write'], mockExternal: true },
    );
    await gotoRoute(page, '/compare');
    await page.waitForSelector('.compare-page');
    await page.waitForFunction(() => document.querySelectorAll('.compare-contender-card').length === 3 && document.querySelectorAll('.compare-arena-col').length === 3 && document.querySelectorAll('.compare-scenario-tab').length >= 2, null, { timeout: 25000 });
    await page.waitForTimeout(1400);
    assert((await page.locator('.compare-header-title h1').innerText()) === 'Compare builds' && /3 builds . \d+ scenarios/.test(norm(await page.locator('.compare-header-meta').innerText())), 'Compare header shows 3 builds + scenario count');
    const contenderTexts = (await page.locator('.compare-contender-card').allInnerTexts()).map((t) => norm(t));
    assert(contenderTexts.length === 3 && contenderTexts[0].includes(MAIN_BUILD.name) && contenderTexts[1].includes(ALPHA_BUILD.name) && contenderTexts[2].includes(BETA_BUILD.name), `contenders show 3 saved builds in order: ${contenderTexts.map((t) => t.slice(0, 40)).join(' | ')}`);
    assert(contenderTexts.every((t) => /Saved/.test(t) && /Replay/.test(t)), 'contender cards show Saved source + Replay button');
    assert((await page.locator('.compare-contender-card .compare-replay-btn').count()) === 3, 'one Replay button per contender');
    const scenarioTabs = (await page.locator('.compare-scenario-tab').allInnerTexts()).map(norm);
    assert(scenarioTabs.some((t) => /Training Dummy/i.test(t)) && scenarioTabs.some((t) => /Enemy attack/i.test(t)), `scenario tabs include Dummy + Enemy attack: ${scenarioTabs.join(' | ')}`);
    const activeTabName = norm(await page.locator('.compare-scenario-tab[aria-selected="true"] .compare-scenario-tab-name').innerText());
    const arenaHead = norm(await page.locator('.compare-arena-section .compare-arena-title-line h2').innerText());
    assert(activeTabName.includes(arenaHead.slice(0, 12)) || arenaHead.includes(activeTabName.slice(0, 12)), `active scenario tab matches arena heading (${activeTabName} / ${arenaHead})`);
    const verdictText = norm(await page.locator('.compare-verdict-banner').innerText());
    assert(/Scenario leader/i.test(verdictText) && /Overall/i.test(verdictText), `arena verdict banner shows scenario leader + overall: ${verdictText.slice(0, 180)}`);
    const arena = page.locator('.compare-arena-section');
    assert((await arena.locator('.compare-arena-col').count()) === 3 && (await arena.locator('.arena-metric-row').count()) >= 3, 'arena board renders 3 columns + metric rows');
    assert((await arena.locator('.arena-bar-fill.is-drawn').count()) >= 1, 'arena metric bars drawn');
    const rawToggle = arena.locator('.compare-raw-toggle');
    await rawToggle.click();
    await page.waitForTimeout(150);
    assert((await rawToggle.getAttribute('aria-pressed')) === 'true', 'Raw toggle activates');
    const deltaToggle = arena.locator('.compare-delta-toggle');
    await deltaToggle.click();
    assert((await deltaToggle.getAttribute('aria-pressed')) === 'true', 'vs start toggle activates');
    const allMetrics = arena.locator('.compare-all-metrics-acc');
    await allMetrics.locator('summary').first().click();
    await page.waitForTimeout(250);
    assert((await allMetrics.locator('.compare-metrics-table').count()) >= 1 && (await allMetrics.locator('.compare-best-badge').count()) >= 1, 'All metrics & definitions expands focus table with best badges');

    // Details drawer tabs.
    await page.locator('.compare-header-actions button', { hasText: 'Details' }).click();
    await page.waitForSelector('.compare-details-drawer');
    await page.waitForTimeout(300);
    const detailTabs = (await page.locator('.compare-details-tab').allInnerTexts()).map(norm);
    assert(detailTabs.join('|') === 'Why|Fairness & mechanisms|Lineup & coverage|Next upgrades|Build details', `Details drawer tabs: ${detailTabs.join(' | ')}`);
    const drawerText = norm(await page.locator('.compare-details-drawer').innerText());
    assert(/Overall verdict/i.test(drawerText) && /leads in \d+ of/i.test(drawerText), `Why tab shows overall verdict: ${drawerText.slice(0, 220)}`);
    await page.locator('.compare-details-tab', { hasText: 'Lineup & coverage' }).click();
    await page.waitForTimeout(250);
    const diffToggle = page.locator('.compare-details-drawer .compare-toggle');
    await diffToggle.click();
    await page.waitForTimeout(200);
    assert((await diffToggle.getAttribute('aria-pressed')) === 'true', 'Differences only toggle works in Lineup & coverage');
    assert((await page.locator('.compare-party-table').count()) === 1 && (await page.locator('.compare-team-table').count()) === 1, 'Lineup & coverage renders party + team tables');
    await page.locator('.compare-details-tab', { hasText: 'Build details' }).click();
    await page.waitForTimeout(250);
    assert((await page.locator('.compare-details-build-btn').count()) === 3 && (await page.locator('.compare-build-drawer-head').count()) === 1, 'Build details tab lists build switch + selected build header');
    await page.keyboard.press('Escape');
    await page.waitForSelector('.compare-details-drawer', { state: 'detached' });

    // Share modal + export menu.
    await page.locator('.compare-header-actions button[aria-label="Share comparison"]').click();
    await page.waitForSelector('.compare-share-modal');
    await page.waitForTimeout(250);
    const shareText = norm(await page.locator('.compare-share-modal').innerText());
    assert(/Omitted . local-only saved build/i.test(shareText) && /Include saved builds as share codes/.test(shareText), `share modal omits local saved builds by default: ${shareText.slice(0, 220)}`);
    let shareUrl = await page.locator('.compare-share-url').inputValue();
    assert(!/[?&]sc=/.test(shareUrl) && !/[?&]b=mine:/.test(shareUrl) && /[?&]s=/.test(shareUrl) && /[?&]set=/.test(shareUrl), `share link omits mine keys, includes s= + set=: ${shareUrl.slice(0, 160)}`);
    await page.locator('input[aria-label="Include saved builds as share codes"]').check();
    await page.waitForTimeout(300);
    shareUrl = await page.locator('.compare-share-url').inputValue();
    assert(/[?&]sc=/.test(shareUrl) && /b=mine:embed_0/.test(shareUrl), `including saved builds embeds sc= + b=mine:embed_0: ${shareUrl.slice(0, 160)}`);
    await page.keyboard.press('Escape');
    await page.waitForSelector('.compare-share-modal', { state: 'detached' });
    await page.locator('.compare-export-menu > button').click();
    await page.waitForSelector('#compare-export-menu');
    const exportItems = (await page.locator('#compare-export-menu .compare-export-item').allInnerTexts()).map(norm);
    assert(exportItems.join('|') === 'Copy Markdown|Export CSV', `Export menu offers Copy Markdown/Export CSV: ${exportItems.join(' | ')}`);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(150);

    // Replay from contender opens modal.
    await page.locator('.compare-contender-card .compare-replay-btn').first().click();
    await page.waitForSelector('.replay-modal .replay-panel', { timeout: 20000 });
    await page.waitForTimeout(250);
    assert(Number(await page.locator('.replay-modal .replay-panel').getAttribute('data-beats')) > 0, 'Compare contender Replay opens ReplayModal');
    await page.keyboard.press('Escape');
    await page.waitForSelector('.replay-modal', { state: 'detached' });
    await assertNoStaleCopy(page, 'Compare');
    await assertFontFloor(page, 'Compare');
    await shot(page, '14-compare-arena', true);
    ok('Compare v4: 3 contender cards + Replay, scenario tabs, verdict banner, arena columns/bars/Raw/vs start, All metrics table, Details drawer 5 tabs + differences-only + build details, Share omit/embed sc=/s=/set=, Export menu, on-demand ReplayModal');
    await context.close();

    // Zero/missing states.
    {
      const { context: ectx, page: ep } = await newPage({ width: 1440, height: 1000 });
      await gotoRoute(ep, '/compare');
      await ep.waitForSelector('.compare-page');
      await ep.waitForSelector('.compare-empty', { timeout: 15000 });
      await ep.waitForTimeout(500);
      assert(/Nothing to compare yet/.test(norm(await ep.locator('.compare-empty').innerText())), 'global Compare zero state shows Nothing to compare yet');
      await ep.locator('.compare-empty-actions button', { hasText: 'Create build' }).waitFor();
      await gotoRoute(ep, '/build/build_missing/numbers');
      await ep.waitForSelector('.empty-state');
      assert(norm(await ep.locator('.empty-state').innerText()).includes('Build not found'), 'missing build Numbers shows Build not found');
      await gotoRoute(ep, '/build/build_missing/replay');
      await ep.waitForSelector('.empty-state');
      assert(norm(await ep.locator('.empty-state').innerText()).includes('Build not found'), 'missing build Replay shows Build not found');
      await gotoRoute(ep, '/build/build_missing/playbook');
      await ep.waitForSelector('.playbook-page.pb-missing');
      assert(/Build not found/i.test(norm(await ep.locator('.playbook-page').innerText())), 'missing build Playbook shows Build not found');
      await ectx.close();
    }
  }

  // ---------------------------------------------------------------- Settings v4 full-page hub, sections, storage table, backup, deep links
  if (want('settings')) {
    const seedStorage = {
      [SIM_OPTIONS_KEY]: { ...DEFAULT_SIM_OPTIONS, horizon: 6, gearMode: 'max' },
      [RECEIPTS_KEY]: [
        { id: 'sub_settings_receipt1', title: 'Settings Receipt', createdAt: '2026-12-10T10:00:00.000Z', buildId: MAIN_BUILD.id },
      ],
      'siralim-atlas.submit-draft.v1': { title: 'Single draft' },
      'siralim-atlas.submit-drafts.v2': { [MAIN_BUILD.id]: { title: 'Per-build draft' } },
      'siralim-atlas.iru.votes.v1:4101': { savedAt: 1, data: {} },
      'siralim-atlas.iru.pending.v1': { savedAt: 1, data: { pending: [] } },
      [LAST_EXPORT_KEY]: '2026-12-22T09:30:00.000Z',
    };
    const { context, page } = await newPage(
      { width: 1440, height: 1000 },
      { seedBuilds: [MAIN_BUILD, ALPHA_BUILD, BETA_BUILD], seedStorage, permissions: ['clipboard-read', 'clipboard-write'], apiMock: { enabled: false } },
    );
    await gotoRoute(page, '/settings');
    await page.waitForSelector('.settings-page');
    await page.waitForTimeout(450);
    // Default landing storage, normalized URL, rail groups.
    assert(/\/settings\?section=storage$/.test(page.url()), `Settings canonicalizes to ?section=storage default: ${page.url()}`);
    const railLabels = (await page.locator('.settings-rail-btn').allInnerTexts()).map(norm);
    assert(railLabels.join('|') === 'Sim & replay|Optimize|Playbook|Advisor|Compare|Storage & backup|Shortcuts|About & updates', `Settings rail lists 8 sections: ${railLabels.join(' | ')}`);
    const groupLabels = (await page.locator('.settings-rail-label').allInnerTexts()).map((t) => norm(t).toLowerCase());
    assert(groupLabels.join('|') === 'play|data|app', `Settings rail groups Play/Data/App: ${groupLabels.join(' | ')}`);
    assert((await page.locator('.settings-rail-btn.is-active').innerText()).trim() === 'Storage & backup', 'Storage & backup active by default');

    // Storage & backup: summary, table rows, backup export, invalid import, preview cancel, clear groups.
    const storageSec = page.locator('#settings-sec-storage');
    const summaryText = norm(await storageSec.locator('.settings-storage-summary').innerText());
    assert(/Saved builds 3/i.test(summaryText) && /Total size/i.test(summaryText) && /Last export/i.test(summaryText), `Storage summary shows 3 builds/size/last export: ${summaryText}`);
    const tableRows = await storageSec.locator('.settings-data-table tbody tr[data-storage-group]').evaluateAll((els) => els.map((el) => ({ id: el.getAttribute('data-storage-group'), text: (el.textContent || '').replace(/\s+/g, ' ').trim() })));
    const rowIds = tableRows.map((r) => r.id);
    assert(rowIds.join(',') === 'builds,sim,optimizer,playbook,advisor,compare,codex,picker,submissions,other,apiCache,session,sprites,appShell', `Storage table 14 groups: ${rowIds.join(', ')}`);
    const rowOf = (id) => tableRows.find((r) => r.id === id)?.text || '';
    assert(/3 entries/.test(rowOf('submissions')) && /2 entries/.test(rowOf('apiCache')), `submissions row counts drafts+receipts (3) and API cache row counts 2: submissions="${rowOf('submissions')}" apiCache="${rowOf('apiCache')}"`);
    const [backupDownload] = await Promise.all([
      page.waitForEvent('download', { timeout: 10000 }),
      storageSec.locator('button', { hasText: 'Export backup' }).click(),
    ]);
    assert(/^siralim-atlas-backup-\d{4}-\d{2}-\d{2}\.json$/.test(backupDownload.suggestedFilename()), `backup filename: ${backupDownload.suggestedFilename()}`);
    const backupPath = await backupDownload.path();
    const backupJson = JSON.parse(fs.readFileSync(backupPath, 'utf8'));
    assert(backupJson.format === 'siralim-atlas-backup' && backupJson.version === 1 && backupJson.appVersion === '4.0.0', `backup format/version/appVersion 4.0.0: ${JSON.stringify({ format: backupJson.format, version: backupJson.version, appVersion: backupJson.appVersion })}`);
    assert(Array.isArray(backupJson.builds) && backupJson.builds.length === 3, 'backup includes all 3 saved builds');
    assert(backupJson.prefs && typeof backupJson.prefs === 'object' && 'siralim-atlas.submit-drafts.v2' in backupJson.prefs && !('siralim-atlas.iru.pending.v1' in backupJson.prefs), 'backup includes submission drafts and excludes API cache');
    await page.waitForSelector('#settings-sec-storage .settings-status');
    assert(/Backup exported: 3 builds/.test(norm(await storageSec.locator('.settings-status').first().innerText())), 'backup export status confirms 3 builds');
    const fileInput = storageSec.locator('input[type="file"]');
    await fileInput.setInputFiles({ name: 'bad-backup.json', mimeType: 'application/json', buffer: Buffer.from('{oops') });
    await storageSec.locator('.settings-error').waitFor();
    assert(/not valid JSON/i.test(norm(await storageSec.locator('.settings-error').innerText())), 'invalid backup file shows inline error');
    await fileInput.setInputFiles({
      name: 'one-build-backup.json', mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify({ ...backupJson, builds: [ALPHA_BUILD], prefs: {} })),
    });
    await page.waitForSelector('.settings-preview');
    const previewText = norm(await page.locator('.settings-preview').innerText());
    assert(/one-build-backup\.json/.test(previewText) && /1 build/.test(previewText) && /Importing replaces all local builds and preferences/.test(previewText), `import preview copy: ${previewText.slice(0, 220)}`);
    await page.locator('.settings-preview button', { hasText: 'Cancel' }).click();
    await page.waitForSelector('.settings-preview', { state: 'detached' });
    assert((await readStorageJson(page, STORE_KEY))?.length === 3, 'canceling import keeps builds');
    // Clear submissions group (drafts + receipts) and API cache.
    const clearGroup = async (groupId, confirmLabel = 'Clear') => {
      const row = storageSec.locator(`tr[data-storage-group="${groupId}"]`);
      await row.locator('button', { hasText: 'Clear' }).click();
      await page.waitForSelector('.settings-confirm-row');
      await page.locator('.settings-confirm-row button', { hasText: new RegExp(`^${confirmLabel}$`) }).click();
      await page.waitForTimeout(300);
    };
    await clearGroup('submissions');
    assert((await readStorageJson(page, RECEIPTS_KEY)) == null && (await readStorageJson(page, 'siralim-atlas.submit-draft.v1')) == null && (await readStorageJson(page, 'siralim-atlas.submit-drafts.v2')) == null, 'clearing submissions row removes drafts + receipts keys');
    await clearGroup('apiCache');
    assert((await readStorageJson(page, 'siralim-atlas.iru.votes.v1:4101')) == null && (await readStorageJson(page, 'siralim-atlas.iru.pending.v1')) == null, 'clearing API cache row removes iru cache keys');
    assert((await readStorageJson(page, STORE_KEY))?.length === 3, 'clearing groups leaves saved builds intact');
    const danger = storageSec.locator('.settings-danger-zone');
    await danger.locator('summary').click();
    await danger.locator('button', { hasText: /Delete everything/ }).click();
    await page.waitForSelector('.modal-card');
    const deleteModalText = norm(await page.locator('.modal-card').innerText());
    assert(/Delete everything\?/.test(norm(await page.locator('.modal-card .modal-title').innerText())) && /cannot be undone/.test(deleteModalText) && /API cache/.test(deleteModalText), 'Delete everything modal explains destructive scope');
    await page.locator('.modal-card button', { hasText: 'Cancel' }).click();
    await page.waitForSelector('.modal-card', { state: 'detached' });
    await shot(page, '18-settings-storage', true);

    // Deep link ?section=playbook and compact default.
    await gotoRoute(page, '/settings?section=playbook');
    await page.waitForSelector('.settings-page');
    await page.waitForTimeout(400);
    assert((await page.locator('.settings-rail-btn.is-active').innerText()).trim() === 'Playbook', '?section=playbook deep link opens Playbook');
    const pbSec = page.locator('#settings-sec-playbook');
    assert((await pbSec.locator('[aria-label="Playbook default preset"] button[aria-pressed="true"]').innerText()).trim() === 'Compact', 'Playbook default preset starts Compact');
    assert((await pbSec.locator('select[aria-label="Playbook default page size"]').inputValue()) === 'a4' && (await pbSec.locator('select[aria-label="Playbook default margins"]').inputValue()) === 'standard', 'Playbook defaults start A4/standard');
    await pbSec.locator('[aria-label="Playbook default preset"] button', { hasText: 'Full' }).click();
    await page.waitForTimeout(250);
    const pbStored = await readStorageJson(page, PLAYBOOK_CONFIG_GLOBAL_KEY);
    assert(pbStored && pbStored.preset === 'full', 'Playbook default preset persists to global config');
    await pbSec.locator('[aria-label="Playbook default preset"] button', { hasText: 'Compact' }).click();
    await page.waitForTimeout(200);

    // Deep link ?section=sim and defaults.
    await gotoRoute(page, '/settings?section=sim');
    await page.waitForSelector('.settings-page');
    await page.waitForTimeout(350);
    assert((await page.locator('.settings-rail-btn.is-active').innerText()).trim() === 'Sim & replay', '?section=sim deep link opens Sim & replay');
    const simSec = page.locator('#settings-sec-sim');
    assert((await simSec.locator('input[aria-label="Turns / horizon"]').inputValue()) === '6' && (await simSec.locator('select[aria-label="Gear assumed"]').inputValue()) === 'max', 'Sim defaults show seeded 6 turns / Max gear');
    assert((await simSec.locator('[aria-label="Replay speed default"] button[aria-pressed="true"]').innerText()).includes('1'), 'replay speed default starts 1x');
    await simSec.locator('input[aria-label="Turns / horizon"]').fill('7');
    await simSec.locator('input[aria-label="Turns / horizon"]').press('Tab');
    await simSec.locator('select[aria-label="Gear assumed"]').selectOption('benchmark');
    await simSec.locator('[aria-label="Replay speed default"] button').filter({ hasText: /^2/ }).first().click();
    await page.waitForTimeout(250);
    const simStored = await readStorageJson(page, SIM_OPTIONS_KEY);
    assert(simStored && simStored.horizon === 7 && simStored.gearMode === 'benchmark', `Sim defaults persist to ${SIM_OPTIONS_KEY}: ${JSON.stringify({ h: simStored?.horizon, g: simStored?.gearMode })}`);
    assert((await page.evaluate(() => localStorage.getItem('siralim-atlas.replay.speed.v1'))) === '2', 'replay speed default persists as 2');

    // Optimize defaults + named preset.
    await gotoRoute(page, '/settings?section=optimize');
    await page.waitForSelector('#settings-sec-optimize');
    const optSec = page.locator('#settings-sec-optimize');
    assert((await optSec.locator('select[aria-label="Optimizer goal preset"]').inputValue()) === 'balanced' && (await optSec.locator('select[aria-label="Optimizer gear policy"]').inputValue()) === 'free', 'Optimizer defaults start Balanced/free');
    await optSec.locator('select[aria-label="Optimizer goal preset"]').selectOption('safe');
    await optSec.locator('select[aria-label="Optimizer gear policy"]').selectOption('upgrade');
    await optSec.locator('select[aria-label="Optimizer fusion policy"]').selectOption('require-all');
    await optSec.locator('select[aria-label="Optimizer stage caps preset"]').selectOption('mid');
    await optSec.locator('input[aria-label="Optimizer preset name"]').fill('Smoke Global Preset');
    await optSec.locator('button', { hasText: 'Save global as preset' }).click();
    await page.waitForSelector('.settings-preset-row');
    await optSec.locator('.settings-preset-row button', { hasText: /^Load$/ }).click();
    await page.waitForTimeout(200);
    await optSec.locator('button[aria-label="Delete optimizer preset Smoke Global Preset"]').click();
    await optSec.locator('.settings-confirm-inline button', { hasText: /^Delete$/ }).click();
    await page.waitForTimeout(250);
    assert((await optSec.locator('.settings-preset-row').count()) === 0, 'named optimizer preset save/load/delete works');
    const optStored = await readStorageJson(page, OPTIMIZE_CONFIG_GLOBAL_KEY);
    assert(optStored && optStored.gearPolicy === 'upgrade' && optStored.fusionPolicy === 'require-all' && optStored.stageId === 'mid' && optStored.sim?.horizon === 7, 'Optimizer global config persists + snapshots current Sim defaults');

    // Compare defaults + capture session, Advisor defaults.
    await gotoRoute(page, '/settings?section=compare');
    await page.waitForSelector('#settings-sec-compare');
    const cmpSec = page.locator('#settings-sec-compare');
    await cmpSec.locator('select[aria-label="Compare base settings mode"]').selectOption('custom');
    await page.waitForTimeout(300);
    assert((await cmpSec.locator('input[aria-label="Turns / horizon"]').inputValue()) === '7', 'Custom Compare base copies Sim defaults');
    await cmpSec.locator('button', { hasText: 'Save current session as default' }).click();
    await page.waitForTimeout(250);
    assert((await readStorageJson(page, COMPARE_DEFAULTS_KEY))?.baseMode === 'custom' && (await readStorageJson(page, COMPARE_DEFAULTS_KEY))?.baseSettings?.horizon === 7, 'Compare custom base default saved');
    await gotoRoute(page, '/settings?section=advisor');
    await page.waitForSelector('#settings-sec-advisor');
    const advSec = page.locator('#settings-sec-advisor');
    await advSec.locator('select[aria-label="Advisor default scope"]').selectOption('team');
    await advSec.locator('label.settings-check', { hasText: 'Modeled & rules only' }).locator('input').check();
    await page.waitForTimeout(200);
    const advStored = await readStorageJson(page, ADVISOR_PREFS_KEY);
    assert(advStored && advStored.scope === 'team' && advStored.modeledOnly === true, 'Advisor defaults persist');

    // Shortcuts + About & updates.
    await gotoRoute(page, '/settings?section=shortcuts');
    await page.waitForSelector('#settings-sec-shortcuts');
    const shortcutGroups = await page.locator('.settings-shortcut-group').evaluateAll((els) => els.map((el) => ({ id: el.getAttribute('data-shortcut-group'), rows: el.querySelectorAll('tbody tr').length })));
    assert(shortcutGroups.map((g) => g.id).join(',') === 'global,builder,codex,replay' && shortcutGroups.every((g) => g.rows >= 4), `shortcut groups: ${JSON.stringify(shortcutGroups)}`);
    await gotoRoute(page, '/settings?section=about');
    await page.waitForSelector('#settings-sec-about');
    const factsText = norm(await page.locator('#settings-sec-about .settings-facts').innerText());
    assert(/Version 4\.0\.0/i.test(factsText) && /Data snapshot/i.test(factsText) && /Ruleset/i.test(factsText) && /Siralim Ultimate 2\.0/i.test(factsText), `About facts show v4.0.0/snapshot/ruleset: ${factsText}`);
    await page.locator('#settings-sec-about button', { hasText: /Check for updates/i }).click();
    await page.waitForSelector('#settings-sec-about .settings-action-note', { timeout: 8000 });
    assert(/Offline cache|Up to date|Update found|not available|Could not check/i.test(norm(await page.locator('#settings-sec-about .settings-action-note').innerText())), 'update check reports status');
    const aboutText = norm(await page.locator('#settings-sec-about').innerText());
    assert(/Releases/.test(aboutText) && /Documentation/.test(aboutText) && /GitHub/.test(aboutText) && /Tutorial/.test(aboutText), 'About links list Releases/Documentation/GitHub/Tutorial');

    // Settings search jumps to section.
    await page.locator('#settings-search-input').fill('playbook');
    await page.waitForTimeout(350);
    assert(/sections? .* fields? matching/.test(norm(await page.locator('.settings-results-head').innerText())), `Settings search reports counts: ${norm(await page.locator('.settings-results-head').innerText())}`);
    await page.locator('.settings-result-section', { hasText: 'Playbook' }).click();
    await page.waitForTimeout(300);
    assert(/\/settings\?section=playbook$/.test(page.url()) && (await page.locator('.settings-rail-btn.is-active').innerText()).trim() === 'Playbook', 'Settings search jumps to Playbook section');

    // Reset settings confirm restores defaults while keeping builds.
    await gotoRoute(page, '/settings?section=sim');
    await page.waitForSelector('#settings-sec-sim');
    await page.locator('#settings-sec-sim button', { hasText: 'Restore defaults' }).click();
    await page.locator('#settings-sec-sim .settings-confirm-inline button', { hasText: 'Restore' }).click();
    await page.waitForTimeout(300);
    assert((await page.locator('#settings-sec-sim input[aria-label="Turns / horizon"]').inputValue()) === '5' && (await page.evaluate(() => localStorage.getItem('siralim-atlas.replay.speed.v1'))) === null, 'Sim Restore defaults resets to 5 turns + clears replay speed');
    assert((await readStorageJson(page, STORE_KEY))?.length === 3, 'Restore defaults keeps saved builds');
    await assertNoStaleCopy(page, 'Settings');
    await assertFontFloor(page, 'Settings');
    ok('Settings v4 full-page hub: rail Play/Data/App (8 sections), canonical ?section= URLs, Storage & backup 14-row table incl submissions 3 (drafts+receipts) + API cache cleanup, backup export v4.0.0 includes drafts excludes API cache, invalid/preview cancel, Delete everything modal, Playbook Compact default + deep link, Sim 6->7/Max->Benchmark + replay speed + deep link, Optimizer presets/config, Compare/Advisor defaults, Shortcuts 4 groups, About v4.0.0/update check/links, Settings search jump, Restore defaults keeps builds');
    await context.close();
  }

  // ---------------------------------------------------------------- Shell: palette tabs/counts/settings jumps, redirects, workspace bar, footer pinned
  if (want('shell')) {
    const { context, page } = await newPage({ width: 1440, height: 1000 }, { seedBuilds: [MAIN_BUILD, ALPHA_BUILD] });
    await gotoHome(page);
    await page.waitForSelector('.build-card');
    const initialResources = await page.evaluate(() => performance.getEntriesByType('resource').map((r) => r.name));
    assert(!initialResources.some((u) => /\/assets\/(CodexPage|TutorialPage|PlaybookPage|OptimizePage|ComparePage|UpgradePage|NumbersPage|WorkbenchPage|SubmitPage|ReplayPage)-/.test(u)), 'Home does not eagerly load lazy route chunks');
    const topnav = (await page.locator('.topnav-link').allInnerTexts()).map((t) => norm(t).toUpperCase());
    assert(topnav.join('|') === 'BUILDS|COMPARE|CODEX', `desktop top nav has 3 links: ${topnav.join(' | ')}`);
    const topbarH = Math.round((await page.locator('.topbar').boundingBox()).height);
    assert(topbarH === 36 && await page.locator('.topbar').evaluate((el) => getComputedStyle(el).position) === 'sticky', `topbar is 36px sticky (${topbarH}px)`);
    const footerLinks = (await page.locator('.footer-link').allInnerTexts()).map(norm);
    assert(footerLinks.join('|') === 'GitHub|Releases|Siralim Wiki|Tutorial|Data|Settings', `footer has 6 links incl Tutorial/Data/Settings: ${footerLinks.join(' | ')}`);
    const paletteTool = page.locator('.topbar-tool.cmdk-trigger');
    assert((await paletteTool.getAttribute('aria-label')) === 'Search and jump (Ctrl+K)' && norm(await paletteTool.innerText()).includes('Search'), 'palette tool exposes Search label');

    // Command palette: 4 scopes, group counts, settings/data tools, empty query inventory.
    await page.keyboard.press('Control+k');
    await page.waitForSelector('.cmdk-panel[role="dialog"]');
    await page.waitForTimeout(250);
    assert((await page.locator('.cmdk-panel').getAttribute('aria-label')) === 'Command palette', 'Ctrl+K opens Command palette dialog');
    assert(await page.locator('.cmdk-input').evaluate((el) => document.activeElement === el), 'command palette focuses input');
    assert((await page.locator('.cmdk-input').getAttribute('aria-label')) === 'Search pages, builds, settings, and Codex', `palette input aria-label: ${await page.locator('.cmdk-input').getAttribute('aria-label')}`);
    const scopeTabs = (await page.locator('.cmdk-tabs .cmdk-tab').allInnerTexts()).map((t) => norm(t).toUpperCase());
    assert(scopeTabs.join('|') === 'GO|BUILDS|CODEX|ACTIONS', `palette has 4 scopes Go/Builds/Codex/Actions: ${scopeTabs.join(' | ')}`);
    const typeTabs = (await page.locator('.cmdk-types .cmdk-type').allInnerTexts()).map(norm);
    assert(typeTabs.length >= 4 && typeTabs[0].startsWith('All') && typeTabs.some((t) => /^Places/.test(t)) && typeTabs.some((t) => /^Tools/.test(t)) && typeTabs.some((t) => /^Actions/.test(t)) && typeTabs.some((t) => /^Settings/.test(t)) && typeTabs.some((t) => /^Data tools/.test(t)), `palette type tabs/counts: ${typeTabs.join(' | ')}`);
    const groupLabels = (await page.locator('.cmdk-group-label').allInnerTexts()).map((t) => norm(t));
    assert(groupLabels.join('|') === 'PLACES|BUILD TOOLS|ACTIONS|SETTINGS|DATA TOOLS', `palette groups Places/Build tools/Actions/Settings/Data tools: ${groupLabels.join(' | ')}`);
    const rows = (await page.locator('.cmdk-row').allInnerTexts()).map(norm);
    assert(rows.some((t) => /^Builds /.test(t)) && rows.some((t) => /^Compare /.test(t)) && rows.some((t) => /^Codex /.test(t)) && rows.some((t) => /^Data /.test(t)) && rows.some((t) => /^Tutorial /.test(t)) && rows.some((t) => /^Settings /.test(t)), 'palette places include Builds/Compare/Codex/Data/Tutorial/Settings');
    assert(rows.some((t) => /^New build /.test(t)) && rows.some((t) => /^Import build /.test(t)) && rows.some((t) => /^Submit build /.test(t)), 'palette actions include New/Import/Submit build');
    await shot(page, '18h-command-palette', false);

    // Settings section & data-tool jump entry.
    await page.locator('.cmdk-input').fill('playbook');
    await page.waitForFunction(() => [...document.querySelectorAll('.cmdk-row')].some((row) => row.textContent?.includes('Sheet defaults for builds without an override')), null, { timeout: 5000 });
    await page.waitForTimeout(200);
    const pbRows = (await page.locator('.cmdk-row').allInnerTexts()).map(norm);
    assert(pbRows.some((t) => /Playbook/.test(t)), 'palette search finds Playbook settings section');
    await page.locator('.cmdk-row', { hasText: 'Sheet defaults for builds without an override' }).first().click();
    await page.waitForSelector('.settings-page');
    await page.waitForTimeout(250);
    assert(/\/settings\?section=playbook$/.test(page.url()), `palette Playbook settings result jumps to /settings?section=playbook: ${page.url()}`);
    await page.waitForSelector('.cmdk-layer', { state: 'detached' });

    // Codex search with sprites/icons; Hell Knight perk deep link.
    await gotoHome(page);
    await page.locator('.topbar-tool.cmdk-trigger').click();
    await page.waitForSelector('.cmdk-panel');
    await page.locator('.cmdk-input').fill('burning');
    await page.waitForFunction(() => document.querySelectorAll('.cmdk-row').length >= 5, null, { timeout: 5000 });
    await page.waitForTimeout(250);
    const burningGroups = (await page.locator('.cmdk-group-label').allInnerTexts()).map((t) => norm(t).toLowerCase());
    for (const expected of ['creatures', 'traits', 'spells', 'relics', 'perks', 'statuses']) assert(burningGroups.includes(expected), `burning results include ${expected}: ${burningGroups.join(' | ')}`);
    assert((await page.locator('.cmdk-row .obs-hl').count()) >= 3, 'burning results highlight matches');
    assert((await page.locator('.cmdk-row .sprite').count()) >= 1 && (await page.locator('.cmdk-row .gi-img').count()) >= 1, 'burning results use sprites + game icons');
    await page.keyboard.press('Escape');
    await page.waitForSelector('.cmdk-layer', { state: 'detached' });
    await page.locator('.topbar-tool.cmdk-trigger').click();
    await page.waitForSelector('.cmdk-panel');
    await page.locator('.cmdk-input').fill('hell knight');
    await page.waitForFunction(() => (document.querySelectorAll('.cmdk-group-label').length >= 1 && document.querySelector('.cmdk-row.is-active')?.textContent?.includes('Hell Knight')), null, { timeout: 5000 });
    await page.waitForTimeout(200);
    const hellGroups = (await page.locator('.cmdk-group-label').allInnerTexts()).map((t) => norm(t).toLowerCase());
    assert(hellGroups.includes('perks') && !hellGroups.some((t) => /guide/i.test(t)), `hell knight results are Perks (no guides): ${hellGroups.join(' | ')}`);
    await page.keyboard.press('Enter');
    await page.waitForSelector('.codex-page', { timeout: 10000 });
    await page.waitForSelector('.codex-drawer.codex-modal', { timeout: 10000 });
    await page.waitForTimeout(300);
    assert(/#\/codex\?.*tab=perks/.test(page.url()) && /entry=perk/.test(page.url()) && /Hell Knight/i.test(norm(await page.locator('.codex-drawer').innerText())), 'Enter opens Hell Knight perk detail deep link');
    await page.waitForSelector('.cmdk-layer', { state: 'detached' });
    await page.keyboard.press('Escape');
    await page.waitForSelector('.codex-drawer', { state: 'detached' });

    // Redirects and legacy routes.
    for (const route of ['/guides', '/guides/hell-knight-infernal-vanguard/endgame', '/submit']) {
      await gotoRoute(page, route);
      await page.waitForSelector('.home', { timeout: 10000 });
      assert(new URL(page.url()).hash === '#/' || new URL(page.url()).hash === '', `${route} redirects to Home: ${page.url()}`);
    }
    await gotoRoute(page, '/data');
    await page.waitForSelector('.codex-data', { timeout: 10000 });
    assert(/#\/codex\?tab=data/.test(page.url()), `/data redirects to Codex Data tab: ${page.url()}`);
    assert((await page.locator('.codex-tabs .codex-tab').count()) === 6 && (await page.locator('#codex-tab-data').count()) === 1, 'Codex keeps category sub-tabs + pinned Data after legacy /data redirect');
    await gotoRoute(page, '/no-such-legacy-route');
    await page.waitForSelector('.home', { timeout: 10000 });
    assert(new URL(page.url()).hash === '#/' || new URL(page.url()).hash === '', 'unknown route redirects Home');
    await gotoRoute(page, `/build/${MAIN_BUILD.id}/plan`);
    await page.waitForSelector('.playbook-page');
    assert(page.url().includes(`/build/${MAIN_BUILD.id}/playbook`), 'legacy /plan redirects to Playbook');
    await gotoRoute(page, `/build/${MAIN_BUILD.id}/guide`);
    await page.waitForSelector('.playbook-page');
    assert(page.url().includes(`/build/${MAIN_BUILD.id}/playbook`), 'legacy /guide redirects to Playbook');
    await gotoRoute(page, `/build/${MAIN_BUILD.id}/fusion?slot=2`);
    await page.waitForSelector('.wb-head');
    await page.waitForTimeout(350);
    assert(page.url().includes(`/build/${MAIN_BUILD.id}`) && (await page.locator('.wb-row.is-selected').getAttribute('data-slot-index')) === '1', `legacy /fusion redirects to unified sheet slot 2: ${page.url()}`);

    // Build workspace shell: static topbar, 34px sticky 7-tab bar, no footer/mobile nav.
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
    assert(buildShell.topbarBuild && buildShell.topbarPos === 'static' && buildShell.navPos === 'sticky' && buildShell.navH === 34, `build route scrolls topbar away + pins 34px workspace bar: ${JSON.stringify(buildShell)}`);
    assert(buildShell.footerCount === 0 && buildShell.mobileNavCount === 0 && buildShell.mainBuildClass, 'build workspace omits footer + mobile nav');
    const shellBuildTabs = (await page.locator('.build-nav-tab').allInnerTexts()).map(norm);
    assert(shellBuildTabs.join('|') === 'Edit|Numbers|Optimize|Upgrade|Playbook|Compare|Submit', `workspace bar tabs: ${shellBuildTabs.join(' | ')}`);
    await assertNoStaleCopy(page, 'Shell');
    ok('Shell: 36px sticky topbar/3 links/hidden footer on build, 6-link footer, palette 4 scopes + type tabs/groups counts + settings jump + burning sprites/icons + Hell Knight perk Enter, legacy redirects /guides /submit /data /plan /guide /fusion, 34px sticky 7-tab workspace bar');
    await context.close();

    // Lazy route fallback while holding Codex chunk.
    {
      const { context: fctx, page: fp } = await newPage({ width: 1440, height: 1000 });
      let releaseCodex;
      const gate = new Promise((resolve) => { releaseCodex = resolve; });
      let intercepted = false;
      await fctx.route(/\/assets\/CodexPage-.*\.js$/, async (route) => { intercepted = true; await gate; await route.continue(); });
      await fp.goto(`${BASE}#/codex?tab=data`, { waitUntil: 'domcontentloaded' });
      await fp.waitForSelector('.route-fallback', { timeout: 8000 });
      assert(intercepted && await fp.locator('.route-fallback').isVisible(), 'RouteFallback visible while Codex chunk loads');
      assert((await fp.locator('.route-fallback').getAttribute('role')) === 'status' && /Loading view/i.test(await fp.locator('.route-fallback').getAttribute('aria-label') || ''), 'RouteFallback exposes role=status + Loading view');
      releaseCodex();
      await fp.waitForSelector('.codex-data', { timeout: 10000 });
      assert((await fp.locator('.route-fallback').count()) === 0, 'RouteFallback clears after chunk resolves');
      await fctx.close();
    }
  }

  // ---------------------------------------------------------------- Tutorial page (single walkthrough/player/chapters/visual guides/quick start)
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
    assert(/#\/tutorial$/.test(page.url()), `Tutorial canonical single-video URL: ${page.url()}`);
    const tutHead = norm(await page.locator('.tut-head').innerText());
    const tutSub = norm(await page.locator('.tut-sub').innerText());
    assert(/Tutorial/i.test(tutHead) && /Feature walkthrough · 1:35/.test(tutSub), `Tutorial heading/subtitle: ${tutSub.slice(0, 180)}`);
    assert((await page.locator('video.tut-video').count()) === 1, 'Tutorial renders exactly one walkthrough video');
    const video = page.locator('video.tut-video');
    const videoFacts = await video.evaluate((v) => ({
      controls: v.hasAttribute('controls'),
      autoplay: v.hasAttribute('autoplay'),
      preload: v.getAttribute('preload'),
      paused: v.paused,
      poster: v.getAttribute('poster') || '',
      sources: Array.from(v.querySelectorAll('source')).map((s) => s.getAttribute('src') || ''),
      trackSrc: v.querySelector('track')?.getAttribute('src') || '',
      trackDefault: v.querySelector('track')?.hasAttribute('default') || false,
      trackLang: v.querySelector('track')?.getAttribute('srclang') || '',
    }));
    assert(videoFacts.controls && !videoFacts.autoplay && videoFacts.preload === 'metadata' && videoFacts.paused, 'Tutorial video has controls, no autoplay, metadata preload, starts paused');
    assert(/poster-walkthrough\.jpg$/.test(videoFacts.poster) && videoFacts.sources.length === 2 && videoFacts.sources[0].includes('tutorial-walkthrough-1080p.mp4') && videoFacts.sources[1].includes('tutorial-walkthrough-720p.mp4'), `walkthrough poster + MP4 sources: ${videoFacts.poster} | ${videoFacts.sources.join(', ')}`);
    assert(videoFacts.trackSrc.includes('tutorial-walkthrough.en.vtt') && videoFacts.trackLang === 'en' && videoFacts.trackDefault, 'English VTT caption track default');
    const walkthroughChapters = await page.locator('.tut-chapters .tut-chapter').evaluateAll((els) => els.map((li) => ({ id: li.getAttribute('data-chapter-id'), title: (li.querySelector('.tut-chapter-title')?.textContent || '').replace(/\s+/g, ' ').trim() })));
    assert(walkthroughChapters.length === 12 && (await page.locator('.tut-rail .tut-rail-seg').count()) === 12, `walkthrough chapter list + rail segments match (${walkthroughChapters.length})`);
    assert((await page.locator('.tut-chapters .tut-chapter.is-active').count()) === 1 && norm(await page.locator('.tut-now-title').innerText()) === walkthroughChapters[0].title, 'active chapter starts on first chapter');
    assert((await page.locator('.tut-quick .tut-step').count()) === 8 && (await page.locator('.tut-quick .tut-step-card img').count()) === 8, 'Quick start lists 8 visual steps');
    assert((await page.locator('.tut-guides .tut-guide').count()) === 9 && (await page.locator('.tut-guides .tut-guide img').count()) === 9, 'Step-by-step tutorials render 9 visual guides');
    const dlChips = page.locator('.tut-dls .tut-dl');
    const dlHrefs = await dlChips.evaluateAll((els) => els.map((el) => el.getAttribute('href') || ''));
    assert((await dlChips.count()) === 5 && (await dlChips.allInnerTexts()).map(norm).join('|') === '1080p MP4|720p MP4|VTT|SRT|Captions' && dlHrefs[0].endsWith('tutorial-walkthrough-1080p.mp4') && dlHrefs[1].endsWith('tutorial-walkthrough-720p.mp4') && dlHrefs[2].endsWith('tutorial-walkthrough.en.vtt') && dlHrefs[3].endsWith('tutorial-walkthrough.en.srt') && dlHrefs[4].endsWith('tutorial-walkthrough.en.vtt'), `walkthrough download chips: ${dlHrefs.map((h) => h.split('/').pop()).join(', ')}`);
    const tutorialHrefs = await page.locator('.tutorial-page a').evaluateAll((els) => els.map((el) => el.getAttribute('href') || ''));
    assert(!tutorialHrefs.some((h) => /#\/(?:guides|submit|data)(?:[\/?#]|$)/.test(h)), 'tutorial links avoid retired routes');
    await assertNoOverflow(page, 'tutorial desktop');
    const transcript = page.locator('details.tut-transcript');
    assert(!(await transcript.evaluate((el) => el.open)), 'transcript starts collapsed');
    await transcript.locator('summary.tut-tx-summary').click();
    await page.waitForTimeout(280);
    assert(await transcript.evaluate((el) => el.open), 'transcript summary expands details');
    const transcriptSections = await page.locator('.tut-transcript-section').count();
    const transcriptLines = await page.locator('.tut-ts').count();
    assert(transcriptSections === walkthroughChapters.length && transcriptLines > 0, `transcript renders sections per chapter + timestamps (${transcriptSections} sections, ${transcriptLines} lines)`);
    await page.locator('.tut-transcript-section h3 button').nth(Math.min(2, transcriptSections - 1)).click();
    await page.waitForTimeout(250);
    assert(page.url().includes('chapter='), 'transcript timestamp updates chapter URL');
    await transcript.locator('summary.tut-tx-summary').click();
    await page.waitForTimeout(180);
    assert(!(await transcript.evaluate((el) => el.open)), 'transcript collapses again');
    await page.locator('.tut-chapter-btn').nth(2).click();
    await page.waitForTimeout(250);
    assert(page.url().includes(`chapter=${walkthroughChapters[2].id}`) && (await page.locator('.tut-chapter.is-active').getAttribute('data-chapter-id')) === walkthroughChapters[2].id, 'chapter click seeks and updates ?chapter= URL');
    await gotoRoute(page, '/tutorial?chapter=workbench');
    await page.waitForSelector('.tutorial-page');
    await page.waitForTimeout(650);
    assert((await page.locator('.tut-chapter.is-active').getAttribute('data-chapter-id')) === 'workbench', 'deep link ?chapter=workbench selects chapter');
    assert(await page.locator('video.tut-video').evaluate((v) => v.paused), 'deep-linked chapter loads paused');
    await gotoRoute(page, '/tutorial?chapter=does-not-exist');
    await page.waitForSelector('.tutorial-page');
    await page.waitForTimeout(500);
    assert((await page.locator('.tut-chapter.is-active').getAttribute('data-chapter-id')) === walkthroughChapters[0].id && /#\/tutorial$/.test(page.url()), `unknown ?chapter= falls back to first chapter + canonical URL: ${page.url()}`);
    await assertNoStaleCopy(page, 'Tutorial');
    await assertFontFloor(page, 'Tutorial');
    await shot(page, '18-tutorial-desktop', false);
    ok('Tutorial: single walkthrough video (Feature walkthrough 1:35) + poster/MP4/VTT, paused player, 12 chapters/rail, 8 quick-start steps, 9 visual guides, 5 download chips, collapsible transcript with chapter seek, ?chapter= deep links + unknown fallback, 11px floor');
    await context.close();
  }

  // ---------------------------------------------------------------- Upgrade v4 (Paste tab, non-destructive default, diff, apply/undo/save copy)
  if (want('upgrade')) {
    const { context, page } = await newPage({ width: 1440, height: 1000 }, { seedBuilds: [MAIN_BUILD, UPGRADE_TARGET] });
    await gotoRoute(page, `/build/${MAIN_BUILD.id}/upgrade`);
    await page.waitForSelector('.upgrade-page');
    await page.waitForTimeout(500);
    assert(/Choose a target/.test(norm(await page.locator('.upgrade-page').innerText())), 'Upgrade starts with Choose a target empty state');
    const targetTrigger = page.locator('[data-testid="upgrade-target-combobox"]');
    assert((await targetTrigger.getAttribute('aria-expanded')) === 'false', 'Target combobox closed initially');
    await targetTrigger.click();
    await page.waitForSelector('[data-testid="upgrade-target-panel"]');
    await page.waitForTimeout(200);
    const tabs = (await page.locator('.up-target-tab').allInnerTexts()).map(norm);
    assert(tabs.length === 3 && /^Saved \(/.test(tabs[0]) && /^Shared \(/.test(tabs[1]) && tabs[2] === 'Paste', `Upgrade target tabs Saved/Shared/Paste: ${tabs.join(' | ')}`);
    await page.locator('[data-testid="upgrade-paste-toggle"]').click();
    await page.waitForSelector('[data-testid="upgrade-paste-pane"]');
    const pasteText = norm(await page.locator('[data-testid="upgrade-paste-pane"]').innerText());
    assert(/Load target/.test(pasteText) && /choose a \.atlas\.json/.test(pasteText) && /Accepts share code, share link, \.atlas\.json, or \.playbook\.json/.test(pasteText), `Paste pane copy/input present: ${pasteText}`);
    // Invalid paste shows inline error.
    await page.locator('[data-testid="upgrade-paste-input"]').fill('not a valid code');
    await page.waitForTimeout(200);
    await page.locator('[data-testid="upgrade-paste-load"]').click().catch(() => {});
    await page.waitForTimeout(250);
    if ((await page.locator('[data-testid="upgrade-paste-error"]').count()) === 0) {
      await page.locator('[data-testid="upgrade-paste-input"]').fill('not a valid code');
      await page.locator('[data-testid="upgrade-paste-input"]').press('Enter');
      await page.waitForTimeout(250);
    }
    assert((await page.locator('[data-testid="upgrade-paste-error"]').count()) === 1, 'invalid paste shows inline error');
    // Pick Saved target.
    await page.locator('.up-target-tab', { hasText: /^Saved/ }).click();
    await page.waitForSelector('.up-target-option');
    await page.locator('.up-target-option').nth(1).click();
    await page.waitForTimeout(700);
    const summary = norm(await page.locator('.up-target-summary').innerText());
    assert(/Saved/i.test(summary) && new RegExp(UPGRADE_TARGET.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).test(summary) && /Legal/i.test(summary), `selected target summary shows saved target + legal: ${summary.slice(0, 200)}`);
    const presetLabels = (await page.locator('.up-preset').allInnerTexts()).map(norm);
    assert(presetLabels.join('|') === 'Non-destructive|All|Gear|Creatures+team|None', `Upgrade presets: ${presetLabels.join(' | ')}`);
    assert((await page.locator('.up-preset.is-active').getAttribute('data-preset')) === 'non-destructive', 'Non-destructive preset is default');
    const sticky = page.locator('[data-testid="upgrade-apply-bar"]');
    assert((await sticky.count()) === 1 && /Apply \d+ change/.test(norm(await page.locator('[data-testid="upgrade-apply-primary"]').innerText())), 'Apply bar shows selected count + apply button');
    assert((await page.locator('.up-sticky-destructive').count()) === 0, 'default Non-destructive selection includes zero destructive actions');
    const diff = page.locator('[data-testid="upgrade-diff"]');
    assert((await diff.count()) === 1 && /Before/i.test(norm(await diff.locator('.up-section-title').innerText())) && (await page.locator('[data-testid="diff-summary"]').innerText()).length > 0, `Before/After diff renders summary: ${norm(await diff.locator('.up-section-title').innerText())}`);
    assert((await page.locator('.up-changes .upgrade-action').count()) >= 1, 'Changes list shows upgrade actions');
    // Switch presets: None -> apply disabled, Non-destructive restores safe selection.
    await page.locator('.up-preset[data-preset="none"]').click();
    await page.waitForTimeout(200);
    assert((await page.locator('[data-testid="upgrade-apply-primary"]').isDisabled()), 'None preset disables Apply');
    await page.locator('.up-preset[data-preset="non-destructive"]').click();
    await page.waitForTimeout(250);
    assert(!(await page.locator('[data-testid="upgrade-apply-primary"]').isDisabled()), 'Non-destructive preset re-enables Apply');
    // Save as new build shortcut should create a new copy without mutating original (non-destructive default path).
    const beforeBuilds = (await readStorageJson(page, STORE_KEY)).length;
    await page.locator('.upgrade-save-new').click();
    await page.waitForSelector('.wb-head', { timeout: 8000 });
    await page.waitForTimeout(500);
    const afterBuilds = await readStorageJson(page, STORE_KEY);
    assert(afterBuilds.length === beforeBuilds + 1, 'Save as new build adds a copy');
    assert(afterBuilds.find((b) => b.id === MAIN_BUILD.id)?.name === MAIN_BUILD.name, 'original build untouched by Save as new build');
    // Apply safe selection: navigate to a fresh upgrade target then apply + undo.
    await gotoRoute(page, `/build/${MAIN_BUILD.id}/upgrade`);
    await page.waitForSelector('.upgrade-page');
    await page.locator('[data-testid="upgrade-target-combobox"]').click();
    await page.waitForSelector('.up-target-option');
    await page.locator('.up-target-option').nth(1).click();
    await page.waitForTimeout(650);
    const applyBtn = page.locator('[data-testid="upgrade-apply-primary"]');
    const applyLabel = norm(await applyBtn.innerText());
    await applyBtn.click();
    await page.waitForSelector('[data-testid="applied-banner"]', { timeout: 6000 });
    const banner = norm(await page.locator('[data-testid="applied-banner"]').innerText());
    assert(/Applied \d+ action/i.test(banner), `apply shows applied banner: ${banner.slice(0, 180)}`);
    assert((await page.locator('.upgrade-notice-undo').count()) === 1, 'applied banner offers Undo');
    await page.locator('.upgrade-notice-undo').click();
    await page.waitForTimeout(350);
    assert(/Last upgrade undone/.test(norm(await page.locator('[data-testid="applied-banner"]').innerText())), 'Undo restores previous build');
    await assertNoStaleCopy(page, 'Upgrade');
    await assertFontFloor(page, 'Upgrade');
    await shot(page, '16-upgrade-desktop', false);
    ok('Upgrade v4: empty target state, target combobox tabs Saved/Shared/Paste, Paste pane + invalid error, default Non-destructive preset (0 destructive), presets None/Non-destructive, Before/After diff + changes, Save as new build adds copy leaving original untouched, Apply banner + Undo; 11px floor');
    await context.close();
  }

  // ---------------------------------------------------------------- Optimize v4 (config, stage preset, live stage, All jobs modal, cancel)
  if (want('optimize')) {
    const { context, page } = await newPage({ width: 1440, height: 1000 }, { seedBuilds: [MAIN_BUILD, ALPHA_BUILD] });
    await gotoRoute(page, `/build/${MAIN_BUILD.id}/optimize`);
    await page.waitForSelector('.optimize-page');
    await page.waitForTimeout(600);
    const runbar = norm(await page.locator('.opt-runbar').innerText());
    assert(/Optimize/i.test(runbar) && /Balanced/i.test(runbar) && /All creatures/.test(runbar) && /Run optimizer/.test(runbar), `runbar shows goal/pool/Run: ${runbar.slice(0, 180)}`);
    const poolCard = norm(await page.locator('.opt-pool-card').innerText());
    assert(/All creatures/.test(poolCard) && /1,362 eligible/.test(poolCard) && /Gear . Optimize freely/.test(poolCard), `pool card reflects default pool + gear policy: ${poolCard}`);
    const configText = norm(await page.locator('.opt-config').innerText());
    assert(/Goal/i.test(configText) && /Candidate pool/i.test(configText) && /What may change/i.test(configText) && /Scoring/i.test(configText), 'config exposes Goal/Pool/What may change/Scoring sections');
    assert((await page.locator('.opt-moves input:checked').count()) === 9, '9/9 move groups enabled by default');
    assert((await page.locator('.opt-preset-row .chip.is-active').innerText()).trim() === 'Balanced', 'Balanced goal preset active');

    // Advanced setup: Simulation snapshot, Gear policy, Stage preset + caps, Config reset.
    assert(!(await page.locator('details.opt-advanced').evaluate((el) => el.open)), 'Advanced setup starts collapsed');
    await page.locator('details.opt-advanced > summary').click();
    await page.waitForTimeout(250);
    const advText = norm(await page.locator('details.opt-advanced').innerText());
    assert(/Simulation snapshot/i.test(advText) && /Gear replacement policy/i.test(advText) && /Stage preset & gear caps/i.test(advText) && /Config & saved results/i.test(advText), 'Advanced setup exposes snapshot/gear/stage/config sections');
    assert((await page.locator('.opt-advanced input[aria-label="Turns"]').inputValue()) === '5', 'Optimize local snapshot starts at 5 turns');
    const stagePreset = page.locator('select[aria-label="Stage preset"]');
    assert((await stagePreset.count()) === 1 && (await stagePreset.inputValue()) === '', 'Stage preset defaults to None (uncapped)');
    const stageOptions = (await stagePreset.locator('option').allInnerTexts()).map(norm);
    assert(stageOptions.length === 6 && /^None/.test(stageOptions[0]) && stageOptions.some((t) => /^Early/.test(t)) && stageOptions.some((t) => /^Mid/.test(t)) && stageOptions.some((t) => /^Late/.test(t)) && stageOptions.some((t) => /^Gate of the Gods/.test(t)) && stageOptions.some((t) => /^Endgame/.test(t)), `generic stage preset options: ${stageOptions.join(' | ')}`);
    assert((await page.locator('.opt-caps-line').count()) === 0, 'no stage caps active by default');
    const gearPolicy = page.locator('select[aria-label="Gear replacement policy"]');
    const gearLabels = (await gearPolicy.locator('option').allInnerTexts()).map(norm);
    assert(gearLabels.join('|') === 'Optimize freely|Upgrade existing|Keep existing', `gear policy options: ${gearLabels.join(' | ')}`);
    await gearPolicy.selectOption('upgrade');
    await stagePreset.selectOption('early');
    await page.waitForTimeout(300);
    assert(/Active caps:/.test(norm(await page.locator('.opt-caps-line').innerText())), 'selecting stage preset shows caps line');
    const perBuildConfig = await readStorageJson(page, `atlas.optimize.config.build.${MAIN_BUILD.id}.v1`);
    assert(perBuildConfig && perBuildConfig.gearPolicy === 'upgrade' && perBuildConfig.stageId === 'early', 'Optimize saves per-build config override');
    assert((await readStorageJson(page, OPTIMIZE_CONFIG_GLOBAL_KEY)) == null, 'Optimize does not write global defaults');
    await page.locator('details.opt-advanced > summary').click();
    await page.waitForTimeout(150);

    // Run -> live stage, progress bar, All jobs modal, queue another build, cancel queued + active.
    await page.locator('.opt-run-btn').click();
    await page.waitForSelector('.opt-jobstrip .opt-job-item.is-active', { timeout: 8000 });
    await page.waitForSelector('.opt-progress', { timeout: 8000 });
    await page.waitForTimeout(400);
    assert(await page.locator('.opt-progress').isVisible(), 'progress card visible while running');
    assert((await page.locator('.opt-progress [role="progressbar"][aria-label="Optimization progress"]').count()) === 1, 'progressbar labelled');
    assert((await page.locator('.opt-progress .ols[aria-hidden="true"]').count()) === 1, 'OptimizeLiveStage decorative stage rendered aria-hidden');
    assert((await page.locator('.opt-progress .opt-orb-core').count()) === 0, 'legacy animated orb removed');
    const allJobsBtn = page.locator('.opt-jobstrip .opt-jobs-all-btn');
    assert((await allJobsBtn.count()) === 1 && /All jobs \(1\)/.test(norm(await allJobsBtn.innerText())), 'job strip All jobs (1) button present');
    await allJobsBtn.click();
    await page.waitForSelector('.opt-jobs-modal');
    await page.waitForTimeout(250);
    const jobsModalText = norm(await page.locator('.opt-jobs-modal').innerText());
    assert(/Background jobs \(1\)/.test(jobsModalText) && /ACTIVE/.test(jobsModalText) && jobsModalText.includes(MAIN_BUILD.name), `All jobs modal lists active job: ${jobsModalText.slice(0, 220)}`);
    await page.keyboard.press('Escape');
    await page.waitForSelector('.opt-jobs-modal', { state: 'detached' });
    const progressCancel = page.locator('.opt-progress .opt-progress-actions button', { hasText: /Cancel search/i });
    assert((await progressCancel.count()) === 1, 'Cancel search co-located in progress card');
    await progressCancel.click();
    await page.waitForSelector('.opt-progress', { state: 'detached', timeout: 8000 });
    await page.waitForFunction(() => document.querySelectorAll('.opt-jobstrip .opt-job-item.is-active').length === 0, null, { timeout: 8000 });
    await page.waitForTimeout(300);
    assert(/Optimization cancelled/i.test(norm(await page.locator('.toast').innerText())), 'cancel notice appears');
    assert((await page.locator('.opt-error').count()) === 0, 'cancel does not surface an error');
    assert(/Run optimizer/i.test(norm(await page.locator('.opt-run-btn').innerText())) && !(await page.locator('.opt-run-btn').isDisabled()), 'Run optimizer returns enabled after cancel');

    // Second build defaults All creatures + cancel from job strip.
    await gotoRoute(page, `/build/${ALPHA_BUILD.id}/optimize`);
    await page.waitForSelector('.optimize-page');
    await page.waitForTimeout(500);
    assert((await page.locator('.opt-pool-card').innerText()).includes('All creatures'), 'ALPHA optimize defaults to All creatures pool');
    await page.locator('.opt-run-btn').click();
    await page.waitForSelector('.opt-jobstrip .opt-job-item.is-active', { timeout: 8000 });
    await page.waitForSelector('.opt-progress', { timeout: 8000 });
    await page.waitForTimeout(300);
    const activeCancel = page.locator('.opt-progress .opt-progress-actions button', { hasText: /Cancel search/i });
    await activeCancel.click();
    await page.waitForFunction(() => document.querySelectorAll('.opt-jobstrip .opt-job-item.is-active').length === 0, null, { timeout: 8000 });
    await assertNoStaleCopy(page, 'Optimize');
    await assertFontFloor(page, 'Optimize');
    await shot(page, '15-optimize-desktop', false);
    ok('Optimize v4: runbar Goal/pool/Run, Goal/Pool/What may change/Scoring config, 9/9 moves, Advanced setup snapshot/gear policy/stage preset+caps, per-build config only (global untouched), Run -> OptimizeLiveStage aria-hidden + progressbar + job strip All jobs (1) modal, cancel active + notice, ALPHA defaults All creatures, 11px floor');
    await context.close();
  }

  // ---------------------------------------------------------------- Mobile 390 responsive (Home, Codex, Workbench, Numbers, Replay, Playbook, Compare, Settings)
  if (want('mobile')) {
    const { context, page } = await newPage({ width: 390, height: 844 }, { seedBuilds: [MAIN_BUILD, ALPHA_BUILD, BETA_BUILD], apiMock: { enabled: false } });
    await gotoHome(page);
    await page.waitForTimeout(350);
    await shot(page, '04-home-mobile');
    await assertNoOverflow(page, 'mobile home');
    const mobileNav = (await page.locator('.mobile-nav-link').allInnerTexts()).map(norm);
    assert(mobileNav.join('|') === 'Builds|Compare|Codex', `mobile nav shows 3 links Builds/Compare/Codex: ${mobileNav.join(' | ')}`);
    assert(await page.locator('.mobile-nav').isVisible() && !(await page.locator('.topnav').isVisible()), 'mobile nav visible while desktop topnav hidden');
    assert((await page.locator('.build-card').count()) === 3 && (await page.locator('.hl-saved-row').count()) === 3, 'mobile Home renders 3 dense saved rows');
    await page.locator('.home-tab', { hasText: 'Shared' }).click();
    await page.waitForSelector('.home-empty');
    assert(/No shared builds yet/.test(norm(await page.locator('.home-empty').innerText())), 'mobile Shared empty state');
    await page.locator('.home-tab', { hasText: 'Builds' }).click();
    await page.waitForSelector('.build-card');
    await assertFontFloor(page, 'Mobile Home');

    await gotoRoute(page, '/codex');
    await page.waitForSelector('.codex-page');
    await page.waitForTimeout(450);
    await assertNoOverflow(page, 'mobile codex');
    assert(/Showing 1\u201330 of 1,362 creatures/.test(norm(await page.locator('.codex-shelf-summary').innerText())), 'mobile Codex keeps 30/page');
    assert((await page.locator('.codex-creature-grid').count()) === 1, 'mobile Codex renders visual grid');
    await assertFontFloor(page, 'Mobile Codex');

    await openSavedBuildFromHome(page, MAIN_BUILD.name);
    await assertNoOverflow(page, 'mobile workbench');
    assert((await page.locator('.build-nav-tab').count()) === 7, 'mobile workspace tabs count 7');
    assert((await page.locator('.wb-row').count()) === 6 && await page.locator('.wb-roster').isVisible(), 'mobile Workbench renders six roster rows');
    assert((await page.locator('.wb-dock').getAttribute('aria-label')) === 'Inspector', 'mobile Workbench docks Inspector');
    await gotoRoute(page, `/build/${MAIN_BUILD.id}/numbers`);
    await page.waitForSelector('.numbers-page .numbers-hero');
    await page.waitForTimeout(500);
    await assertNoOverflow(page, 'mobile numbers');
    assert((await page.locator('.numbers-hero-tile').count()) === 4 && /Auto-picked/.test(norm(await page.locator('.numbers-scenario-chip').innerText())), 'mobile Numbers renders 4 hero tiles + scenario chip');
    await page.locator('.numbers-settings-trigger').click();
    await page.waitForSelector('.numbers-drawer');
    assert(norm(await page.locator('.numbers-drawer-title').innerText()) === 'Run overrides', 'mobile Run overrides drawer opens');
    await page.locator('.numbers-drawer-close').click();
    await page.waitForSelector('.numbers-drawer', { state: 'detached' });
    await gotoRoute(page, `/build/${MAIN_BUILD.id}/replay?beat=2`);
    await page.waitForSelector('.replay-page .replay-panel');
    await page.waitForTimeout(450);
    await assertNoOverflow(page, 'mobile replay');
    await gotoRoute(page, `/build/${MAIN_BUILD.id}/playbook`);
    await page.waitForSelector('.playbook-page .plan-page-sheet');
    await page.waitForTimeout(500);
    await assertNoOverflow(page, 'mobile playbook');
    assert(!(await page.locator('.pb-rail').isVisible().catch(() => false)), 'mobile Playbook hides desktop rail');
    assert((await page.locator('[data-testid="pb-inline-options-toggle"]').count()) === 1, 'mobile Playbook exposes Options sheet toggle');
    await page.locator('[data-testid="pb-inline-options-toggle"]').click();
    await page.waitForSelector('[data-testid="pb-options-sheet"]');
    await assertNoOverflow(page, 'mobile playbook options sheet');
    await page.locator('.pb-options-sheet-close').click();
    await page.waitForSelector('[data-testid="pb-options-sheet"]', { state: 'detached' });
    await gotoRoute(page, `/build/${MAIN_BUILD.id}/compare`);
    await page.waitForSelector('.compare-page');
    await page.waitForFunction(() => document.querySelectorAll('.compare-contender-card').length === 3 && document.querySelectorAll('.compare-arena-col').length >= 1, null, { timeout: 25000 });
    await page.waitForTimeout(1000);
    await assertNoOverflow(page, 'mobile compare');
    assert((await page.locator('.compare-contender-card').count()) === 3, 'mobile Compare renders 3 contender cards');
    await gotoRoute(page, '/settings?section=storage');
    await page.waitForSelector('.settings-page');
    await page.waitForTimeout(350);
    await assertNoOverflow(page, 'mobile settings');
    await assertFontFloor(page, 'Mobile Settings');
    ok('Mobile 390px: 3-link mobile nav, dense Home + Shared empty, Codex visual grid 30/page, 7-tab workspace, 6 roster rows + docked Inspector, Numbers 4 tiles + Run overrides drawer, Replay route, Playbook options sheet, Compare contenders, Settings; no horizontal overflow');
    await context.close();
  }

  // ---------------------------------------------------------------- Tablet 820 responsive
  if (want('tablet')) {
    const { context, page } = await newPage({ width: 820, height: 1000 }, { seedBuilds: [MAIN_BUILD] });
    await gotoHome(page);
    await page.waitForSelector('.build-card');
    const navNamed = await page.evaluate(() => Array.from(document.querySelectorAll('.topnav-link')).every((a) => (a.textContent || '').trim().length > 0 && getComputedStyle(a).display !== 'none'));
    assert(navNamed && !(await page.locator('.mobile-nav').isVisible().catch(() => false)), 'tablet top nav keeps visible text labels and mobile nav hidden');
    await assertNoOverflow(page, 'tablet home');
    await openSavedBuildFromHome(page, MAIN_BUILD.name);
    assert((await page.locator('.build-nav-tab').count()) === 7 && (await page.locator('.wb-row').count()) === 6, 'tablet workspace 7 tabs + 6 roster rows');
    await assertNoOverflow(page, 'tablet workbench');
    await gotoRoute(page, `/build/${MAIN_BUILD.id}/optimize`);
    await page.waitForSelector('.optimize-page');
    await page.waitForTimeout(500);
    await assertNoOverflow(page, 'tablet optimize');
    const tabletRun = page.locator('.opt-runbar .opt-run-btn');
    assert(await tabletRun.isVisible() && /Run optimizer/i.test(norm(await tabletRun.innerText())), 'tablet Optimize inline Run optimizer visible');
    await gotoRoute(page, `/build/${MAIN_BUILD.id}/playbook`);
    await page.waitForSelector('.playbook-page .plan-page-sheet');
    await assertNoOverflow(page, 'tablet playbook');
    ok('Tablet 820px: labelled top nav, 7-tab workspace, 6 roster rows, inline Optimize run, Playbook sheet, no horizontal overflow');
    await context.close();
  }

  // ---------------------------------------------------------------- PWA offline (precache excludes sprites/anim/tutorial media; offline shell + routes)
  if (want('pwa')) {
    const offlineResourceConsole = (m) => {
      const url = m.location().url || '';
      if (/\/media\/tutorial\//.test(url) || /\/sprites\//.test(url) || /\/anim\//.test(url)) return true;
      if (/\.(png|jpe?g|gif|webp|svg|mp4|webm|vtt|srt)(\?.*)?$/i.test(url)) return true;
      const text = m.text();
      if (/Failed to load resource/i.test(text) && /(sprites|anim|media\/tutorial|\.(png|jpe?g|gif|webp|svg|mp4|vtt|srt))/i.test(text)) return true;
      return false;
    };
    const { context, page } = await newPage(
      { width: 1280, height: 900 },
      { serviceWorkers: 'allow', ignoreConsole: offlineResourceConsole, apiMock: { enabled: false } },
    );
    await gotoHome(page);
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
      await new Promise((resolve) => setTimeout(resolve, 900));
    });
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForTimeout(650);
    assert(await page.evaluate(() => !!navigator.serviceWorker.controller), 'service worker controls the page after reload');
    const swPath = path.resolve('dist', 'sw.js');
    assert(fs.existsSync(swPath), 'dist/sw.js exists after build');
    const swText = fs.readFileSync(swPath, 'utf8');
    const precacheUrls = [...swText.matchAll(/url:"([^"]+)"/g)].map((m) => m[1]);
    const expectedPrecache = precacheUrls.length;
    assert(expectedPrecache >= 60, `sw.js dynamic precache count (${expectedPrecache})`);
    const dataShardFiles = fs.readdirSync(path.resolve('public', 'data')).filter((f) => f.endsWith('.json'));
    for (const required of [
      'index.html', 'api-config.json',
      'data/meta.json', 'data/creatures.json', 'data/traits.json', 'data/spells.json', 'data/specs.json',
      'data/scenarios.json', 'data/sharedBuilds.json', 'data/materials.json', 'data/artifactMods.json',
    ]) {
      assert(precacheUrls.includes(required), `precache includes ${required}: ${precacheUrls.slice(0, 12).join(', ')}`);
    }
    for (const file of dataShardFiles) {
      assert(precacheUrls.includes(`data/${file}`), `precache includes data shard data/${file}`);
    }
    for (const chunk of ['CodexPage', 'TutorialPage', 'UpgradePage', 'PlaybookPage', 'OptimizePage', 'ComparePage', 'NumbersPage', 'WorkbenchPage', 'SubmitPage', 'replay', 'optimizer.worker']) {
      assert(precacheUrls.some((u) => u.startsWith(`assets/${chunk}-`)), `precache includes lazy chunk ${chunk}`);
    }
    assert(!precacheUrls.some((u) => /media\/tutorial\//.test(u) || /^sprites\//.test(u) || /^anim\//.test(u)), 'precache excludes sprites, anim atlases and tutorial media');
    assert(!precacheUrls.some((u) => /assets\/(DataPage|GuidePage|FusionPage)-/.test(u)), 'precache has no removed DataPage/GuidePage/FusionPage chunks');

    // Warm routes online, then go offline.
    await page.evaluate((builds) => localStorage.setItem('siralim-atlas.builds.v1', JSON.stringify(builds)), [MAIN_BUILD]);
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('.build-card');
    for (const [route, selector] of [
      ['/tutorial', '.tutorial-page'],
      ['/compare', '.compare-page'],
      ['/codex', '.codex-page'],
      ['/codex?tab=scenarios', '.codex-scenario-row'],
      ['/codex?tab=data', '.codex-data'],
      [`/build/${MAIN_BUILD.id}`, '.wb-head'],
      [`/build/${MAIN_BUILD.id}/numbers`, '.numbers-hero'],
      [`/build/${MAIN_BUILD.id}/replay`, '.replay-page .replay-panel'],
      [`/build/${MAIN_BUILD.id}/playbook`, '.playbook-page .plan-page-sheet'],
      ['/settings?section=storage', '.settings-page'],
    ]) {
      await gotoRoute(page, route);
      await page.waitForSelector(selector, { timeout: 20000 });
      await page.waitForTimeout(route === '/compare' ? 1200 : 300);
    }
    await context.setOffline(true);
    await page.goto(BASE, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.home', { timeout: 15000 });
    await page.waitForSelector('.build-card', { timeout: 15000 });
    assert((await page.locator('.build-card').count()) === 1, 'offline Home renders saved build');
    await page.evaluate((id) => { location.hash = `#/build/${id}/numbers`; }, MAIN_BUILD.id);
    await page.waitForSelector('.numbers-page .numbers-hero', { timeout: 15000 });
    assert((await page.locator('.numbers-hero-tile').count()) === 4, 'offline Numbers renders 4 hero tiles');
    await page.evaluate((id) => { location.hash = `#/build/${id}/replay`; }, MAIN_BUILD.id);
    await page.waitForSelector('.replay-page .replay-panel', { timeout: 15000 });
    await page.evaluate((id) => { location.hash = `#/build/${id}/playbook`; }, MAIN_BUILD.id);
    await page.waitForSelector('.playbook-page .plan-page-sheet', { timeout: 15000 });
    await page.evaluate(() => { location.hash = '#/codex?tab=data'; });
    await page.waitForSelector('.codex-data', { timeout: 15000 });
    await page.locator('#codex-data-view-tab-overview').click();
    await page.waitForSelector('.data-trust-tile', { timeout: 10000 });
    assert((await page.locator('.data-trust-tile').count()) === 6 && /99\.6%/.test(norm(await page.locator('.data-stats').innerText())), 'offline Data Overview renders trust tiles + 99.6%');
    await page.evaluate(() => { location.hash = '#/tutorial'; });
    await page.waitForSelector('.tutorial-page', { timeout: 15000 });
    assert((await page.locator('video.tut-video').count()) === 1 && (await page.locator('.tut-chapters .tut-chapter').count()) === 12 && (await page.locator('.tut-quick .tut-step').count()) === 8, 'offline Tutorial renders one walkthrough video + 12 chapters + 8 quick-start steps');
    await context.setOffline(false);
    ok(`PWA offline: ${expectedPrecache}-entry precache includes data shards + api-config + lazy chunks (incl Replay route), excludes sprites/anim/tutorial media; offline Home/Numbers/Replay/Playbook/Codex Data Overview/Tutorial all render`);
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
    const shelfSummary = norm(await page.locator('.codex-shelf-summary').innerText());
    assert(/Showing 1\u201330 of 1,780 traits . Page 1 of 60/.test(shelfSummary), `Traits shelf paginates all 1,780 (60 pages): ${shelfSummary}`);
    const expectedNoStack = TRAITS.filter((t) => t.doesNotStack).length;
    const expectedNoStackPages = Math.ceil(expectedNoStack / 30);
    await page.locator('.codex-shelf-tools .codex-chip', { hasText: 'Filters' }).click();
    await page.waitForSelector('#codex-filters-panel');
    const noStackChip = page.locator('#codex-filters-panel .codex-chip', { hasText: /No-stack/i });
    assert((await noStackChip.count()) === 1 && norm(await noStackChip.innerText()).includes(expectedNoStack.toLocaleString('en-US')), `No-stack facet reports ${expectedNoStack.toLocaleString('en-US')} traits: ${norm(await noStackChip.innerText())}`);
    await noStackChip.click();
    await page.waitForTimeout(350);
    const filteredSummary = norm(await page.locator('.codex-shelf-summary').innerText());
    assert(new RegExp(`Showing 1\u201330 of ${expectedNoStack.toLocaleString('en-US')} traits .* Page 1 of ${expectedNoStackPages}`).test(filteredSummary), `No-stack filter narrows to ${expectedNoStack} traits: ${filteredSummary}`);
    assert((await page.locator('.codex-trait-row').count()) === 30 && /tNoStack=1/.test(page.url()), 'filtered trait rows render 30/page + URL filter');
    await gotoRoute(page, '/codex?tab=traits&page=60');
    await page.waitForSelector('.codex-page');
    await page.waitForTimeout(500);
    const lastPageSummary = norm(await page.locator('.codex-shelf-summary').innerText());
    assert(/Showing 1,771\u20131,780 of 1,780 traits .* Page 60 of 60/.test(lastPageSummary), `last traits page reachable with all entries: ${lastPageSummary}`);
    assert((await page.locator('.codex-trait-row').count()) === 10, 'last traits page renders final 10 rows');
    ok(`Codex traits full coverage regression: Traits reports 1,780 entries/60 pages, No-stack facet ${expectedNoStack.toLocaleString('en-US')}/${expectedNoStackPages} pages, last page 1,771–1,780 reachable`);
    await context.close();
  }

  // ---------------------------------------------------------------- Final guard sweep: 11px floor on key pages + no stale copy/onboarding
  if (want('guards')) {
    const { context, page } = await newPage({ width: 1440, height: 1000 }, { seedBuilds: [MAIN_BUILD] });
    for (const [route, label, wait] of [
      ['/', 'Home', 300],
      ['/codex', 'Codex', 450],
      ['/codex?tab=data', 'Data', 450],
      ['/compare', 'Compare', 1200],
      [`/build/${MAIN_BUILD.id}`, 'Workbench', 450],
      [`/build/${MAIN_BUILD.id}/numbers`, 'Numbers', 450],
      [`/build/${MAIN_BUILD.id}/replay?beat=2`, 'Replay', 450],
      [`/build/${MAIN_BUILD.id}/playbook`, 'Playbook', 450],
      [`/build/${MAIN_BUILD.id}/optimize`, 'Optimize', 450],
      [`/build/${MAIN_BUILD.id}/upgrade`, 'Upgrade', 450],
      [`/build/${MAIN_BUILD.id}/submit`, 'Submit', 450],
      ['/settings?section=storage', 'Settings', 400],
      ['/tutorial', 'Tutorial', 450],
    ]) {
      await gotoRoute(page, route);
      await page.waitForTimeout(wait);
      await assertFontFloor(page, label);
      await assertNoStaleCopy(page, label);
      await assertNoOverflow(page, label);
    }
    ok('Guard sweep: 11px font floor, no stale wording / GitHub vote-submit buttons / onboarding UI, and no horizontal overflow across all key routes');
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

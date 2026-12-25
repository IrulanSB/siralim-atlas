// End-to-end smoke checks and screenshots for Siralim Atlas v4.2.3:
// Home (lean saved menu, Shared Approved/In review segments, /shared/:slug pages + API voting + Turnstile),
// Workbench (5-tab workspace, Sheet roster + bottom categories + remembered category, Acquisition checklist,
// gem capacity/quick remove, perk-aware advice, Artifact order, Inspector rail), Numbers (4 hero tiles + Run overrides), Replay route,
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
const SIM_OPTIONS_KEY = 'atlas.sim.options.v3';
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
const PACKAGE = JSON.parse(fs.readFileSync(path.resolve('package.json'), 'utf8'));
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
const SET_ANIM = [
  'creature:animatus', 'creature:dread-wight', 'creature:asclepias-fae',
  'creature:blessed-chimera', 'creature:gravekeeper', 'creature:lich-king',
];
const DEATH_SPELL_IDS = SPELLS
  .filter((s) => !s.legacyApiOnly && s.klass === 'Death')
  .slice(0, 7)
  .map((s) => s.id);
const GEM_BUILD = makeBuild({
  id: 'build_smoke_gems', name: 'Smoke Animator Gems', specId: 'spec:animator',
  creatureIds: SET_ANIM, gear: 'full', updatedAt: '2026-06-07T12:00:00.000Z',
});
GEM_BUILD.perkRanks = { 'perk:animator:gray-matter': 3, 'perk:animator:endowment': 1 };
GEM_BUILD.anointments = [];
GEM_BUILD.party[0].artifact.tier = 50;
GEM_BUILD.party[0].artifact.extraUpgrade = true;
GEM_BUILD.party[0].artifact.statSlots = ['artmod:speed', null, null];
GEM_BUILD.party[0].artifact.trickSlots = ['artmod:criticalchance', null];
GEM_BUILD.party[0].artifact.spellSlotId = 'spell:absolute-corruption';
GEM_BUILD.party[0].artifactTraitId = 'trait:hand-of-light';
GEM_BUILD.party[0].nether = {
  enabled: true, rarity: 0, traitIds: ['trait:flesh-rot', null, null],
  spellIds: ['spell:aggravate', null, null], extraGemSlots: 1, note: '',
};
GEM_BUILD.party[0].gems = DEATH_SPELL_IDS.map((spellId) => ({ spellId, tier: 1, propertyIds: [null, null, null] }));
const BAD_FUSION_BUILD = JSON.parse(JSON.stringify(GEM_BUILD));
BAD_FUSION_BUILD.id = 'build_smoke_badfusion';
BAD_FUSION_BUILD.name = 'Smoke Bad Fusion';
BAD_FUSION_BUILD.updatedAt = '2026-06-08T12:00:00.000Z';
BAD_FUSION_BUILD.perkRanks = {};
BAD_FUSION_BUILD.party[1].fusionId = BAD_FUSION_BUILD.party[1].creatureId;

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
  level: 100, horizon: 20, scenario: 'library', gearMode: 'benchmark',
  baseline: { guildBonuses: false, mastery: false, knowledge: false, personality: true },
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

// Reachable target: identical to MAIN_BUILD except artifact tiers (non-destructive upgrades only).
const REACHED_TARGET = JSON.parse(JSON.stringify(MAIN_BUILD));
REACHED_TARGET.id = 'build_smoke_upgrade_reached';
REACHED_TARGET.name = 'Smoke Evoker Reached Target';
REACHED_TARGET.updatedAt = '2026-06-05T12:00:00.000Z';
for (const slot of REACHED_TARGET.party) slot.artifact.tier = 10;
// Identical-content target for the "Already matches" proof state.
const SAME_TARGET = JSON.parse(JSON.stringify(MAIN_BUILD));
SAME_TARGET.id = 'build_smoke_upgrade_same';
SAME_TARGET.name = 'Smoke Evoker Twin Target';
SAME_TARGET.updatedAt = '2026-06-06T12:00:00.000Z';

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
    ...(opts.reducedMotion ? { reducedMotion: opts.reducedMotion } : {}),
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

async function assertNoNativeTitles(page, label) {
  const titles = await page.evaluate(() => Array.from(document.querySelectorAll('[title]'))
    .map((el) => `${el.tagName.toLowerCase()}.${String(el.className || '').slice(0, 24)}="${el.getAttribute('title')}"`)
    .slice(0, 8));
  assert(titles.length === 0, `${label}: native [title] attributes present: ${titles.join(' | ')}`);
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
    assert(PACKAGE.version === '4.2.3' && META.version === '4.2.3', `package.json + meta.json report version 4.2.3: package=${PACKAGE.version} meta=${META.version}`);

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
    assert(sharedSegments.join('|') === 'All 0|Approved 0|In review 0|Needs changes 0|Declined 0', `Shared shows All/Approved/In review/Needs changes/Declined segments with counts: ${sharedSegments.join(' | ')}`);
    const sharedEmpty = norm(await page.locator('.home-empty').innerText());
    assert(/No approved builds yet/.test(sharedEmpty) && /Approved community builds appear here/.test(sharedEmpty), `Shared empty state: ${sharedEmpty}`);
    assert(page.url().includes('tab=shared'), 'Shared tab updates URL ?tab=shared');
    assert((await page.locator('.home-submissions-btn').count()) === 1, 'Shared toolbar offers Submissions');
    await page.locator('.shared-segment', { hasText: 'Needs changes' }).click();
    await page.waitForTimeout(150);
    assert(/No submissions need changes/.test(norm(await page.locator('.home-empty').innerText())) && page.url().includes('status=needs_changes'), 'Needs changes segment shows truthful empty state + URL status param');
    await page.locator('.shared-segment', { hasText: 'Approved' }).click();
    await page.waitForTimeout(150);
    assert(!page.url().includes('status='), 'Approved segment clears status URL param');
    await page.locator('.home-tab', { hasText: 'Builds' }).click();
    await page.waitForTimeout(150);

    const footerText = norm(await page.locator('.site-footer').innerText());
    assert(/unofficial fan-made planner/i.test(footerText) && /Not affiliated with or endorsed by Thylacine Studios/i.test(footerText), 'fan disclaimer present');
    assert(/Snapshot/.test(footerText) && /20548371|build/i.test(footerText), 'footer shows snapshot/build');
    assert(/No accounts\. No tracking\. Saved builds stay on this device\./.test(footerText), 'footer device note present');
    const footerLinks = (await page.locator('.footer-link').allInnerTexts()).map(norm);
    assert(footerLinks.join('|') === 'GitHub|Changelog|Owner|Siralim Wiki|Data|Settings', `footer links GitHub/Changelog/Owner/Siralim Wiki/Data/Settings (no Tutorial): ${footerLinks.join(', ')}`);
    const footerHrefs = await page.locator('.footer-link').evaluateAll((els) => els.map((a) => a.getAttribute('href')));
    const changelogHref = footerHrefs[1];
    assert(changelogHref === 'https://github.com/IrulanSB/siralim-atlas/blob/main/CHANGELOG.md', `footer Changelog links to CHANGELOG.md: ${changelogHref}`);
    assert((await page.locator('a[href*="/releases"]').count()) === 0, 'no app link points to GitHub Releases');
    assert(footerHrefs[2] === '#/owner' && footerHrefs[4] === '#/codex?tab=data' && footerHrefs[5] === '#/settings', `footer in-app links target Owner/Data/Settings: ${footerHrefs.join(', ')}`);
    assert((await page.locator('.footer-link[href="#/tutorial"]').count()) === 0, 'footer no longer links Tutorial (kept in Home toolbar/About/Settings)');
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
    await assertNoNativeTitles(page, 'Home');
    assertNoBannedVisible(await page.locator('body').innerText(), 'Home');
    await shot(page, '01b-home-fresh', false);
    ok('fresh Home: canonical title/brand, api-config live wiring, 36px topbar 3 links + Search/Settings, Builds|Shared with All/Approved/In review/Needs changes/Declined segments + status URL, compact empty panel, footer 6 links (Owner, no Tutorial) + pinned shell, 11px floor, no stale/onboarding copy');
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
    await page.locator('.modal-card button[aria-label="Close dialog"]').click();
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
    const savedSort = page.locator('select[aria-label="Sort saved builds (ascending or descending)"]');
    const sortLabels = (await savedSort.locator('option').allInnerTexts()).map(norm);
    assert(sortLabels.join('|') === 'Updated ↓ (newest)|Updated ↑ (oldest)|Name ↑ (A–Z)|Name ↓ (Z–A)|Spec ↑ (A–Z)|Spec ↓ (Z–A)|Party ↓ (most creatures)|Party ↑ (fewest creatures)', `saved sort options: ${sortLabels.join(' | ')}`);
    await savedSort.selectOption('name-asc');
    await page.waitForTimeout(250);
    let order = (await page.locator('.hl-saved-row .build-card-title').allInnerTexts()).map(norm);
    assert(order.join('|') === 'Smoke Animator Pack|Smoke Cleric Ward|Smoke Evoker Squad', `name sort A-Z: ${order.join(' | ')}`);
    await page.locator('.hl-saved-table .hl-sort-btn[aria-label^="Sort by Name"]').click();
    await page.waitForTimeout(250);
    order = (await page.locator('.hl-saved-row .build-card-title').allInnerTexts()).map(norm);
    assert(order.join('|') === 'Smoke Evoker Squad|Smoke Cleric Ward|Smoke Animator Pack' && (await savedSort.inputValue()) === 'name-desc', `column header toggles Name Z-A: ${order.join(' | ')}`);
    await savedSort.selectOption('updated');
    await page.waitForTimeout(250);

    // Rename and rename back.
    let mainRow = page.locator('.hl-saved-row', { hasText: MAIN_BUILD.name }).first();
    await mainRow.locator('.build-rename-btn').click();
    await page.locator('.build-card-title-input').fill('Smoke Evoker Renamed');
    await page.locator('.build-card-title-input').press('Enter');
    await waitStored(page, MAIN_BUILD.id, `b.name === ${JSON.stringify('Smoke Evoker Renamed')}`);
    assert((await readStoredBuild(page, MAIN_BUILD.id))?.name === 'Smoke Evoker Renamed', 'rename persists locally');
    const renamedRow = page.locator('.hl-saved-row', { hasText: 'Smoke Evoker Renamed' }).first();
    await renamedRow.locator('.build-rename-btn').click();
    await page.locator('.build-card-title-input').fill(MAIN_BUILD.name);
    await page.locator('.build-card-title-input').press('Enter');
    await waitStored(page, MAIN_BUILD.id, `b.name === ${JSON.stringify(MAIN_BUILD.name)}`);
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
    await page.locator('.modal-card button[aria-label="Close dialog"]').click();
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

    // Passive trait hover preview: whole-row anchored tooltip, no overlap, pointer-events none, no controls, no native titles.
    await assertNoNativeTitles(page, 'Codex');
    const traitTrigger = firstCreatureRow.locator('.codex-trait-trigger');
    await traitTrigger.hover();
    const previewCard = page.locator('.codex-trait-preview');
    await previewCard.waitFor({ timeout: 4000 });
    await page.waitForTimeout(200);
    const fleshTrait = TRAITS.find((t) => t.name === 'Flesh Rot');
    assert(!!fleshTrait && norm(await previewCard.innerText()).includes(norm(fleshTrait.text).slice(0, 40)), 'hover preview renders full trait text');
    const hoverInfo = await page.evaluate(() => {
      const row = document.querySelector('.codex-creature-row');
      const card = document.querySelector('.codex-trait-preview');
      if (!row || !card) return null;
      const rr = row.getBoundingClientRect();
      const cr = card.getBoundingClientRect();
      const cs = getComputedStyle(card);
      return {
        role: card.getAttribute('role'),
        pointerEvents: cs.pointerEvents,
        buttons: card.querySelectorAll('button, a, input, select, textarea').length,
        row: { top: rr.top, bottom: rr.bottom },
        card: { top: cr.top, bottom: cr.bottom, left: cr.left, right: cr.right },
        titles: card.querySelectorAll('[title]').length,
      };
    });
    assert(hoverInfo && hoverInfo.role === 'tooltip', 'trait preview is a passive tooltip (not a dialog)');
    assert(hoverInfo.pointerEvents === 'none', `trait preview card ignores pointers: ${hoverInfo?.pointerEvents}`);
    assert(hoverInfo.buttons === 0 && hoverInfo.titles === 0, 'trait preview has no buttons/links or native titles');
    assert(hoverInfo.card.top >= hoverInfo.row.bottom - 0.5 || hoverInfo.card.bottom <= hoverInfo.row.top + 0.5, `trait preview never overlaps hovered row: row=${JSON.stringify(hoverInfo.row)} card=${JSON.stringify(hoverInfo.card)}`);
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
    const drawerWidth = Math.round((await dialog.boundingBox()).width);
    assert(drawerWidth === 560, `Codex drawer is the lean 560px width: ${drawerWidth}px`);
    const drawerText = norm(await dialog.innerText());
    assert(!/Back to results/i.test(drawerText) && (await dialog.locator('.codex-drawer-foot button', { hasText: /^Close$/ }).count()) === 0, 'Codex drawer has no Back to results or footer Close');
    assert((await dialog.locator('button[aria-label="Close entry"]').count()) === 1 && await dialog.locator('button[aria-label="Close entry"]').evaluate((el) => document.activeElement === el), 'Codex drawer focuses Close and uses header X only');
    assert((await dialog.locator('details.codex-more-details').count()) <= 1, 'Codex drawer keeps at most one More details disclosure');
    await assertNoNativeTitles(page, 'Codex drawer');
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

    // World → Terms: 134 glossary entries, categories, alias/search + deep-linked detail drawer.
    await page.locator('#codex-tab-terms').click();
    await page.waitForSelector('.codex-terms');
    await page.waitForTimeout(250);
    const termChips = (await page.locator('.codex-term-cats .codex-chip').allInnerTexts()).map(norm);
    assert(termChips.length === 6 && termChips[0].startsWith('All terms 134') && termChips.some((t) => t.startsWith('Status effects 38')) && termChips.some((t) => t.startsWith('Currencies & resources 14')), `Terms categories report 134 glossary entries: ${termChips.join(' | ')}`);
    await page.locator('#codex-search').fill('Stardust');
    await page.waitForTimeout(350);
    const termHead = norm(await page.locator('.codex-terms-count').innerText());
    assert(/of 134 terms match/.test(termHead) && (await page.locator('.codex-term-card', { hasText: 'Stardust' }).count()) >= 1, `Terms search finds Stardust: ${termHead}`);
    await page.locator('.codex-term-card', { hasText: 'Stardust' }).first().click();
    await page.waitForSelector('.codex-drawer.codex-modal');
    await page.waitForTimeout(250);
    assert(/entryTab=terms/.test(page.url()) && /entry=term%3Astardust/i.test(page.url()) && /Stardust/.test(norm(await page.locator('.codex-drawer').innerText())), `Term card opens deep-linked detail drawer: ${page.url().split('#')[1]}`);
    await page.keyboard.press('Escape');
    await page.waitForSelector('.codex-drawer', { state: 'detached' });
    await page.locator('.codex-search-clear').click();
    await page.waitForTimeout(200);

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
    await assertNoNativeTitles(page, 'Codex');
    await assertFontFloor(page, 'Codex');
    await shot(page, '03b-codex-data-overview', false);
    ok('Codex v4.2: 3 categories + per-category sub-tabs + pinned Data 7,612, Terms tab (134 glossary entries/categories/search/deep-linked drawer), visual creature stat grid (30/page), passive whole-row trait hover tooltip (no overlap/controls/pointer-events/native titles), lean 560px detail drawer with focused Close + no Back/Close footer, favorite/next/Esc, persistent search, Spells facet, Artifacts 64, Scenarios 1,003 + category counts + drawer Simulate, Data explorer + Overview trust (99.6% sourced, 867 simulatable, 136 profile-only, 7,612 records / 1,003 scenarios)');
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
    const sharedSortLabels = (await page.locator('.home-shared-sort').locator('option').allInnerTexts()).map(norm);
    assert(sharedSortLabels.join('|') === 'Curated order|Most upvoted ↓|Least upvoted ↑|Newest first ↓|Oldest first ↑|Name ↑ (A–Z)|Name ↓ (Z–A)|Spec ↑ (A–Z)|Spec ↓ (Z–A)|Party ↓ (most creatures)|Party ↑ (fewest creatures)|Realm Depth ↑ (low → high)|Realm Depth ↓ (high → low)' && (await page.locator('.home-shared-sort').getAttribute('aria-label')) === 'Sort shared builds (ascending or descending)', `Shared sort select offers curated + bidirectional columns: ${sharedSortLabels.join(' | ')}`);
    assert((await page.locator('.home-shared-sort').inputValue()) === 'default', 'Shared default sort is Curated order');

    const blazeRow = page.locator('.shared-row', { hasText: 'Smoke Blaze Evoker' }).first();
    const blazeText = norm(await blazeRow.innerText());
    assert(blazeText.includes('Approved') && blazeText.includes('Smoke Author'), 'shared row has Approved badge + submitter');
    assert(/Guilds/i.test(blazeText) && /RD 430/.test(blazeText), `shared row shows stage/RD: ${blazeText.slice(0, 240)}`);
    assert(blazeText.includes('Endgame') && blazeText.includes('Boss killer') && blazeText.includes('+2'), 'shared row caps tags at 2 +2');
    assert(blazeText.includes('Revision 2'), 'shared row shows Revision 2 badge');
    assert((await blazeRow.locator('.vote-badge').count()) === 1, 'shared row includes Votes badge');
    assert((await blazeRow.locator('.vote-badge').getAttribute('title')) === null, 'VoteBadge emits no native title attribute');
    const badgeLabel = await blazeRow.locator('.vote-badge').getAttribute('aria-label') || '';
    assert(/Net \+3/.test(badgeLabel) && /Up 5/.test(badgeLabel) && /Down 2/.test(badgeLabel) && /Total 8/.test(badgeLabel) && /snapshot/i.test(badgeLabel), `vote badge aria-label tooltip: ${badgeLabel}`);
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
    assert(/Simulated evidence/i.test(evText) && /simulated/i.test(evText) && /Model estimate from the deterministic engine/i.test(evText), 'evidence chart disclaimer copy');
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
    await assertNoNativeTitles(page, 'Shared build page');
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
      return /All 6/.test(segments) && /Approved 4/.test(segments) && /In review 2/.test(segments);
    }, null, { timeout: 7000 });
    await page.waitForFunction(() => {
      const row = Array.from(document.querySelectorAll('.shared-row')).find((el) => el.textContent?.includes('Smoke Blaze Evoker'));
      return !!row && /12/.test(row.querySelector('.vote-badge')?.textContent || '');
    }, null, { timeout: 7000 });
    await page.waitForTimeout(300);
    assert(api.calls.some((c) => c.startsWith('GET /v1/atlas/votes?ids=')), `fetches id-based live votes: ${api.calls.join(' | ')}`);
    assert(api.calls.some((c) => c === 'GET /v1/atlas/pending'), 'fetches pending list when API enabled');
    const liveSegs = (await page.locator('.shared-segment').allInnerTexts()).map(norm);
    assert(liveSegs.join('|') === 'All 6|Approved 4|In review 2|Needs changes 0|Declined 0', `Shared segments All 6 | Approved 4 | In review 2 | Needs changes 0 | Declined 0: ${liveSegs.join(' | ')}`);
    const blazeRow = page.locator('.shared-row', { hasText: 'Smoke Blaze Evoker' }).first();
    assert(/12/.test(norm(await blazeRow.locator('.vote-badge').innerText())) && /Net \+12/.test(await blazeRow.locator('.vote-badge').getAttribute('aria-label') || '') && (await blazeRow.locator('.vote-badge').getAttribute('title')) === null, 'Blaze row shows live net +12 via aria-label with no native title');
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
    await assertNoNativeTitles(page, 'Shared API page');
    await assertFontFloor(page, 'Shared API page');
    await shot(page, '01e-shared-live-api', false);
    ok('Shared mocked API: id-based live votes + pending queue, status segments All 6 / Approved 4 / In review 2 / Needs changes 0 / Declined 0, stale marker, pending rows (meta/tags/party/votes/parse error), pending detail page with live VotingBar, Turnstile widget from config key, vote POST updates net +13 + ballot token persistence');
    await context.close();
  }

  // ---------------------------------------------------------------- Workbench v4.2.2 (5-tab rail, Sheet + categories, remembered tab, Acquisition, gems/advice, Artifact order, Inspector rail)
  if (want('workbench')) {
    const WARN_BUILD = makeBuild({
      id: 'build_smoke_warn', name: 'Smoke Stack Watch', specId: 'spec:evoker',
      creatureIds: ['creature:diamond-paragon', 'creature:diamond-paragon', 'creature:abomination-brute', 'creature:aegis-angel', 'creature:asura-gutslasher', 'creature:asura-fleshstomper'],
      gear: 'full', updatedAt: '2026-05-30T12:00:00.000Z',
    });
    WARN_BUILD.party[0].fusionId = 'creature:abomination-brute';
    WARN_BUILD.party[0].artifactTraitId = 'trait:diamond-attunement';
    const { context, page } = await newPage({ width: 1440, height: 1000 }, { seedBuilds: [MAIN_BUILD, WARN_BUILD, GEM_BUILD, BAD_FUSION_BUILD] });
    await openSavedBuildFromHome(page, MAIN_BUILD.name);
    const buildId = page.url().split('/build/')[1].split('/')[0];
    assert(buildId === MAIN_BUILD.id, 'opened main saved build');
    const navTabs = (await page.locator('.build-nav-tab').allInnerTexts()).map((t) => norm(t));
    assert(navTabs.join('|') === 'Sheet|Numbers|Optimize|Upgrade|Playbook', `workspace rail 5 tabs Sheet/Numbers/Optimize/Upgrade/Playbook (no Team/Submit/Compare): ${navTabs.join(' | ')}`);
    assert((await page.locator('.build-nav-tab').count()) === 5 && (await page.locator('.build-nav-mobile-item').count()) === 5 && (await page.locator('.build-nav-tab', { hasText: /Team|Submit|Compare/ }).count()) === 0, 'workspace rail + mobile dropdown have 5 tabs without Team/Submit/Compare');
    assert((await page.locator('.build-nav-tab.is-active').allInnerTexts()).map(norm).join('|') === 'Sheet' && (await page.locator(`.build-nav-tab[href="#/build/${MAIN_BUILD.id}"]`).getAttribute('aria-current')) === 'page' && (await page.locator(`.build-nav-tab[href*="mode=team"]`).count()) === 0, 'Sheet is the active rail tab on /build/:id with no Team mode link');
    const editTopCompare = await page.evaluate(() => {
      const links = Array.from(document.querySelectorAll('.topnav-link'));
      const find = (text) => links.find((a) => (a.textContent || '').trim() === text);
      const compare = find('Compare');
      const builds = find('Builds');
      return { href: compare?.getAttribute('href'), active: !!compare?.classList.contains('is-active'), buildsActive: !!builds?.classList.contains('is-active') };
    });
    assert(editTopCompare.href === `#/build/${MAIN_BUILD.id}/compare` && !editTopCompare.active && editTopCompare.buildsActive, `topbar Compare is build-scoped on Sheet, inactive, while Builds is active: ${JSON.stringify(editTopCompare)}`);
    assert((await page.locator('.wb-name-input').inputValue()) === MAIN_BUILD.name, 'saved build name loaded');
    assert((await page.locator('.wb-spec-chip-label').innerText()) === 'Evoker' && /Evoker .* open Spec & Perks/.test(await page.locator('.wb-spec-chip').getAttribute('aria-label') || ''), 'header spec chip shows Evoker + opens Spec & Perks');
    assert(/^Saved/.test(norm(await page.locator('.wb-saved').innerText())), 'saved status visible');
    assert((await page.locator('.wb-head-more-btn').count()) === 1 && (await page.locator('.wb-head-maximize, .wb-head-undo').count()) === 0, 'header uses Build actions menu and drops legacy Maximize/Undo chrome');
    await page.locator('.wb-head-more-btn').click();
    await page.waitForSelector('.wb-head-more-pop');
    const actionItems = (await page.locator('.wb-head-more-pop .wb-head-more-item').allInnerTexts()).map(norm);
    assert(actionItems.join('|') === 'Share…|Export JSON|Duplicate build|Submit build…|Delete build…', `Build actions menu offers 5 items: ${actionItems.join(' | ')}`);
    assert((await page.locator(`.wb-head-more-pop a[href="#/build/${MAIN_BUILD.id}/submit"]`).count()) === 1 && /Submit build…/.test(actionItems[3]), 'Submit build lives only in the Build actions menu → /build/:id/submit');
    await page.keyboard.press('Escape');
    await page.waitForSelector('.wb-head-more-pop', { state: 'detached' });

    // Legacy ?mode=team canonicalizes to the single Sheet (no Team tab/mode).
    await gotoRoute(page, `/build/${MAIN_BUILD.id}?mode=team`);
    await page.waitForSelector('.wb-row');
    await page.waitForTimeout(280);
    assert(new URL(page.url()).hash === `#/build/${MAIN_BUILD.id}` && (await page.locator('.build-nav-tab.is-active').allInnerTexts()).map(norm).join('|') === 'Sheet' && (await page.locator('.wb-row').count()) === 6 && (await page.locator('.teamw').count()) === 1, `legacy ?mode=team canonicalizes to the single Sheet: ${page.url()}`);
    assert((await page.locator('.wb-mode-btn, .wb-mode-switch, .wb-modebar, .wb-mode-bar').count()) === 0, 'no in-page Sheet | Team mode bar/switch');
    await assertNoNativeTitles(page, 'Workbench sheet');

    // Sheet roster + categories panel; Party synergy matrix removed; no Team labels.
    assert((await page.locator('.wb-row').count()) === 6, 'roster renders six slot rows');
    const row0 = page.locator('.wb-row').first();
    assert(norm(await row0.innerText()).includes('Aegis Angel') && (await row0.locator('.wb-tslot').count()) === 3, 'row 0 shows Aegis Angel + three trait slots');
    assert((await page.locator('.wb-synergy, .wb-syn-matrix, .wb-syn-row').count()) === 0 && !/party synergy/i.test(norm(await page.locator('.wb-sheet').innerText())), 'Party synergy matrix is removed from the Sheet');
    const teamChrome = await page.evaluate(() => {
      const pick = [...document.querySelectorAll('.wb-head, .teamw-tabs, .wb-dock-tabs, .wb-gear-ctx')];
      const labels = pick.flatMap((el) => (el.innerText || '').split('\n')).map((s) => s.trim()).filter((s) => /\bTeam\b/.test(s));
      const aria = [...document.querySelectorAll('.wb-head [aria-label], .teamw [aria-label], .wb-dock [aria-label], .wb-roster [aria-label]')]
        .map((el) => el.getAttribute('aria-label') || '').filter((s) => /\bTeam\b/.test(s));
      return { labels: labels.slice(0, 5), aria: aria.slice(0, 5) };
    });
    assert(teamChrome.labels.length === 0 && teamChrome.aria.length === 0, `no Team visible/aria labels in Workbench chrome: ${JSON.stringify(teamChrome)}`);
    const rosterFoot = norm(await page.locator('.wb-roster-foot').innerText());
    assert(/click a creature for details below/i.test(rosterFoot) && /drag traits to swap/i.test(rosterFoot) && /Alt\+/.test(rosterFoot) && /grip reorders/i.test(rosterFoot) && !/Team/.test(rosterFoot), `roster footer explains categories + cross-slot trait swap: ${rosterFoot}`);
    const teamTabLabels = await page.locator('.teamw-tab').evaluateAll((els) => els.map((el) => (el.innerText || '').split('\n')[0].trim()));
    assert(teamTabLabels.join('|') === 'Spec & Perks|Artifact|Nether|Spell Gems|Slot Notes|Relics|Cards|Guilds|Build Notes|Acquisition' && teamTabLabels.length === 10, `Sheet categories order: ${teamTabLabels.join(' | ')}`);
    assert((await page.locator('.teamw-tab.is-active').innerText()).includes('Spec & Perks'), 'Sheet defaults to Spec & Perks first');
    assert((await page.locator('.setup').count()) === 1 && (await page.locator('.setup-row').count()) >= 10, 'Spec & Perks renders setup workspace + specialization list');
    const setupText = norm(await page.locator('.setup').innerText());
    assert(/Max normal/.test(setupText) && /Include Ascension/.test(setupText) && /Anointment/i.test(setupText), 'Spec & Perks editor shows Max normal / Include Ascension / Anointments');
    assert(!/Recommended picks/i.test(setupText) && (await page.locator('.setup').getByText(/Recommended picks/i).count()) === 0, 'Setup perks no longer show Recommended picks');
    assert(!teamTabLabels.includes('Setup') && !teamTabLabels.includes('Gear'), 'Sheet has no Setup or Gear sub-tab');
    assert((await page.locator('.wb-sheet .wb-gear-panel, .wb-sheet .wb-gear-tabs, .wb-sheet .wb-gear-bar').count()) === 0, 'Spec & Perks panel renders no inline gear panel/tabs');

    // Dock: Inspector tabs, reserved handle rail with zero overlap, collapse/expand.
    assert((await page.locator('.wb-dock').getAttribute('aria-label')) === 'Inspector', 'docked side panel defaults to Inspector');
    const inspText = norm(await page.locator('.wb-insp').innerText());
    assert(/Aegis Angel/i.test(inspText) && /Hand of Light/i.test(inspText), 'Inspector shows selected creature + trait');
    const dockTabLabels = (await page.locator('.wb-dock-tab').allInnerTexts()).map(norm);
    assert(dockTabLabels.length === 4 && dockTabLabels[0].startsWith('Inspector') && dockTabLabels.some((t) => t.startsWith('Advisor')) && dockTabLabels.some((t) => t.startsWith('Checks')) && dockTabLabels.some((t) => t.startsWith('Sources')), `dock exposes Inspector/Advisor/Checks/Sources tabs: ${dockTabLabels.join(' | ')}`);
    const handle = page.locator('.wb-dock-handle');
    assert((await handle.count()) === 1 && (await handle.getAttribute('aria-label')) === 'Hide inspector panel' && (await handle.getAttribute('aria-expanded')) === 'true', 'rail exposes single collapse handle');
    const railGeom = await page.evaluate(() => {
      const rect = (el) => { const r = el?.getBoundingClientRect(); return r ? { l: r.left, r: r.right, t: r.top, b: r.bottom, w: r.width, h: r.height } : null; };
      const inter = (a, b) => (!a || !b ? 0 : Math.max(0, Math.min(a.r, b.r) - Math.max(a.l, b.l)) * Math.max(0, Math.min(a.b, b.b) - Math.max(a.t, b.t)));
      const handleEl = document.querySelector('.wb-dock-handle');
      const dock = document.querySelector('.wb-dock');
      const panel = document.querySelector('.wb-dock-panel');
      const tabs = document.querySelector('.wb-dock-tabs');
      const body = document.querySelector('.wb-dock-body');
      const h = rect(handleEl), p = rect(panel), t = rect(tabs), b = rect(body);
      return {
        handle: h, panel: p,
        gap: p && h ? Math.round((p.l - h.r) * 10) / 10 : null,
        overlap: inter(h, p) + inter(h, t) + inter(h, b),
        width: h ? Math.round(h.w) : 0,
        margin: dock ? getComputedStyle(dock).marginLeft : '',
      };
    });
    assert(railGeom.width === 24 && railGeom.gap != null && railGeom.gap >= 0.5 && railGeom.overlap === 0 && railGeom.margin === '24px', `Inspector handle sits in a reserved 24px rail with zero panel overlap: ${JSON.stringify(railGeom)}`);
    await page.mouse.move(720, 18);
    await page.waitForTimeout(350);
    assert((await page.locator('.wb-peek').count()) === 0, 'roster hover peek closes after pointer leaves');
    const rosterWOpen = await page.locator('.wb-roster').evaluate((el) => el.getBoundingClientRect().width);
    await handle.click();
    await page.waitForTimeout(250);
    assert((await page.locator('.wb-sheet.is-dock-collapsed').count()) === 1 && (await handle.getAttribute('aria-label')) === 'Show inspector panel' && (await handle.getAttribute('aria-expanded')) === 'false', 'rail collapses to single handle');
    assert(!(await page.locator('.wb-dock-tabs').isVisible().catch(() => false)) && await page.locator('.wb-team-panel').isVisible() && (await page.locator('.teamw-tab.is-active').innerText()).includes('Spec & Perks'), 'collapsed rail hides inspector tabs while roster + categories stay visible');
    const rosterWClosed = await page.locator('.wb-roster').evaluate((el) => el.getBoundingClientRect().width);
    assert(rosterWClosed > rosterWOpen + 150, `collapsed rail widens the roster: ${Math.round(rosterWOpen)} → ${Math.round(rosterWClosed)}`);
    const collapsedGeom = await page.evaluate(() => {
      const r = (el) => { const b = el?.getBoundingClientRect(); return b ? { l: b.left, r: b.right, w: b.width } : null; };
      const h = r(document.querySelector('.wb-dock-handle'));
      const col = r(document.querySelector('.wb-roster-col'));
      return { h, col, overlap: h && col ? Math.max(0, Math.min(h.r, col.r) - Math.max(h.l, col.l)) : 0 };
    });
    assert(collapsedGeom.h && Math.round(collapsedGeom.h.w) === 24 && collapsedGeom.overlap === 0, `collapsed rail reserves 24px without overlapping roster/categories column: ${JSON.stringify(collapsedGeom)}`);
    await page.mouse.move(720, 18);
    await page.waitForTimeout(350);
    await handle.click();
    await page.waitForTimeout(250);
    assert((await page.locator('.wb-sheet.is-dock-collapsed').count()) === 0 && await page.locator('.wb-dock-tabs').isVisible(), 'rail expands back to Inspector');
    await shot(page, '10-workbench-desktop', false);

    // Remembered Sheet category + slot selection (reload, revisit, legacy gear → Artifact).
    await page.locator('.teamw-tab', { hasText: /^Nether$/ }).click();
    await page.waitForSelector('[data-team-panel="nether"]');
    await page.waitForTimeout(200);
    assert((await page.locator('.teamw-tab.is-active').innerText()).includes('Nether') && (await page.evaluate(() => localStorage.getItem('siralim.atlas.wb.teamTab'))) === 'nether', 'category selection persists to localStorage');
    const row1 = page.locator('.wb-row[data-slot-index="1"]');
    await row1.locator('.wb-row-idx').click();
    await page.waitForTimeout(250);
    assert((await row1.getAttribute('class') || '').includes('is-selected') && /Slot 02/.test(norm(await page.locator('.wb-gear-ctx').innerText())) && /Diamond Paragon/.test(norm(await page.locator('.wb-gear-ctx').innerText())) && (await page.locator('[data-team-panel="nether"]').count()) === 1, `Selecting slot 02 updates categories panel context without changing category: ${norm(await page.locator('.wb-gear-ctx').innerText()).slice(0, 120)}`);
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('.wb-row');
    await page.waitForTimeout(350);
    assert((await page.locator('.teamw-tab.is-active').innerText()).includes('Nether') && (await page.locator('[data-team-panel="nether"]').count()) === 1 && (await page.locator('.wb-gear-ctx').innerText()).includes('Slot 01'), 'remembered Nether category restores after reload with slot selection reset');
    await page.evaluate(() => localStorage.setItem('siralim.atlas.wb.teamTab', 'gear'));
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('.wb-row');
    await page.waitForTimeout(350);
    assert((await page.locator('.teamw-tab.is-active').innerText()).includes('Artifact') && (await page.locator('[data-team-panel="artifact"]').count()) === 1, 'legacy stored gear category migrates to Artifact');
    await page.locator('.wb-row[data-slot-index="0"] .wb-row-idx').click();
    await page.waitForTimeout(200);

    // Artifact order + flattened gear categories (no inner Artifact | Nether | Spell Gems | Notes tab bar).
    const artLabels = (await page.locator('.wb-artslot-label').allInnerTexts()).map(norm);
    assert(artLabels.join('|') === 'Stat Slot I|Stat Slot II|Stat Slot III|Trick Slot I|Trick Slot II|Trait Slot|Spell Slot|Nether Slot', `Artifact fields render stats → tricks → trait → spell → nether: ${artLabels.join(' | ')}`);
    assert((await page.locator('.wb-gear-panel [role="tablist"], [data-gear-tab]').count()) === 0, 'flattened gear categories have no inner gear sub-tab bar');
    const gearCtx = norm(await page.locator('.wb-gear-ctx').innerText());
    assert(/Slot 01/.test(gearCtx) && /Aegis Angel/.test(gearCtx), `gear action row shows compact Slot/creature context: ${gearCtx.slice(0, 120)}`);
    assert((await page.locator('.wb-gear-actions button', { hasText: 'Copy gear' }).count()) === 1 && (await page.locator('.wb-gear-actions button', { hasText: 'Paste gear' }).count()) === 1 && (await page.locator('.wb-gear-actions .wb-slot-menu-btn').count()) === 1, 'gear action row keeps Copy gear / Paste gear / Slot menu');

    // Select slot 2, open primary creature picker on Sheet: click previews only, Use applies, Enter/Esc never add.
    await page.locator('.wb-row[data-slot-index="1"] .wb-row-idx').click();
    await page.waitForTimeout(250);
    assert(/Diamond Paragon/i.test(norm(await page.locator('.wb-insp-title').innerText())), 'selecting slot 2 updates Inspector');
    await row1.locator('.wb-tslot[data-trait-slot="innate"]').click();
    await page.waitForSelector('.dp.wb-dock-picker');
    await page.waitForTimeout(300);
    assert((await page.locator('.picker-modal').count()) === 0 && (await page.locator('.wb-dock').getAttribute('aria-label')) === 'Docked picker', 'picker opens docked in panel, not modal');
    assert((await page.locator('.dp-title').innerText()).includes('Replace Diamond Paragon'), `picker header names slot: ${await page.locator('.dp-title').innerText()}`);
    assert((await page.locator('.dp-back').count()) === 1 && (await page.locator('.dp-use').count()) === 1 && (await page.locator('.dp-use-next').count()) === 1, 'creature picker exposes Back + Use + Use & next');
    const dpSearch = page.locator('.dp-search input');
    await dpSearch.fill('Abomination Brute');
    await page.waitForTimeout(350);
    assert((await page.locator('.dp-list .dp-row').count()) === 1, 'picker search narrows to one creature');
    await dpSearch.press('Enter');
    await page.waitForTimeout(200);
    assert((await page.locator('.dp.wb-dock-picker').count()) === 1 && (await readStoredBuild(page, buildId))?.party[1].creatureId === 'creature:diamond-paragon', 'Enter in picker search never applies or closes');
    await dpSearch.press('Escape');
    await page.waitForTimeout(200);
    assert((await page.locator('.dp.wb-dock-picker').count()) === 1 && (await dpSearch.inputValue()) === '', 'Esc clears picker search first and keeps picker open');
    await dpSearch.fill('Abomination Brute');
    await page.waitForTimeout(350);
    const abomRow = page.locator('.dp-list .dp-row').first();
    await abomRow.click();
    await page.waitForTimeout(250);
    assert((await page.locator('.dp.wb-dock-picker').count()) === 1 && (await readStoredBuild(page, buildId))?.party[1].creatureId === 'creature:diamond-paragon', 'clicking a picker row only pins the preview (picker stays open, build unchanged)');
    assert(/Abomination Brute/.test(norm(await page.locator('.dp-preview .dp-preview-name').innerText())), 'clicked row updates pinned preview');
    await abomRow.hover();
    await page.waitForSelector('.wb-pick-peek');
    const peekText = norm(await page.locator('.wb-pick-peek').innerText());
    assert((await page.locator('.wb-pick-peek').getAttribute('role')) === 'tooltip' && /Abomination Brute/.test(peekText) && /Flesh Rot/.test(peekText) && /After an enemy is afflicted/.test(peekText), `hover card shows hovered creature trait text: ${peekText.slice(0, 160)}`);
    await page.locator('.dp-use').click();
    await waitStored(page, buildId, "b.party[1].creatureId === 'creature:abomination-brute'");
    await page.waitForSelector('.dp.wb-dock-picker', { state: 'detached' });
    await page.waitForTimeout(250);
    assert(/Abomination Brute/.test(norm(await row1.innerText())), 'Use applies picker and updates roster row');
    assert(new URL(page.url()).hash === `#/build/${MAIN_BUILD.id}` && (await page.locator('.build-nav-tab.is-active').allInnerTexts()).map(norm).join('|') === 'Sheet' && (await page.locator('[data-team-panel="artifact"]').count()) === 1, 'docked picker Use returns to the same Artifact category on Sheet');
    await page.keyboard.press('Control+z');
    await waitStored(page, buildId, "b.party[1].creatureId === 'creature:diamond-paragon'");
    await page.waitForTimeout(250);

    // Fusion picker: previews partner and Use & next applies + advances to next unfused slot.
    await row0.locator('.wb-tslot[data-trait-slot="fused"]').click();
    await page.waitForSelector('.dp.wb-dock-picker');
    assert((await page.locator('.dp-title').innerText()).includes('Fusion partner for Aegis Angel'), `fusion picker opens for slot 01: ${await page.locator('.dp-title').innerText()}`);
    await page.locator('.dp-search input').fill('Abomination Brute');
    await page.waitForTimeout(350);
    await page.locator('.dp-list .dp-row').first().click();
    await page.waitForTimeout(200);
    assert((await page.locator('.dp-preview.is-fusion').count()) === 1 && /Abomination Brute/.test(norm(await page.locator('.dp-preview .dp-preview-name').innerText())), 'fusion picker pins partner preview');
    assert(norm(await page.locator('.dp-use').innerText()).includes('Use partner'), 'fusion picker labels apply action Use partner');
    await page.locator('.dp-use-next').click();
    await waitStored(page, buildId, "b.party[0].fusionId === 'creature:abomination-brute'");
    await page.waitForTimeout(350);
    assert((await page.locator('.dp.wb-dock-picker').count()) === 1 && (await page.locator('.dp-title').innerText()).includes('Fusion partner for Diamond Paragon'), 'Use & next applies partner and advances to next unfused slot');
    await page.locator('.dp-back').click();
    await page.waitForSelector('.dp.wb-dock-picker', { state: 'detached' });
    await page.keyboard.press('Control+z');
    await waitStored(page, buildId, "b.party[0].fusionId === null");
    await page.waitForTimeout(200);

    // Sheet Artifact trait picker stays on Sheet: Esc closes filters first, click pins preview, Use adds, Undo reverts.
    await row0.locator('.wb-tslot[data-trait-slot="artifact"]').click();
    await page.waitForSelector('.dp.wb-dock-picker');
    await page.locator('.dp-filters-btn').click();
    await page.waitForSelector('.dp-filter-overlay');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
    assert((await page.locator('.dp-filter-overlay').count()) === 0 && (await page.locator('.dp.wb-dock-picker').count()) === 1, 'Esc closes picker filters first and keeps picker open');
    await page.locator('.dp-search input').fill('Flesh Rot');
    await page.waitForTimeout(350);
    const fleshRow = page.locator('.dp-list .dp-row', { hasText: 'Flesh Rot' }).first();
    await fleshRow.click();
    await page.waitForTimeout(200);
    assert((await page.locator('.dp.wb-dock-picker').count()) === 1 && /Flesh Rot/.test(norm(await page.locator('.dp-preview .dp-preview-name').innerText())), 'artifact trait click pins preview without closing');
    await page.locator('.dp-use').click();
    await waitStored(page, buildId, '!!b.party[0].artifactTraitId');
    await page.waitForSelector('.dp.wb-dock-picker', { state: 'detached' });
    await page.waitForTimeout(250);
    assert(new URL(page.url()).hash === `#/build/${MAIN_BUILD.id}` && (await page.locator('.build-nav-tab.is-active').allInnerTexts()).map(norm).join('|') === 'Sheet' && /Flesh Rot/i.test(norm(await row0.locator('.wb-tslot[data-trait-slot="artifact"]').innerText())), 'Artifact trait picker applies and stays on Sheet');
    await page.keyboard.press('Control+z');
    await waitStored(page, buildId, 'b.party[0].artifactTraitId === null');
    await page.waitForTimeout(200);

    // Trait Alt+Arrow swap between same-kind slots with Undo.
    await row0.locator('.wb-tslot[data-trait-slot="innate"]').focus();
    await page.keyboard.press('Alt+ArrowDown');
    await waitStored(page, buildId, "b.party[0].creatureId === 'creature:diamond-paragon' && b.party[1].creatureId === 'creature:aegis-angel'");
    await page.waitForTimeout(250);
    assert(/Diamond Paragon/.test(norm(await row0.innerText())) && /Aegis Angel/.test(norm(await row1.innerText())), 'Alt+ArrowDown swaps same-kind innate traits between adjacent slots');
    assert((await page.locator('.wb-toast').count()) === 1 && /Swapped creatures/.test(norm(await page.locator('.wb-toast').innerText())), `swap notice + Undo: ${norm(await page.locator('.wb-toast').innerText())}`);
    await page.keyboard.press('Control+z');
    await waitStored(page, buildId, "b.party[0].creatureId === 'creature:aegis-angel' && b.party[1].creatureId === 'creature:diamond-paragon'");
    await page.waitForTimeout(250);

    // Header spec chip -> Sheet · Spec & Perks category (no Team mode/navigation).
    await page.locator('.wb-spec-chip').click();
    await page.waitForSelector('.setup');
    await page.waitForTimeout(200);
    assert(new URL(page.url()).hash === `#/build/${MAIN_BUILD.id}` && (await page.locator('.build-nav-tab.is-active').allInnerTexts()).map(norm).join('|') === 'Sheet' && (await page.locator('.teamw-tab.is-active').innerText()).includes('Spec & Perks'), 'spec chip opens Sheet Spec & Perks category without leaving /build/:id');

    // Flattened top-level categories: Nether, Spell Gems (picker stays in category), Slot Notes, Relics, Cards, Guilds, Build Notes.
    await page.locator('.teamw-tab', { hasText: /^Nether$/ }).click();
    await page.waitForSelector('[data-team-panel="nether"]');
    await page.waitForTimeout(200);
    const netherPane = norm(await page.locator('[data-team-panel="nether"]').innerText());
    assert(/Nether Stone/.test(netherPane) && /Plan a Nether Stone/.test(netherPane) && /extra Spell Gem slot/i.test(netherPane), `Nether top-level category renders Nether Stone editor: ${netherPane.slice(0, 180)}`);

    await page.locator('.teamw-tab', { hasText: /^Spell Gems$/ }).click();
    await page.waitForSelector('[data-team-panel="gems"]');
    await page.waitForTimeout(200);
    const gemPaneText = norm(await page.locator('[data-team-panel="gems"]').innerText());
    assert(/3 Spell Gem slots/.test(gemPaneText) && /3 base/.test(gemPaneText) && (await page.locator('[data-team-panel="gems"] .wb-gem').count()) === 3, `Spell Gems top-level category shows capacity + 3 gem cards: ${gemPaneText.slice(0, 160)}`);
    const gemSpellBefore = await page.evaluate((id) => {
      const list = JSON.parse(localStorage.getItem('siralim-atlas.builds.v1') || '[]');
      return list.find((b) => b.id === id)?.party?.[0]?.gems?.[0]?.spellId ?? null;
    }, buildId);
    await page.locator('[data-team-panel="gems"] .wb-gem').first().locator('button.wb-pickbtn, button.btn-secondary').first().click();
    await page.waitForSelector('.dp.wb-dock-picker');
    assert(new URL(page.url()).hash === `#/build/${MAIN_BUILD.id}` && (await page.locator('.teamw-tab.is-active').innerText()).includes('Spell Gems'), 'Spell Gem picker stays in the Spell Gems category on Sheet');
    await page.locator('.dp-list .dp-row:not(.is-selected)').first().click();
    await page.waitForTimeout(200);
    assert((await page.locator('.dp.wb-dock-picker').count()) === 1 && (await page.evaluate((id) => {
      const list = JSON.parse(localStorage.getItem('siralim-atlas.builds.v1') || '[]');
      return list.find((b) => b.id === id)?.party?.[0]?.gems?.[0]?.spellId ?? null;
    }, buildId)) === gemSpellBefore, 'Spell Gem picker row click previews without applying');
    await page.locator('.dp-use').click();
    await page.waitForSelector('.dp.wb-dock-picker', { state: 'detached' });
    await page.waitForTimeout(250);
    assert((await page.locator('.teamw-tab.is-active').innerText()).includes('Spell Gems') && (await page.locator('[data-team-panel="gems"]').count()) === 1, 'Gear picker Use returns to the same Spell Gems category');
    await waitStored(page, buildId, gemSpellBefore
      ? `b.party[0].gems[0].spellId !== ${JSON.stringify(gemSpellBefore)} && !!b.party[0].gems[0].spellId`
      : '!!b.party[0].gems[0].spellId');
    await page.keyboard.press('Control+z');
    await waitStored(page, buildId, `b.party[0].gems[0].spellId === ${JSON.stringify(gemSpellBefore)}`);
    await page.waitForTimeout(150);

    await page.locator('.teamw-tab', { hasText: /^Slot Notes$/ }).click();
    await page.waitForSelector('[data-team-panel="slotNotes"]');
    await page.waitForTimeout(150);
    assert((await page.locator('[data-team-panel="slotNotes"] .wb-notes').count()) === 1 && /slot notes print in the playbook/i.test(norm(await page.locator('[data-team-panel="slotNotes"]').innerText())), 'Slot Notes top-level category renders slot note editor');

    await page.locator('.teamw-tab', { hasText: 'Relics' }).click();
    await page.waitForSelector('[data-team-panel="relics"]');
    await page.waitForTimeout(150);
    assert((await page.locator('[data-team-panel="relics"] .teamw-relic').count()) >= 1 && (await page.locator('.wb-team-panel .teamw-summary').count()) === 1 && (await page.locator('[data-team-panel="relics"] button', { hasText: 'Add Relic' }).count()) === 1, 'Relics category lists planned relics under Build summary');

    await page.locator('.teamw-tab', { hasText: 'Cards' }).click();
    await page.waitForSelector('[data-team-panel="cards"]');
    await page.waitForTimeout(150);
    assert((await page.locator('.wb-team-panel .teamw-summary').count()) === 1 && (await page.locator('[data-team-panel="cards"] .teamw-card-set').count()) >= 1, 'Cards category shows targeted card sets under Build summary');

    await page.locator('.teamw-tab', { hasText: 'Guilds' }).click();
    await page.waitForSelector('[data-team-panel="guilds"]');
    await page.waitForTimeout(150);
    assert((await page.locator('[data-team-panel="guilds"] .teamw-guild').count()) === 5 && (await page.locator('[data-team-panel="guilds"] button', { hasText: 'Max to 50' }).count()) === 1, 'Guilds category lists all guilds + Max to 50');

    await page.locator('.teamw-tab', { hasText: 'Build Notes' }).click();
    await page.waitForSelector('[data-team-panel="notes"]');
    await page.waitForTimeout(150);
    assert((await page.locator('[data-team-panel="notes"] .teamw-notes').count()) === 1 && (await page.locator('[data-team-panel="notes"] .teamw-notes').inputValue()) === MAIN_BUILD.notes && (await page.locator('.wb-team-panel .teamw-summary').count()) === 1, 'Build Notes category keeps strategy textarea + Build summary');

    // Acquisition checklist: header button modal + embedded category, persisted ticks, hide done, reset.
    await page.locator('.teamw-tab', { hasText: 'Acquisition' }).click();
    await page.waitForSelector('[data-team-panel="acquisition"]');
    await page.waitForTimeout(200);
    const acqStart = norm(await page.locator('.wb-acq-btn').innerText());
    const acqTotalMatch = acqStart.match(/^Acquisition\s+0\/(\d+)$/);
    assert(acqTotalMatch, `header Acquisition button shows 0/total count: ${acqStart}`);
    const acqTotal = Number(acqTotalMatch[1]);
    assert(acqTotal >= 10 && (await page.locator('.wb-acq-btn').getAttribute('aria-haspopup')) === 'dialog' && (await page.locator('.wb-acq-btn').getAttribute('aria-expanded')) === 'false', `Acquisition header trigger exposes dialog + done/total: ${acqStart}`);
    const embeddedAcq = page.locator('[data-team-panel="acquisition"] .acq-panel');
    assert((await embeddedAcq.count()) === 1 && /0\/\d+ done/.test(norm(await embeddedAcq.locator('.acq-progress-count').innerText())) && (await embeddedAcq.locator('.acq-progress-count').innerText()).includes(`0/${acqTotal}`), 'embedded Acquisition category renders checklist progress');
    await page.locator('.wb-acq-btn').click();
    await page.waitForSelector('.acq-modal');
    await page.waitForTimeout(200);
    assert(norm(await page.locator('.acq-modal .modal-title').innerText()) === 'Acquisition checklist', 'Acquisition header opens checklist modal');
    const acqModal = page.locator('.acq-modal');
    const acqTabs = (await acqModal.locator('.acq-tab').allInnerTexts()).map(norm);
    assert(acqTabs.length === 2 && acqTabs[0].startsWith('Route') && acqTabs[1].startsWith('Shopping list'), `Acquisition modal has Route/Shopping list tabs: ${acqTabs.join(' | ')}`);
    assert(/0\/\d+ done/.test(norm(await acqModal.locator('.acq-progress-count').innerText())) && /0%/.test(norm(await acqModal.locator('.acq-progress-pct').innerText())) && (await acqModal.locator('[role="progressbar"]').count()) === 1, 'Acquisition modal shows done/total, percent + progressbar');
    assert((await acqModal.locator('.acq-source').count()) >= 1 && (await acqModal.locator('details.acq-details').count()) >= 1, 'Acquisition modal exposes source-claim disclosure');
    await acqModal.locator('.acq-view .acq-check').first().click();
    await page.waitForTimeout(250);
    assert(norm(await acqModal.locator('.acq-progress-count').innerText()).includes(`1/${acqTotal}`) && (await acqModal.locator('.acq-row.is-done').count()) === 1 && norm(await page.locator('.wb-acq-btn').innerText()).includes(`1/${acqTotal}`), 'After printing ticks, Acquisition modal + header stay in sync');
    await acqModal.locator('.acq-tab', { hasText: 'Shopping list' }).click();
    await page.waitForTimeout(200);
    await acqModal.locator('.acq-view .acq-check').first().click();
    await page.waitForTimeout(250);
    assert(norm(await acqModal.locator('.acq-progress-count').innerText()).includes(`2/${acqTotal}`) && (await acqModal.locator('.acq-shop-group').count()) >= 1, 'Shopping list tab ticks items and updates total progress');
    await acqModal.locator('.acq-tab', { hasText: /^Route/ }).click();
    await page.waitForTimeout(200);
    await acqModal.locator('.acq-toggle-done').click();
    await page.waitForTimeout(200);
    assert(norm(await acqModal.locator('.acq-toggle-done').innerText()) === 'Show done' && (await acqModal.locator('.acq-view .acq-row.is-done').count()) === 0, 'Hide done hides ticked rows and toggles to Show done');
    await acqModal.locator('.acq-toggle-done').click();
    await page.waitForTimeout(200);
    assert(norm(await acqModal.locator('.acq-toggle-done').innerText()) === 'Hide done' && (await acqModal.locator('.acq-view .acq-row.is-done').count()) === 1, 'Show done restores ticked rows');
    await page.locator('.acq-modal button[aria-label="Close dialog"]').click();
    await page.waitForSelector('.acq-modal', { state: 'detached' });
    assert(norm(await page.locator('.wb-acq-btn').innerText()).includes(`2/${acqTotal}`), 'header Acquisition count updates after closing modal');
    const acqKey = `atlas.acquisition.progress.${encodeURIComponent(MAIN_BUILD.id)}.v1`;
    const acqStored1 = await readStorageJson(page, acqKey);
    assert(acqStored1 && acqStored1.version === 1 && acqStored1.progress.steps.length === 1 && acqStored1.progress.shop.length === 1 && typeof acqStored1.contentHash === 'string', `Acquisition ticks persist with version/fingerprint: ${JSON.stringify(acqStored1).slice(0, 180)}`);
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('.wb-row');
    await page.waitForTimeout(400);
    assert((await page.locator('.teamw-tab.is-active').innerText()).includes('Acquisition') && (await page.locator('[data-team-panel="acquisition"] .acq-progress-count').innerText()).includes(`2/${acqTotal}`) && norm(await page.locator('.wb-acq-btn').innerText()).includes(`2/${acqTotal}`), 'Acquisition embedded category + header counts restore after reload');
    await page.locator('[data-team-panel="acquisition"] .acq-view .acq-check:not(.is-done)').first().click();
    await page.waitForTimeout(250);
    assert(norm(await page.locator('.wb-acq-btn').innerText()).includes(`3/${acqTotal}`) && (await page.locator('[data-team-panel="acquisition"] .acq-progress-count').innerText()).includes(`3/${acqTotal}`), 'Ticking embedded Acquisition category syncs header button count');
    await page.locator('.wb-acq-btn').click();
    await page.waitForSelector('.acq-modal');
    await page.waitForTimeout(200);
    assert((await page.locator('.acq-modal .acq-progress-count').innerText()).includes(`3/${acqTotal}`), 'Header modal opens with ticks synced from embedded category');
    await page.locator('.acq-modal button[aria-label="Close dialog"]').click();
    await page.waitForSelector('.acq-modal', { state: 'detached' });
    await page.locator('[data-team-panel="acquisition"] .acq-reset').click();
    await page.waitForTimeout(300);
    assert(norm(await page.locator('.wb-acq-btn').innerText()).includes(`0/${acqTotal}`) && (await page.locator('[data-team-panel="acquisition"] .acq-progress-count').innerText()).includes(`0/${acqTotal}`) && (await page.evaluate((k) => localStorage.getItem(k), acqKey)) === null, 'Reset clears Acquisition ticks and removes storage key');

    // Spell Gem capacity from real perks/traits (Animator + Animatus + Gray Matter rank 3 + Nether 1 = 7), overflow + quick remove + Undo, perk-aware advice.
    await gotoRoute(page, `/build/${GEM_BUILD.id}`);
    await page.waitForSelector('.wb-row');
    await page.waitForTimeout(400);
    await page.locator('.teamw-tab', { hasText: /^Spell Gems$/ }).click();
    await page.waitForSelector('[data-team-panel="gems"]');
    await page.waitForTimeout(200);
    const gemExplain = norm(await page.locator('.wb-gems-explain').innerText());
    assert(/7 Spell Gem slots/.test(gemExplain) && /3 base/.test(gemExplain) && /\+1 Nether Stone/.test(gemExplain) && /\+3 Gray Matter \(Animator\)/.test(gemExplain) && (await page.locator('.wb-gem').count()) === 7 && (await page.locator('.wb-gem.is-over-capacity').count()) === 0, `Animatus capacity shows base + Nether + Gray Matter = 7 slots: ${gemExplain}`);
    await page.locator('.wb-dock-tab', { hasText: 'Checks' }).click();
    await page.waitForTimeout(300);
    const checksScopes = norm(await page.locator('.wb-check-filters').first().innerText());
    assert(/\bBuild\b/.test(checksScopes) && !/\bTeam\b/.test(checksScopes), `Checks scope filter reads Build (no Team): ${checksScopes}`);
    const checksClean = norm(await page.locator('.wb-dock-body').innerText());
    assert(!/Spell Gems listed, but only/.test(checksClean) && !/choose.*fusion partner/i.test(checksClean) && !/fusion partner/i.test(checksClean), `GEM_BUILD Checks has no gem overflow or bogus fusion-partner warning: ${checksClean.slice(0, 200)}`);
    await page.locator('.wb-dock-tab', { hasText: 'Advisor' }).click();
    await page.waitForTimeout(300);
    const advScopes = norm(await page.locator('.adv-filters').first().innerText());
    assert(/Build/.test(advScopes) && !/\bTeam\b/.test(advScopes), `Advisor scope filter reads Build (no Team): ${advScopes}`);
    const advClean = norm(await page.locator('.wb-dock-body').innerText());
    assert(!/choose.*fusion partner/i.test(advClean) && !/Fix fusion setup/i.test(advClean) && !/\bTeam\b/.test(advClean), 'Animatus/Endowment gets no bogus choose-fusion warning in Advisor');
    await page.locator('.wb-dock-tab', { hasText: 'Sources' }).click();
    await page.waitForTimeout(300);
    const sourceRoles = (await page.locator('.wb-source-role').allInnerTexts()).map((t) => norm(t).toLowerCase());
    const srcOrder = ['creature', 'innate trait', 'stat slot i', 'trick slot i', 'artifact trait slot', 'artifact spell slot', 'nether stone · trait 1', 'nether stone · spell 1'];
    assert(srcOrder.every((role, i) => sourceRoles[i] === role) && sourceRoles.some((r) => r.startsWith('gem ')), `Sources follow Artifact order stats → tricks → trait → spell → nether → gems: ${sourceRoles.slice(0, 12).join(' | ')}`);
    await page.locator('.teamw-tab', { hasText: /^Spell Gems$/ }).click();
    await page.waitForSelector('[data-team-panel="gems"]');
    await page.waitForTimeout(200);
    await page.locator('.wb-gem .wb-gem-act').first().click();
    await page.waitForTimeout(350);
    assert((await page.locator('.wb-gem').count()) === 8 && (await page.locator('.wb-gem.is-over-capacity').count()) === 1 && /over capacity/i.test(norm(await page.locator('.wb-gem.is-over-capacity').innerText())) && /8 gems, but only 7 Spell Gem slots/i.test(norm(await page.locator('[data-team-panel="gems"] .wb-hint.is-warn').innerText())), 'Duplicating a gem creates an overflow gem past the 7-slot capacity with warning');
    assert(/now lists 8 gems for 7 slots/.test(norm(await page.locator('.wb-toast').innerText())) && /Undo/.test(norm(await page.locator('.wb-toast').innerText())), `Quick duplicate toast reports overflow with Undo: ${norm(await page.locator('.wb-toast').innerText()).slice(0, 140)}`);
    await page.locator('.wb-dock-tab', { hasText: 'Checks' }).click();
    await page.waitForTimeout(300);
    const overflowChecks = norm(await page.locator('.wb-dock-body').innerText());
    assert(/8 Spell Gems listed, but only 7 slots are available/.test(overflowChecks) && /base 3; Nether Stone .* \+1, Gray Matter \(Animator\).* \+3/.test(overflowChecks), `Checks flags gem overflow with real capacity breakdown: ${overflowChecks.slice(0, 260)}`);
    await page.locator('.teamw-tab', { hasText: /^Spell Gems$/ }).click();
    await page.waitForSelector('.wb-gem.is-over-capacity');
    await page.waitForTimeout(150);
    assert((await page.locator('.wb-gem.is-over-capacity .wb-gem-remove').count()) === 1, 'Overflow gem exposes quick remove button');
    await page.locator('.wb-gem.is-over-capacity .wb-gem-remove').click();
    await page.waitForTimeout(300);
    assert((await page.locator('.wb-gem').count()) === 7 && (await page.locator('.wb-gem.is-over-capacity').count()) === 0 && /Removed Gem 8 from Slot 01/.test(norm(await page.locator('.wb-toast').innerText())), 'Quick remove deletes the overflow gem back to 7 slots');
    await page.locator('.wb-toast-undo').click();
    await page.waitForTimeout(300);
    assert((await page.locator('.wb-gem').count()) === 8 && (await page.locator('.wb-gem.is-over-capacity').count()) === 1, 'Undo restores the quick-removed gem');

    // Perk-aware advice control: another creature with a real self-fusion error still gets fusion advice.
    await gotoRoute(page, `/build/${BAD_FUSION_BUILD.id}`);
    await page.waitForSelector('.wb-row');
    await page.waitForTimeout(350);
    await page.locator('.wb-dock-tab', { hasText: 'Checks' }).click();
    await page.waitForTimeout(300);
    const badChecks = norm(await page.locator('.wb-dock-body').innerText());
    assert(/Slot 2: a creature cannot be fused with itself/.test(badChecks) && /Choose fusion partner/.test(badChecks), 'Other creature self-fusion error still appears in Checks with Choose fusion partner');
    await page.locator('.wb-dock-tab', { hasText: 'Advisor' }).click();
    await page.waitForTimeout(300);
    const badAdvice = norm(await page.locator('.wb-dock-body').innerText());
    assert(/Fix fusion setup in Slot 2/.test(badAdvice) && /Choose fusion partner/.test(badAdvice), 'Advisor still offers a fusion fix for another creature real fusion error');

    // Trait no-stack warnings live in Inspector/Checks (not Synergy); Inspector Swap with handles cross-kind swaps with Undo.
    await gotoRoute(page, `/build/${WARN_BUILD.id}`);
    await page.waitForSelector('.wb-row');
    await page.waitForTimeout(300);
    assert((await page.locator('.wb-synergy, .wb-syn-matrix').count()) === 0 && !/party synergy/i.test(norm(await page.locator('.wb-sheet').innerText())), 'Sheet has no Party synergy matrix on warning build');
    const warnInsp = norm(await page.locator('.wb-insp-nostack-note').innerText());
    assert(/does not stack/i.test(warnInsp) && /Slot 02/.test(warnInsp), `Inspector shows does-not-stack peer note for duplicate trait: ${warnInsp}`);
    await page.locator('.wb-dock-tab', { hasText: 'Checks' }).click();
    await page.waitForTimeout(250);
    const warnChecks = norm(await page.locator('.wb-dock-body').innerText());
    assert(/Diamond Attunement does not stack/i.test(warnChecks) && /2 slots \(Innate, Artifact Trait\)/.test(warnChecks), `Checks lists duplicate non-stacking trait warning: ${warnChecks.slice(0, 220)}`);
    await page.locator('.wb-dock-tab', { hasText: 'Inspector' }).click();
    await page.waitForTimeout(200);
    await page.locator('.wb-insp-trait-tab', { hasText: 'Innate' }).click();
    await page.waitForTimeout(200);
    const crossChip = page.locator('.wb-insp-swap-chip').filter({ has: page.locator('.wb-insp-swap-kind') }).first();
    assert((await crossChip.count()) === 1 && /fused|artifact/i.test(await crossChip.getAttribute('aria-label') || ''), 'Inspector Swap with exposes a valid cross-kind destination chip');
    await crossChip.click();
    await waitStored(page, WARN_BUILD.id, "b.party[0].creatureId === 'creature:abomination-brute' && b.party[0].fusionId === 'creature:diamond-paragon'");
    await page.waitForTimeout(250);
    const swapToast = norm(await page.locator('.wb-toast').innerText());
    assert(/Swapped/i.test(swapToast) && /Undo/i.test(swapToast), `cross-kind innate↔fused swap shows Undo toast: ${swapToast}`);
    await page.keyboard.press('Control+z');
    await waitStored(page, WARN_BUILD.id, "b.party[0].creatureId === 'creature:diamond-paragon' && b.party[0].fusionId === 'creature:abomination-brute'");
    await page.waitForTimeout(200);
    await assertNoStaleCopy(page, 'Workbench');
    await assertNoNativeTitles(page, 'Workbench');
    await assertFontFloor(page, 'Workbench');
    await context.close();

    // Glossary/InfoTip hover persistence + clickable Codex deep link from an open hover popup.
    {
      const { context: tctx, page: tp } = await newPage(
        { width: 1440, height: 1000 },
        { seedBuilds: [GEM_BUILD], seedStorage: { 'siralim.atlas.wb.teamTab': 'artifact' } },
      );
      await gotoRoute(tp, `/build/${GEM_BUILD.id}`);
      await tp.waitForSelector('.wb-row');
      await tp.waitForTimeout(450);
      await tp.locator('.wb-cost-pill').hover();
      const costPopup = tp.locator('.info-tip-pop').filter({ hasText: 'Artifact cost & Brimstone' }).first();
      await costPopup.waitFor({ timeout: 4000 });
      const costBox = await costPopup.boundingBox();
      assert(costBox && costBox.width > 100, 'Artifact cost hover dialog opens');
      await tp.mouse.move(costBox.x + costBox.width / 2, costBox.y + costBox.height / 2, { steps: 8 });
      await tp.waitForTimeout(500);
      assert(await costPopup.isVisible(), 'Artifact cost tooltip stays open when pointer moves onto popup');
      await tp.keyboard.press('Escape');
      await tp.waitForTimeout(200);
      assert((await tp.locator('.info-tip-pop').count()) === 0, 'Escape closes hover tooltip');
      await tp.locator('.wb-tier-term').hover();
      const gloss = tp.locator('.info-tip-pop.gloss-tip').first();
      await gloss.waitFor({ timeout: 4000 });
      const glossBox = await gloss.boundingBox();
      assert(glossBox && glossBox.width > 100, 'Glossary term hover opens its tooltip');
      await tp.mouse.move(glossBox.x + glossBox.width / 2, glossBox.y + glossBox.height * 0.6, { steps: 8 });
      await tp.waitForTimeout(500);
      assert(await gloss.isVisible(), 'Glossary tooltip stays open when moving onto popup');
      const codexLink = gloss.locator('a.gloss-tip-link.is-primary');
      assert(/Open in Codex/i.test(norm(await codexLink.innerText())), `Glossary tooltip exposes Open in Codex link: ${norm(await codexLink.innerText())}`);
      await codexLink.click();
      await tp.waitForSelector('.codex-drawer', { timeout: 8000 });
      await tp.waitForTimeout(300);
      assert(/#\/codex\?.*entry=term%3Aartifact-tier/.test(tp.url()) && /Artifact Tier/i.test(norm(await tp.locator('.codex-drawer').innerText())), `Open in Codex link clicked from hover popup opens the Codex entry: ${tp.url().split('#')[1]}`);
      await tctx.close();
    }
    ok('Workbench v4.2.2: 5-tab workspace rail Sheet/Numbers/Optimize/Upgrade/Playbook (no Team tab, ?mode=team canonicalizes to Sheet, Submit in Build actions menu), Sheet roster 6 rows + bottom categories (Spec & Perks/Artifact/Nether/Spell Gems/Slot Notes/Relics/Cards/Guilds/Build Notes/Acquisition), no Synergy matrix/Team labels, remembered category across reload + legacy gear→Artifact, Inspector handle reserved 24px rail zero overlap + collapse, compact gear actions/no inner tab strip, docked picker Back/Use/Use & next + previews + hover peek + alt-arrow swap, Artifact order stats→tricks→trait→spell→nether & Sources order, Acquisition modal/embedded Route+Shopping tabs + persistent ticks/hide done/reset, 7-slot Animatus capacity (base+Nether+Gray Matter) + duplicate overflow Checks breakdown + quick remove/Undo, no bogus fusion warning with Endowment while self-fusion still gets advice, Inspector Swap with + Undo, no-stack warnings in Inspector/Checks, glossary hover persistence + Open in Codex deep link, 11px floor + 0 native titles');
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
    assert(!/dummy/i.test(norm(await sourceChip.innerText())), `fresh Numbers default is a real library scenario (not Training Dummy): ${norm(await sourceChip.innerText())}`);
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
    assert(ctxMeta.includes('20 turns') && /Benchmark/.test(ctxMeta), `context meta shows default horizon 20 + benchmark gear: ${ctxMeta}`);
    assert((await page.locator('.numbers-hero-tile').count()) === 4, 'Numbers shows four hero StatTiles');
    const heroLabels = (await page.locator('.numbers-hero-tile .obs-tile-label').allInnerTexts()).map((t) => norm(t).toLowerCase());
    assert(heroLabels.some((l) => /damage/.test(l)) && heroLabels.some((l) => /turns to clear/.test(l)) && heroLabels.some((l) => /survivability/.test(l)) && heroLabels.some((l) => /consistency/.test(l)), `hero tiles cover damage/turns to clear/survivability/consistency: ${heroLabels.join(' | ')}`);
    assert((await page.locator('.numbers-objective-scope').count()) === 1 && norm(await page.locator('.numbers-objective-scope').innerText()) === 'Expected run', 'Numbers objective chip is labelled Expected run');
    const numbersFoot = (await page.locator('.numbers-foot-links a').allInnerTexts()).map(norm);
    assert(numbersFoot.join('|') === 'Optimize|Playbook', `Numbers footer links Optimize/Playbook only (duplicate Compare removed): ${numbersFoot.join(' | ')}`);
    assert((await page.locator('.numbers-tl-strip').count()) === 1 && /events? .*turn/.test(norm(await page.locator('.numbers-tl-strip-meta').innerText())), 'sequence strip shows event/turn counts');
    await page.locator('.numbers-tl-open-btn').click();
    await page.waitForSelector('.numbers-replay-tab .replay-panel', { timeout: 10000 });
    await page.waitForTimeout(250);
    assert((await page.locator('#numbers-tab-tab-replay').getAttribute('aria-selected')) === 'true' && Number(await page.locator('.numbers-replay-tab .replay-panel').getAttribute('data-beats')) > 0, 'Open replay switches to Replay tab with events');
    const firstOutcome = page.locator('.numbers-replay-tab .replay-outcome');
    assert((await firstOutcome.count()) === 1 && (await firstOutcome.getAttribute('role')) === 'status', 'Numbers replay shows persistent outcome banner');
    const firstOutcomeText = norm(await firstOutcome.innerText());
    assert(/^(CLEARED|FAILED|WIPED)/.test(firstOutcomeText) && /turns?/.test(firstOutcomeText) && /deaths?/.test(firstOutcomeText) && /Enemy HP/.test(firstOutcomeText) && /Expected run/.test(firstOutcomeText), `Numbers replay outcome banner: ${firstOutcomeText.slice(0, 180)}`);
    await page.locator('#numbers-tab-tab-breakdown').click();
    await page.waitForTimeout(300);

    const tabs = page.locator('.numbers-tabsbar .obs-tab');
    assert((await tabs.count()) === 5, 'Numbers has 5 tabs: Breakdown/Replay/Log/Advisor/Coverage');
    assert((await page.locator('#numbers-tab-tab-breakdown').getAttribute('aria-selected')) === 'true', 'Breakdown is default tab');
    assert((await page.locator('.numbers-chart-panel').count()) === 1 && (await page.locator('.numbers-party-row').count()) === 6, 'Breakdown renders turn chart + six party rows');
    assert((await page.locator('.numbers-enemies-panel').count()) === 1, 'Breakdown renders enemies panel');
    const breakdownText = norm(await page.locator('.numbers-breakdown-v4').innerText());
    assert((await page.locator('.numbers-viz-grid .numbers-viz-card').count()) === 4 && /Worst · Expected · Best/.test(breakdownText) && /Damage types/.test(breakdownText) && /Statuses by turn/.test(breakdownText) && /Event mix/.test(breakdownText) && /By source/.test(breakdownText), 'Breakdown renders Worst/Expected/Best, damage types, statuses by turn, event mix and by-source charts');
    assert((await page.locator('.numbers-party-panel').count()) === 1 && (await page.locator('.numbers-party-panel .numbers-party-dmg').count()) >= 1, 'Party panel shows per-creature damage share from trace');
    await shot(page, '11-numbers-desktop', true);
    await page.locator('#numbers-tab-tab-replay').click();
    await page.waitForSelector('.numbers-replay-tab .replay-panel');
    const replayPanel = page.locator('.numbers-replay-tab .replay-panel');
    const rngBtns = replayPanel.locator('.replay-rng-btn');
    assert((await rngBtns.allInnerTexts()).map(norm).join('|') === 'Expected|Best|Worst', 'Replay exposes Expected/Best/Worst RNG modes');
    await rngBtns.nth(1).click();
    await page.waitForTimeout(200);
    assert((await replayPanel.getAttribute('data-rng')) === 'best' && norm(await replayPanel.locator('.replay-outcome-mode').innerText()) === 'Best case run', 'Best RNG mode switches trace + outcome banner mode tag');
    await rngBtns.nth(2).click();
    await page.waitForTimeout(200);
    assert((await replayPanel.getAttribute('data-rng')) === 'worst' && norm(await replayPanel.locator('.replay-outcome-mode').innerText()) === 'Worst case run', 'Worst RNG mode updates outcome banner mode tag');
    await rngBtns.nth(0).click();
    await page.waitForTimeout(150);
    assert(norm(await replayPanel.locator('.replay-outcome-mode').innerText()) === 'Expected run', 'Expected RNG mode restores Expected run mode tag');
    const posBefore = norm(await replayPanel.locator('.replay-event-pos').innerText());
    await replayPanel.locator('.replay-ctl-btn[aria-label^="Next event"]').click();
    await page.waitForTimeout(150);
    assert(norm(await replayPanel.locator('.replay-event-pos').innerText()) !== posBefore, 'Next event steps replay');
    assert(!/1-turn clear/i.test(norm(await replayPanel.innerText())), 'Replay has no misleading 1-turn clear copy');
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
    assert((await page.locator('.numbers-drawer input[aria-label="Turn horizon"]').inputValue()) === '20' && (await page.locator('.numbers-drawer select[aria-label="Gear assumed"]').inputValue()) === 'benchmark', 'Run overrides starts at global defaults 20 turns / benchmark');
    const drawerText = norm(await page.locator('.numbers-drawer').innerText());
    assert(/Difficulty 0/.test(drawerText) && /Objective/.test(drawerText) && /Instability 0/.test(drawerText) && (await page.locator('.numbers-drawer select[aria-label="Realm Instability 0 to 5"]').count()) === 1 && (await page.locator('.numbers-drawer select[aria-label="Objective"]').count()) === 1, 'Run overrides expose difficulty/objective/instability selects');
    await page.locator('.numbers-drawer input[aria-label="Turn horizon"]').fill('12');
    await page.locator('.numbers-drawer input[aria-label="Turn horizon"]').press('Tab');
    await page.locator('.numbers-drawer select[aria-label="Gear assumed"]').selectOption('max');
    await page.waitForTimeout(350);
    await page.locator('.numbers-drawer-close').click();
    await page.waitForSelector('.numbers-drawer', { state: 'detached' });
    await page.waitForTimeout(200);
    assert(/12 turns/.test(norm(await page.locator('.numbers-context-meta').innerText())) && /Max/.test(norm(await page.locator('.numbers-context-meta').innerText())), 'context strip reflects 12 turns + Max gear');
    assert((await readStorageJson(page, SIM_OPTIONS_KEY)) == null, 'Numbers one-off override does not overwrite global SimOptions');
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('.numbers-page .numbers-hero');
    await page.waitForTimeout(350);
    assert(/12 turns/.test(norm(await page.locator('.numbers-context-meta').innerText())) && /Max/.test(norm(await page.locator('.numbers-context-meta').innerText())) && /[?&]run=/.test(page.url()), 'reload preserves run overrides via run= URL token (12 turns / Max gear)');
    assert((await readStorageJson(page, SIM_OPTIONS_KEY)) == null, 'global SimOptions untouched after reload');
    await assertNoStaleCopy(page, 'Numbers');
    await assertNoNativeTitles(page, 'Numbers');
    await assertFontFloor(page, 'Numbers');
    ok('Numbers v4.2: real auto-picked scenario (not Dummy) + chip popover + Compare handoff, default 20 turns/Benchmark, 4 hero tiles + Expected run objective chip, sequence strip + replay, 5 tabs Breakdown/Replay/Log/Advisor/Coverage, Breakdown new charts (Worst·Expected·Best, damage types, statuses by turn, event mix, by source, party trace damage share), outcome banner with Expected/Best/Worst mode tags, scenario library modal 1,003 + categories + Gate controls, Run overrides drawer (difficulty/objective/instability/Turn horizon/Gear + Settings link) local-only + run= URL persistence (12 turns/Max after reload) + global defaults untouched, footer Optimize/Playbook only (no duplicate Compare), 0 native titles');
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
    assert((await page.locator('.build-nav-tab').count()) === 5 && (await page.locator('.build-nav-tab').allInnerTexts()).map(norm).join('|') === 'Sheet|Numbers|Optimize|Upgrade|Playbook', 'replay route keeps 5-tab Sheet/Numbers/Optimize/Upgrade/Playbook workspace rail');
    const panel = page.locator('.replay-page .replay-panel');
    assert((await panel.getAttribute('data-rng')) === 'best' && (await panel.locator('.replay-rng-btn.is-active').innerText()).trim() === 'Best', 'rng=best selects Best trace on direct load');
    assert(Number(await panel.getAttribute('data-beats')) > 0, 'direct replay route renders events');
    assert(/Event \d+ \/ \d+/.test(norm(await panel.locator('.replay-event-pos').innerText())), 'replay position shown');
    const fxStack = await page.evaluate(() => {
      const z = (selector) => { const el = document.querySelector(selector); return el ? Number(getComputedStyle(el).zIndex) : NaN; };
      return {
        fxLayer: z('.replay-fx-layer'),
        side: z('.replay-side'),
        center: z('.replay-center'),
        sides: document.querySelectorAll('.replay-side').length,
        units: document.querySelectorAll('.replay-side .replay-unit').length,
      };
    });
    assert(fxStack.sides === 2 && fxStack.units >= 2 && fxStack.fxLayer === 1 && fxStack.side >= 2 && fxStack.center >= 3, `Replay FX layer sits behind unit lanes: ${JSON.stringify(fxStack)}`);
    const insights = panel.locator('.replay-insights');
    const insightsText = norm(await insights.innerText());
    assert((await insights.count()) === 1 && (await insights.locator('.replay-insight-card').count()) === 3 && /HP by turn/.test(insightsText) && /Damage by turn/.test(insightsText) && /Top actors/.test(insightsText) && /Dealt/.test(insightsText) && /Taken/.test(insightsText) && /Healed/.test(insightsText), `ReplayInsights renders HP, damage and top-actors charts: ${insightsText.slice(0, 180)}`);
    // Persistent mode-aware outcome banner follows Expected/Best/Worst.
    const outcome = panel.locator('.replay-outcome');
    assert((await outcome.count()) === 1 && (await outcome.getAttribute('role')) === 'status', 'Replay renders persistent outcome banner');
    const outcomeText = norm(await outcome.innerText());
    assert(/^(CLEARED|FAILED|WIPED)\b/.test(outcomeText) && /turns?\b/.test(outcomeText) && /deaths?\b/.test(outcomeText) && /Enemy HP \d/.test(outcomeText), `outcome banner reports status/turns/deaths/enemy HP: ${outcomeText.slice(0, 180)}`);
    assert(norm(await outcome.locator('.replay-outcome-mode').innerText()) === 'Best case run' && (await outcome.locator('.replay-outcome-obj').count()) === 1, 'outcome banner shows Best case run + objective chip');
    assert(!/1-turn clear/i.test(norm(await page.locator('.replay-page').innerText())), 'Replay has no misleading "1-turn clear" copy');
    assert(await panel.locator('.replay-tl-pos').evaluate((el) => /Turn\s*\d+\s*of\s*\d+/.test((el.textContent || '').replace(/\s+/g, ' ')) || /Turn/.test(el.textContent || '')), 'replay timeline position uses truthful turn labels');
    await assertNoNativeTitles(page, 'Replay');
    await panel.locator('.replay-rng-btn', { hasText: 'Worst' }).click();
    await page.waitForTimeout(250);
    assert(/rng=worst/.test(page.url()) && norm(await outcome.locator('.replay-outcome-mode').innerText()) === 'Worst case run', `RNG switch updates URL + outcome mode tag: ${page.url()}`);
    const posBefore = norm(await panel.locator('.replay-event-pos').innerText());
    await panel.locator('.replay-ctl-btn[aria-label^="Next event"]').click();
    await page.waitForTimeout(250);
    assert(norm(await panel.locator('.replay-event-pos').innerText()) !== posBefore && /beat=\d+/.test(page.url()), 'stepping event updates URL beat param');
    const numbersLink = await page.locator('.replay-page-head a', { hasText: 'Numbers' }).getAttribute('href');
    assert((numbersLink || '').startsWith(`#/build/${MAIN_BUILD.id}/numbers`) && /[?&]run=/.test(numbersLink || ''), `replay header links back to Numbers with run context: ${(numbersLink || '').slice(0, 140)}`);

    // Direct /replay preserves full run options via run= token and via Numbers session context.
    await gotoRoute(page, `/build/${MAIN_BUILD.id}/numbers`);
    await page.waitForSelector('.numbers-page .numbers-hero');
    await page.waitForTimeout(400);
    await page.locator('.numbers-settings-trigger').click();
    await page.waitForSelector('.numbers-drawer');
    await page.locator('.numbers-drawer input[aria-label="Turn horizon"]').fill('15');
    await page.locator('.numbers-drawer input[aria-label="Turn horizon"]').press('Tab');
    await page.locator('.numbers-drawer select[aria-label="Gear assumed"]').selectOption('max');
    await page.waitForTimeout(350);
    await page.locator('.numbers-drawer-close').click();
    await page.waitForSelector('.numbers-drawer', { state: 'detached' });
    await page.waitForFunction(() => /[?&]run=/.test(location.hash), null, { timeout: 5000 });
    const runToken = await page.evaluate(() => new URLSearchParams(location.hash.split('?')[1] || '').get('run'));
    assert(!!runToken && runToken.length > 20 && /15 turns/.test(norm(await page.locator('.numbers-context-meta').innerText())), 'Numbers writes run= token for 15 turns override');
    await gotoRoute(page, `/build/${MAIN_BUILD.id}/replay?run=${encodeURIComponent(runToken)}&beat=2`);
    await page.waitForSelector('.replay-page .replay-panel');
    await page.waitForTimeout(400);
    const tokenContext = norm(await page.locator('.replay-page-context').innerText());
    assert(/15 turns horizon/.test(tokenContext) && /Max gear/.test(tokenContext) && /Run context preserved/.test(tokenContext), `direct replay restores full options from run= token: ${tokenContext}`);
    await gotoRoute(page, `/build/${MAIN_BUILD.id}/replay?beat=3`);
    await page.waitForSelector('.replay-page .replay-panel');
    await page.waitForTimeout(400);
    const sessionContext = norm(await page.locator('.replay-page-context').innerText());
    assert(/15 turns horizon/.test(sessionContext) && /Max gear/.test(sessionContext), `direct replay restores full options from session run context: ${sessionContext}`);
    assert(await page.locator('.replay-page .replay-outcome').count() === 1, 'direct replay with restored run options still renders outcome banner');
    await assertNoStaleCopy(page, 'Replay');
    await assertNoNativeTitles(page, 'Replay restored');
    await assertFontFloor(page, 'Replay');
    await shot(page, '11b-replay-page', true);
    ok('Replay route deep-link: /build/:id/replay?beat=2&rng=best direct load, 5-tab workspace, Best trace/events, FX layer behind unit lanes (z 1 < 2/3), ReplayInsights HP/damage/top-actors charts, persistent mode-aware outcome banner (CLEARED/FAILED/WIPED + turns/deaths/enemy HP + objective + Expected/Best/Worst mode tag), truthful turn labels/no 1-turn clear, RNG/beat URL updates, Numbers link with run context, run= token + session run options (15 turns/Max gear) restored, 0 native titles');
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
    const presetChips = await page.locator('.pb-preset-chip').evaluateAll((els) => els.map((el) => {
      const clone = el.cloneNode(true);
      clone.querySelectorAll('.sr-only').forEach((n) => n.remove());
      return (clone.textContent || '').replace(/\s+/g, ' ').trim();
    }));
    assert(/^Compact · \d+ pages?$/.test(presetChips[0]) && /^Full · \d+ pages?$/.test(presetChips[1]), `toolbar preset chips show page counts: ${presetChips.join(' | ')}`);
    const compactCount = Number(presetChips[0].match(/(\d+) page/)?.[1]);
    const fullCount = Number(presetChips[1].match(/(\d+) page/)?.[1]);
    assert(compactCount >= 4 && fullCount >= 10 && fullCount >= compactCount + 5, `Compact/Full page counts reasonable: ${compactCount}/${fullCount}`);
    assert((await page.locator('.pb-preset-chip.is-active').getAttribute('data-testid')) === 'pb-preset-compact', 'Compact preset active by default');
    assert((await page.locator('.pb-toolbar-actions .pb-share-btn').count()) === 1 && (await page.locator('.pb-export-btn').count()) === 1 && (await page.locator('.pb-print-btn').count()) === 1, 'toolbar has Share/Export/Print buttons');
    const snapshotChip = page.locator('[data-testid="pb-snapshot-chip"]');
    assert((await snapshotChip.count()) === 1 && /Snapshot/.test(norm(await snapshotChip.innerText())), 'snapshot chip present');
    await snapshotChip.locator('button').click();
    await page.waitForSelector('.pb-snapshot-pop');
    assert((await page.locator('.info-tip-pop[role="dialog"] .pb-snapshot-pop').count()) === 1, 'snapshot chip opens dialog InfoTip with snapshot facts');
    await page.keyboard.press('Escape');
    await page.waitForSelector('.pb-snapshot-pop', { state: 'detached' });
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

    // Simulator & benchmarks v4.2 section (off by default; enable, check visuals, print layout, then clear override).
    assert((await page.locator('#pb-sec-numbers').isChecked()) === false, 'Simulator & benchmarks section starts off by default');
    await page.locator('#pb-sec-numbers').click();
    await page.waitForTimeout(450);
    await selectPlaybookSection(page, 'Simulator & benchmarks');
    const simStrip = norm(await page.locator('.pb-sim-strip').innerText());
    assert(/Horizon/i.test(simStrip) && /20 turns/.test(simStrip) && /Benchmark gear/i.test(simStrip) && /Optimal Personality/i.test(simStrip) && /0 \(Off\)/.test(simStrip), `Playbook Simulator strip shows default 20 turns/Benchmark/Optimal Personality/Instability 0 (Off): ${simStrip.slice(0, 240)}`);
    assert((await page.locator('.pb-v42-context .pb-v42-assume').count()) === 1 && (await page.locator('.pb-v42-context .pb-v42-inst').count()) === 1, 'Simulator page shows benchmark assumptions + Instability block');
    await page.emulateMedia({ media: 'print' });
    const simPages = await playbookTotalPages(page);
    await page.waitForFunction((n) => document.querySelectorAll('.plan-page-sheet').length === n, simPages, { timeout: 8000 });
    await page.waitForTimeout(350);
    const printSim = await page.evaluate(() => ({
      charts: document.querySelectorAll('.pb-v42-chart svg[role="img"]').length,
      ladderSteps: document.querySelectorAll('.pb-v42-ladder .pb-v42-ladder-step').length,
      presetCount: document.querySelector('.pb-v42-presets')?.getAttribute('data-preset-count') ?? '',
      breakdownRows: document.querySelectorAll('.pb-v42-breakdown .pb-v42-break-row').length,
      refs: document.querySelectorAll('.pb-v42-ref').length,
    }));
    assert(printSim.charts === 1 && printSim.breakdownRows >= 1 && printSim.ladderSteps === 3 && printSim.presetCount === '10' && printSim.refs === 1, `Playbook Simulator prints HP chart, source bars, 3-step benchmark ladder, 10 presets and depth reference: ${JSON.stringify(printSim)}`);
    await page.emulateMedia({ media: 'screen' });
    await page.waitForTimeout(350);
    await page.locator('.pb-override-clear').click();
    await page.waitForTimeout(450);
    assert((await page.locator('#pb-sec-numbers').isChecked()) === false && (await playbookTotalPages(page)) === compactCount, 'Clear override turns Simulator & benchmarks back off');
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
    await assertNoNativeTitles(page, 'Playbook');
    await assertFontFloor(page, 'Playbook');
    await shot(page, '13-playbook-desktop', false);
    ok('Playbook v4: Compact default + Full preset counts, 292px sticky rail (pinned progress, Paper/Detail/Sections/Defaults, Settings link), single-sheet pager, Export sheet 4 formats, per-build override + Clear override (global untouched), section toggles, check-off persistence/reset/Undo, print all pages fit with chrome hidden, 0 native titles');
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
    assert((await page.locator('.submit-page .build-nav').count()) === 1 && (await page.locator('.submit-page .build-nav-tab').count()) === 5 && (await page.locator('.submit-page .build-nav-tab').allInnerTexts()).map(norm).join('|') === 'Sheet|Numbers|Optimize|Upgrade|Playbook', 'build-context Submit embeds 5-tab Sheet/Numbers/Optimize/Upgrade/Playbook workspace rail');
    const stepBtns = page.locator('.submit-stepper .submit-step-btn');
    assert((await stepBtns.count()) === 3, 'Submit stepper shows 3 steps');
    const stepTexts = (await stepBtns.allInnerTexts()).map((t) => norm(t));
    for (const label of ['Describe', 'Preview', 'Submit']) assert(stepTexts.some((t) => t.includes(label)), `stepper step ${label} present: ${stepTexts.join(' | ')}`);
    assert((await stepBtns.nth(0).getAttribute('aria-current')) === 'step' && (await page.locator('.submit-step-controls button', { hasText: 'Back' }).isDisabled()), 'first step active + Back disabled');
    assert((await page.locator('#submit-step-describe').count()) === 1 && (await page.locator('#submit-step-preview').count()) === 0, 'Describe step shown alone');
    const submitText = norm(await page.locator('.submit-page').innerText());
    assertNoBannedVisible(submitText, 'Submit page');
    assert(!/\bGitHub\b/i.test(submitText) && !/license|CC BY|declaration/i.test(submitText), 'Submit has no GitHub handoff or licensing copy');
    assert(/Shared builds/i.test(submitText) && /Plain text shown on the public card\./.test(submitText) && !/Five required fields/i.test(submitText), 'Submit uses new faithful Describe copy (Plain text shown on the public card.)');
    assert((await page.locator('.submit-head-actions a', { hasText: 'Back to build' }).count()) === 1, 'Submit header has a single Back to build link');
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
    const railMeter = page.locator('.submit-rail .submit-rail-meter [data-testid="submit-readiness"]');
    const railMeterChips = await railMeter.locator('.submit-ready-chip').evaluateAll((els) => els.map((el) => el.getAttribute('data-check-id')));
    assert((await railMeter.count()) === 1 && railMeterChips.join('|') === 'roster|spec|legal|duplicate|evidence', `Describe rail shows compact Readiness meter with 5 checks: ${railMeterChips.join(' | ')}`);
    const benchPreview = page.locator('.submit-rail .submit-bench-panel');
    const benchText = norm(await benchPreview.innerText());
    assert((await benchPreview.count()) === 1 && /Benchmark preview/i.test(benchText) && /Training Dummy \+ Enemy attack benchmark/i.test(benchText) && /Lv 100/i.test(benchText) && /20 turns/i.test(benchText) && /Benchmark gear/i.test(benchText) && /Realm Instability/i.test(benchText) && /0 · Off/i.test(benchText) && /Objective score/i.test(benchText) && /not a guarantee/i.test(benchText), `Describe rail Benchmark preview shows evidence scope + instability + objective bars: ${benchText.slice(0, 260)}`);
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
    const previewContext = norm(await page.locator('.submit-preview-context').innerText());
    assert((await page.locator('.submit-preview-context [data-testid="submit-benchmark-context"]').count()) === 1 && (await page.locator('.submit-preview-context [data-testid="submit-instability"]').count()) === 1 && /Training Dummy \+ Enemy attack benchmark/i.test(previewContext) && /20 turns/i.test(previewContext) && /Benchmark gear/i.test(previewContext) && /Realm Instability/i.test(previewContext) && /0 · Off/i.test(previewContext), `Preview renders benchmark context + Instability scale: ${previewContext.slice(0, 240)}`);
    assert((await page.locator('.submit-preview-step .ev-charts').count()) === 1, 'Preview renders live Simulated evidence charts');
    const readyChips = await page.locator('.submit-checks-block .submit-ready-chip').evaluateAll((els) => els.map((el) => ({ id: el.getAttribute('data-check-id'), state: el.getAttribute('data-check-state'), text: (el.textContent || '').replace(/\s+/g, ' ').trim() })));
    for (const label of ['Roster', 'Spec', 'Legal', 'Duplicate', 'Evidence']) {
      assert(readyChips.some((chip) => chip.text.startsWith(label)), `Readiness check ${label} present: ${readyChips.map((c) => c.text).join(' | ')}`);
    }
    assert(readyChips.filter((chip) => chip.state === 'ok').length >= 4 && /0 blockers/.test(norm(await page.locator('.submit-checks-block .submit-ready-pill').innerText())), `Preview readiness meter all ok / 0 blockers: ${readyChips.map((c) => `${c.id}:${c.state}`).join(' | ')}`);
    assert(/Required fields/.test(norm(await page.locator('.submit-checks-block .submit-completion').innerText())) && /5\/5/.test(norm(await page.locator('.submit-checks-block .submit-completion').innerText())), 'Readiness meter shows required fields 5/5');
    assert(!(await page.locator('.submit-zero-blocker-cta').isDisabled()), 'Continue to Submit enabled when ready');
    await page.locator('.submit-zero-blocker-cta').click();
    await page.waitForSelector('#submit-step-submit');
    await page.waitForTimeout(350);
    assert((await stepBtns.nth(2).getAttribute('aria-current')) === 'step', 'Continue advances to Submit');
    const finalText = norm(await page.locator('#submit-step-submit').innerText());
    assert(/Sends directly to review/.test(finalText) && /Smoke Submission|Smoke Evoker Submission/.test(finalText) && /430/.test(finalText), `Submit step facts show title/credit/RD: ${finalText.slice(0, 220)}`);
    const finalFlow = norm(await page.locator('.submit-final-flow').innerText());
    assert(/In review/.test(finalFlow) && /Approved/.test(finalFlow) && /Community/.test(finalFlow), 'Submit step explains In review → Approved → Community flow');
    const finalEvidence = page.locator('.submit-final-evidence');
    const finalEvText = norm(await finalEvidence.innerText());
    assert((await finalEvidence.locator('[data-testid="submit-objective-bars"] .submit-obj-row').count()) === 5 && /Simulated evidence/i.test(finalEvText) && /\/ 100/.test(finalEvText) && /Objective score/i.test(finalEvText) && /Reliability/i.test(finalEvText), `Submit step shows Simulated evidence score + 5 objective bars: ${finalEvText.slice(0, 220)}`);
    assert((await page.locator('.submit-final-grid [data-testid="submit-readiness"]').count()) === 1, 'Submit step shows full Readiness meter');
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
    await page.locator('.modal-card button[aria-label="Close dialog"]').click();
    await assertFontFloor(page, 'Submit');
    await assertNoStaleCopy(page, 'Submit');
    await assertNoNativeTitles(page, 'Submit');
    ok('Submit v4.2: home row Submit -> 3-step Describe/Preview/Submit with 5-tab workspace, collapsed More detail, faithful Describe copy, Describe rail Readiness meter + Benchmark preview (scope/Lv 100/20 turns/Benchmark/Instability 0 Off/objective bars/not a guarantee), Preview benchmark context + public card + evidence + Readiness meter 5 checks (>=4 ok, 0 blockers, required 5/5), Submit step 3-step flow + Readiness + Simulated evidence score/5 objective bars, Turnstile widget from config key, POST backend meta+build+token, confirmation In review + receipt buildId/buildHash persisted, Home In review chip + Submissions panel, 0 native titles');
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
    const rosterChip = norm(await page.locator('.submit-check-row', { hasText: 'Roster' }).innerText().catch(() => ''));
    const rosterMeterChip = norm(await page.locator('.submit-checks-block .submit-ready-chip[data-check-id="roster"]').first().innerText());
    assert(/2\/6 creatures/.test(rosterMeterChip), `partial Preview checks report 2/6 creatures: ${rosterMeterChip || rosterChip}`);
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
    assert(contenderTexts.every((t) => /Saved/.test(t)), `contender cards show Saved source: ${contenderTexts.map((t) => t.slice(0, 60)).join(' | ')}`);
    const cardReplayCount = await page.locator('.compare-contender-card .compare-replay-btn').count();
    const leaderReplayBtn = page.locator('.compare-verdict-banner .compare-replay-leader-btn');
    assert(cardReplayCount === 2 && (await leaderReplayBtn.count()) === 1 && /Replay leader/.test(norm(await leaderReplayBtn.innerText())), `replay consolidated: 1 leader Replay button + Replay only on non-leader cards (${cardReplayCount} card buttons)`);
    assert((await page.locator('.compare-contender-card', { hasText: MAIN_BUILD.name }).locator('.compare-replay-btn').count()) === 0, 'leader card omits duplicate Replay button');
    const scenarioTabs = (await page.locator('.compare-scenario-tab').allInnerTexts()).map(norm);
    assert(scenarioTabs.length >= 2 && !scenarioTabs.some((t) => /Dummy/i.test(t)) && scenarioTabs.some((t) => /Enemy attack/i.test(t)) && scenarioTabs.some((t) => /Amalgam Gardens/i.test(t)), `default scenario tabs use real library scenarios (no Training Dummy) incl Enemy attack + Amalgam Gardens: ${scenarioTabs.join(' | ')}`);
    const activeTabName = norm(await page.locator('.compare-scenario-tab[aria-selected="true"] .compare-scenario-tab-name').innerText());
    const arenaHead = norm(await page.locator('.compare-arena-section .compare-arena-title-line h2').innerText());
    assert(activeTabName.includes(arenaHead.slice(0, 12)) || arenaHead.includes(activeTabName.slice(0, 12)), `active scenario tab matches arena heading (${activeTabName} / ${arenaHead})`);
    const verdictText = norm(await page.locator('.compare-verdict-banner').innerText());
    assert(/Scenario leader/i.test(verdictText) && /Overall/i.test(verdictText), `arena verdict banner shows scenario leader + overall: ${verdictText.slice(0, 180)}`);
    const arena = page.locator('.compare-arena-section');
    assert((await arena.locator('.compare-arena-col').count()) === 3 && (await arena.locator('.arena-metric-row').count()) >= 3, 'arena board renders 3 columns + metric rows');
    assert((await arena.locator('.arena-bar-fill.is-drawn').count()) >= 1, 'arena metric bars drawn');
    // v4.2 visual breakdown: HP curves + worst→best ranges, damage/turn, heatmap + lead share, radar + benchmark ladder.
    const viz = page.locator('.compare-viz');
    const vizMeta = norm(await viz.locator('.compare-viz-meta').innerText());
    assert((await viz.count()) === 1 && /Expected curves/i.test(vizMeta) && /worst.*best range/i.test(vizMeta) && /heatmap/i.test(vizMeta) && /radar/i.test(vizMeta) && /ladder/i.test(vizMeta), `Compare visual breakdown advertises curves/range/heatmap/radar+ladder: ${vizMeta}`);
    assert((await viz.locator('.compare-viz-grid .compare-viz-card').count()) === 3 && (await viz.locator('.compare-viz-grid .cc-curve').count()) === 3 && (await viz.locator('.compare-viz-grid .cc-range').count()) === 3, 'per-build charts render HP-by-turn curves + Worst→Best range bars for all 3 builds');
    assert((await viz.locator('.compare-viz-turncard .cc-turnbars').count()) === 1 && /Damage per turn/.test(norm(await viz.locator('.compare-viz-turncard').innerText())), 'Compare renders damage-per-turn chart');
    const heatRows = viz.locator('.cv-heat-row:not(.cv-heat-headrow)');
    assert((await viz.locator('.cv-heat').getAttribute('aria-label')) === 'Scenario by build outcome heatmap' && (await heatRows.count()) === 3 && (await viz.locator('.cv-heat-cell').count()) === 9 && (await viz.locator('.cv-scorebar-row').count()) === 3 && /lead/i.test(norm(await viz.locator('.cv-scorebars').innerText())), 'Compare renders scenario×build heatmap + lead-share bars');
    const activeHeatIndex = await heatRows.evaluateAll((els) => els.findIndex((el) => el.classList.contains('is-active')));
    const otherHeatIndex = activeHeatIndex === 0 ? 1 : 0;
    const otherHeatLabel = norm(await heatRows.nth(otherHeatIndex).locator('.cv-heat-scenario').innerText());
    await heatRows.nth(otherHeatIndex).locator('.cv-heat-scenario').click();
    await page.waitForTimeout(350);
    const tabAfterHeat = norm(await page.locator('.compare-scenario-tab[aria-selected="true"] .compare-scenario-tab-name').innerText());
    assert((await heatRows.nth(otherHeatIndex).evaluate((el) => el.classList.contains('is-active'))) && (tabAfterHeat.includes(otherHeatLabel.slice(0, 10)) || otherHeatLabel.includes(tabAfterHeat.slice(0, 10))), `heatmap scenario click switches active scenario (${otherHeatLabel} / ${tabAfterHeat})`);
    await heatRows.nth(activeHeatIndex).locator('.cv-heat-scenario').click();
    await page.waitForTimeout(300);
    const radar = viz.locator('.compare-viz-radar-card');
    assert((await radar.count()) === 1 && /Profile radar relative to comparison leader/.test(await radar.locator('svg.cv-radar').getAttribute('aria-label') || '') && (await radar.locator('.cv-radar-build').count()) === 3 && /not an official game score/i.test(norm(await radar.innerText())), 'Compare renders Profile radar for 3 builds with official-score disclaimer');
    const bench = viz.locator('.compare-viz-benchcard');
    const benchText = norm(await bench.innerText());
    assert((await bench.count()) === 1 && (await bench.locator('.cv-bench-row').count()) >= 5 && /starting build/i.test(benchText) && /right = scenario leader value/i.test(benchText), `Compare renders per-metric benchmark ladder (${await bench.locator('.cv-bench-row').count()} rows)`);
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

    // Scenarios drawer: auto-picked real set, Instability control, custom encounter/boss picker.
    await page.locator('.compare-scenario-strip button[aria-label="Edit scenarios and base settings"]').click();
    await page.waitForSelector('.compare-drawer');
    await page.waitForTimeout(250);
    assert((await page.locator('.compare-drawer .compare-drawer-title').innerText()) === 'Scenarios & base settings', 'Scenarios drawer opens');
    const setSummary = norm(await page.locator('.compare-drawer .compare-set-editor-summary').innerText());
    assert(/3\/4 benchmark scenarios/.test(setSummary) && /Auto-picked/.test(setSummary) && /Gate D1/.test(setSummary), `Scenarios drawer reports auto-picked 3/4 set: ${setSummary}`);
    const setNames = (await page.locator('.compare-drawer .compare-scenario-name').allInnerTexts()).map(norm);
    assert(setNames.length === 3 && !setNames.some((n) => /Dummy/i.test(n)) && setNames.some((n) => /Amalgam Gardens/i.test(n)), `Scenarios drawer lists real scenarios: ${setNames.join(' | ')}`);
    const runContext = page.locator('.compare-drawer .compare-run-context');
    const instSelect = runContext.locator('select[aria-label="Realm Instability 0 to 5"]');
    const gateSelect = runContext.locator('select[aria-label="Gate difficulty D1 to D10"]');
    assert((await instSelect.count()) === 1 && (await instSelect.locator('option').count()) === 6 && (await instSelect.inputValue()) === '0' && (await gateSelect.count()) === 1 && (await gateSelect.locator('option').count()) === 10 && (await gateSelect.inputValue()) === '1', 'Scenarios drawer Run context exposes Realm Instability 0–5 (default 0) + Gate difficulty D1–D10 (default D1)');
    assert((await runContext.locator('button', { hasText: 'Customize scenario / boss' }).count()) === 1, 'Scenarios drawer offers Customize scenario / boss');
    await runContext.locator('button', { hasText: 'Customize scenario / boss' }).click();
    await page.waitForSelector('.scn-modal');
    await page.waitForTimeout(250);
    const pickerTabs = (await page.locator('.scn-modal .scn-tabs .scn-tab').allInnerTexts()).map(norm);
    assert(pickerTabs[0] === 'Quick presets' && pickerTabs.some((t) => /^Scenario library 1003$/.test(t)) && pickerTabs.includes('Custom encounter'), `Custom scenario picker opens with presets/library/custom tabs: ${pickerTabs.join(' | ')}`);
    const pickerContext = page.locator('.scn-modal .scn-context-controls');
    assert((await pickerContext.locator('input[aria-label="Realm depth"]').count()) === 1 && (await pickerContext.locator('select[aria-label="Realm Instability 0 to 5"]').count()) === 1 && (await pickerContext.locator('select[aria-label="Gate of the Gods difficulty 0 to 10"]').count()) === 1, 'Custom scenario picker exposes Realm depth + Instability + Gate difficulty context controls');
    await page.locator('.scn-modal .scn-tabs .scn-tab', { hasText: 'Custom encounter' }).click();
    await page.waitForTimeout(200);
    const customBody = page.locator('.scn-modal .scn-modal-body, .scn-modal');
    assert((await page.locator('.scn-modal .enb-wave').count()) === 1 && (await page.locator('.scn-modal input[aria-label="Enemy 1 creature"]').count()) === 1 && (await page.locator('.scn-modal .enb-boss input[type="checkbox"]').count()) === 1 && (await page.locator('.scn-modal button', { hasText: 'Add enemy' }).count()) === 1 && (await page.locator('.scn-modal button', { hasText: /Add wave/ }).count()) === 1, `Custom encounter builder exposes Wave 1, enemy creature picker, Boss toggle, Add enemy and Add wave: ${norm(await customBody.first().innerText()).slice(0, 160)}`);
    assert(await page.locator('.scn-modal .scn-foot-actions button', { hasText: 'Apply scenario' }).isDisabled(), 'Custom encounter Apply stays disabled until an enemy creature is chosen');
    await page.locator('.scn-modal button[aria-label="Close dialog"]').click();
    await page.waitForSelector('.scn-modal', { state: 'detached' });
    await page.keyboard.press('Escape');
    await page.waitForSelector('.compare-drawer', { state: 'detached' });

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
    assert((await page.locator('.replay-modal .replay-outcome').count()) === 1 && /^(CLEARED|FAILED|WIPED)\b/.test(norm(await page.locator('.replay-modal .replay-outcome').innerText())), 'Compare ReplayModal renders mode-aware outcome banner');
    await page.keyboard.press('Escape');
    await page.waitForSelector('.replay-modal', { state: 'detached' });
    await assertNoStaleCopy(page, 'Compare');
    await assertNoNativeTitles(page, 'Compare');
    await assertFontFloor(page, 'Compare');
    await shot(page, '14-compare-arena', true);
    ok('Compare v4.2: 3 contender cards + Saved source, real default scenarios (no Training Dummy; Enemy attack + Amalgam Gardens), replay consolidated, verdict banner, arena columns/bars/Raw/vs start, new visual breakdown (3 HP curves + Worst→Best ranges, damage per turn, scenario×build heatmap + click-to-switch + lead share, Profile radar disclaimer, benchmark ladder), All metrics table, Scenarios drawer (auto 3/4 set, Instability 0–5 + Gate D1–D10 controls, Customize scenario/boss picker with context controls + custom encounter builder Boss toggle), Details drawer 5 tabs + differences-only + build details, Share omit/embed sc=/s=/set=, Export menu, on-demand ReplayModal with outcome banner, 0 native titles');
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
      await gotoRoute(ep, '/build/build_missing/compare');
      await ep.waitForSelector('.compare-missing-anchor .empty-state');
      await ep.waitForTimeout(250);
      const missingCmp = await ep.evaluate(() => {
        const cmp = Array.from(document.querySelectorAll('.topnav-link')).find((a) => (a.textContent || '').trim() === 'Compare');
        return {
          href: cmp?.getAttribute('href'),
          active: !!cmp?.classList.contains('is-active'),
          actions: Array.from(document.querySelectorAll('.compare-missing-anchor .empty-state a')).map((a) => (a.textContent || '').replace(/\s+/g, ' ').trim()),
          pageCompareLinks: document.querySelectorAll('.compare-missing-anchor a[href="#/compare"], .compare-missing-anchor button').length,
        };
      });
      assert(missingCmp.href === '#/compare' && !missingCmp.active && missingCmp.actions.length === 1 && missingCmp.actions[0] === 'Builds' && missingCmp.pageCompareLinks === 0, `missing build Compare: topbar Compare falls back to global /compare, missing state keeps only Builds: ${JSON.stringify(missingCmp)}`);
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
    assert(backupJson.format === 'siralim-atlas-backup' && backupJson.version === 1 && backupJson.appVersion === '4.2.3', `backup format/version/appVersion 4.2.3: ${JSON.stringify({ format: backupJson.format, version: backupJson.version, appVersion: backupJson.appVersion })}`);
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
    assert((await simSec.locator('input[aria-label="Turn horizon"]').inputValue()) === '6' && (await simSec.locator('select[aria-label="Gear assumed"]').inputValue()) === 'max', 'Sim defaults show seeded 6 turns / Max gear');
    const simScenario = await simSec.locator('select[aria-label="Default scenario"]').inputValue().catch(() => 'missing');
    const simInstability = await simSec.locator('select[aria-label="Realm Instability 0 to 5"]').inputValue().catch(() => 'missing');
    assert(simScenario === 'auto' && simInstability === '0', `Sim defaults show auto real scenario + Instability 0: ${simScenario}/${simInstability}`);
    assert((await simSec.locator('label.settings-check', { hasText: 'Optimal personality' }).locator('input').isChecked()) && !(await simSec.locator('label.settings-check', { hasText: 'Codex knowledge' }).locator('input').isChecked()) && !(await simSec.locator('label.settings-check', { hasText: 'Guild bonuses' }).locator('input').isChecked()) && !(await simSec.locator('label.settings-check', { hasText: 'Mastery' }).locator('input').isChecked()), 'Sim baseline defaults: personality on; knowledge/guilds/mastery off');
    assert((await simSec.locator('[aria-label="Replay speed default"] button[aria-pressed="true"]').innerText()).includes('1'), 'replay speed default starts 1x');
    await simSec.locator('input[aria-label="Turn horizon"]').fill('7');
    await simSec.locator('input[aria-label="Turn horizon"]').press('Tab');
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
    const goalOptions = (await optSec.locator('select[aria-label="Optimizer goal preset"] option').allInnerTexts()).map(norm);
    assert((await optSec.locator('select[aria-label="Optimizer goal preset"]').inputValue()) === 'balanced' && goalOptions.join('|') === 'Balanced|Never die|Turn-0 clear|Speed farm|Boss killer|DoT / attrition|Stat stack|Multi-cast & extra turns|Dodge / control lock|Minions / tribal' && (await optSec.locator('select[aria-label="Optimizer Artifact, Nether & gems policy"]').inputValue()) === 'free' && (await optSec.locator('select[aria-label="Optimizer specialization mode"]').inputValue()) === 'lock', `Optimizer defaults start Balanced/free/lock with 10 strategy presets: ${goalOptions.join(' | ')}`);
    const optMoveChecks = await optSec.locator('.settings-subblock', { hasText: 'Move groups' }).locator('input[type="checkbox"]').evaluateAll((els) => els.map((el) => el.checked));
    assert(optMoveChecks.length === 9 && optMoveChecks.every((c) => !c), `Optimizer default move groups all off (${optMoveChecks.filter(Boolean).length}/9 checked)`);
    await optSec.locator('select[aria-label="Optimizer goal preset"]').selectOption('never-die');
    await page.waitForTimeout(250);
    const neverDieStored = await readStorageJson(page, OPTIMIZE_CONFIG_GLOBAL_KEY);
    assert(neverDieStored && neverDieStored.preset === 'never-die' && neverDieStored.goals?.worstSurvival === 10 && neverDieStored.sim?.objective === 'no-loss', `Never die preset persists label + worstSurvival weight + No-loss objective: ${JSON.stringify({ preset: neverDieStored?.preset, worstSurvival: neverDieStored?.goals?.worstSurvival, objective: neverDieStored?.sim?.objective })}`);
    await optSec.locator('select[aria-label="Optimizer Artifact, Nether & gems policy"]').selectOption('upgrade');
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
    assert(optStored && optStored.preset === 'never-die' && optStored.gearPolicy === 'upgrade' && optStored.fusionPolicy === 'require-all' && optStored.stageId === 'mid' && optStored.sim?.horizon === 7 && optStored.sim?.objective === 'no-loss', `Optimizer global config persists Never die preset + policy/caps + snapshots current Sim defaults + No-loss objective: ${JSON.stringify({ preset: optStored?.preset, gearPolicy: optStored?.gearPolicy, fusionPolicy: optStored?.fusionPolicy, stageId: optStored?.stageId, horizon: optStored?.sim?.horizon, objective: optStored?.sim?.objective })}`);

    // Compare defaults + capture session, Advisor defaults.
    await gotoRoute(page, '/settings?section=compare');
    await page.waitForSelector('#settings-sec-compare');
    const cmpSec = page.locator('#settings-sec-compare');
    await cmpSec.locator('select[aria-label="Compare base settings mode"]').selectOption('custom');
    await page.waitForTimeout(300);
    assert((await cmpSec.locator('input[aria-label="Turn horizon"]').inputValue()) === '7', 'Custom Compare base copies Sim defaults');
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
    assert(/Version 4\.2\.3/i.test(factsText) && /Data snapshot/i.test(factsText) && /Ruleset/i.test(factsText) && /Siralim Ultimate 2\.0/i.test(factsText), `About facts show v4.2.3/snapshot/ruleset: ${factsText}`);
    await page.locator('#settings-sec-about button', { hasText: /Check for updates/i }).click();
    await page.waitForSelector('#settings-sec-about .settings-action-note', { timeout: 8000 });
    assert(/Offline cache|Up to date|Update found|not available|Could not check/i.test(norm(await page.locator('#settings-sec-about .settings-action-note').innerText())), 'update check reports status');
    const aboutText = norm(await page.locator('#settings-sec-about').innerText());
    const aboutLinks = await page.locator('#settings-sec-about .settings-link-row').evaluateAll((els) => els.map((a) => ({
      text: (a.textContent || '').replace(/\s+/g, ' ').trim(),
      href: a.getAttribute('href'),
      target: a.getAttribute('target'),
    })));
    const changelogRow = aboutLinks.find((l) => l.text.startsWith('Changelog'));
    assert(/Documentation/.test(aboutText) && /GitHub/.test(aboutText) && /Tutorial/.test(aboutText) && !/Releases/.test(aboutText), `About links list Changelog/Documentation/GitHub/Tutorial without Releases: ${aboutLinks.map((l) => l.text).join(', ')}`);
    assert(changelogRow && changelogRow.href === 'https://github.com/IrulanSB/siralim-atlas/blob/main/CHANGELOG.md' && changelogRow.target === '_blank' && aboutLinks.every((l) => !/\/releases\b/.test(l.href || '')), `About Changelog links to CHANGELOG.md and no row points to Releases: ${JSON.stringify(changelogRow)}`);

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
    assert((await page.locator('#settings-sec-sim input[aria-label="Turn horizon"]').inputValue()) === '20' && (await page.evaluate(() => localStorage.getItem('siralim-atlas.replay.speed.v1'))) === null, 'Sim Restore defaults resets to 20 turns + clears replay speed');
    assert((await readStorageJson(page, STORE_KEY))?.length === 3, 'Restore defaults keeps saved builds');
    await assertNoStaleCopy(page, 'Settings');
    await assertNoNativeTitles(page, 'Settings');
    await assertFontFloor(page, 'Settings');
    ok('Settings v4.2.3 full-page hub: rail Play/Data/App (8 sections), canonical ?section= URLs, Storage & backup 14-row table incl submissions 3 (drafts+receipts) + API cache cleanup, backup export v4.2.3 includes drafts excludes API cache, invalid/preview cancel, Delete everything modal, Playbook Compact default + deep link, Sim 6->7/Max->Benchmark + auto scenario/Instability 0 + personality-on defaults + replay speed + deep link, Optimizer 10 presets + all moves off + Never die→No-loss/upgrade/require-all/mid config snapshot, Compare/Advisor defaults, Shortcuts 4 groups, About v4.2.3/update check/links, Settings search jump, Restore defaults 20 turns keeps builds');
    await context.close();
  }

  // ---------------------------------------------------------------- Shell: palette tabs/counts/settings jumps, redirects, workspace bar, footer pinned
  if (want('shell')) {
    const { context, page } = await newPage({ width: 1440, height: 1000 }, { seedBuilds: [MAIN_BUILD, ALPHA_BUILD] });
    await gotoHome(page);
    await page.waitForSelector('.build-card');
    const initialResources = await page.evaluate(() => performance.getEntriesByType('resource').map((r) => r.name));
    assert(!initialResources.some((u) => /\/assets\/(CodexPage|TutorialPage|PlaybookPage|OptimizePage|ComparePage|UpgradePage|NumbersPage|WorkbenchPage|SubmitPage|ReplayPage)-/.test(u)), 'Home does not eagerly load lazy route chunks');
    const topnavInfo = await page.locator('.topnav-link').evaluateAll((els) => els.map((a) => ({
      text: (a.textContent || '').replace(/\s+/g, ' ').trim().toUpperCase(),
      href: a.getAttribute('href'),
      active: a.classList.contains('is-active'),
    })));
    const topnav = topnavInfo.map((l) => l.text);
    assert(topnav.join('|') === 'BUILDS|COMPARE|CODEX', `desktop top nav has 3 links: ${topnav.join(' | ')}`);
    assert(topnavInfo[0].href === '#/' && topnavInfo[1].href === '#/compare' && topnavInfo[2].href === '#/codex' && topnavInfo[0].active && !topnavInfo[1].active && !topnavInfo[2].active, `outside builds Compare points to global /compare and only Builds is active: ${JSON.stringify(topnavInfo)}`);
    const topbarH = Math.round((await page.locator('.topbar').boundingBox()).height);
    assert(topbarH === 36 && await page.locator('.topbar').evaluate((el) => getComputedStyle(el).position) === 'sticky', `topbar is 36px sticky (${topbarH}px)`);
    const footerInfo = await page.locator('.footer-link').evaluateAll((els) => els.map((a) => ({
      text: (a.textContent || '').replace(/\s+/g, ' ').trim(),
      href: a.getAttribute('href'),
    })));
    const footerLinks = footerInfo.map((l) => l.text);
    assert(footerLinks.join('|') === 'GitHub|Changelog|Owner|Siralim Wiki|Data|Settings', `footer has 6 links incl Changelog/Owner/Data/Settings (no Tutorial): ${footerLinks.join(' | ')}`);
    assert(footerInfo[1].href === 'https://github.com/IrulanSB/siralim-atlas/blob/main/CHANGELOG.md' && footerInfo[2].href === '#/owner' && footerInfo.every((l) => !/\/releases\b/.test(l.href || '')) && !footerInfo.some((l) => /#\/tutorial/.test(l.href || '')), `footer Changelog URL is CHANGELOG.md, Owner -> #/owner, no Releases/Tutorial link: ${JSON.stringify(footerInfo)}`);
    const paletteTool = page.locator('.topbar-tool.cmdk-trigger');
    assert((await paletteTool.getAttribute('aria-label')) === 'Search and jump (Ctrl+K)' && norm(await paletteTool.innerText()).includes('Search'), 'palette tool exposes Search label');

    // Command palette: 4 scopes, group counts, settings/data tools, empty query inventory.
    await page.keyboard.press('Control+k');
    await page.waitForSelector('.cmdk-panel[role="dialog"]');
    await page.waitForTimeout(250);
    assert((await page.locator('.cmdk-panel').getAttribute('aria-label')) === 'Command palette', 'Ctrl+K opens Command palette dialog');
    assert(await page.locator('.cmdk-input').evaluate((el) => document.activeElement === el), 'command palette focuses input');
    assert((await page.locator('.cmdk-input').getAttribute('aria-label')) === 'Search builds, Codex entries and terms, pages, and actions', `palette input aria-label: ${await page.locator('.cmdk-input').getAttribute('aria-label')}`);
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
    for (const expected of ['creatures', 'traits', 'spells', 'relics', 'perks', 'codex terms']) assert(burningGroups.includes(expected), `burning results include ${expected}: ${burningGroups.join(' | ')}`);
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
    assert(hellGroups.includes('specs') && hellGroups.includes('perks') && !hellGroups.some((t) => /guide/i.test(t)), `hell knight results include Specs + Perks (no guides): ${hellGroups.join(' | ')}`);
    await page.keyboard.press('Enter');
    await page.waitForSelector('.codex-page', { timeout: 10000 });
    await page.waitForSelector('.codex-drawer.codex-modal', { timeout: 10000 });
    await page.waitForTimeout(300);
    const hellUrl = page.url();
    const hellDrawerText = norm(await page.locator('.codex-drawer').innerText().catch(() => ''));
    assert(/#\/codex\?.*tab=specs/.test(hellUrl) && /entry=spec%3Ahell-knight/.test(hellUrl) && /Hell Knight/i.test(hellDrawerText), `Enter opens Hell Knight detail deep link: ${hellUrl.split('#')[1]} | ${hellDrawerText.slice(0, 120)}`);
    await page.waitForSelector('.cmdk-layer', { state: 'detached' });
    await page.keyboard.press('Escape');
    await page.waitForSelector('.codex-drawer', { state: 'detached' });

    // Owner route: trimmed token-once dialog, no local paths/env/public-site hints.
    await gotoRoute(page, '/owner');
    await page.waitForSelector('.owner-unlock-form', { timeout: 10000 });
    const ownerText = norm(await page.locator('.owner-page').innerText());
    assert(/Owner console/.test(ownerText) && /Review and publish community builds/.test(ownerText) && /Admin token/.test(ownerText) && /Remember on this browser/.test(ownerText), `Owner route renders trimmed token unlock dialog: ${ownerText.slice(0, 180)}`);
    assert(!/Where is the token|owner PC|C:\\|site bundle|public site|never part of|local file|session-only unless/i.test(ownerText), `Owner unlock copy has no local path/bundle/site hints: ${ownerText.slice(0, 220)}`);
    const ownerToken = page.locator('#owner-token-input');
    const ownerFacts = {
      type: await ownerToken.getAttribute('type'),
      value: await ownerToken.inputValue(),
      placeholder: await ownerToken.getAttribute('placeholder'),
      remember: await page.locator('#owner-remember-input').isChecked(),
      helpCount: await page.locator('.owner-token-help').count(),
      unlockLabel: norm(await page.locator('.owner-unlock-form button[type="submit"]').innerText()),
    };
    assert(ownerFacts.type === 'password' && ownerFacts.value === '' && ownerFacts.placeholder === 'Enter admin token' && ownerFacts.remember === false && ownerFacts.helpCount === 0 && ownerFacts.unlockLabel === 'Unlock', `Owner dialog: empty password input, Enter admin token placeholder, remember unchecked default, trimmed Unlock button, no token help: ${JSON.stringify(ownerFacts)}`);
    await page.locator('#owner-remember-input').check();
    assert(await page.locator('#owner-remember-input').isChecked(), 'Owner dialog remember checkbox can opt into localStorage');
    await page.locator('#owner-remember-input').uncheck();
    assert(!(await page.locator('#owner-remember-input').isChecked()), 'Owner dialog remember checkbox can return to session-only');
    await page.locator('.owner-token-toggle').click();
    assert((await ownerToken.getAttribute('type')) === 'text' && (await page.locator('.owner-token-toggle').getAttribute('aria-label')) === 'Hide token', 'Owner token visibility toggle works');
    await page.locator('.owner-token-toggle').click();
    assert((await ownerToken.getAttribute('type')) === 'password' && (await page.locator('.owner-crumb a[href="#/"]').count()) === 1 && (await page.locator('.footer-link[href="#/owner"]').count()) === 1, 'Owner dialog hides token again + Back to Atlas + footer Owner link');
    await assertNoNativeTitles(page, 'Owner');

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

    // Build workspace shell: static topbar, 34px sticky 5-tab bar, no footer/mobile nav.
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
    assert(shellBuildTabs.join('|') === 'Sheet|Numbers|Optimize|Upgrade|Playbook', `workspace rail 5 tabs Sheet/Numbers/Optimize/Upgrade/Playbook (no Team/Submit/Compare): ${shellBuildTabs.join(' | ')}`);
    const shellJobs = page.locator('.topbar-jobs-trigger');
    assert((await shellJobs.count()) === 1 && /^Jobs/.test(norm(await shellJobs.innerText())) && /Background jobs/.test(await shellJobs.getAttribute('aria-label') || ''), 'global topbar Jobs chip renders on build routes');
    const readTopNav = () => page.evaluate(() => {
      const links = Array.from(document.querySelectorAll('.topnav-link')).map((a) => ({
        text: (a.textContent || '').trim(),
        href: a.getAttribute('href'),
        active: a.classList.contains('is-active'),
      }));
      return {
        links,
        compareHref: links.find((l) => l.text === 'Compare')?.href ?? null,
        compareActive: !!links.find((l) => l.text === 'Compare')?.active,
        buildsActive: !!links.find((l) => l.text === 'Builds')?.active,
        tabs: Array.from(document.querySelectorAll('.build-nav-tab')).map((a) => (a.textContent || '').trim()),
        mobileItems: Array.from(document.querySelectorAll('.build-nav-mobile-item')).map((a) => (a.textContent || '').trim()),
        footerCount: document.querySelectorAll('.site-footer').length,
      };
    });
    const editTopNav = await readTopNav();
    assert(editTopNav.compareHref === `#/build/${MAIN_BUILD.id}/compare` && !editTopNav.compareActive && editTopNav.buildsActive && editTopNav.mobileItems.length === 5 && !editTopNav.mobileItems.includes('Compare'), `build Sheet: topbar Compare is build-scoped but inactive, Builds active, 5-tab workspace + dropdown without Compare: ${JSON.stringify(editTopNav)}`);
    await gotoRoute(page, `/build/${MAIN_BUILD.id}/compare`);
    await page.waitForSelector('.compare-page .compare-header-title h1');
    await page.waitForSelector('.compare-contender-card', { timeout: 25000 });
    await page.waitForTimeout(900);
    const buildCompareNav = await page.evaluate(() => {
      const links = Array.from(document.querySelectorAll('.topnav-link')).map((a) => ({
        text: (a.textContent || '').trim(),
        href: a.getAttribute('href'),
        active: a.classList.contains('is-active'),
      }));
      const compare = links.find((l) => l.text === 'Compare');
      const builds = links.find((l) => l.text === 'Builds');
      return {
        compareHref: compare?.href ?? null,
        compareActive: !!compare?.active,
        buildsActive: !!builds?.active,
        tabs: Array.from(document.querySelectorAll('.build-nav-tab')).map((a) => (a.textContent || '').trim()),
        mobileItems: Array.from(document.querySelectorAll('.build-nav-mobile-item')).map((a) => (a.textContent || '').trim()),
        heading: (document.querySelector('.compare-header-title h1')?.textContent || '').trim(),
        duplicateCompareNav: document.querySelectorAll('.compare-page a[href="#/compare"], .compare-page .compare-topbar, .compare-page .compare-recovery a[href="#/compare"]').length,
        footerCount: document.querySelectorAll('.site-footer').length,
        mobileNavCount: document.querySelectorAll('.mobile-nav').length,
      };
    });
    assert(buildCompareNav.compareHref === `#/build/${MAIN_BUILD.id}/compare` && buildCompareNav.compareActive && !buildCompareNav.buildsActive, `build Compare: topbar Compare stays build-scoped and is the only active topbar tab: ${JSON.stringify(buildCompareNav)}`);
    assert(buildCompareNav.tabs.join('|') === 'Sheet|Numbers|Optimize|Upgrade|Playbook' && buildCompareNav.mobileItems.join('|') === 'Sheet|Numbers|Optimize|Upgrade|Playbook' && buildCompareNav.heading === `Compare ${MAIN_BUILD.name}`, `build Compare keeps the 5-tab Sheet/Numbers/Optimize/Upgrade/Playbook workspace rail (no Compare tab) + build-scoped heading: ${JSON.stringify(buildCompareNav)}`);
    assert(buildCompareNav.duplicateCompareNav === 0 && buildCompareNav.footerCount === 0 && buildCompareNav.mobileNavCount === 0, `build Compare page has no duplicate Compare/topbar/footer/mobile nav: ${JSON.stringify(buildCompareNav)}`);
    await assertNoStaleCopy(page, 'Shell');
    ok('Shell v4.2.3: 36px sticky topbar/3 links/hidden footer on build, global topbar Jobs chip, 6-link footer incl Owner (no Tutorial), /owner trimmed token dialog (empty password input, Enter admin token placeholder, remember unchecked default, no path/bundle hints), topbar Compare build-scoped + active on /build/:id/compare, 5-tab Sheet/Numbers/Optimize/Upgrade/Playbook workspace rail without Team/Submit/Compare (desktop + mobile dropdown), palette 4 scopes + type tabs/groups counts + settings jump + burning sprites/icons + Hell Knight Enter detail, legacy redirects /guides /submit /data /plan /guide /fusion, 34px sticky workspace rail');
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
    const tutBody = norm(await page.locator('.tutorial-page').innerText()).toLowerCase();
    const tutorialNeedles = [
      'spec & perks', 'use & next', 'cross-slot', 'swap with',
      'sheet · numbers · optimize · upgrade · playbook', 'submit lives in the build',
      'live-only stage', 'no playback controls', 'top-bar jobs', 'score anatomy',
      'all, approved, in review, needs changes and declined', 'owner page at #/owner',
      'horizon 20', 'version 4.2.3', 'sheet categories panel', 'shown to the reviewer',
      'remembered category', 'in-app acquisition checklist',
      'artifact field order', 'five-tab workspace',
      'does-not-stack warnings', 'codex deep links', 'nested glossary tips',
      'video and step visuals show the v4.1 ui; text reflects v4.2.3.',
    ];
    const tutorialStale = /setup tab|inline gear|recommended picks|q44|releases\b|max damage|6-tab|six-tab|edit · numbers|pause, prev, next and replay|sheet \| team|sheet · team|synergy matrix|team gear|team tab|gear lives in team|party synergy|admin_token|owner console|\bworkbook\b|\btheatre\b|version 4\.2\.1/.test(tutBody);
    assert(tutorialNeedles.every((needle) => tutBody.includes(needle)) && !tutorialStale, `Tutorial copy reflects v4.2.3 release (5-tab rail, Sheet categories, remembered category, Acquisition, Artifact order, hover tooltips, v4.1-media caveat, no token/Team Gear copy): missing=${tutorialNeedles.filter((n) => !tutBody.includes(n)).join(', ')} stale=${tutorialStale}`);
    await assertNoStaleCopy(page, 'Tutorial');
    await assertNoNativeTitles(page, 'Tutorial');
    await assertFontFloor(page, 'Tutorial');
    await shot(page, '18-tutorial-desktop', false);
    ok('Tutorial v4.2.3 copy + single walkthrough video (Feature walkthrough 1:35) + poster/MP4/VTT, paused player, 12 chapters/rail, 8 quick-start steps, 9 visual guides, 5 download chips, collapsible transcript with chapter seek, ?chapter= deep links + unknown fallback, 11px floor');
    await context.close();
  }

  // ---------------------------------------------------------------- Upgrade v4 (Paste tab, non-destructive default, target reached proof, diff, apply/undo/save copy)
  if (want('upgrade')) {
    const { context, page } = await newPage({ width: 1440, height: 1000 }, { seedBuilds: [MAIN_BUILD, UPGRADE_TARGET, REACHED_TARGET, SAME_TARGET] });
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
    // Self target is labelled current, disabled and excluded from selection.
    const currentTarget = page.locator('[data-testid="upgrade-current-target"]');
    assert((await currentTarget.count()) === 1 && (await currentTarget.isDisabled()) && /This build — current/.test(norm(await currentTarget.innerText())), `self target shows "This build — current" disabled: ${norm(await currentTarget.innerText().catch(() => ''))}`);
    await currentTarget.evaluate((el) => el.click());
    await page.waitForTimeout(150);
    assert((await targetTrigger.getAttribute('aria-expanded')) === 'true' && /Choose target/.test(norm(await targetTrigger.innerText())), 'disabled self target cannot be selected');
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
    const pickTarget = async (name) => {
      if ((await page.locator('[data-testid="upgrade-target-panel"]').count()) === 0) {
        await page.locator('[data-testid="upgrade-target-combobox"]').click();
      }
      await page.waitForSelector('[data-testid="upgrade-target-panel"]');
      await page.waitForSelector('.up-target-option');
      const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const opt = page.locator('.up-target-option').filter({ has: page.locator('strong', { hasText: new RegExp(`^${escaped}$`) }) });
      assert((await opt.count()) === 1, `unique upgrade target option ${name} (${await opt.count()})`);
      await opt.click();
    };
    // Pick Saved target by exact option name.
    await page.locator('.up-target-tab', { hasText: /^Saved/ }).click();
    await page.waitForSelector('.up-target-option');
    await pickTarget(UPGRADE_TARGET.name);
    await page.waitForTimeout(700);
    const summary = norm(await page.locator('.up-target-summary').innerText());
    assert(/Saved/i.test(summary) && summary.includes(norm(UPGRADE_TARGET.name)) && /Legal/i.test(summary), `selected target summary shows saved target + legal: ${summary.slice(0, 200)}`);
    const presetLabels = (await page.locator('.up-preset').allInnerTexts()).map(norm);
    assert(presetLabels.join('|') === 'Non-destructive|All|Gear|Creatures+team|None', `Upgrade presets: ${presetLabels.join(' | ')}`);
    assert((await page.locator('.up-preset.is-active').getAttribute('data-preset')) === 'non-destructive', 'Non-destructive preset is default');
    const sticky = page.locator('[data-testid="upgrade-apply-bar"]');
    assert((await sticky.count()) === 1 && /Apply \d+ change/.test(norm(await page.locator('[data-testid="upgrade-apply-primary"]').innerText())), 'Apply bar shows selected count + apply button');
    assert((await page.locator('.up-sticky-destructive').count()) === 0, 'default Non-destructive selection includes zero destructive actions');
    const diff = page.locator('[data-testid="upgrade-diff"]');
    assert((await diff.count()) === 1 && /Before/i.test(norm(await diff.locator('.up-section-title').innerText())) && (await page.locator('[data-testid="diff-summary"]').innerText()).length > 0, `Before/After diff renders summary: ${norm(await diff.locator('.up-section-title').innerText())}`);
    assert((await page.locator('.up-changes .upgrade-action').count()) >= 1, 'Changes list shows upgrade actions');
    const impact = page.locator('[data-testid="upgrade-impact"]');
    const impactText = norm(await impact.innerText());
    assert((await impact.count()) === 1 && /Projected impact/i.test(impactText) && /Benchmark gear/i.test(impactText) && /Lv 100/.test(impactText) && /20 turns/.test(impactText) && /Benchmark score/i.test(impactText) && /Target vs current/i.test(impactText) && /Training Dummy benchmark/i.test(impactText) && /Enemy attack benchmark/i.test(impactText), `Upgrade Projected impact renders benchmark score/metrics/diff + proof cards: ${impactText.slice(0, 200)}`);
    assert((await impact.locator('[data-testid="impact-metrics"] .up-impact-row').count()) >= 3 && (await impact.locator('.up-impact-delta').count()) >= 1 && (await impact.locator('.up-impact-kind-row').count()) >= 1, 'Projected impact shows before/after metric bars, deltas and target-vs-current kind rows');
    // Diff groups start collapsed; single Collapse all / Expand all control toggles.
    assert((await page.locator('.up-diff-groups .up-diff-group').count()) >= 1 && (await page.locator('.up-diff-group .up-diff-fields').count()) === 0, 'diff groups start collapsed by default');
    const collapseAll = page.locator('button', { hasText: /^(Collapse all|Expand all)$/ });
    assert((await collapseAll.count()) === 1 && norm(await collapseAll.innerText()) === 'Collapse all', 'single Collapse all control shown with default first group expanded');
    await collapseAll.click();
    await page.waitForTimeout(150);
    assert(norm(await collapseAll.innerText()) === 'Expand all' && (await page.locator('.up-group[data-open="true"]').count()) === 0, 'single control collapses all action groups');
    await collapseAll.click();
    await page.waitForTimeout(150);
    assert(norm(await collapseAll.innerText()) === 'Collapse all' && (await page.locator('.up-group[data-open="true"]').count()) >= 1, 'single control expands all action groups');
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
    await pickTarget(UPGRADE_TARGET.name);
    await page.waitForTimeout(650);
    const applyBtn = page.locator('[data-testid="upgrade-apply-primary"]');
    await applyBtn.click();
    await page.waitForSelector('[data-testid="applied-banner"]', { timeout: 6000 });
    const banner = norm(await page.locator('[data-testid="applied-banner"]').innerText());
    assert(/Applied \d+ action/i.test(banner), `apply shows applied banner: ${banner.slice(0, 180)}`);
    assert((await page.locator('.upgrade-notice-undo').count()) === 1, 'applied banner offers single Undo');
    await page.locator('.upgrade-notice-undo').click();
    await page.waitForTimeout(350);
    assert(/Last upgrade undone/.test(norm(await page.locator('[data-testid="applied-banner"]').innerText())), 'Undo restores previous build');

    // Reached target: applying every ranked change lands on the target proof panel.
    await pickTarget(REACHED_TARGET.name);
    await page.waitForTimeout(650);
    await page.locator('.up-preset[data-preset="all"]').click();
    await page.waitForTimeout(200);
    await page.locator('[data-testid="upgrade-apply-primary"]').click();
    await page.waitForTimeout(400);
    if (await page.locator('.upgrade-confirm-apply').count()) {
      await page.locator('.upgrade-confirm-apply').click();
    }
    await page.waitForSelector('[data-testid="on-target-panel"]', { timeout: 6000 });
    await page.waitForTimeout(350);
    const reached = page.locator('[data-testid="on-target-panel"]');
    const reachedText = norm(await reached.innerText());
    assert(norm(await page.locator('[data-testid="target-reached-headline"]').innerText()) === `Target reached — matches ${REACHED_TARGET.name}`, `target-reached headline: ${norm(await page.locator('[data-testid="target-reached-headline"]').innerText())}`);
    assert(/0 differences across 7 sections · snapshot Jun 5, 2026/.test(norm(await page.locator('[data-testid="target-reached-proof"]').innerText())), `target-reached proof line: ${norm(await page.locator('[data-testid="target-reached-proof"]').innerText())}`);
    assert((await reached.locator('.up-reached-action').count()) === 4 && /Run Optimize on this build/.test(reachedText) && /Compare with target/.test(reachedText) && /Choose another target/.test(reachedText) && /Save as new build/.test(reachedText), `target-reached actions: ${reachedText.slice(0, 260)}`);
    assert((await page.locator('[data-testid="target-reached-optimize"]').getAttribute('href')) === `#/build/${MAIN_BUILD.id}/optimize` && (await page.locator('[data-testid="target-reached-compare"]').getAttribute('href')) === `#/build/${MAIN_BUILD.id}/compare`, 'target-reached Optimize/Compare links point to build routes');
    const reachedSnap = page.locator('[data-testid="reached-benchmark-snapshot"]');
    assert((await reachedSnap.count()) === 1 && /Benchmark score/i.test(norm(await reachedSnap.innerText())) && (await reachedSnap.locator('.up-reached-snap-row').count()) === 4, 'Target reached panel shows benchmark snapshot score + 4 bars');
    assert(/now on target/i.test(norm(await page.locator('[data-testid="applied-banner"]').innerText())) && (await page.locator('.upgrade-notice-undo').count()) === 1, 'applied banner reports now on target + single Undo');
    const reachedView = page.locator('[data-testid="applied-view-changes"]');
    assert((await reachedView.count()) === 1 && (await reachedView.getAttribute('aria-expanded')) === 'false' && norm(await reachedView.innerText()) === 'View what changed', 'View what changed starts collapsed');
    assert((await page.locator('[data-testid="reached-diff"]').count()) === 0, 'reached diff hidden until toggled');
    await reachedView.click();
    await page.waitForTimeout(250);
    assert((await reachedView.getAttribute('aria-expanded')) === 'true' && norm(await reachedView.innerText()) === 'Hide what changed' && (await page.locator('[data-testid="reached-diff"]').count()) === 1 && /changed field/.test(norm(await page.locator('[data-testid="reached-diff"]').innerText())), 'View what changed expands reached diff proof');
    await reachedView.click();
    await page.waitForTimeout(200);
    assert((await page.locator('[data-testid="reached-diff"]').count()) === 0, 'View what changed collapses again');
    const upgradeText = norm(await page.locator('.upgrade-page').innerText());
    assert(!/no upgrade actions remain/i.test(upgradeText) && !/\bOn target\b/.test(upgradeText), 'old On target / no upgrade actions remain copy removed');
    await page.locator('.upgrade-notice-undo').click();
    await page.waitForTimeout(350);
    assert(/Last upgrade undone/.test(norm(await page.locator('[data-testid="applied-banner"]').innerText())) && (await page.locator('[data-testid="on-target-panel"]').count()) === 0, 'Undo from reached state restores build + clears reached panel');

    // Already-matching target: proof panel without an applied banner or View what changed.
    await pickTarget(SAME_TARGET.name);
    await page.waitForTimeout(650);
    await page.waitForSelector('[data-testid="on-target-panel"]');
    assert(norm(await page.locator('[data-testid="target-reached-headline"]').innerText()) === `Already matches ${SAME_TARGET.name}`, `already-matches headline: ${norm(await page.locator('[data-testid="target-reached-headline"]').innerText())}`);
    assert(/0 differences across 7 sections · snapshot Jun 6, 2026/.test(norm(await page.locator('[data-testid="target-reached-proof"]').innerText())), `already-matches proof line: ${norm(await page.locator('[data-testid="target-reached-proof"]').innerText())}`);
    assert((await page.locator('.up-reached-action').count()) === 4 && (await page.locator('[data-testid="applied-banner"]').count()) === 0 && (await page.locator('[data-testid="reached-view-changes"]').count()) === 0 && (await page.locator('[data-testid="applied-view-changes"]').count()) === 0, 'Already matches shows next-step actions only (no applied banner/View what changed)');
    await assertNoStaleCopy(page, 'Upgrade');
    await assertNoNativeTitles(page, 'Upgrade');
    await assertFontFloor(page, 'Upgrade');
    await shot(page, '16-upgrade-desktop', false);
    ok('Upgrade v4: empty target state, target combobox Saved/Shared/Paste, self target "This build — current" disabled, Paste pane + invalid error, default Non-destructive preset (0 destructive) + presets, collapsed diff groups + single Expand/Collapse all, Save as new build adds copy leaving original untouched, Apply banner + single Undo, target-reached proof ("Target reached — matches …" + 0 differences + 4 next-step actions + collapsed View what changed), Already matches proof, no old On target copy, 0 native titles, 11px floor');
    await context.close();
  }

  // ---------------------------------------------------------------- Optimize v4.2.2 (left rail + main showcase/results, live-only progress, topbar Jobs)
  if (want('optimize')) {
    const ANIM_BUILD = makeBuild({
      id: 'build_smoke_anim', name: 'Smoke Animator Squad', specId: 'spec:animator',
      creatureIds: ['creature:animatus', 'creature:dread-wight', 'creature:asclepias-fae', 'creature:blessed-chimera', 'creature:gravekeeper', 'creature:lich-king'],
      gear: 'full', updatedAt: '2026-05-27T12:00:00.000Z',
    });
    const { context, page } = await newPage({ width: 1440, height: 1000 }, { seedBuilds: [MAIN_BUILD, ALPHA_BUILD, ANIM_BUILD] });
    await gotoRoute(page, `/build/${MAIN_BUILD.id}/optimize`);
    await page.waitForSelector('.optimize-page');
    await page.waitForTimeout(600);
    const runbar = norm(await page.locator('.opt-runbar').innerText());
    assert(/Optimize/i.test(runbar) && /Balanced/i.test(runbar) && /All creatures/.test(runbar) && /Run optimizer/.test(runbar), `runbar shows goal/pool/Run: ${runbar.slice(0, 180)}`);
    const poolCard = norm(await page.locator('.opt-pool-card').innerText());
    assert(/All creatures/.test(poolCard) && /1,362 eligible/.test(poolCard) && /Artifact, Nether & gems . Optimize freely/.test(poolCard), `pool card reflects default pool + loadout policy: ${poolCard}`);
    const configText = norm(await page.locator('.opt-config').innerText());
    assert(/Goal/i.test(configText) && /Candidate pool/i.test(configText) && /What may change/i.test(configText) && /Scoring/i.test(configText), 'config exposes Goal/Pool/What may change/Scoring sections');
    const presetCards = await page.locator('.opt-preset-card').evaluateAll((els) => els.map((el) => ({
      label: (el.querySelector('.opt-preset-name')?.textContent || '').trim(),
      active: el.classList.contains('is-active'),
      badge: (el.querySelector('.opt-preset-badge')?.textContent || '').trim(),
    })));
    assert(presetCards.length === 10 && presetCards.map((p) => p.label).join('|') === 'Balanced|Never die|Turn-0 clear|Speed farm|Boss killer|DoT / attrition|Stat stack|Multi-cast & extra turns|Dodge / control lock|Minions / tribal' && presetCards.find((p) => p.active)?.label === 'Balanced', `10 optimizer strategy presets with Balanced active: ${presetCards.map((p) => p.label).join(' | ')}`);
    assert(presetCards.find((p) => p.label === 'Never die')?.badge === 'No-loss', 'Never die card carries the No-loss objective badge');
    assert((await page.locator('.opt-moves input').count()) === 9 && (await page.locator('.opt-moves input:checked').count()) === 0 && norm(await page.locator('.opt-moves-section .opt-sec-badge').innerText()) === '0/9', 'all 9 move groups start off (0/9) by default');

    // Advanced setup: opens/closes, Simulation snapshot, Gear policy, Stage preset + caps, Config reset.
    const advanced = page.locator('details.opt-advanced');
    assert(!(await advanced.evaluate((el) => el.open)), 'Advanced setup starts collapsed');
    await page.locator('details.opt-advanced > summary').click();
    await page.waitForTimeout(250);
    assert(await advanced.evaluate((el) => el.open), 'Advanced setup opens from its summary');
    const advText = norm(await advanced.innerText());
    assert(/Simulation snapshot/i.test(advText) && /Artifact, Nether & gems policy/i.test(advText) && /Stage preset & caps/i.test(advText) && /Config & saved results/i.test(advText), 'Advanced setup exposes snapshot/loadout/stage/config sections');
    assert((await advanced.locator('input[aria-label="Turn horizon"]').inputValue()) === '20', 'Optimize local snapshot starts at default 20 turns');
    const stagePreset = page.locator('select[aria-label="Stage preset"]');
    assert((await stagePreset.count()) === 1 && (await stagePreset.inputValue()) === '', 'Stage preset defaults to None (uncapped)');
    const stageOptions = (await stagePreset.locator('option').allInnerTexts()).map(norm);
    assert(stageOptions.length === 6 && /^None/.test(stageOptions[0]) && stageOptions.some((t) => /^Early/.test(t)) && stageOptions.some((t) => /^Mid/.test(t)) && stageOptions.some((t) => /^Late/.test(t)) && stageOptions.some((t) => /^Gate of the Gods/.test(t)) && stageOptions.some((t) => /^Endgame/.test(t)), `generic stage preset options: ${stageOptions.join(' | ')}`);
    assert((await page.locator('.opt-caps-line').count()) === 0, 'no stage caps active by default');
    const gearPolicy = page.locator('select[aria-label="Artifact, Nether & gems policy"]');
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
    assert(!(await advanced.evaluate((el) => el.open)), 'Advanced setup closes from its summary');

    // Left config rail + main showcase/results layout; no bottom job strip/body padding; no stage playback controls.
    const optLayout = await page.evaluate(() => {
      const layout = document.querySelector('.opt-layout');
      const cfg = document.querySelector('.opt-config');
      const main = document.querySelector('.opt-main');
      const r = (el) => { const x = el.getBoundingClientRect(); return { x: Math.round(x.x), y: Math.round(x.y), w: Math.round(x.width), h: Math.round(x.height) }; };
      return {
        children: layout ? Array.from(layout.children).map((c) => String(c.className).split(' ')[0]) : [],
        cfg: r(cfg), main: r(main),
        strip: document.querySelectorAll('.opt-jobstrip, .opt-replay-strip').length,
        legacyPad: document.body.classList.contains('has-opt-jobstrip') || document.body.classList.contains('has-opt-jobstrip-optimize') || document.body.classList.contains('has-opt-jobstrip-build'),
        playback: document.querySelectorAll('.ols-controls, .ols-ctrl-btn, .opt-progress select, [aria-label="Stage playback speed"]').length,
        jobsTrigger: (() => { const b = document.querySelector('.topbar-jobs-trigger'); return b ? { text: (b.innerText || '').replace(/\s+/g, ' ').trim(), aria: b.getAttribute('aria-label') || '', h: Math.round(b.getBoundingClientRect().height) } : null; })(),
      };
    });
    assert(optLayout.children.join('|') === 'opt-config|opt-main' && optLayout.cfg.w >= 240 && optLayout.cfg.w <= 340 && optLayout.main.w > optLayout.cfg.w + 300 && optLayout.main.x > optLayout.cfg.x + optLayout.cfg.w - 5, `Optimize layout uses left config rail + main showcase/results column: ${JSON.stringify(optLayout)}`);
    assert(optLayout.strip === 0 && !optLayout.legacyPad && optLayout.playback === 0, `Optimize has no bottom job strip, body padding or playback controls: ${JSON.stringify({ strip: optLayout.strip, legacyPad: optLayout.legacyPad, playback: optLayout.playback })}`);
    assert(optLayout.jobsTrigger && /^Jobs/.test(optLayout.jobsTrigger.text) && /Background jobs \(\d+\)/.test(optLayout.jobsTrigger.aria), `global topbar Jobs chip renders on Optimize: ${JSON.stringify(optLayout.jobsTrigger)}`);

    // All move groups on, start run -> live-only progress + topbar Jobs popover cancel.
    await page.locator('.opt-moves-section .opt-mini-actions button', { hasText: /^All$/ }).click();
    await page.waitForTimeout(200);
    assert((await page.locator('.opt-moves input:checked').count()) === 9, 'All enables 9/9 move groups for the run');
    await page.locator('.opt-run-btn').click();
    await page.waitForSelector('.opt-progress', { timeout: 8000 });
    await page.waitForTimeout(400);
    const live = await page.evaluate(() => {
      const stage = document.querySelector('.opt-progress .ols');
      const slot = document.querySelector('.opt-stage-slot');
      const main = document.querySelector('.opt-main');
      const r = (el) => { const x = el.getBoundingClientRect(); return { x: Math.round(x.x), y: Math.round(x.y), w: Math.round(x.width), h: Math.round(x.height) }; };
      return {
        ariaHidden: stage?.getAttribute('aria-hidden'),
        mode: stage?.getAttribute('data-mode'),
        tiles: document.querySelectorAll('.opt-progress .ols-party .ols-tile').length,
        bays: document.querySelectorAll('.opt-progress .ols-party').length,
        lanes: document.querySelectorAll('.opt-progress .ols-lanes .ols-lane').length,
        controls: document.querySelectorAll('.ols-controls, .ols-ctrl-btn, .opt-progress select').length,
        progressBtns: Array.from(document.querySelectorAll('.opt-progress button')).map((b) => (b.innerText || b.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim()),
        bar: (() => { const b = document.querySelector('.opt-progress [role="progressbar"][aria-label="Optimization progress"]'); return b ? { now: b.getAttribute('aria-valuenow'), text: b.getAttribute('aria-valuetext') || '' } : null; })(),
        stage: r(stage), slot: r(slot), main: r(main),
        overflow: document.documentElement.scrollWidth - window.innerWidth,
        jobs: (() => { const b = document.querySelector('.topbar-jobs-trigger'); return b ? { cls: b.className, text: (b.innerText || '').replace(/\s+/g, ' ').trim(), aria: b.getAttribute('aria-label') || '' } : null; })(),
        toastSlot: !!document.querySelector('#opt-job-toast-slot'),
      };
    });
    assert(live.ariaHidden === 'true' && live.mode === 'live' && live.tiles === 6 && live.bays === 1 && live.lanes === 4 && live.controls === 0 && live.progressBtns.join('|') === 'Cancel search' && live.bar && Number(live.bar.now) >= 0 && Number(live.bar.now) <= 100, `live-only Optimize stage shows real progress: single 3x2 party bay, 4 lanes, only Cancel search, no playback controls: ${JSON.stringify(live)}`);
    assert(live.slot.x >= live.main.x - 2 && live.slot.w >= live.main.w - 80 && live.slot.y >= live.main.y - 2 && live.overflow <= 0 && live.toastSlot, `live showcase fills main column beside left rail + reserved toast slot: ${JSON.stringify({ slot: live.slot, main: live.main, overflow: live.overflow })}`);
    assert(live.jobs && /is-running/.test(live.jobs.cls) && /\d+%/.test(live.jobs.text) && /running \d+%/.test(live.jobs.aria), `topbar Jobs chip reflects live run progress: ${JSON.stringify(live.jobs)}`);
    await page.locator('.topbar-jobs-trigger').click();
    await page.waitForSelector('#topbar-jobs-pop');
    await page.waitForTimeout(250);
    const jobsPop = norm(await page.locator('#topbar-jobs-pop').innerText());
    assert(/Background jobs/i.test(jobsPop) && (await page.locator('#topbar-jobs-pop .opt-jobs-group').first().getAttribute('aria-label')) === 'Active job' && jobsPop.includes(MAIN_BUILD.name) && /Cancel/i.test(jobsPop) && /Close/i.test(jobsPop), `topbar Jobs popover opens with active job and Cancel: ${jobsPop.slice(0, 220)}`);
    await page.locator('#topbar-jobs-pop button[aria-label^="Cancel optimization"]').click();
    await page.waitForSelector('.opt-progress', { state: 'detached', timeout: 8000 });
    await page.waitForTimeout(400);
    if ((await page.locator('#topbar-jobs-pop').count()) === 0) {
      await page.locator('.topbar-jobs-trigger').click();
      await page.waitForSelector('#topbar-jobs-pop');
      await page.waitForTimeout(200);
    }
    const cancelledPop = norm(await page.locator('#topbar-jobs-pop').innerText());
    assert(/Finished/i.test(cancelledPop) && /Cancelled/i.test(cancelledPop) && cancelledPop.includes(MAIN_BUILD.name), `cancel from topbar Jobs marks the job Cancelled in Finished: ${cancelledPop.slice(0, 220)}`);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
    assert((await page.locator('#topbar-jobs-pop').count()) === 0 && (await page.locator('.opt-error').count()) === 0, 'Esc closes jobs popover + cancel does not surface an error');
    assert(/Run optimizer/i.test(norm(await page.locator('.opt-run-btn').innerText())) && !(await page.locator('.opt-run-btn').isDisabled()), 'Run optimizer returns enabled after cancel');

    // Second build defaults All creatures + cancel from topbar Jobs popover.
    await gotoRoute(page, `/build/${ALPHA_BUILD.id}/optimize`);
    await page.waitForSelector('.optimize-page');
    await page.waitForTimeout(500);
    assert((await page.locator('.opt-pool-card').innerText()).includes('All creatures'), 'ALPHA optimize defaults to All creatures pool');
    await page.locator('.opt-moves-section .opt-mini-actions button', { hasText: /^All$/ }).click();
    await page.waitForTimeout(150);
    await page.locator('.opt-run-btn').click();
    await page.waitForSelector('.opt-progress', { timeout: 8000 });
    await page.waitForTimeout(300);
    await page.locator('.topbar-jobs-trigger').click();
    await page.waitForSelector('#topbar-jobs-pop');
    await page.waitForTimeout(200);
    const activeCancel = page.locator('#topbar-jobs-pop button[aria-label^="Cancel optimization"]');
    assert((await activeCancel.count()) === 1, 'topbar Jobs popover exposes Cancel for active job');
    await activeCancel.click();
    await page.waitForSelector('.opt-progress', { state: 'detached', timeout: 8000 });
    await page.waitForTimeout(250);
    if (await page.locator('#topbar-jobs-pop').count()) { await page.keyboard.press('Escape'); await page.waitForTimeout(200); }

    // Fast complete run (Current build pool + Party order): live stage -> settled results, in-flow toast, no replay strip.
    await page.locator('.opt-pool-card').click();
    await page.waitForSelector('.cnp-modal');
    await page.locator('.cnp-row', { has: page.locator('.cnp-row-label', { hasText: /^Current build$/ }) }).click();
    await page.waitForTimeout(150);
    await page.locator('.cnp-modal .btn-primary', { hasText: 'Done' }).click();
    await page.waitForSelector('.cnp-modal', { state: 'detached' });
    await page.waitForTimeout(250);
    assert(/Current build/.test(norm(await page.locator('.opt-pool-card').innerText())) && /6 eligible/.test(norm(await page.locator('.opt-pool-card').innerText())), `pool switched to Current build: ${norm(await page.locator('.opt-pool-card').innerText())}`);
    await page.locator('.opt-moves-section .opt-mini-actions button', { hasText: /^None$/ }).click();
    await page.waitForTimeout(120);
    await page.locator('.opt-move', { hasText: 'Party order' }).locator('input').check();
    await page.waitForTimeout(150);
    assert((await page.locator('.opt-moves input:checked').count()) === 1, 'Optimizer run limited to one move group for fast completion');
    await page.locator('.opt-run-btn').click();
    await page.waitForSelector('.opt-progress', { timeout: 10000 });
    await page.waitForTimeout(300);
    assert((await page.locator('.opt-progress .ols-controls, .opt-progress .ols-ctrl-btn, .opt-progress select').count()) === 0 && (await page.locator('.opt-progress .ols-tile').count()) === 6, 'live-only progress keeps real 6-tile party with no playback controls');
    await page.waitForSelector('.opt-result-head', { timeout: 90000 });
    await page.waitForSelector('.opt-progress', { state: 'detached', timeout: 10000 });
    await page.waitForTimeout(450);
    assert((await page.locator('.opt-progress, .opt-replay-strip, .opt-jobstrip').count()) === 0, 'finished Optimize settles on results with live stage/playback/replay strip gone');
    const resultHead = page.locator('.opt-result-head');
    const resultHeadText = norm(await resultHead.innerText());
    assert((await resultHead.count()) === 1 && /Results/.test(resultHeadText) && /Save copy/.test(resultHeadText), `Optimize results header renders after live progress: ${resultHeadText.slice(0, 140)}`);
    const resultActions = (await resultHead.locator('.opt-actions-row > button, .opt-actions-row > .opt-export-menu > button').allInnerTexts()).map(norm);
    assert(resultActions.length === 4 && /^Save copy(?: anyway)?$/.test(resultActions[0]) && resultActions[1] === 'Save & Compare' && resultActions[2] === 'Export' && resultActions[3] === 'Pin candidate', `result header actions trimmed to Save copy / Save & Compare / Export / Pin candidate: ${resultActions.join(' | ')}`);
    const saveCompareBtns = page.locator('button', { hasText: /Save & Compare/i });
    const saveCompareCount = await saveCompareBtns.count();
    const saveCompareInHeader = saveCompareCount === 1 && await saveCompareBtns.first().evaluate((el) => !!el.closest('.opt-result-head'));
    assert((await page.locator('.opt-result-head .opt-actions-row button', { hasText: /Save & Compare/i }).count()) === 1 && saveCompareInHeader, `single Save & Compare action in results header (count=${saveCompareCount})`);
    assert((await page.locator('.opt-replay-strip, .opt-replay-stage-btn, .opt-progress.is-done-stage').count()) === 0 && !/Replay stage|Hide stage|Skip to results/i.test(norm(await page.locator('.optimize-page').innerText())), 'stage replay strip and playback controls are gone from results');
    const replayBtnTexts = (await page.locator('.opt-replay-btn').allInnerTexts()).map(norm);
    assert(replayBtnTexts.join('|') === 'Replay dummy|Replay enemy', `result panel exposes on-demand Replay dummy/enemy actions: ${replayBtnTexts.join(' | ')}`);
    const anatomy = page.locator('.opt-anatomy-block[aria-label="Score anatomy charts"]');
    const anatomyText = norm(await anatomy.innerText());
    assert((await anatomy.count()) === 1 && /Score anatomy/i.test(anatomyText) && (await anatomy.locator('.opt-anatomy-chart').count()) === 2 && (await anatomy.locator('.opt-ladder-row').count()) >= 2 && /Objective breakdown/i.test(anatomyText) && /Accepted/i.test(anatomyText) && /Worst-case enemy run/i.test(anatomyText) && /% team HP/i.test(anatomyText), `Score anatomy renders score ladder + objective breakdown + worst-case enemy metrics: ${anatomyText.slice(0, 220)}`);
    const outcomeChart = page.locator('.opt-outcome-block .opt-chart');
    assert((await outcomeChart.count()) === 1 && (await outcomeChart.locator('.opt-chart-row').count()) >= 4, 'Outcome dashboard renders before/after comparison chart with real benchmark rows');
    const doneToast = page.locator('#opt-job-toast-slot .opt-job-toast');
    assert((await doneToast.count()) === 1 && /Optimization complete/i.test(norm(await doneToast.innerText())) && /Open results/.test(norm(await doneToast.innerText())), 'done toast renders inline in reserved Optimize slot');
    await page.locator('.topbar-jobs-trigger').click();
    await page.waitForSelector('#topbar-jobs-pop');
    await page.waitForTimeout(250);
    const finishedPop = norm(await page.locator('#topbar-jobs-pop').innerText());
    assert(/Finished/i.test(finishedPop) && /Open results/i.test(finishedPop) && (await page.locator('#topbar-jobs-pop button[aria-label^="Dismiss"]').count()) >= 1, `topbar Jobs popover lists finished job with Open results + Dismiss: ${finishedPop.slice(0, 220)}`);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
    await assertNoStaleCopy(page, 'Optimize');
    await assertNoNativeTitles(page, 'Optimize');
    await assertFontFloor(page, 'Optimize');
    await shot(page, '15-optimize-desktop', false);

    // Animator/Animatus: live source party shows Animatus once and the accepted result stays legal (no duplicate frames).
    await gotoRoute(page, `/build/${ANIM_BUILD.id}/optimize`);
    await page.waitForSelector('.optimize-page');
    await page.waitForTimeout(450);
    await page.locator('.opt-pool-card').click();
    await page.waitForSelector('.cnp-modal');
    await page.locator('.cnp-row', { has: page.locator('.cnp-row-label', { hasText: /^Current build$/ }) }).click();
    await page.waitForTimeout(120);
    await page.locator('.cnp-modal .btn-primary', { hasText: 'Done' }).click();
    await page.waitForSelector('.cnp-modal', { state: 'detached' });
    await page.waitForTimeout(200);
    await page.locator('.opt-moves-section .opt-mini-actions button', { hasText: /^None$/ }).click();
    await page.waitForTimeout(100);
    await page.locator('.opt-move', { hasText: 'Party order' }).locator('input').check();
    await page.waitForTimeout(120);
    await page.locator('.opt-run-btn').click();
    await page.waitForSelector('.opt-progress .ols-party', { timeout: 10000 });
    const animLive = await page.evaluate(() => {
      const imgs = Array.from(document.querySelectorAll('.opt-progress .ols-tile-sprite img')).map((i) => i.getAttribute('src') || '');
      return { tileCount: document.querySelectorAll('.opt-progress .ols-tile').length, animatusCount: imgs.filter((s) => /spr_crits_battle_1868\.png/.test(s)).length, imgs };
    });
    assert(animLive.tileCount === 6 && animLive.animatusCount === 1, `Animator live showcase renders real source party with Animatus once (no duplicate probe frames): ${JSON.stringify(animLive)}`);
    await page.waitForSelector('.opt-result-head', { timeout: 90000 });
    await page.waitForSelector('.opt-progress', { state: 'detached', timeout: 10000 });
    await page.waitForTimeout(350);
    const animStored = await page.evaluate((id) => {
      const raw = localStorage.getItem(`atlas.optimize.result.build.${id}.v1`);
      const parsed = raw ? JSON.parse(raw) : null;
      const rr = parsed?.snapshot?.result ?? parsed?.result ?? null;
      const best = rr?.best ?? null;
      const party = best?.build?.party || best?.benchmarks?.dummy?.build?.party || [];
      const partyIds = party.map((s) => s?.creatureId).filter(Boolean);
      return { rank: best?.rank ?? null, score: best?.score ?? null, partyIds, animatusCount: partyIds.filter((c) => c === 'creature:animatus').length };
    }, ANIM_BUILD.id);
    assert(animStored.rank === 1 && Number.isFinite(animStored.score) && animStored.animatusCount <= 1, `Animator accepted result is legal with at most one Animatus: ${JSON.stringify(animStored)}`);
    await assertNoNativeTitles(page, 'Optimize Animator');
    await assertFontFloor(page, 'Optimize Animator');

    // Phone optimize: stacked live-only stage, no playback controls, no replay strip; results after Done.
    {
      const { context: mctx, page: mp } = await newPage(
        { width: 390, height: 844 },
        { seedBuilds: [MAIN_BUILD], reducedMotion: 'reduce' },
      );
      await gotoRoute(mp, `/build/${MAIN_BUILD.id}/optimize`);
      await mp.waitForSelector('.optimize-page');
      await mp.waitForTimeout(450);
      await mp.locator('.opt-pool-card').click();
      await mp.waitForSelector('.cnp-modal');
      await mp.locator('.cnp-row', { has: mp.locator('.cnp-row-label', { hasText: /^Current build$/ }) }).click();
      await mp.waitForTimeout(120);
      await mp.locator('.cnp-modal .btn-primary', { hasText: 'Done' }).click();
      await mp.waitForSelector('.cnp-modal', { state: 'detached' });
      await mp.waitForTimeout(200);
      await mp.locator('.opt-moves-section .opt-mini-actions button', { hasText: /^None$/ }).click();
      await mp.waitForTimeout(100);
      await mp.locator('.opt-move', { hasText: 'Party order' }).locator('input').check();
      await mp.waitForTimeout(120);
      await mp.locator('.opt-run-btn').click();
      await mp.waitForSelector('.opt-progress', { timeout: 10000 });
      await mp.waitForTimeout(350);
      const phoneStage = await mp.evaluate(() => {
        const stage = document.querySelector('.opt-live-stage');
        const slot = document.querySelector('.opt-stage-slot');
        const ols = document.querySelector('.opt-progress .ols');
        const body = document.querySelector('.opt-progress .opt-orb-body');
        const r = (el) => { const x = el.getBoundingClientRect(); return { x: Math.round(x.x), y: Math.round(x.y), w: Math.round(x.width), h: Math.round(x.height), bottom: Math.round(x.bottom) }; };
        return {
          stage: r(stage), slot: r(slot), ols: r(ols), body: r(body),
          overflow: document.documentElement.scrollWidth - window.innerWidth,
          controls: document.querySelectorAll('.opt-progress .ols-controls, .opt-progress .ols-ctrl-btn, .opt-progress select').length,
          progressBtns: Array.from(document.querySelectorAll('.opt-progress button')).map((b) => (b.innerText || b.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim()),
          partyBays: document.querySelectorAll('.opt-progress .ols-party').length,
          partyTiles: document.querySelectorAll('.opt-progress .ols-party .ols-tile').length,
          reduced: ols?.classList.contains('is-reduced') || ols?.getAttribute('data-reduced') === 'true',
          strip: document.querySelectorAll('.opt-jobstrip, .opt-replay-strip').length,
        };
      });
      assert(phoneStage.slot && phoneStage.slot.w >= 300 && phoneStage.slot.w <= 374 && phoneStage.slot.h >= 240 && phoneStage.body.y >= phoneStage.stage.bottom - 4 && phoneStage.overflow <= 0, `phone Optimize live stage stacks in viewport without overflow: ${JSON.stringify(phoneStage).slice(0, 400)}`);
      assert(phoneStage.controls === 0 && phoneStage.progressBtns.join('|') === 'Cancel search' && phoneStage.partyBays === 1 && phoneStage.partyTiles === 6 && phoneStage.reduced && phoneStage.strip === 0, `phone live-only stage has one 3x2 party bay, no playback controls or strip: ${JSON.stringify(phoneStage).slice(0, 380)}`);
      await mp.waitForSelector('.opt-result-head', { timeout: 90000 });
      await mp.waitForSelector('.opt-progress', { state: 'detached', timeout: 10000 });
      assert((await mp.locator('.opt-progress, .opt-replay-strip, .opt-jobstrip').count()) === 0 && await mp.locator('.opt-result-head').isVisible(), 'phone Optimize settles on results with no playback replay strip');
      await mctx.close();
    }
    ok('Optimize v4.2.2: left config rail + main showcase/results, 10 presets (Balanced/Never die No-loss), 0/9 moves -> All, Advanced setup (20-turn snapshot/gear policy/stage caps per-build), live-only stage (real 6-tile source party, 4 lanes, no playback controls, Cancel only) + global topbar Jobs chip/popover (active cancel, finished Open results/Dismiss), fast current-pool run settles on results (4 actions, anatomy, outcome chart, inline done toast, no replay strip), Animator source/results show Animatus once and stay legal, phone stacked live-only stage -> results, 0 native titles, 11px floor');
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
    assert((await page.locator('.topbar-compare').count()) === 0, 'mobile outside builds: compact topbar Compare is not rendered (bottom nav owns Compare)');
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
    assert((await page.locator('.build-nav-tab').count()) === 5, 'mobile workspace rail tabs count 5');
    const mobileEditCompare = await page.evaluate(() => {
      const cmp = Array.from(document.querySelectorAll('.topnav-link')).find((a) => (a.textContent || '').trim() === 'Compare');
      const compact = document.querySelector('.topbar-compare');
      const cr = compact?.getBoundingClientRect();
      const visibleNavCompare = Array.from(document.querySelectorAll('.topnav-link, .topbar-compare, .mobile-nav-link')).filter((a) => {
        const r = a.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && ((a.getAttribute('aria-label') || '').trim() === 'Compare' || (a.textContent || '').trim() === 'Compare');
      }).length;
      return {
        href: cmp?.getAttribute('href'),
        active: !!cmp?.classList.contains('is-active'),
        items: Array.from(document.querySelectorAll('.build-nav-mobile-item')).map((a) => (a.textContent || '').trim()),
        compact: compact ? {
          visible: !!cr && cr.width > 0 && cr.height > 0,
          href: compact.getAttribute('href'),
          label: compact.getAttribute('aria-label'),
          active: compact.classList.contains('is-active'),
          ariaCurrent: compact.getAttribute('aria-current'),
          w: cr ? Math.round(cr.width) : 0,
          h: cr ? Math.round(cr.height) : 0,
        } : null,
        visibleNavCompare,
      };
    });
    assert(mobileEditCompare.href === `#/build/${MAIN_BUILD.id}/compare` && !mobileEditCompare.active && mobileEditCompare.items.join('|') === 'Sheet|Numbers|Optimize|Upgrade|Playbook', `mobile Sheet: topbar Compare is build-scoped + workspace dropdown has 5 tabs (no Team/Submit/Compare): ${JSON.stringify(mobileEditCompare)}`);
    assert(mobileEditCompare.compact && mobileEditCompare.compact.visible && mobileEditCompare.compact.href === `#/build/${MAIN_BUILD.id}/compare` && mobileEditCompare.compact.label === 'Compare' && !mobileEditCompare.compact.active && mobileEditCompare.compact.w >= 44 && mobileEditCompare.compact.h >= 44 && mobileEditCompare.visibleNavCompare === 1, `mobile Edit: exactly one visible Compare entry (44px compact topbar link -> build Compare): ${JSON.stringify(mobileEditCompare)}`);
    assert((await page.locator('.wb-row').count()) === 6 && await page.locator('.wb-roster').isVisible(), 'mobile Workbench renders six roster rows');
    assert((await page.locator('.wb-dock').getAttribute('aria-label')) === 'Inspector', 'mobile Workbench docks Inspector');
    const mobileInspBtn = page.locator('.wb-insp-open');
    assert(await mobileInspBtn.isVisible() && /Inspector/.test(norm(await mobileInspBtn.innerText())), `mobile roster header exposes compact Inspector button: ${norm(await mobileInspBtn.innerText())}`);
    await mobileInspBtn.click();
    await page.waitForSelector('.wb-dock.is-mobile-open');
    await page.waitForTimeout(250);
    assert(await page.locator('.wb-dock.is-mobile-open').isVisible() && /Inspector/i.test(norm(await page.locator('.wb-dock-mobile-bar').innerText())) && (await page.locator('.wb-inspector-panel').isVisible()), 'compact Inspector button opens the mobile Inspector bottom sheet');
    await page.locator('.wb-dock-mobile-bar button[aria-label="Close panel"]').click();
    await page.waitForTimeout(250);
    assert((await page.locator('.wb-dock.is-mobile-open').count()) === 0 && !(await page.evaluate(() => document.documentElement.classList.contains('wb-dock-sheet-open'))), 'closing mobile Inspector sheet clears open sheet lock');
    const mobileScroll = await page.evaluate(() => {
      const q = (s) => { const el = document.querySelector(s); if (!el) return null; const cs = getComputedStyle(el); return { overflowY: cs.overflowY, overscroll: cs.overscrollBehaviorY, touchAction: cs.touchAction }; };
      window.scrollTo(0, 0);
      return {
        row: q('.wb-row'), roster: q('.wb-roster'), teamPanel: q('.wb-team-panel'), teamw: q('.teamw'),
        teamwPanel: q('.teamw-panel'), tslot: q('.wb-tslot'), scrollH: document.documentElement.scrollHeight, vh: window.innerHeight,
      };
    });
    assert(mobileScroll.row && mobileScroll.row.overscroll !== 'contain' && mobileScroll.roster && mobileScroll.roster.overscroll !== 'contain' && mobileScroll.teamwPanel && mobileScroll.teamwPanel.overscroll !== 'contain' && mobileScroll.tslot && mobileScroll.tslot.overscroll !== 'contain' && mobileScroll.scrollH > mobileScroll.vh, `mobile Workbench non-scrolling children are not overscroll traps + page scrolls naturally: ${JSON.stringify(mobileScroll)}`);
    const touchCdp = await context.newCDPSession(page);
    await touchCdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 195, y: 520 }] });
    for (let step = 1; step <= 6; step += 1) {
      await touchCdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 195, y: 520 - step * 30 }] });
    }
    await touchCdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForTimeout(350);
    assert(await page.evaluate(() => window.scrollY > 10), 'mobile touch drag scrolls the page over roster/categories panels');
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
    assert((await page.locator('.replay-page .replay-outcome').count()) === 1, 'mobile Replay retains outcome banner');
    await gotoRoute(page, `/build/${MAIN_BUILD.id}/playbook`);
    await page.waitForSelector('.playbook-page .plan-page-sheet');
    await page.waitForTimeout(500);
    await assertNoOverflow(page, 'mobile playbook');
    await assertNoNativeTitles(page, 'Mobile Playbook');
    assert(!(await page.locator('.pb-rail').isVisible().catch(() => false)), 'mobile Playbook hides desktop rail');
    assert((await page.locator('.pb-inline-options').count()) === 0, 'mobile Playbook hides inline options node');
    const mobileToolbarBtns = await page.locator('.pb-toolbar-actions-mobile button').evaluateAll((els) => els.map((el) => ({ text: (el.innerText || '').replace(/\s+/g, ' ').trim(), h: Math.round(el.getBoundingClientRect().height) })));
    assert(mobileToolbarBtns.map((b) => b.text).join('|') === 'Options|Print / PDF|More' && mobileToolbarBtns.every((b) => b.h >= 44), `mobile Playbook toolbar Options/Print PDF/More + 44px targets: ${JSON.stringify(mobileToolbarBtns)}`);
    const pagerBtnInfo = await page.locator('.pb-pager-btn').evaluateAll((els) => els.map((el) => ({ text: (el.innerText || '').replace(/\s+/g, ' ').trim(), h: Math.round(el.getBoundingClientRect().height), disabled: el.disabled })));
    assert(pagerBtnInfo.length === 2 && pagerBtnInfo[0].text === 'Prev' && pagerBtnInfo[1].text === 'Next' && pagerBtnInfo[0].disabled && pagerBtnInfo.every((b) => b.h >= 44), `mobile Playbook pager Prev/Page/Next: ${JSON.stringify(pagerBtnInfo)}`);
    assert(/^Page 1 \/ \d+/.test(norm(await page.locator('.pb-pager-page').innerText())) && (await page.locator('.pb-pager-section').isVisible()), 'mobile pager shows page count + section');
    assert((await page.locator('[data-testid="pb-inline-options-toggle"]').count()) === 1, 'mobile Playbook exposes single Options sheet toggle');
    await page.locator('[data-testid="pb-inline-options-toggle"]').click();
    await page.waitForSelector('[data-testid="pb-options-sheet"]');
    await assertNoOverflow(page, 'mobile playbook options sheet');
    const sheetOptionsInfo = await page.evaluate(() => {
      const sheet = document.querySelector('[data-testid="pb-options-sheet"]');
      if (!sheet) return null;
      return {
        sheetOptionsHeadingCount: ((sheet.innerText || '').match(/sheet options/gi) || []).length,
        presets: Array.from(sheet.querySelectorAll('.pb-option-sheet .pb-preset-chip, .pb-sheet-presets .pb-preset-chip')).map((el) => (el.textContent || '').replace(/\s+/g, ' ').trim()),
        jumpItems: Array.from(sheet.querySelectorAll('[data-testid="pb-jump-item"]')).map((el) => (el.innerText || '').replace(/\s+/g, ' ').trim()),
        closeH: Math.round(sheet.querySelector('.pb-options-sheet-close')?.getBoundingClientRect().height || 0),
      };
    });
    assert(sheetOptionsInfo && sheetOptionsInfo.sheetOptionsHeadingCount === 1, `Options sheet has single Sheet options heading: ${JSON.stringify(sheetOptionsInfo)}`);
    assert(sheetOptionsInfo.presets.length === 2 && /^Compact · \d+ pages?$/.test(sheetOptionsInfo.presets[0]) && /^Full · \d+ pages?$/.test(sheetOptionsInfo.presets[1]), `Options sheet presets show page counts: ${sheetOptionsInfo.presets.join(' | ')}`);
    assert(sheetOptionsInfo.jumpItems.length >= 6 && sheetOptionsInfo.jumpItems.some((t) => /Party slots/.test(t)) && sheetOptionsInfo.closeH >= 44, `Options sheet Jump to section preset list + 44px close: ${sheetOptionsInfo.jumpItems.join(' | ')}`);
    const partyJump = page.locator('[data-testid="pb-jump-item"]', { hasText: 'Party slots' }).first();
    await partyJump.click();
    await page.waitForSelector('[data-testid="pb-options-sheet"]', { state: 'detached' });
    await page.waitForTimeout(300);
    assert(/^Page 2 \/ \d+/.test(norm(await page.locator('.pb-pager-page').innerText())) && /Party slots/.test(norm(await page.locator('.pb-pager-section').innerText())), `Options Jump closes sheet and jumps to page 2 Party slots: ${norm(await page.locator('.pb-pager-count').innerText())}`);
    // Overview cards: collapse/expand page content.
    const firstSheetToggle = page.locator('.pb-sheet-toggle').first();
    assert((await page.locator('.pb-sheet-toggle').count()) >= 1 && (await firstSheetToggle.innerText()).includes('Collapse page'), 'mobile page cards expose Collapse/Expand control');
    await firstSheetToggle.click();
    await page.waitForTimeout(200);
    assert((await page.locator('.plan-page-sheet').first().getAttribute('class')).includes('is-collapsed') && (await firstSheetToggle.innerText()).includes('Expand page'), 'mobile page card collapses to overview');
    await firstSheetToggle.click();
    await page.waitForTimeout(200);
    assert(!(await page.locator('.plan-page-sheet').first().getAttribute('class')).includes('is-collapsed'), 'mobile page card expands again');
    // More menu.
    await page.locator('[data-testid="pb-mobile-menu-toggle"]').click();
    await page.waitForSelector('[data-testid="pb-mobile-menu"]');
    const moreText = norm(await page.locator('[data-testid="pb-mobile-menu"]').innerText());
    assert(/Share/.test(moreText) && /Export/.test(moreText) && /snapshot|No snapshot/i.test(moreText), `mobile More menu lists Share/Export/snapshot: ${moreText.slice(0, 180)}`);
    await page.keyboard.press('Escape');
    await page.waitForSelector('[data-testid="pb-mobile-menu"]', { state: 'detached' });
    // Sticky stack: workspace nav scrolls away, toolbar (45px) + pager (46px) = ~91px pinned.
    await page.evaluate(() => window.scrollTo(0, 600));
    await page.waitForTimeout(350);
    const mobileSticky = await page.evaluate(() => {
      const r = (el) => { if (!el) return null; const x = el.getBoundingClientRect(); return { top: Math.round(x.top), bottom: Math.round(x.bottom), h: Math.round(x.height) }; };
      const nav = document.querySelector('.playbook-page .build-nav');
      const toolbar = document.querySelector('.pb-toolbar');
      const pager = document.querySelector('.pb-pager');
      return {
        scrollY: Math.round(window.scrollY),
        nav: r(nav), navPos: nav ? getComputedStyle(nav).position : '',
        toolbar: r(toolbar), toolbarPos: toolbar ? getComputedStyle(toolbar).position : '',
        pager: r(pager), pagerPos: pager ? getComputedStyle(pager).position : '',
        overflow: document.documentElement.scrollWidth - window.innerWidth,
      };
    });
    assert(mobileSticky.navPos === 'static' && mobileSticky.nav.bottom <= 0, `mobile Playbook workspace nav scrolls away: ${JSON.stringify(mobileSticky.nav)}`);
    assert(mobileSticky.toolbarPos === 'sticky' && mobileSticky.toolbar.top <= 2 && mobileSticky.pagerPos === 'sticky' && mobileSticky.pager.top >= 43 && mobileSticky.pager.top <= 48 && Math.abs((mobileSticky.pager.bottom - mobileSticky.toolbar.top) - 91) <= 2, `mobile Playbook sticky toolbar+pager stack ~91px: ${JSON.stringify({ toolbar: mobileSticky.toolbar, pager: mobileSticky.pager })}`);
    assert(mobileSticky.overflow <= 0, `mobile Playbook no horizontal overflow after scroll: ${mobileSticky.overflow}px`);
    await gotoRoute(page, `/build/${MAIN_BUILD.id}/compare`);
    await page.waitForSelector('.compare-page');
    await page.waitForFunction(() => document.querySelectorAll('.compare-contender-card').length === 3 && document.querySelectorAll('.compare-arena-col').length >= 1, null, { timeout: 25000 });
    await page.waitForTimeout(1000);
    await assertNoOverflow(page, 'mobile compare');
    assert((await page.locator('.compare-contender-card').count()) === 3, 'mobile Compare renders 3 contender cards');
    const mobileCompareNav = await page.evaluate(() => {
      const cmp = Array.from(document.querySelectorAll('.topnav-link')).find((a) => (a.textContent || '').trim() === 'Compare');
      const compact = document.querySelector('.topbar-compare');
      const cr = compact?.getBoundingClientRect();
      const visibleNavCompare = Array.from(document.querySelectorAll('.topnav-link, .topbar-compare, .mobile-nav-link')).filter((a) => {
        const r = a.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && ((a.getAttribute('aria-label') || '').trim() === 'Compare' || (a.textContent || '').trim() === 'Compare');
      }).length;
      return {
        href: cmp?.getAttribute('href'),
        active: !!cmp?.classList.contains('is-active'),
        tabs: Array.from(document.querySelectorAll('.build-nav-tab')).map((a) => (a.textContent || '').trim()),
        items: Array.from(document.querySelectorAll('.build-nav-mobile-item')).map((a) => (a.textContent || '').trim()),
        summary: (document.querySelector('.build-nav-mobile-btn')?.textContent || '').trim(),
        duplicateCompareNav: document.querySelectorAll('.compare-page a[href="#/compare"], .compare-page .compare-topbar').length,
        compact: compact ? {
          visible: !!cr && cr.width > 0 && cr.height > 0,
          href: compact.getAttribute('href'),
          label: compact.getAttribute('aria-label'),
          active: compact.classList.contains('is-active'),
          ariaCurrent: compact.getAttribute('aria-current'),
          w: cr ? Math.round(cr.width) : 0,
          h: cr ? Math.round(cr.height) : 0,
        } : null,
        visibleNavCompare,
      };
    });
    assert(mobileCompareNav.href === `#/build/${MAIN_BUILD.id}/compare` && mobileCompareNav.active && mobileCompareNav.tabs.join('|') === 'Sheet|Numbers|Optimize|Upgrade|Playbook' && mobileCompareNav.items.join('|') === 'Sheet|Numbers|Optimize|Upgrade|Playbook' && mobileCompareNav.summary === 'Tabs' && mobileCompareNav.duplicateCompareNav === 0, `mobile build Compare: topbar Compare build-scoped + active, 5-tab Sheet/Numbers/Optimize/Upgrade/Playbook workspace/dropdown without Team/Submit/Compare, summary Tabs, no duplicate nav: ${JSON.stringify(mobileCompareNav)}`);
    assert(mobileCompareNav.compact && mobileCompareNav.compact.visible && mobileCompareNav.compact.href === `#/build/${MAIN_BUILD.id}/compare` && mobileCompareNav.compact.label === 'Compare' && mobileCompareNav.compact.active && mobileCompareNav.compact.ariaCurrent === 'page' && mobileCompareNav.compact.w >= 44 && mobileCompareNav.compact.h >= 44 && mobileCompareNav.visibleNavCompare === 1, `mobile build Compare: compact topbar Compare is the single visible Compare entry and is active (aria-current=page): ${JSON.stringify(mobileCompareNav)}`);
    await gotoRoute(page, '/settings?section=storage');
    await page.waitForSelector('.settings-page');
    await page.waitForTimeout(350);
    await assertNoOverflow(page, 'mobile settings');
    await assertFontFloor(page, 'Mobile Settings');

    // Every build subroute keeps exactly one visible Compare entry on phones: the compact
    // 44px topbar link → /build/:id/compare, active only on build Compare; dropdown stays 5 tabs.
    for (const [sub, selector] of [
      ['', '.wb-head'],
      ['/numbers', '.numbers-page .numbers-hero'],
      ['/optimize', '.optimize-page'],
      ['/upgrade', '.upgrade-page'],
      ['/playbook', '.plan-page-sheet'],
      ['/submit', '.submit-page'],
      ['/compare', '.compare-page .compare-header-title h1'],
      ['/replay', '.replay-page .replay-panel'],
    ]) {
      await gotoRoute(page, `/build/${MAIN_BUILD.id}${sub}`);
      await page.waitForSelector(selector, { timeout: 20000 });
      await page.waitForTimeout(sub === '/compare' ? 600 : 250);
      const info = await page.evaluate(() => {
        const compact = document.querySelector('.topbar-compare');
        const r = compact?.getBoundingClientRect();
        const visibleNavCompare = Array.from(document.querySelectorAll('.topnav-link, .topbar-compare, .mobile-nav-link')).filter((a) => {
          const b = a.getBoundingClientRect();
          return b.width > 0 && b.height > 0 && ((a.getAttribute('aria-label') || '').trim() === 'Compare' || (a.textContent || '').trim() === 'Compare');
        }).length;
        return {
          visible: !!r && r.width > 0 && r.height > 0,
          href: compact?.getAttribute('href'),
          label: compact?.getAttribute('aria-label'),
          active: !!compact?.classList.contains('is-active'),
          ariaCurrent: compact?.getAttribute('aria-current'),
          w: r ? Math.round(r.width) : 0,
          h: r ? Math.round(r.height) : 0,
          visibleNavCompare,
          workspaceTabs: Array.from(document.querySelectorAll('.build-nav-tab')).map((a) => (a.textContent || '').trim()),
          mobileItems: Array.from(document.querySelectorAll('.build-nav-mobile-item')).map((a) => (a.textContent || '').trim()),
          overflow: document.documentElement.scrollWidth - window.innerWidth,
        };
      });
      const isCompare = sub === '/compare';
      assert(info.visible && info.href === `#/build/${MAIN_BUILD.id}/compare` && info.label === 'Compare' && info.w >= 44 && info.h >= 44 && info.visibleNavCompare === 1 && info.active === isCompare && (isCompare ? info.ariaCurrent === 'page' : info.ariaCurrent == null) && info.workspaceTabs.join('|') === 'Sheet|Numbers|Optimize|Upgrade|Playbook' && info.mobileItems.join('|') === 'Sheet|Numbers|Optimize|Upgrade|Playbook' && info.overflow <= 0, `mobile build subroute ${sub || '/'}: single 44px topbar Compare ${isCompare ? 'active' : 'inactive'} → build Compare, 5-tab Sheet/Numbers/Optimize/Upgrade/Playbook workspace/dropdown, no overflow: ${JSON.stringify(info)}`);
    }
    {
      const ctx360 = await browser.newContext({ viewport: { width: 360, height: 800 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true, colorScheme: 'dark', serviceWorkers: 'block' });
      await ctx360.route('https://iru-api.iru-api.workers.dev/**', (route) => {
        const path = new URL(route.request().url()).pathname;
        const body = path === '/health'
          ? { ok: true, service: 'iru-api', turnstileRequired: false, turnstileSiteKey: '' }
          : { ok: true, votes: {}, pending: [], submissions: [] };
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
      });
      await ctx360.route('https://challenges.cloudflare.com/**', (route) => route.fulfill({ status: 200, contentType: 'application/javascript', body: 'window.turnstile={render:function(){},remove:function(){},reset:function(){}};' }));
      const p360 = await ctx360.newPage();
      await p360.addInitScript(([k, v]) => { window.localStorage.setItem(k, JSON.stringify(v)); }, [STORE_KEY, [MAIN_BUILD]]);
      const mobileErrors360 = [];
      p360.on('console', (m) => { if (m.type() === 'error') mobileErrors360.push(m.text()); });
      p360.on('pageerror', (e) => mobileErrors360.push('PAGEERROR ' + e.message));
      for (const [hash, selector] of [
        ['/', '.home'], ['/codex', '.codex-page'], [`/build/${MAIN_BUILD.id}`, '.wb-head'],
        [`/build/${MAIN_BUILD.id}/playbook`, '.plan-page-sheet'], ['/tutorial', '.tutorial-page'], ['/settings', '.settings-page'],
      ]) {
        await p360.goto(`${BASE}#${hash}`, { waitUntil: 'domcontentloaded' });
        await p360.waitForSelector(selector, { timeout: 20000 });
        await p360.waitForTimeout(500);
        const o = await p360.evaluate(() => ({ over: document.documentElement.scrollWidth - window.innerWidth, nav: [...document.querySelectorAll('.mobile-nav-link')].map((a) => a.textContent.trim()) }));
        assert(o.over <= 0, `mobile 360px ${hash}: no horizontal overflow (${o.over}px)`);
      }
      assert(mobileErrors360.length === 0, `mobile 360px: zero console/page errors: ${mobileErrors360.slice(0, 2).join(' | ')}`);
      await ctx360.close();
    }
    ok('Mobile 390px + 360px: 3-link mobile nav (Compare hidden on build routes), single 44px in-build topbar Compare on all 8 build subroutes (active/aria-current on build Compare), 5-tab Sheet/Numbers/Optimize/Upgrade/Playbook workspace/dropdown without Team/Submit/Compare, dense Home + Shared empty, Codex visual grid 30/page, 6 roster rows + compact Inspector button opens/closes mobile sheet, native per-panel scroll (no overscroll traps, page panning works), Numbers 4 tiles + real auto scenario + Run overrides drawer, Replay route + outcome banner, Playbook toolbar Options/Print PDF/More + pager Prev/Page/Next + single Sheet options heading + presets/Jump + overview collapse/expand + More menu + sticky ~91px stack (nav scrolls away) + 0 native titles, Compare contenders, Settings, 360px key routes; no horizontal overflow');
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
    assert((await page.locator('.build-nav-tab').count()) === 5 && (await page.locator('.wb-row').count()) === 6, 'tablet workspace 5 tabs + 6 roster rows');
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
    ok('Tablet 820px: labelled top nav, 5-tab Sheet/Numbers/Optimize/Upgrade/Playbook workspace, 6 roster rows, inline Optimize run, Playbook sheet, no horizontal overflow');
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
      await assertNoNativeTitles(page, label);
      await assertNoOverflow(page, label);
    }
    ok('Guard sweep: 11px font floor, no stale wording / GitHub vote-submit buttons / onboarding UI, 0 native [title] elements, and no horizontal overflow across all key routes');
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

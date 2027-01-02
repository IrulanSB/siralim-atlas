// End-to-end smoke checks and screenshots for Siralim Atlas (v5.2.0 batch; latest live v5.1.0):
// v5.2.0 assertions: real-approved-Shared-only homepage (brand portal at 0, single static at 1, up to 5 hero /
// 6 recommended / 4 community approved cards, Daily local-date pick, More-like approved only, no curated fallback/
// Simulated metrics, #/shared/:slug links, colorful Codex gallery, homepage ContextMenus); Videos series/playlists
// (Series shelf after Featured on homepage + hub, lazy #/videos/series/:playlistId click-to-play videoseries iframe,
// deterministic daily Featured rotation via FNV-1a UTC date, card/watch/series ContextMenus, Owner Video series);
// Numbers replay cleanup (single transport+scrubber+HP-lane timeline, Important default/All events presets + hidden
// routine count, compact Options popover, removed event strip/turn detail/dots/6 filters, verdict-hero Observatory
// rail bars + 4 stat rows damage/survivability/consistency/range, remembered replayPreset, ContextMenus);
// Upgrade immediate paint + async evidence placeholders (Simulated · computing…), bounded top-24 next-best scope note,
// candidate-aware gain chips, deferred reached snapshot, ContextMenus; cloud sync automatic pending timing copy +
// SaveStatusPopover/Storage Health parity + row ContextMenu; Codex Data explorer-only (legacy overview aliases),
// public provenance removed (Shared "Party loadout & team setup"), public Unknown source labels hidden + neutral
// "Not documented", Acquisition "No source recorded / No source / no-source left" wording; ContextMenus across app.
// Historical coverage: v5.1.0 Wave A Option D roster/personality matrix/guided Spec & Perks/Advisor triage/Save chip
// popover; v5.0.0 Series/Featured fixes; Builds landing `/builds` (Builds active only there, legacy /tutorial + /guides
// -> /builds, /shared alias; /showcase/:slug legacy copy + /builds?new=1 one-shot); chrome (Jobs removed, right order
// Saved chip → Shortcuts → Account → Settings, icon-only Saved chip with 6px status dot, TopbarIcon, standalone
// keyword browse removed); Settings Storage Health flow/auto-persist/protected status; keyboard shortcuts; Compare,
// Playbook, Submit, Codex, Optimize, Replay, storage durability/cloud backup, PWA, responsive/copy guards.
//
// Start the production preview first:
//   npm run build && node node_modules/vite/bin/vite.js preview --host 127.0.0.1 --port 4173 --strictPort
//   $env:BASE_URL='http://127.0.0.1:4173/'; node scripts/smoke.mjs
// Optional debugging filter: $env:SMOKE_ONLY='codex,home-saved' runs only those sections.
import { chromium } from 'playwright';
import LZString from 'lz-string';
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
const SEED_MARKER_KEY = '__smoke_seed_builds_v1';
const BUILDS_DB = 'siralim-atlas-data';
const SNAPSHOTS_DB = 'siralim-atlas-snapshots';
const JOURNAL_KEY = 'siralim-atlas.builds.journal.v1';
const STATE_MARKER_KEY = 'siralim-atlas.builds.state.v1';
const AUTH_KEY = 'siralim-atlas.iru.auth.v1';
const CLOUD_SYNC_KEY = 'siralim-atlas.iru.cloudSync.v1';
const PERSIST_ASKED_KEY = 'siralim.atlas.storage.persistAsked';
const INSTALL_HINT_DISMISSED_KEY = 'siralim.atlas.storage.installHintDismissed';
const SMOKE_USER = { id: 'user_smoke', username: 'smoke', displayName: 'Smoke', createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' };
const SMOKE_LIMITS = {
  maxBuilds: 150, maxActiveBuilds: 150, maxActiveBytes: 4 * 1024 * 1024, maxTotalBytes: 16 * 1024 * 1024,
  maxHistoryBytes: 8 * 1024 * 1024, maxTrashBytes: 4 * 1024 * 1024, maxBuildBytes: 256 * 1024,
  maxMetaBytes: 32 * 1024, maxTitleLength: 120, maxImportItems: 50, maxPageSize: 200,
  maxVersionsPerBuild: 5, versionCoalesceMinutes: 15, trashRetentionDays: 30, maxTombstones: 500,
  maxMutationsPerSync: 10, dailyWriteCredits: 200, dailySyncCalls: 2000,
};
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
const OPTIMIZE_JOBS_KEY = 'atlas.optimize.jobs.v1';
const CORRUPT_BACKUP_KEY = 'siralim-atlas.builds.v1.corrupt-backup';
const PICKER_MEMORY_PREFIX = 'siralim.atlas.picker.memory.v1.';
const IRU_BALLOT_PREFIX = 'siralim-atlas.iru.ballots.v1:';
const IDB_CACHE_DB = 'siralim-atlas-cache';
const IDB_CACHE_STORE = 'kv';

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
const VIDEO_SHARD = readShard('videos');
const VIDEOS = VIDEO_SHARD.videos;
const VIDEO_SERIES = Array.isArray(VIDEO_SHARD.series) ? VIDEO_SHARD.series : [];
// Deterministic daily Featured rotation parity (mirrors src/features/videos/videoModel.ts).
function smokeFnv1a(text) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}
function smokeUtcDateKey(now = Date.now()) {
  return new Date(now).toISOString().slice(0, 10);
}
function smokeFeaturedVideo(videos, now = Date.now()) {
  if (!videos || videos.length === 0) return null;
  const pool = [...videos].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return pool[smokeFnv1a(smokeUtcDateKey(now)) % pool.length] ?? null;
}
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

function validAuthSeed(token = 'auth-keep') {
  return {
    token,
    expiresAt: '2099-01-01T00:00:00.000Z',
    user: { id: 'user_smoke', username: 'smoke', displayName: 'Smoke', createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' },
  };
}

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
const RELIC_CONFLICT_BUILD = makeBuild({
  id: 'build_smoke_relic_conflict', name: 'Smoke Relic Conflict', gear: 'full',
  updatedAt: '2026-06-04T12:00:00.000Z',
});
RELIC_CONFLICT_BUILD.relics = [
  { id: 'relic_conflict_a', relicId: RELICS[0].id, bearer: 0, rank: 10 },
  { id: 'relic_conflict_b', relicId: RELICS[1].id, bearer: 0, rank: 10 },
];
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
GEM_BUILD.party[0].gems = DEATH_SPELL_IDS.map((spellId, i) => ({ spellId, tier: i === 0 ? 15 : 1, propertyIds: [null, null, null] }));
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
const EMPTY_PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
const YT_THUMB_CACHE = new Map();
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
  // Add a speed stat mod so the deterministic benchmark score has a real positive delta to rank.
  slot.artifact.statSlots = ['artmod:speed', null, null];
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

const TURNSTILE_SCRIPT_STUB = `window.__turnstileSites = [];
window.__turnstileApps = [];
window.__turnstileRenders = 0;
window.__turnstileResets = 0;
window.__turnstileRemoves = 0;
window.turnstile = {
  render: function (el, opts) {
    window.__turnstileRenders += 1;
    el.innerHTML = '<div class="fake-turnstile">Verification widget</div>';
    window.__turnstileSites.push(opts && opts.sitekey);
    window.__turnstileApps.push(opts && opts.appearance);
    window.setTimeout(function () { try { opts && opts.callback && opts.callback('smoke-turnstile-token'); } catch (e) {} }, 30);
    return 'widget-' + window.__turnstileSites.length;
  },
  remove: function () { window.__turnstileRemoves += 1; },
  reset: function () { window.__turnstileResets += 1; }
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

/** Visible text with selected subtrees skipped (e.g. verbatim video metadata with words banned in app copy). */
async function visibleTextExcluding(page, selectors = []) {
  return page.evaluate((sels) => {
    const skipSel = ['[aria-hidden="true"]', 'script', 'style', '.sr-only', ...sels].join(',');
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const parts = [];
    let node;
    while ((node = walker.nextNode())) {
      const el = node.parentElement;
      if (!el) continue;
      if (el.closest(skipSel)) continue;
      const t = (node.textContent || '').trim();
      if (t) parts.push(t);
    }
    return parts.join(' ');
  }, selectors);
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

function smokeIso(offsetMs = 0) {
  return new Date(Date.now() + offsetMs).toISOString();
}
function smokeUsage(patch = {}) {
  return {
    buildsCount: 0, bytesUsed: 0, versionsCount: 0, versionsBytes: 0, trashCount: 0, trashBytes: 0,
    tombstoneCount: 0, tombstonedCount: 0, totalBuilds: 0, totalBytes: 0, rows: 0, ...patch,
  };
}
function smokeDaily(patch = {}) {
  return {
    creditsRemaining: 200, creditsUsed: 0, creditsLimit: 200,
    syncCallsRemaining: 2000, syncCallsUsed: 0, syncCallsLimit: 2000,
    resetsAt: smokeIso(24 * 60 * 60 * 1000), ...patch,
  };
}
function smokeGlobal(patch = {}) {
  return { ok: true, paused: false, resetsAt: smokeIso(24 * 60 * 60 * 1000), ...patch };
}
function makeCloudItem(build, patch = {}) {
  const now = smokeIso();
  return {
    id: build.id, title: build.name || 'Untitled build', build, meta: {},
    version: 1, createdAt: build.createdAt || now, updatedAt: build.updatedAt || now, deletedAt: null,
    ...patch,
  };
}
function makeTrashItemFromItem(item, patch = {}) {
  const deletedAt = item.deletedAt || smokeIso(-24 * 60 * 60 * 1000);
  return {
    id: item.id, title: item.title || item.id, version: item.version,
    sizeBytes: 12000, buildBytes: 11000, metaBytes: 1000,
    createdAt: item.createdAt || deletedAt, updatedAt: item.updatedAt || deletedAt,
    deletedAt, expiresAt: smokeIso(29 * 24 * 60 * 60 * 1000), ...patch,
  };
}
function smokeStableStringify(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) {
    return `[${value.map((item) => (item === undefined || typeof item === 'function' || typeof item === 'symbol' ? 'null' : smokeStableStringify(item))).join(',')}]`;
  }
  const keys = Object.keys(value).sort();
  const parts = [];
  for (const key of keys) {
    const item = value[key];
    if (item === undefined || typeof item === 'function' || typeof item === 'symbol') continue;
    parts.push(`${JSON.stringify(key)}:${smokeStableStringify(item)}`);
  }
  return `{${parts.join(',')}}`;
}
function smokeHashString(text) {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    h1 ^= code;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= code;
    h2 = Math.imul(h2, 0x85ebca6b);
    h2 ^= h2 >>> 13;
  }
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}
function smokeHashBuild(build) {
  return smokeHashString(smokeStableStringify(build));
}
function createBackupMock(opts = {}) {
  const mock = {
    calls: [],
    syncCalls: [],
    usage: smokeUsage(opts.usage),
    limits: { ...SMOKE_LIMITS, ...(opts.limits || {}) },
    global: smokeGlobal(opts.global),
    daily: smokeDaily(opts.daily),
    builds: new Map(),
    trashDetails: opts.trashDetails || {},
    versionItems: opts.versionItems || {},
    versionDetails: opts.versionDetails || {},
    trashOverride: opts.trashOverride || null,
    onSync: opts.onSync || null,
    syncResponses: opts.syncResponses || [],
    items: opts.items || [],
    ops: [],
  };
  if (opts.builds instanceof Map) mock.builds = new Map(opts.builds);
  else if (Array.isArray(opts.builds)) for (const item of opts.builds) mock.builds.set(item.id, item);
  mock.lastSyncBody = null;
  mock.processMutation = (m) => {
    const now = smokeIso();
    const conflict = (server) => ({
      clientMutationId: m.clientMutationId, status: 409, ok: false,
      error: 'version_conflict', message: 'This build changed in your account.', server,
    });
    if (m.op === 'put') {
      const existing = mock.builds.get(m.buildId);
      if (m.baseVersion != null && existing && existing.version !== m.baseVersion) return conflict(existing);
      if (m.baseVersion != null && !existing) {
        return { clientMutationId: m.clientMutationId, status: 404, ok: false, error: 'build_not_found', message: 'Build not found.' };
      }
      const item = {
        id: m.buildId, title: m.title || m.build?.name || 'Untitled build', build: m.build ?? null, meta: m.meta || {},
        version: existing && !existing.deletedAt ? existing.version + 1 : (existing ? existing.version + 1 : 1),
        createdAt: existing?.createdAt || now, updatedAt: now, deletedAt: null,
      };
      mock.builds.set(item.id, item);
      return { clientMutationId: m.clientMutationId, status: 200, ok: true, item, created: !existing };
    }
    if (m.op === 'delete') {
      const existing = mock.builds.get(m.buildId);
      if (!existing) return { clientMutationId: m.clientMutationId, status: 404, ok: false, error: 'build_not_found', message: 'Build not found.' };
      if (m.baseVersion != null && existing.version !== m.baseVersion) return conflict(existing);
      if (existing.deletedAt) return { clientMutationId: m.clientMutationId, status: 200, ok: true, item: existing, alreadyDeleted: true };
      const item = { ...existing, version: existing.version + 1, updatedAt: now, deletedAt: now, trashExpiresAt: smokeIso(30 * 24 * 60 * 60 * 1000) };
      mock.builds.set(item.id, item);
      return { clientMutationId: m.clientMutationId, status: 200, ok: true, item, alreadyDeleted: false };
    }
    if (m.op === 'restore') {
      const existing = mock.builds.get(m.buildId);
      if (m.fromTrash) {
        const source = existing && existing.deletedAt ? existing : null;
        if (!source) return { clientMutationId: m.clientMutationId, status: 404, ok: false, error: 'trash_not_found', message: 'Build not found in trash.' };
        if (m.baseVersion != null && source.version !== m.baseVersion) return conflict(source);
        const detail = mock.trashDetails[m.buildId] || {};
        const item = {
          ...source,
          title: detail.title || source.title,
          build: detail.build || source.build,
          meta: detail.meta || source.meta || {},
          version: source.version + 1,
          updatedAt: now, deletedAt: null,
        };
        mock.builds.set(item.id, item);
        return { clientMutationId: m.clientMutationId, status: 200, ok: true, item, restored: true, restoredFrom: { fromTrash: true } };
      }
      if (!existing || existing.deletedAt) return { clientMutationId: m.clientMutationId, status: 404, ok: false, error: 'build_not_found', message: 'Build not found.' };
      if (m.baseVersion != null && existing.version !== m.baseVersion) return conflict(existing);
      const list = mock.versionDetails[m.buildId] || [];
      const detail = list.find((v) => Number(v.version) === Number(m.version));
      if (!detail) return { clientMutationId: m.clientMutationId, status: 410, ok: false, error: 'version_expired', message: 'That version is no longer available.' };
      const item = {
        id: m.buildId, title: detail.title || existing.title, build: detail.build, meta: detail.meta || {},
        version: existing.version + 1, createdAt: existing.createdAt, updatedAt: now, deletedAt: null,
      };
      mock.builds.set(item.id, item);
      return { clientMutationId: m.clientMutationId, status: 200, ok: true, item, restored: true, restoredFrom: { version: Number(m.version) } };
    }
    if (m.op === 'purge') {
      const existing = mock.builds.get(m.buildId);
      const source = existing && existing.deletedAt ? existing : null;
      if (!source) return { clientMutationId: m.clientMutationId, status: 404, ok: false, error: 'trash_not_found', message: 'Build not found in trash.' };
      mock.builds.delete(m.buildId);
      mock.trashOverride = Array.isArray(mock.trashOverride) ? mock.trashOverride.filter((t) => t.id !== m.buildId) : mock.trashOverride;
      return { clientMutationId: m.clientMutationId, status: 200, ok: true, item: source, purged: true, alreadyPurged: false };
    }
    return { clientMutationId: m.clientMutationId, status: 400, ok: false, error: 'invalid_request', message: 'Invalid mutation.' };
  };
  mock.trashList = () => {
    if (Array.isArray(mock.trashOverride)) return mock.trashOverride;
    return [...mock.builds.values()]
      .filter((item) => !!item.deletedAt)
      .map((item) => makeTrashItemFromItem(item));
  };
  mock.handleSync = async (body) => {
    mock.lastSyncBody = body;
    mock.syncCalls.push(body);
    if (mock.onSync) {
      const custom = await mock.onSync(body, mock);
      if (custom) return custom;
    }
    if (mock.syncResponses.length > 0) {
      const next = mock.syncResponses.shift();
      const custom = typeof next === 'function' ? await next(body, mock) : next;
      if (custom) return custom;
    }
    const results = [];
    for (const m of body.mutations || []) {
      mock.ops.push(m);
      results.push(mock.processMutation(m));
    }
    return {
      status: 200,
      body: {
        ok: true, results, items: mock.items, latestUpdatedAt: smokeIso(), hasMore: false, nextSince: null,
        usage: mock.usage, limits: mock.limits, global: mock.global, daily: mock.daily,
      },
    };
  };
  mock.handle = async (route, method, u, req) => {
    const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    const base = { ok: true, usage: mock.usage, limits: mock.limits, global: mock.global, daily: mock.daily };
    if (u.pathname === '/v1/me' && method === 'GET') {
      return json({ ...base, user: SMOKE_USER }), true;
    }
    if (u.pathname === '/v1/me/backup/usage' && method === 'GET') {
      return json(base), true;
    }
    if (u.pathname === '/v1/me/backup/sync' && method === 'POST') {
      let body = {};
      try { body = JSON.parse(req.postData() || '{}'); } catch { body = {}; }
      const out = await mock.handleSync(body);
      return json(out.body, out.status), true;
    }
    if (u.pathname === '/v1/me/builds' && method === 'GET') {
      return json({ ok: true, items: [...mock.builds.values()], latestUpdatedAt: smokeIso(), hasMore: false, nextSince: null }), true;
    }
    const versionsMatch = /^\/v1\/me\/builds\/([^/]+)\/versions$/.exec(u.pathname);
    if (versionsMatch && method === 'GET') {
      const id = decodeURIComponent(versionsMatch[1]);
      const current = mock.builds.get(id);
      if (!current) return json({ ok: false, error: 'build_not_found', message: 'Build not found.' }, 404), true;
      const items = mock.versionItems[id] || [
        {
          buildId: id, version: current.version, title: current.title, sizeBytes: 12000, buildBytes: 11000, metaBytes: 1000,
          createdAt: current.createdAt, updatedAt: current.updatedAt, current: true,
        },
      ];
      return json({
        ok: true, buildId: id, currentVersion: current.version, deletedAt: current.deletedAt, items, count: items.length,
        limits: { maxVersionsPerBuild: mock.limits.maxVersionsPerBuild, versionCoalesceMinutes: mock.limits.versionCoalesceMinutes, maxHistoryBytes: mock.limits.maxHistoryBytes },
      }), true;
    }
    const versionMatch = /^\/v1\/me\/builds\/([^/]+)\/versions\/([^/]+)$/.exec(u.pathname);
    if (versionMatch && method === 'GET') {
      const id = decodeURIComponent(versionMatch[1]);
      const ver = Number(decodeURIComponent(versionMatch[2]));
      const list = mock.versionDetails[id] || [];
      const detail = list.find((v) => Number(v.version) === ver);
      if (!detail) return json({ ok: false, error: 'version_not_found', message: 'Version not found.' }, 404), true;
      return json({
        ok: true,
        item: {
          buildId: id, version: detail.version, title: detail.title, build: detail.build, meta: detail.meta || {},
          sizeBytes: 12000, buildBytes: 11000, metaBytes: 1000,
          createdAt: detail.createdAt || smokeIso(-86400000), updatedAt: detail.updatedAt || smokeIso(-86400000),
        },
      }), true;
    }
    const restoreMatch = /^\/v1\/me\/builds\/([^/]+)\/restore$/.exec(u.pathname);
    if (restoreMatch && method === 'POST') {
      let body = {};
      try { body = JSON.parse(req.postData() || '{}'); } catch { body = {}; }
      const id = decodeURIComponent(restoreMatch[1]);
      const m = {
        clientMutationId: body.clientMutationId, op: 'restore', buildId: id, baseVersion: body.baseVersion,
        ...(body.fromTrash === true ? { fromTrash: true } : { version: body.version }),
      };
      const result = mock.processMutation(m);
      return json(result.ok ? { ok: true, restored: true, restoredFrom: result.restoredFrom, item: result.item } : result, result.ok ? 200 : result.status), true;
    }
    if (u.pathname === '/v1/me/trash' && method === 'GET') {
      const items = mock.trashList();
      return json({ ok: true, items, count: items.length }), true;
    }
    const trashMatch = /^\/v1\/me\/trash\/([^/]+)$/.exec(u.pathname);
    if (trashMatch && method === 'GET') {
      const id = decodeURIComponent(trashMatch[1]);
      const item = mock.trashList().find((t) => t.id === id);
      if (!item) return json({ ok: false, error: 'trash_not_found', message: 'Build not found in trash.' }, 404), true;
      const detail = mock.trashDetails[id] || {};
      return json({ ok: true, item: { ...item, build: detail.build || null, meta: detail.meta || {} } }), true;
    }
    if (trashMatch && method === 'DELETE') {
      const id = decodeURIComponent(trashMatch[1]);
      const item = mock.trashList().find((t) => t.id === id);
      if (!item) return json({ ok: false, error: 'trash_not_found', message: 'Build not found in trash.' }, 404), true;
      mock.builds.delete(id);
      if (Array.isArray(mock.trashOverride)) mock.trashOverride = mock.trashOverride.filter((t) => t.id !== id);
      return json({ ok: true, purged: true, alreadyPurged: false, item }), true;
    }
    if (u.pathname === '/v1/me/submissions' && method === 'GET') {
      return json({ ok: true, submissions: [], count: 0, hasMore: false }), true;
    }
    return false;
  };
  return mock;
}

async function serveMockApi(route, api) {
  const req = route.request();
  const method = req.method();
  const u = new URL(req.url());
  const key = `${method} ${u.pathname}${u.search}`;
  api.calls.push(key);
  const refresh = u.searchParams.get('refresh') === '1';
  const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
  if (api.backup && await api.backup.handle(route, method, u, req)) return;
  if (u.pathname === '/health') {
    return json({
      ok: true,
      service: 'iru-api',
      turnstileRequired: api.turnstileRequired ?? true,
      turnstileSiteKey: api.siteKey ?? TURNSTILE_SITE_KEY,
    });
  }
  if (u.pathname === '/v1/videos' && method === 'GET') {
    // Configured array (including []) = valid live catalog (empty stays live-empty); unconfigured = invalid
    // payload so the app shows the honest static fallback without a network console error.
    if (Array.isArray(api.videos)) return json({ ok: true, videos: api.videos, ...(Array.isArray(api.series) ? { series: api.series } : {}) });
    return json({ ok: false, error: 'videos_unavailable' });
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

function browserStorageInitScript(mode) {
  const state = { granted: false, persistCalls: 0 };
  window.__smokePersist = state;
  const storage = mode === 'unsupported' ? {} : {
    estimate: async () => ({ usage: 12 * 1024 * 1024, quota: 200 * 1024 * 1024 }),
    persisted: async () => state.granted,
    persist: async () => {
      state.persistCalls += 1;
      if (mode === 'grant') {
        state.granted = true;
        return true;
      }
      return false;
    },
  };
  Object.defineProperty(window.navigator, 'storage', { configurable: true, value: storage });
}

async function newPage(viewport, opts = {}) {
  const context = await browser.newContext({
    viewport,
    deviceScaleFactor: 1,
    serviceWorkers: opts.serviceWorkers ?? 'block',
    permissions: opts.permissions ?? [],
    acceptDownloads: true,
    ...(opts.userAgent ? { userAgent: opts.userAgent } : {}),
    ...(opts.isMobile ? { isMobile: opts.isMobile } : {}),
    ...(opts.hasTouch ? { hasTouch: opts.hasTouch } : {}),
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
  // YouTube embeds/thumbnails never hit the live network during smoke:
  // embeds get a tiny HTML stub, thumbnails are fetched once per URL by Node (cached) with a
  // transparent PNG fallback when offline so the app's real onError placeholder still works.
  await context.route(/^https:\/\/(?:www\.)?youtube(?:-nocookie)?\.com\//, (route) => route.fulfill({
    status: 200,
    contentType: 'text/html',
    body: '<!doctype html><html><body>Mock YouTube embed</body></html>',
  }));
  await context.route(/^https:\/\/i\.ytimg\.com\//, async (route) => {
    const url = route.request().url();
    let body = YT_THUMB_CACHE.get(url);
    if (body === undefined) {
      body = null;
      try {
        const res = await fetch(url, { signal: AbortSignal.timeout(3500) });
        if (res.ok) {
          const buf = Buffer.from(await res.arrayBuffer());
          if (buf.length > 0) body = buf;
        }
      } catch {
        body = null;
      }
      YT_THUMB_CACHE.set(url, body);
    }
    try {
      if (body) await route.fulfill({ status: 200, contentType: 'image/jpeg', body });
      else await route.fulfill({ status: 200, contentType: 'image/png', body: EMPTY_PNG });
    } catch {
      // page/context closed while loading thumbnails
    }
  });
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
        // Seed the legacy localStorage shape ONCE per context (migration removes the key on boot;
        // re-seeding it on every reload would re-trigger migration with stale data).
        if (seed.builds !== null && window.localStorage.getItem('__smoke_seed_builds_v1') == null) {
          window.localStorage.setItem('__smoke_seed_builds_v1', '1');
          if (window.localStorage.getItem('siralim-atlas.builds.v1') == null) {
            window.localStorage.setItem('siralim-atlas.builds.v1', JSON.stringify(seed.builds));
          }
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
  if (opts.initScript) await context.addInitScript(opts.initScript, opts.initScriptArg);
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
/** Full document load of a hash route (hash-only goto is same-document when only the query changes). */
async function gotoRouteFresh(page, route) {
  await page.goto('about:blank');
  await page.goto(`${BASE}#${route}`, { waitUntil: 'networkidle' });
}
async function gotoHome(page) {
  // Since the welcome homepage batch, `/` is the Welcome page and `/builds` is the Builds landing.
  await gotoRoute(page, '/builds');
  await page.waitForSelector('.home');
  await page.waitForTimeout(250);
}
async function gotoWelcome(page, route = '/') {
  await page.goto(`${BASE}#${route}`, { waitUntil: 'networkidle' });
  await page.waitForSelector('[data-welcome-home]');
  await page.waitForTimeout(350);
}
async function readStorageJson(page, key) {
  return page.evaluate((k) => {
    const raw = window.localStorage.getItem(k);
    return raw == null ? null : JSON.parse(raw);
  }, key);
}
async function readBuildsDb(page) {
  return page.evaluate(async ({ buildsDbName, snapshotsDbName }) => {
    const sortSnaps = (list) => (Array.isArray(list) ? list : []).slice()
      .sort((a, b) => ((b.createdAt || 0) - (a.createdAt || 0)) || String(b.id).localeCompare(String(a.id)));
    const empty = {
      exists: false, builds: [], records: {}, order: [], marker: null, snapshots: [], stores: [],
      legacySnapshots: [], snapshotsDbExists: false, snapshotStores: [],
    };
    const buildsPart = await new Promise((resolve) => {
      let req;
      try { req = indexedDB.open(buildsDbName); } catch { resolve(null); return; }
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
      req.onsuccess = () => {
        const db = req.result;
        const stores = Array.from(db.objectStoreNames);
        if (!stores.includes('builds') || !stores.includes('meta')) {
          db.close();
          resolve({ missing: true, stores });
          return;
        }
        try {
          const txStores = ['builds', 'meta', ...(stores.includes('snapshots') ? ['snapshots'] : [])];
          const tx = db.transaction(txStores, 'readonly');
          const buildsReq = tx.objectStore('builds').getAll();
          const orderReq = tx.objectStore('meta').get('order');
          const markerReq = tx.objectStore('meta').get('migration');
          const legacyReq = stores.includes('snapshots') ? tx.objectStore('snapshots').getAll() : null;
          tx.oncomplete = () => {
            const all = Array.isArray(buildsReq.result) ? buildsReq.result : [];
            const records = Object.fromEntries(all.map((b) => [b.id, b]));
            const order = Array.isArray(orderReq.result) ? orderReq.result : [];
            const builds = order.map((id) => records[id]).filter(Boolean);
            const legacySnapshots = legacyReq && Array.isArray(legacyReq.result) ? legacyReq.result : [];
            const marker = markerReq.result === undefined ? null : markerReq.result;
            db.close();
            resolve({ stores, all, records, order, builds, marker, legacySnapshots });
          };
          tx.onerror = tx.onabort = () => { db.close(); resolve(null); };
        } catch {
          try { db.close(); } catch { /* ignore */ }
          resolve(null);
        }
      };
    });
    if (buildsPart && buildsPart.missing) {
      return { ...empty, stores: buildsPart.stores };
    }
    if (!buildsPart) return empty;
    let snapshotsDbExists = false;
    try {
      const dbs = await indexedDB.databases();
      snapshotsDbExists = dbs.some((d) => d.name === snapshotsDbName && (d.version || 1) >= 1);
    } catch { /* optional API */ }
    const snaps = await new Promise((resolve) => {
      let req;
      try { req = indexedDB.open(snapshotsDbName, 1); } catch { resolve({ records: [], stores: [] }); return; }
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains('snapshots')) req.result.createObjectStore('snapshots');
      };
      req.onerror = () => resolve({ records: [], stores: [] });
      req.onblocked = () => resolve({ records: [], stores: [] });
      req.onsuccess = () => {
        const db = req.result;
        const stores = Array.from(db.objectStoreNames);
        if (!stores.includes('snapshots')) { db.close(); resolve({ records: [], stores }); return; }
        try {
          const tx = db.transaction('snapshots', 'readonly');
          const snapsReq = tx.objectStore('snapshots').getAll();
          tx.oncomplete = () => { db.close(); resolve({ records: snapsReq.result || [], stores }); };
          tx.onerror = tx.onabort = () => { db.close(); resolve({ records: [], stores }); };
        } catch {
          try { db.close(); } catch { /* ignore */ }
          resolve({ records: [], stores });
        }
      };
    });
    return {
      exists: true,
      stores: buildsPart.stores || [],
      builds: buildsPart.builds || [],
      records: buildsPart.records || {},
      order: buildsPart.order || [],
      marker: buildsPart.marker ?? null,
      legacySnapshots: sortSnaps(buildsPart.legacySnapshots || []),
      snapshots: sortSnaps(snaps.records),
      snapshotsDbExists,
      snapshotStores: snaps.stores || [],
    };
  }, { buildsDbName: BUILDS_DB, snapshotsDbName: SNAPSHOTS_DB });
}
async function deleteIdb(page, dbName) {
  return page.evaluate((name) => new Promise((resolve, reject) => {
    let req;
    try { req = indexedDB.deleteDatabase(name); } catch (err) { reject(err); return; }
    req.onsuccess = () => resolve(true);
    req.onerror = () => reject(new Error(`deleteDatabase failed: ${name}`));
    req.onblocked = () => reject(new Error(`deleteDatabase blocked: ${name}`));
  }), dbName);
}
async function readCloudSyncState(page) {
  return page.evaluate((key) => {
    const raw = localStorage.getItem(key);
    return raw == null ? null : JSON.parse(raw);
  }, CLOUD_SYNC_KEY);
}
async function waitBuildsDb(page, predicate, desc, timeout = 6000) {
  const deadline = Date.now() + timeout;
  let last = null;
  while (Date.now() < deadline) {
    last = await readBuildsDb(page);
    if (predicate(last)) return last;
    await page.waitForTimeout(100);
  }
  throw new Error(`Builds DB condition not met: ${desc} (builds ${last?.builds?.length}, snapshots ${last?.snapshots?.length}, marker ${JSON.stringify(last?.marker)})`);
}
async function readStoredBuilds(page) {
  const db = await readBuildsDb(page);
  if (db.marker || db.builds.length > 0) return db.builds;
  const legacy = await readStorageJson(page, STORE_KEY);
  return Array.isArray(legacy) ? legacy : [];
}
async function readStoredBuild(page, id) {
  const list = await readStoredBuilds(page);
  return list.find((b) => b.id === id) ?? null;
}
async function readIdbEntries(page) {
  return page.evaluate(({ dbName, storeName }) => new Promise((resolve) => {
    let req;
    try { req = indexedDB.open(dbName, 1); } catch { resolve({}); return; }
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(storeName)) req.result.createObjectStore(storeName);
    };
    req.onerror = () => resolve({});
    req.onsuccess = () => {
      const db = req.result;
      try {
        if (!db.objectStoreNames.contains(storeName)) { db.close(); resolve({}); return; }
        const out = {};
        const tx = db.transaction(storeName, 'readonly');
        const cur = tx.objectStore(storeName).openCursor();
        cur.onsuccess = () => {
          const c = cur.result;
          if (!c) { db.close(); resolve(out); return; }
          out[String(c.key)] = String(c.value);
          c.continue();
        };
        cur.onerror = () => { db.close(); resolve(out); };
        tx.onerror = () => { db.close(); resolve(out); };
      } catch {
        try { db.close(); } catch { /* ignore */ }
        resolve({});
      }
    };
  }), { dbName: IDB_CACHE_DB, storeName: IDB_CACHE_STORE });
}
async function writeIdbEntries(page, entries) {
  await page.evaluate(({ dbName, storeName, pairs }) => new Promise((resolve, reject) => {
    const req = indexedDB.open(dbName, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(storeName)) req.result.createObjectStore(storeName);
    };
    req.onerror = () => reject(new Error('IndexedDB open failed'));
    req.onsuccess = () => {
      const db = req.result;
      try {
        const tx = db.transaction(storeName, 'readwrite');
        const store = tx.objectStore(storeName);
        for (const [key, value] of pairs) store.put(String(value), String(key));
        tx.oncomplete = () => { db.close(); resolve(); };
        tx.onerror = () => { db.close(); reject(new Error('IndexedDB write failed')); };
        tx.onabort = () => { db.close(); reject(new Error('IndexedDB write aborted')); };
      } catch (err) {
        try { db.close(); } catch { /* ignore */ }
        reject(err);
      }
    };
  }), { dbName: IDB_CACHE_DB, storeName: IDB_CACHE_STORE, pairs: entries });
}
async function waitForIdbValue(page, key, timeout = 6000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const entries = await readIdbEntries(page);
    if (Object.prototype.hasOwnProperty.call(entries, key)) return entries[key];
    await page.waitForTimeout(100);
  }
  throw new Error(`IndexedDB key not found: ${key}`);
}
async function waitForIdbPrefixCleared(page, prefix, timeout = 6000) {
  const deadline = Date.now() + timeout;
  let leftover = [];
  while (Date.now() < deadline) {
    const entries = await readIdbEntries(page);
    leftover = Object.keys(entries).filter((k) => k.startsWith(prefix));
    if (leftover.length === 0) return;
    await page.waitForTimeout(100);
  }
  throw new Error(`IndexedDB prefix not cleared: ${prefix} (${leftover.join(', ')})`);
}
async function waitStored(page, id, expr, timeout = 5000) {
  const deadline = Date.now() + timeout;
  let lastBuild = null;
  let lastError = '';
  while (Date.now() < deadline) {
    try {
      const build = await readStoredBuild(page, id);
      if (build) {
        lastBuild = build;
        let ok = false;
        try { ok = Function('b', `return (${expr});`)(build) === true; } catch (err) { lastError = String(err); }
        if (ok) return;
      }
    } catch { /* retry */ }
    await page.waitForTimeout(100);
  }
  throw new Error(`Stored build ${id} did not satisfy ${expr} (last name: ${lastBuild?.name}, error: ${lastError})`);
}
async function waitStoredList(page, predicate, desc, timeout = 6000) {
  const deadline = Date.now() + timeout;
  let last = [];
  while (Date.now() < deadline) {
    last = await readStoredBuilds(page);
    if (predicate(last)) return last;
    await page.waitForTimeout(100);
  }
  throw new Error(`Stored build list did not satisfy ${desc} (got ${last.length}: ${last.map((b) => b.id).join(', ')})`);
}
async function waitSaved(page, timeout = 5000) {
  await page.waitForSelector('[data-save-chip="saved"]', { timeout });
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
/**
 * Click a roster row on the neutral padding just inside the left edge (x=2 avoids the drag grip
 * at x=3+, the class rail is pointer-events:none, and no child button is hit) so the row's own
 * click/context-menu handler fires without opening a picker or starting a drag. Option D removed
 * the old `.wb-row-idx` slot index, so smoke uses this for slot selection + row ContextMenu.
 */
async function rosterRowClick(page, slotIndex, options = {}) {
  const row = page.locator(`.wb-row[data-slot-index="${slotIndex}"]`);
  await row.scrollIntoViewIfNeeded();
  await row.click({ position: { x: 2, y: 28 }, ...options });
}
async function rosterRowContextMenu(page, slotIndex) {
  await rosterRowClick(page, slotIndex, { button: 'right' });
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
async function welcomeHeroImagesLoaded(page, selector = '[data-welcome-hero]') {
  return page.locator(selector).evaluate(async (root) => {
    const imgs = Array.from(root.querySelectorAll('img.w-spr, img.w-main-seal, img.w-csprite'));
    for (const img of imgs) {
      img.loading = 'eager';
      if (!img.complete) {
        await new Promise((resolve) => {
          const done = () => resolve();
          img.addEventListener('load', done, { once: true });
          img.addEventListener('error', done, { once: true });
          window.setTimeout(done, 2500);
        });
      }
    }
    const loaded = imgs.filter((img) => img.complete && img.naturalWidth > 0).length;
    return { total: imgs.length, loaded, ok: imgs.length >= 1 && loaded >= 1 };
  });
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
    await gotoWelcome(page);
    await shot(page, '01-welcome-home-desktop');
    const title = await page.title();
    assert(title === 'Siralim Atlas \u2014 Siralim Ultimate Build Planner', `document title canonical brand: ${title}`);
    const servedConfig = await readApiConfig(page);
    assert(servedConfig.apiBaseUrl === LIVE_API_BASE && servedConfig.turnstileSiteKey === TURNSTILE_SITE_KEY, `public/api-config.json wired to live Worker + Turnstile site key: ${JSON.stringify(servedConfig)}`);
    assert(PACKAGE.version === '5.2.0' && META.version === '5.2.0', `package.json + meta.json report version 5.2.0: package=${PACKAGE.version} meta=${META.version}`);

    // Welcome homepage at `/` (zero-saved, zero approved Shared builds): real-builds-only brand hero + Your Atlas.
    assert(page.url().includes('#/') && !page.url().includes('#/builds'), `root route renders the welcome homepage: ${page.url()}`);
    assert((await page.locator('[data-welcome-home]').getAttribute('data-saved-count')) === '0', 'welcome homepage sees zero saved builds in this context');
    const welcomeHero = page.locator('[data-welcome-hero]');
    await page.waitForSelector('[data-welcome-hero][data-active-source="brand"][data-hero-empty="empty"]', { timeout: 15000 });
    assert((await welcomeHero.count()) === 1 && (await welcomeHero.getAttribute('data-active-source')) === 'brand' && (await welcomeHero.getAttribute('data-active-key')) === 'brand' && (await welcomeHero.getAttribute('data-active-index')) === '0' && (await welcomeHero.getAttribute('data-hero-empty')) === 'empty', `welcome hero falls back to the brand portal with zero approved Shared builds: source=${await welcomeHero.getAttribute('data-active-source')} empty=${await welcomeHero.getAttribute('data-hero-empty')}`);
    assert((await page.locator('[data-hero-dot], [data-hero-prev], [data-hero-next]').count()) === 0 && (await welcomeHero.getAttribute('aria-roledescription')) === null && (await welcomeHero.getAttribute('class') || '').includes('is-brand'), 'brand hero has no dots/arrows, no carousel role, and keeps the is-brand class');
    assert((await page.locator('[data-welcome-hero] [data-slide-source-chip], [data-welcome-hero] .w-scene, [data-welcome-hero] [data-hero-sprite]').count()) === 0, 'brand hero shows no source chip, scene labels or diorama sprites');
    assert((await page.locator('#heroFx, #heroRelic, #heroCreature').count()) === 3, 'brand hero keeps the 3 atlas FX canvases (spell/relic/creature)');
    const heroText = norm(await welcomeHero.innerText());
    const heroBrandLine = norm(await page.locator('[data-hero-brand-line]').innerText());
    assert(heroText.includes('Siralim Atlas') && heroBrandLine === 'No approved community builds yet.', `brand hero shows the brand name + honest empty line: ${heroBrandLine}`);
    assert((await page.locator('[data-hero-metrics], [data-hero-sim], .w-sim-chip').count()) === 0 && !/Simulated/i.test(heroText), 'brand hero has no simulated metrics or Simulated labels');
    const heroCta = page.locator('[data-hero-cta]');
    assert((await heroCta.getAttribute('data-hero-cta')) === 'brand' && (await heroCta.innerText()).trim() === 'Submit a build' && (await heroCta.getAttribute('href')) === '#/builds?tab=shared', `brand hero CTA is Submit a build → #/builds?tab=shared: ${await heroCta.getAttribute('href')}`);
    const heroNew = page.locator('[data-hero-new]');
    assert((await heroNew.innerText()).trim() === 'New build' && (await heroNew.getAttribute('href')) === '#/builds?new=1' && (await page.locator('[data-hero-browse]').count()) === 0, 'brand hero secondary CTA is New build → /builds?new=1 (no Browse builds)');
    await page.waitForTimeout(300);
    assert((await welcomeHero.getAttribute('data-active-index')) === '0', 'brand hero stays static (no autoplay/carousel)');
    assert((await page.locator('[data-welcome-home] a[href^="#/showcase/"]').count()) === 0, 'homepage renders no curated /showcase/ links anywhere');
    // Film band + Your Atlas zero-saved dashboard.
    assert((await page.locator('[data-film-band]').count()) === 1 && (await page.locator('[data-film-band] img').count()) >= 20, 'welcome renders the sprite film band');
    const atlas = page.locator('[data-your-atlas]');
    assert((await atlas.count()) === 1 && /Your Atlas/i.test(norm(await atlas.innerText())) && !/in motion/i.test(norm(await atlas.innerText())), 'welcome renders the quiet Your Atlas section (no "in motion" copy)');
    assert((await page.locator('.welcome-page .w-sec-kicker').count()) === 0, 'homepage sections have no editorial kickers');
    const secTitles = await page.locator('.welcome-page .w-sec-title').evaluateAll((els) => els.map((el) => (el.textContent || '').trim()));
    assert(secTitles.join('|') === 'Your Atlas|Community builds|Videos|Codex', `homepage headings are quiet plain labels in order (Recommended hidden at 0 approved): ${secTitles.join(' | ')}`);
    assert((await page.locator('[data-continue-card="empty"]').count()) === 1 && (await page.locator('[data-empty-new]').count()) === 1 && (await page.locator('[data-empty-new]').getAttribute('href')) === '#/builds?new=1' && (await page.locator('[data-empty-import]').getAttribute('href')) === '#/builds?import=1', 'zero-saved welcome state offers Start your first build + New build (/builds?new=1)/Import');
    assert((await page.locator('[data-recent-empty]').count()) === 1 && /Recent builds/.test(await page.locator('[data-recent-empty]').innerText()) && (await page.locator('[data-recent-card]').count()) === 0 && (await page.locator('[data-recent-builds]').count()) === 0, 'zero-saved dashboard keeps a compact Recent builds · none yet line (no empty panel)');
    assert((await page.locator('[data-daily-featured]').count()) === 0 && (await page.locator('[data-daily-meta]').count()) === 0, 'Daily featured tile is hidden when no approved Shared builds exist');
    const quickActions = await page.locator('[data-quick-action]').evaluateAll((els) => els.map((el) => ({ id: el.getAttribute('data-quick-action'), href: el.getAttribute('href'), tag: el.tagName })));
    assert(quickActions.map((a) => a.id).join('|') === 'new|import|codex|shared' && quickActions.find((a) => a.id === 'new')?.href === '#/builds?new=1' && quickActions.find((a) => a.id === 'new')?.tag === 'A' && quickActions.find((a) => a.id === 'import')?.href === '#/builds?import=1' && quickActions.find((a) => a.id === 'codex')?.href === '#/codex' && quickActions.find((a) => a.id === 'shared')?.href === '#/builds?tab=shared', `welcome quick actions new/import/codex/shared anchors (shared → #/builds?tab=shared): ${JSON.stringify(quickActions)}`);
    assert(!/Start fresh|Link or export|Open archive|Approved builds/.test(norm(await page.locator('.w-quick').innerText())), 'quick actions are compact labels without filler sub-labels');
    const explorerCounts = await page.locator('[data-explorer-count]').evaluateAll((els) => Object.fromEntries(els.map((el) => [el.getAttribute('data-explorer-count'), (el.querySelector('b')?.textContent || '').trim()])));
    const explorerText = norm(await page.locator('[data-atlas-explorer]').innerText());
    assert(explorerCounts.creatures === '1,362' && explorerCounts.specs === '43' && explorerCounts.scenarios === '1,003' && /5\/5/.test(explorerText) && /Next unlock/.test(explorerText) && !/constellation|Explore specs/i.test(explorerText), `Atlas Explorer shows 5/5 classes + real counts 1,362 creatures / 43 specs / 1,003 scenarios + Next unlock (no constellation/Explore copy): ${JSON.stringify(explorerCounts)}`);
    assert((await page.locator('[data-explorer-next]').getAttribute('href')) === '#/codex?tab=specs', 'Explorer Next unlock links to /codex?tab=specs');
    assert((await page.locator('[data-atlas-total]').count()) === 0 && !/6,609|records/i.test(norm(await page.locator('[data-your-atlas]').innerText())), 'Atlas totals panel is removed (no [data-atlas-total], no records total)');
    assert((await page.locator('[data-recommended]').count()) === 0 && (await page.locator('[data-rec-card]').count()) === 0 && (await page.locator('.w-sim-chip').count()) === 0, 'Recommended section is hidden at 0 approved Shared builds (no curated cards, no Simulated chip)');
    assert((await page.locator('[data-more-like]').count()) === 0 && (await page.locator('[data-like-card]').count()) === 0, 'More like your builds is hidden with zero saved builds');
    const communityInfo = await page.evaluate(() => ({
      mode: document.querySelector('[data-community]')?.getAttribute('data-community-mode'),
      status: document.querySelector('[data-community]')?.getAttribute('data-community-status'),
      cards: Array.from(document.querySelectorAll('[data-community-card]')).map((el) => el.getAttribute('data-community-card')),
      badges: Array.from(document.querySelectorAll('[data-community] .w-badge')).map((el) => (el.textContent || '').trim()),
      note: (document.querySelector('[data-community-note]')?.textContent || '').trim(),
      shareHref: document.querySelector('[data-community-share]')?.getAttribute('href') ?? null,
      shareText: (document.querySelector('[data-community-share]')?.textContent || '').replace(/\s+/g, ' ').trim(),
      title: (document.querySelector('#community .w-sec-title')?.textContent || '').trim(),
      openShared: (document.querySelector('#community .w-sec-link')?.textContent || '').replace(/\s+/g, ' ').trim(),
      openSharedHref: document.querySelector('#community .w-sec-link')?.getAttribute('href') ?? null,
    }));
    assert(communityInfo.mode === 'empty' && communityInfo.status === 'empty' && communityInfo.title === 'Community builds' && communityInfo.openShared === 'Open Shared' && communityInfo.openSharedHref === '#/builds?tab=shared' && communityInfo.cards.length === 0 && communityInfo.badges.length === 0 && communityInfo.note === 'No approved community builds yet.' && communityInfo.shareHref === '#/builds?tab=shared' && /Share yours/.test(communityInfo.shareText) && /Submit a build/.test(communityInfo.shareText), `Community builds shows an honest empty note + Share yours tile (no curated fallback cards/badges): ${JSON.stringify(communityInfo)}`);
    // Homepage Videos section between Community and Codex (curated static fallback, 5 shelves, click-to-play, no iframes on load).
    await page.waitForSelector('[data-home-videos][data-videos-state="ready"]', { timeout: 15000 });
    const homeVideos = await page.evaluate(() => {
      const section = document.querySelector('[data-home-videos]');
      if (!section) return null;
      const community = document.querySelector('[data-community]');
      const videos = document.querySelector('[data-home-videos]');
      const codex = document.querySelector('[data-codex-gallery]');
      const pos = (a, b) => !!(a && b && (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING));
      const q = (sel) => Array.from(section.querySelectorAll(sel));
      return {
        state: section.getAttribute('data-videos-state'),
        source: section.getAttribute('data-videos-source'),
        kicker: (section.querySelector('.w-sec-kicker')?.textContent || '').trim(),
        title: (section.querySelector('.w-sec-title')?.textContent || '').trim(),
        allLink: (() => { const a = section.querySelector('.w-sec-link'); return a ? { text: (a.textContent || '').replace(/\s+/g, ' ').trim(), href: a.getAttribute('href') } : null; })(),
        fallbackBadge: (section.querySelector('[data-videos-fallback] .w-badge')?.textContent || '').trim(),
        fallbackNote: (section.querySelector('[data-videos-fallback-note]')?.textContent || '').replace(/\s+/g, ' ').trim(),
        featured: section.querySelector('[data-home-video-featured]')?.getAttribute('data-featured-video') ?? null,
        featuredCard: section.querySelector('[data-home-video-featured] [data-video-card]')?.getAttribute('data-video-card') ?? null,
        featuredLink: section.querySelector('[data-home-video-featured] [data-video-title-link]')?.getAttribute('href') ?? null,
        featuredChip: (section.querySelector('[data-home-video-featured] [data-video-featured-chip]')?.textContent || '').trim(),
        seriesShelf: (() => {
          const seriesShelf = section.querySelector('[data-home-video-series]');
          if (!seriesShelf) return null;
          const card = seriesShelf.querySelector('[data-series-card]');
          const firstShelf = section.querySelector('[data-home-video-shelf]');
          const featured = section.querySelector('[data-home-video-featured]');
          return {
            title: (seriesShelf.querySelector('.w-videos-shelf-title')?.textContent || '').trim(),
            cards: seriesShelf.querySelectorAll('[data-series-card]').length,
            cardId: card?.getAttribute('data-series-card') ?? null,
            cardTitle: (card?.querySelector('[data-series-title-link]')?.textContent || '').trim(),
            cardHref: card?.querySelector('[data-series-title-link]')?.getAttribute('href') ?? null,
            creator: (card?.querySelector('[data-series-creator]')?.textContent || '').trim(),
            chips: Array.from(card?.querySelectorAll('[data-series-playlist-chip], [data-series-count-chip], [data-series-category-chip]') ?? []).map((el) => (el.textContent || '').trim()),
            afterFeatured: !!(featured && (featured.compareDocumentPosition(seriesShelf) & Node.DOCUMENT_POSITION_FOLLOWING)),
            beforeShelves: !!(seriesShelf && firstShelf && (seriesShelf.compareDocumentPosition(firstShelf) & Node.DOCUMENT_POSITION_FOLLOWING)),
          };
        })(),
        shelves: q('[data-home-video-shelf]').map((s) => ({
          id: s.getAttribute('data-home-video-shelf'),
          cards: s.querySelectorAll('[data-video-card]').length,
          cardIds: Array.from(s.querySelectorAll('[data-video-card]')).map((c) => c.getAttribute('data-video-card')),
          empty: (s.querySelector('[data-home-video-shelf-empty]')?.textContent || '').trim(),
          allHref: s.querySelector('[data-home-video-shelf-all]')?.getAttribute('href') ?? null,
          allText: (s.querySelector('[data-home-video-shelf-all]')?.textContent || '').replace(/\s+/g, ' ').trim(),
          desc: s.querySelectorAll('.w-rail-note, .w-videos-shelf-desc').length,
          title: (s.querySelector('.w-videos-shelf-title')?.textContent || '').trim(),
        })),
        cards: q('[data-video-card]').length,
        cardIds: q('[data-video-card]').map((c) => c.getAttribute('data-video-card')),
        playersIdle: q('[data-video-player][data-playing="false"]').length,
        iframes: q('[data-video-iframe]').length,
        details: q('[data-video-details]').length,
        watchPageText: /Watch page/i.test(section.textContent || ''),
        note: (section.querySelector('[data-videos-note]')?.textContent || '').replace(/\s+/g, ' ').trim(),
        text: (section.textContent || '').replace(/\s+/g, ' ').trim(),
        orderOk: pos(community, videos) && pos(videos, codex),
      };
    });
    const expectedHomeShelves = ['guides', 'builds', 'runs', 'news', 'community'];
    const featuredExpected = smokeFeaturedVideo(VIDEOS);
    const expectedHomeShelfCounts = expectedHomeShelves.map((cat) => Math.min(4, VIDEOS.filter((v) => v.category === cat && v.id !== featuredExpected.id).length));
    const expectedHomeCards = 1 + expectedHomeShelfCounts.reduce((a, b) => a + b, 0);
    const expectedSeries = [...VIDEO_SERIES].sort((a, b) => (Date.parse(b.updatedAt || b.createdAt || '') - Date.parse(a.updatedAt || a.createdAt || '')) || String(a.title).localeCompare(String(b.title)))[0];
    assert(homeVideos && homeVideos.state === 'ready' && homeVideos.source === 'fallback' && homeVideos.kicker === '' && homeVideos.title === 'Videos' && homeVideos.allLink?.text === 'All videos' && homeVideos.allLink?.href === '#/videos' && homeVideos.note === '' && !/Community videos|Curated from the Siralim/.test(homeVideos.text), `Homepage Videos section loads between Community and Codex with quiet Videos heading and All videos → #/videos (no kicker/Community videos/curator foot): ${JSON.stringify(homeVideos && { state: homeVideos.state, source: homeVideos.source, kicker: homeVideos.kicker, title: homeVideos.title, allLink: homeVideos.allLink, note: homeVideos.note })}`);
    assert(homeVideos.orderOk, 'Homepage Videos section sits after Community and before Codex in DOM order');
    assert(homeVideos.fallbackBadge === 'Curated fallback' && /Curated fallback/.test(homeVideos.fallbackNote) && /live video feed unavailable/.test(homeVideos.fallbackNote), `Homepage Videos section shows honest Curated fallback badge/note when the mock feed is unavailable: ${JSON.stringify({ badge: homeVideos.fallbackBadge, note: homeVideos.fallbackNote })}`);
    assert(expectedSeries && homeVideos.seriesShelf && homeVideos.seriesShelf.title === 'Series' && homeVideos.seriesShelf.cards === 1 && homeVideos.seriesShelf.cardId === expectedSeries.id && homeVideos.seriesShelf.cardId === 'PL08liXPDp6Hmrt5gCIc0C16uXVkdVf8NJ' && homeVideos.seriesShelf.cardTitle === 'Siralim Ultimate (from Realm Depth 415 onwards)' && homeVideos.seriesShelf.cardHref === `#/videos/series/${expectedSeries.id}` && homeVideos.seriesShelf.creator === 'Sisyphus Reborn' && homeVideos.seriesShelf.chips.join('|') === 'Playlist|663 videos|Runs & Boss Fights' && homeVideos.seriesShelf.afterFeatured && homeVideos.seriesShelf.beforeShelves, `Homepage Videos renders the Series shelf under Featured above the 5 category shelves with the Sisyphus playlist card: ${JSON.stringify(homeVideos.seriesShelf)}`);
    assert(featuredExpected && homeVideos.featured === featuredExpected.id && homeVideos.featuredCard === featuredExpected.id && homeVideos.featuredLink === `#/videos/watch/${featuredExpected.id}` && homeVideos.featuredChip === 'Featured', `Homepage Videos featured card is the deterministic daily pick ${featuredExpected.id} (UTC ${smokeUtcDateKey()}) with Featured chip + watch link: ${JSON.stringify({ featured: homeVideos.featured, card: homeVideos.featuredCard, link: homeVideos.featuredLink, chip: homeVideos.featuredChip })}`);
    assert(homeVideos.shelves.length === 5 && homeVideos.shelves.map((s) => s.id).join('|') === expectedHomeShelves.join('|') && homeVideos.shelves.every((s, i) => s.cards === expectedHomeShelfCounts[i] && s.allHref === `#/videos?category=${s.id}` && s.allText.startsWith('All ') && s.desc === 0) && homeVideos.shelves.every((s) => !s.cardIds.includes(homeVideos.featured)) && homeVideos.cards === expectedHomeCards && new Set(homeVideos.cardIds).size === expectedHomeCards, `Homepage Videos renders all 5 shelves (${expectedHomeShelves.join(', ')}) with ≤4 cards each, no descriptions, featured excluded (no duplicate) + All shelf links: ${JSON.stringify(homeVideos.shelves)} (${homeVideos.cards} cards)`);
    for (const phrase of ['Walkthroughs, mechanics explainers', 'Build showcases, team compositions', 'Challenge runs, boss fights', 'Patch news, updates', 'Community events, spotlights']) {
      assert(!homeVideos.text.includes(phrase), `Homepage Videos has no category shelf description text: ${phrase}`);
    }
    assert(homeVideos.details === 0 && homeVideos.watchPageText === false, 'Homepage video cards remove repeated "Watch page →" links');
    assert(homeVideos.iframes === 0 && homeVideos.playersIdle === homeVideos.cards, `Homepage video cards are click-to-play with NO iframe before click: ${JSON.stringify({ iframes: homeVideos.iframes, idle: homeVideos.playersIdle, cards: homeVideos.cards })}`);
    await page.locator('[data-home-video-featured] [data-video-play]').click();
    await page.waitForSelector('[data-home-video-featured] [data-video-iframe]', { timeout: 4000 });
    const homePlaySrc = await page.locator('[data-home-video-featured] [data-video-iframe]').getAttribute('src');
    assert((await page.locator('[data-home-video-featured] [data-video-player]').getAttribute('data-playing')) === 'true' && (homePlaySrc || '').startsWith(`https://www.youtube-nocookie.com/embed/${homeVideos.featured}`) && (await page.locator('[data-home-videos] [data-video-iframe]').count()) === 1, `Homepage featured video swaps in a youtube-nocookie iframe inline on play: ${homePlaySrc}`);
    const codexGallery = await page.evaluate(() => {
      const root = document.querySelector('[data-codex-gallery]');
      const count = (sel) => document.querySelectorAll(`[data-codex-gallery] ${sel}`).length;
      const hrefs = (sel) => Array.from(document.querySelectorAll(`[data-codex-gallery] ${sel}`)).map((a) => a.getAttribute('href') || '');
      const allHrefs = Array.from(document.querySelectorAll('[data-codex-gallery] a')).map((a) => a.getAttribute('href') || '');
      return {
        classes: count('[data-codex-class]'), specs: count('[data-codex-spec]'), spells: count('[data-codex-spell]'),
        creatures: count('[data-codex-creature]'), realms: count('[data-codex-realm]'), relics: count('[data-codex-relic]'),
        statuses: count('[data-codex-status]'),
        classArt: count('.w-class-tile .w-class-art img'),
        classBars: count('.w-class-tile .w-class-bar'),
        entryLinks: allHrefs.filter((h) => /#\/codex\?entry=/.test(h)).length,
        specLinks: hrefs('[data-codex-spec]'), creatureLinks: hrefs('[data-codex-creature]'),
        videos: document.querySelectorAll('[data-codex-gallery] canvas').length,
        panels: Array.from(root?.querySelectorAll('[data-codex-panel]') ?? []).map((el) => el.getAttribute('data-codex-panel')),
        labels: Array.from(root?.querySelectorAll('.w-panel-title') ?? []).map((el) => (el.textContent || '').trim()),
        title: (root?.querySelector('.w-sec-title')?.textContent || '').trim(),
        openCodex: (root?.querySelector('.w-sec-link')?.textContent || '').replace(/\s+/g, ' ').trim(),
        allLinks: Array.from(root?.querySelectorAll('.w-panel-link') ?? []).map((a) => ({ text: (a.textContent || '').replace(/\s+/g, ' ').trim(), href: a.getAttribute('href') || '' })),
        text: (root?.textContent || '').replace(/\s+/g, ' ').trim(),
      };
    });
    assert(codexGallery.classes === 5 && codexGallery.specs === 10 && codexGallery.spells === 4 && codexGallery.creatures === 6 && codexGallery.realms === 8 && codexGallery.relics === 6 && codexGallery.statuses === 8 && codexGallery.videos >= 4 && codexGallery.classArt >= 10 && codexGallery.classBars === 5 && codexGallery.entryLinks >= 34 && codexGallery.specLinks.every((h) => /^#\/codex\?entry=spec:/.test(h)) && codexGallery.creatureLinks.every((h) => /^#\/codex\?entry=creature:/.test(h)), `Codex gallery renders 5 classes / 10 specs / 4 spell FX / 6 creatures / 8 realms / 6 relics / 8 statuses with real codex entry links + colorful class art/bars: ${JSON.stringify(codexGallery)}`);
    assert(codexGallery.title === 'Codex' && codexGallery.openCodex === 'Open Codex' && codexGallery.panels.join('|') === 'classes|specs|spells|relics|creatures|realms|statuses' && codexGallery.labels.join('|') === 'Classes|Specializations|Spells|Relics|Creatures|Realms|Statuses', `Codex gallery has plain Codex heading + 7 clean subsection panels in order: ${JSON.stringify({ title: codexGallery.title, panel: codexGallery.panels })}`);
    assert(codexGallery.allLinks.length === 7 && codexGallery.allLinks.some((a) => a.text.startsWith('All 43') && a.href === '#/codex?tab=specs') && codexGallery.allLinks.some((a) => a.href === '#/codex?tab=spells') && codexGallery.allLinks.some((a) => a.href === '#/codex?tab=relics') && codexGallery.allLinks.some((a) => a.href === '#/codex?tab=creatures') && codexGallery.allLinks.some((a) => a.href === '#/codex?tab=scenarios') && codexGallery.allLinks.some((a) => a.href === '#/codex?tab=reference'), `Codex gallery panels each have an All link (incl. All 43 → specs): ${JSON.stringify(codexGallery.allLinks)}`);
    assert(!/Explore|Open realms|Explore specs|in motion|constellation|Realm gates|Five classes/i.test(codexGallery.text), `Codex gallery removes Explore/constellation/motion/editorial copy: ${codexGallery.text.slice(0, 160)}`);
    const welcomeRemovedCopy = await page.locator('[data-welcome-home]').innerText();
    for (const banned of ['in motion', 'Choose your legend', 'Built by players', 'Community videos', 'Five classes', 'constellation', '\\bExplore\\b', 'Watch page', 'Featured · Newest', 'Open pick']) {
      assert(!new RegExp(banned, 'i').test(welcomeRemovedCopy), `Welcome home removes editorial/motion copy: ${banned}`);
    }
    assert(!/Simulated/i.test(welcomeRemovedCopy) && !/Curated fallback (?:shown|—)/.test(norm(await page.locator('[data-community]').innerText())), 'Homepage omits Simulated labels and curated-fallback community copy');
    // Homepage cards expose the shared ContextMenu (right-click + Shift+F10); Esc closes and restores focus.
    {
      const galleryTile = page.locator('[data-codex-gallery] [data-codex-class]').first();
      await galleryTile.scrollIntoViewIfNeeded();
      await galleryTile.click({ button: 'right' });
      await page.waitForSelector('[role="menu"]', { timeout: 4000 });
      const homeMenuItems = (await page.locator('[role="menu"] [role="menuitem"]').allInnerTexts()).map(norm).filter(Boolean);
      assert(homeMenuItems.includes('Open in Codex') && homeMenuItems.includes('Copy link') && homeMenuItems.includes('Copy name'), `homepage Codex tile context menu lists Open in Codex/Copy link/Copy name: ${homeMenuItems.join(' | ')}`);
      await page.keyboard.press('Escape');
      await page.waitForSelector('[role="menu"]', { state: 'detached', timeout: 3000 });
      await galleryTile.focus();
      await page.keyboard.press('Shift+F10');
      await page.waitForSelector('[role="menu"]', { timeout: 4000 });
      await page.keyboard.press('Escape');
      await page.waitForSelector('[role="menu"]', { state: 'detached', timeout: 3000 });
      assert(await page.evaluate(() => !!document.activeElement?.closest('[data-codex-gallery]')), 'homepage context menu Esc restores focus to the Codex tile');
    }
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.mouse.move(2, 2);
    await assertNoOverflow(page, 'Welcome home desktop');
    await assertFontFloor(page, 'Welcome home');
    await assertNoNativeTitles(page, 'Welcome home');
    await assertNoStaleCopy(page, 'Welcome home');
    assertNoBannedVisible(await visibleTextExcluding(page, ['[data-home-videos] [data-video-card]']), 'Welcome home');
    await shot(page, '01b-welcome-home-fresh', false);

    // Brand points home; Builds nav is not active on `/`.
    const brandLink = page.locator('.brand');
    assert((await brandLink.getAttribute('aria-label')) === 'Siralim Atlas — Home' && (await brandLink.getAttribute('href')) === '#/', 'brand mark links to the welcome Home route');
    const topnavInfo = await page.locator('.topnav-link').evaluateAll((els) => els.map((a) => ({
      text: (a.textContent || '').replace(/\s+/g, ' ').trim(),
      label: a.getAttribute('aria-label'),
      href: a.getAttribute('href'),
      active: a.classList.contains('is-active'),
      current: a.getAttribute('aria-current'),
    })));
    assert(topnavInfo.length === 2, `top nav has 2 icon links (no Home): ${JSON.stringify(topnavInfo)}`);
    assert(topnavInfo.map((l) => l.label).join('|') === 'Builds|Codex' && topnavInfo.every((l) => l.text === ''), `top nav links are icon-only with aria-labels Builds/Codex: ${JSON.stringify(topnavInfo)}`);
    assert(topnavInfo[0].href === '#/builds' && topnavInfo[1].href === '#/codex' && !topnavInfo[0].active && !topnavInfo[1].active, `no primary nav item is active on the welcome home: ${JSON.stringify(topnavInfo)}`);
    assert((await page.locator('.topnav a, .topnav-link').filter({ hasText: /Home/i }).count()) === 0 && (await page.locator('.snapshot-pill').count()) === 0, 'no Home nav link and no snapshot build pill');
    assert((await page.locator('.topbar-tools-left .topbar-tool').count()) === 2 && (await page.locator('.topbar-tools-right .topbar-tool').count()) === 3 && (await page.locator('.topbar-tools-right .topbar-save-chip').count()) === 1 && (await page.locator('.topbar-jobs-trigger').count()) === 0, 'topbar has 2 left tools + single Saved chip + 3 right tools (no Jobs)');
    const leftTools = await page.locator('.topbar-tools-left .topbar-tool').evaluateAll((els) => els.map((el) => ({
      cls: el.className, label: el.getAttribute('aria-label'), text: (el.innerText || '').replace(/\s+/g, ' ').trim(),
    })));
    assert(leftTools.map((t) => t.label).join('|') === 'Search and jump (Ctrl+K)|Riddle solver (Alt+R)' && leftTools[0].cls.includes('cmdk-trigger') && leftTools[1].cls.includes('riddle-trigger'), `topbar left tools are Search + Riddle: ${JSON.stringify(leftTools)}`);
    assert(leftTools.every((t) => t.text === ''), `search/riddle tools are pure icon buttons (no word labels or Ctrl K keycap): ${leftTools.map((t) => t.text).join(' | ')}`);
    const rightOrder = await page.locator('.topbar-tools-right > *').evaluateAll((els) => els.map((el) => {
      const control = el.matches('button') ? el : el.querySelector('button') || el;
      return {
        cls: control.className || '',
        label: control.getAttribute('aria-label'),
        text: (el.innerText || '').replace(/\s+/g, ' ').trim(),
        tag: control.tagName,
      };
    }));
    assert(rightOrder.length === 4 && rightOrder[0].cls.includes('topbar-save-chip') && rightOrder[1].cls.includes('topbar-shortcuts') && rightOrder[2].cls.includes('topbar-account') && rightOrder[3].cls.includes('topbar-settings'), `topbar right order is Saved chip → Shortcuts → Account → Settings: ${JSON.stringify(rightOrder)}`);
    const rightTools = await page.locator('.topbar-tools-right .topbar-tool').evaluateAll((els) => els.map((el) => ({
      cls: el.className, label: el.getAttribute('aria-label'), text: (el.innerText || '').replace(/\s+/g, ' ').trim(),
    })));
    assert(rightTools.length === 3 && rightTools[0].cls.includes('topbar-shortcuts') && rightTools[0].label === 'Keyboard shortcuts (?)' && rightTools[1].cls.includes('topbar-account') && rightTools[1].label === 'Sign in or create account' && rightTools[2].cls.includes('topbar-settings') && rightTools[2].label === 'Settings', `topbar right tools are shortcuts/account/settings in order: ${JSON.stringify(rightTools)}`);
    assert(rightTools.every((t) => !/^Jobs$|^Account$|^Shortcuts$|^Settings$/.test(t.text)), `right tools are icon-only (no Jobs/Account/Shortcuts/Settings words): ${rightTools.map((t) => t.text).join(' | ')}`);
    const saveChipInfo = await page.locator('.topbar-save-chip').evaluate((el) => {
      const rect = el.getBoundingClientRect();
      const dot = el.querySelector('.topbar-save-chip-dot');
      const dotRect = dot ? dot.getBoundingClientRect() : null;
      return {
        kind: el.getAttribute('data-save-chip'),
        label: el.getAttribute('aria-label'),
        text: (el.innerText || '').replace(/\s+/g, ' ').trim(),
        cls: el.className,
        width: Math.round(rect.width * 10) / 10,
        height: Math.round(rect.height * 10) / 10,
        dot: dot ? { w: Math.round(dotRect.width * 10) / 10, h: Math.round(dotRect.height * 10) / 10, bg: getComputedStyle(dot).backgroundColor } : null,
        labelEl: document.querySelectorAll('.topbar-save-chip-label').length,
        svg: el.querySelectorAll('svg').length,
        haspopup: el.getAttribute('aria-haspopup'),
        expanded: el.getAttribute('aria-expanded'),
        controls: el.getAttribute('aria-controls'),
      };
    });
    assert(saveChipInfo.kind === 'saved' && saveChipInfo.label === 'Save status: Saved. Open save status details.' && saveChipInfo.haspopup === 'dialog' && saveChipInfo.expanded === 'false' && saveChipInfo.controls === null && saveChipInfo.text === '' && saveChipInfo.cls.includes('topbar-save-chip') && !saveChipInfo.cls.includes('topbar-tool') && saveChipInfo.width === 28 && saveChipInfo.height === 28 && saveChipInfo.labelEl === 0 && saveChipInfo.svg === 1 && saveChipInfo.dot && saveChipInfo.dot.w === 6 && saveChipInfo.dot.h === 6 && saveChipInfo.dot.bg !== 'rgba(0, 0, 0, 0)', `single topbar Saved chip is a 28px icon-only status dialog button with a 6px state dot (no visible label, status in aria, opens save status popover; not a tool): ${JSON.stringify(saveChipInfo)}`);
    const topbarIconInfo = await page.locator('.topbar-tool svg, .topbar-save-chip svg, .mobile-nav-link svg').evaluateAll((els) => els.map((el) => ({
      stroke: el.getAttribute('stroke-width'),
      w: el.getAttribute('width'),
      h: el.getAttribute('height'),
      cls: el.getAttribute('class') || '',
    })));
    assert(topbarIconInfo.length >= 5 && topbarIconInfo.every((i) => i.stroke === '1.75' && i.cls.includes('lucide')), `topbar/mobile icons use standardized lucide TopbarIcon stroke 1.75: ${JSON.stringify(topbarIconInfo.slice(0, 6))}`);
    const topbarH = Math.round((await page.locator('.topbar').boundingBox()).height);
    assert(topbarH === 36, `topbar is 36px tall (${topbarH}px)`);
    const paletteBtn = page.locator('.topbar-tool.cmdk-trigger');
    assert((await paletteBtn.getAttribute('aria-label')) === 'Search and jump (Ctrl+K)' && (await paletteBtn.innerText()).trim() === '' && (await paletteBtn.locator('.kbd, .cmdk-trigger-hint').count()) === 0, 'topbar palette button is a pure Search icon (aria keeps Ctrl+K, no keycap hint)');
    await paletteBtn.hover();
    await page.waitForSelector('.info-tip-pop', { timeout: 4000 });
    const searchTip = norm(await page.locator('.info-tip-pop').last().innerText());
    assert(searchTip.includes('Search and jump (Ctrl+K)'), `palette InfoTip keeps the Ctrl+K shortcut: ${searchTip}`);
    await page.keyboard.press('Escape');
    await page.mouse.move(720, 520);
    await page.waitForTimeout(200);
    await page.locator('.topbar-shortcuts').click();
    await page.waitForSelector('.shortcuts-overlay');
    await page.waitForTimeout(300);
    assert(/Keyboard shortcuts/.test(norm(await page.locator('.shortcuts-overlay-modal').innerText())) && (await page.locator('.shortcuts-overlay-group').count()) === 4, 'right-group Shortcuts icon opens the Keyboard shortcuts overlay with 4 groups');
    await page.locator('.shortcuts-overlay-modal button[aria-label="Close dialog"]').click();
    await page.waitForSelector('.shortcuts-overlay', { state: 'detached', timeout: 5000 });
    await page.mouse.move(720, 520);
    await page.waitForTimeout(250);

    // `/` is the welcome homepage; `/builds` is the Builds landing; Builds is active only there.
    await gotoRoute(page, '/builds');
    await page.waitForSelector('.home');
    assert(page.url().includes('#/builds') && (await page.locator('.home-tab.is-active').innerText()).includes('Builds'), '/builds renders Builds landing');
    assert((await page.locator('.brand').getAttribute('href')) === '#/' && (await page.locator('.topnav-link[aria-label="Builds"]').getAttribute('aria-current')) === 'page' && (await page.locator('.topnav-link[aria-label="Builds"]').getAttribute('class') || '').includes('is-active') && (await page.locator('.topnav-link[aria-label="Codex"]').getAttribute('aria-current')) === null, 'Builds nav is active on /builds and brand still links to /');
    await page.locator('.brand').click();
    await page.waitForSelector('[data-welcome-home]');
    assert(page.url().includes('#/') && !page.url().includes('#/builds') && (await page.locator('.topnav-link.is-active').count()) === 0, 'brand click from Builds opens the welcome home with no primary nav active');
    await gotoHome(page);

    // Fresh Builds page: concise toolbar, Builds / Shared / Compare tabs, compact empty panel.
    assert((await page.locator('.home-tab').count()) === 3, 'fresh Builds page shows Builds + Shared + Compare tabs');
    const tabTexts = (await page.locator('.home-tab').allInnerTexts()).map((t) => norm(t));
    assert(tabTexts[0] === 'Builds 0' && tabTexts[1] === 'Shared 0' && tabTexts[2] === 'Compare', `fresh tab labels: ${tabTexts.join(' | ')}`);
    assert((await page.locator('.home-tab.is-active').innerText()).includes('Builds'), 'fresh Builds page defaults to Builds');
    const headActions = norm(await page.locator('.home-head-actions').innerText());
    assert(headActions === 'Import New build' && !/Tutorial/.test(headActions), `toolbar has Import/New build only (no Tutorial): ${headActions}`);
    assert((await page.locator('.home-head-actions a, .home-tutorial-link').count()) === 0, 'toolbar has no Tutorial/link actions');
    assert((await page.locator('.home-head-actions .home-import-btn').count()) === 1 && (await page.locator('.home-head-actions .home-new-btn').count()) === 1, 'toolbar Import + New build buttons present');

    const emptyText = norm(await page.locator('.home-empty').innerText());
    assert(emptyText.includes('No builds yet'), 'fresh empty state title');
    assert(emptyText.includes('Start blank or import a build.'), `empty state copy: ${emptyText}`);
    assert((await page.locator('.home-empty .home-empty-panel').count()) === 1, 'empty state uses compact panel');
    assert((await page.locator('.home-empty-actions, .home-tutorial-card, .home-steps, .atlas-row').count()) === 0, 'no legacy tutorial card / Atlas rows on fresh Builds');
    assert((await page.locator('.lib-table, .hl-shared-table, .home-search').count()) === 0, 'no search/table chrome on completely fresh Builds');

    await page.locator('.home-tab', { hasText: 'Shared' }).click();
    await page.waitForSelector('.home-empty');
    await page.waitForTimeout(250);
    assert((await page.locator('.shared-segment').count()) === 0, 'approved-only Shared has no status segments');
    const sharedEmpty = norm(await page.locator('.home-empty').innerText());
    assert(/No approved builds yet/.test(sharedEmpty), `Shared empty state: ${sharedEmpty}`);
    assert(page.url().includes('tab=shared'), 'Shared tab updates URL ?tab=shared');
    const sharedToolbar = norm(await page.locator('.shared-toolbar').innerText());
    assert(/approved builds/i.test(sharedToolbar) && /Submissions/.test(sharedToolbar), `Shared toolbar shows Approved builds + Submissions: ${sharedToolbar}`);
    assert((await page.locator('.home-submissions-btn').count()) === 1, 'Shared toolbar offers Submissions');
    await gotoRoute(page, '/?tab=shared&status=needs_changes');
    await page.waitForSelector('.shared-toolbar');
    await page.waitForTimeout(250);
    assert(!/status=/.test(page.url()) && (await page.locator('.shared-segment').count()) === 0, `legacy status deep link is stripped (approved-only Shared): ${page.url()}`);
    await page.locator('.home-tab', { hasText: 'Builds' }).click();
    await page.waitForTimeout(150);

    const footerText = norm(await page.locator('.site-footer').innerText());
    assert(/Siralim Atlas/.test(footerText) && !/unofficial fan-made|Not affiliated|Thylacine|Snapshot|20548371/i.test(footerText), `footer is minimal (brand only, no tagline/disclaimer/snapshot): ${footerText}`);
    const footerLinks = (await page.locator('.footer-link').allInnerTexts()).map(norm);
    assert(footerLinks.join('|') === 'GitHub|Owner', `footer links GitHub + Owner only: ${footerLinks.join(', ')}`);
    const footerHrefs = await page.locator('.footer-link').evaluateAll((els) => els.map((a) => a.getAttribute('href')));
    assert(footerHrefs[0] === 'https://github.com/IrulanSB/siralim-atlas' && footerHrefs[1] === '#/owner', `footer links target GitHub + #/owner: ${footerHrefs.join(', ')}`);
    assert((await page.locator('a[href*="/releases"], .footer-link[href="#/tutorial"], .footer-link[href*="wiki"]').count()) === 0, 'footer has no Releases/Wiki/Tutorial links');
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
    // `/builds?new=1` one-shot handler: creates exactly one blank build, strips the param, replace-navigates to Workbench.
    await gotoRoute(page, '/builds?new=1');
    await page.waitForSelector('.wb-head', { timeout: 10000 });
    const newBuildHash = new URL(page.url()).hash;
    assert(/^#\/build\/[^?]+$/.test(newBuildHash) && !/new=1/.test(page.url()), `?new=1 one-shot handler strips the param and lands on the Workbench: ${page.url()}`);
    const newBuildStored = await waitStoredList(page, (l) => l.length === 1, 'one-shot new build saved');
    const newBuildId = newBuildStored[0].id;
    assert(newBuildHash === `#/build/${newBuildId}`, `?new=1 created build matches the Workbench route: ${newBuildHash} vs ${newBuildId}`);
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('.wb-head');
    await page.waitForTimeout(250);
    assert((await readStoredBuilds(page)).length === 1 && new URL(page.url()).hash === `#/build/${newBuildId}`, 'reload after ?new=1 keeps the single blank build (no duplicate)');
    await page.evaluate(() => window.history.back());
    await page.waitForTimeout(450);
    assert(!/new=1/.test(page.url()) && (await readStoredBuilds(page)).length === 1, `browser Back after ?new=1 does not duplicate the build or return to the one-shot param: ${page.url()}`);
    ok('Welcome homepage at / + fresh Builds landing at /builds: canonical title/brand->/, api-config live wiring, real-approved-builds-only homepage (0 approved -> brand hero data-active-source=brand/data-hero-empty=empty, no dots/arrows/carousel role/sprites, brand line "No approved community builds yet.", CTAs Submit a build -> /builds?tab=shared + New build -> /builds?new=1, 3 atlas FX canvases, no Simulated metrics; film band; quiet headings Your Atlas/Community builds/Videos/Codex with zero kickers and no in-motion/editorial copy; Your Atlas zero-saved Start + New build -> /builds?new=1/Import + compact Recent builds - none yet line, Daily hidden, Explorer 5/5 + 1,362/43/1,003 counts + Next unlock, compact quick actions, NO Atlas totals; Recommended hidden; More-like hidden; Community mode=empty + honest note + Share yours/Submit a build tile, no curated fallback badges/cards; Videos 5 shelves guides/builds/runs/news/community with Series shelf (Sisyphus playlist card) under Featured + deterministic daily Featured pick excluded + no descriptions/Watch page text + fallback badge/note; Codex 7 colorful quiet panels with plain labels/All 43 specs/All links and real #/codex?entry links; homepage Codex tile ContextMenu right-click + Shift+F10/Esc restores focus; no #/showcase/ links or Simulated labels), /builds?new=1 one-shot handler (1 build, reload/back no duplicate), 36px icon-only topbar (Builds/Codex left; pure Search icon + Riddle left; right order Saved chip -> Shortcuts -> Account -> Settings, no Jobs, 28px icon-only Saved chip + 6px state dot + aria/InfoTip status, standardized lucide TopbarIcon stroke 1.75; no snapshot pill; Search InfoTip keeps Ctrl+K), Builds active only on /builds, Builds|Shared|Compare tabs, Import/New build only (no Tutorial), approved-only Shared + Submissions toolbar (legacy status stripped), compact empty panel, minimal footer GitHub+Owner only + pinned shell, 11px floor, no stale/onboarding copy');
    await context.close();

    // Static fallback when apiBaseUrl is empty: no network calls, approved-only empty copy.
    {
      const { context: sctx, page: sp, api } = await newPage({ width: 1440, height: 1000 }, { apiMock: { enabled: false } });
      await gotoHome(sp);
      await sp.locator('.home-tab', { hasText: 'Shared' }).click();
      await sp.waitForSelector('.shared-toolbar');
      await sp.waitForTimeout(250);
      assert((await sp.locator('.shared-segment').count()) === 0, 'static Shared has no status segments');
      const empty = norm(await sp.locator('.home-empty').innerText());
      assert(/No shared builds yet/.test(empty), `static Shared empty copy: ${empty}`);
      assert((await sp.locator('.home-submissions-btn').count()) === 1, 'static Shared toolbar keeps local Submissions');
      assert(api.calls.length === 0, `static fallback makes no API calls: ${api.calls.join(', ')}`);
      await sctx.close();
    }
    // Reduced motion: real-build hero renders static (no autoplay) while dots/arrows stay usable (4 approved seed builds).
    {
      const { context: rctx, page: rp } = await newPage({ width: 1440, height: 1000 }, { reducedMotion: 'reduce', apiMock: { enabled: false }, sharedShard: SHARED_SHARD });
      await gotoWelcome(rp);
      await rp.waitForSelector('[data-welcome-hero][data-active-source="shared"]');
      await rp.waitForSelector('[data-hero-dot]', { timeout: 5000 });
      assert((await rp.locator('[data-hero-dot]').count()) === 4 && (await rp.locator('[data-hero-dot][data-slide-source="shared"]').count()) === 4, 'reduced-motion real hero shows 4 approved Shared slides/dots');
      const heroClass = await rp.locator('[data-welcome-hero]').getAttribute('class');
      const idx0 = await rp.locator('[data-welcome-hero]').getAttribute('data-active-index');
      assert(/is-reduced/.test(heroClass || '') && /is-paused/.test(heroClass || ''), `reduced-motion welcome hero renders static/paused: ${heroClass}`);
      await rp.waitForTimeout(1400);
      assert((await rp.locator('[data-welcome-hero]').getAttribute('data-active-index')) === idx0, 'reduced-motion hero does not auto-advance');
      await rp.locator('[data-hero-dot]').nth(2).click();
      await rp.waitForTimeout(150);
      assert((await rp.locator('[data-welcome-hero]').getAttribute('data-active-index')) === '2', 'reduced-motion hero dots still jump slides');
      await rp.locator('[data-hero-next]').click();
      await rp.waitForTimeout(150);
      assert((await rp.locator('[data-welcome-hero]').getAttribute('data-active-index')) === '3', 'reduced-motion hero arrows still step slides');
      const rmStills = await rp.evaluate(() => ({
        overflow: document.documentElement.scrollWidth - window.innerWidth,
        anim: Array.from(document.querySelectorAll('.welcome-page *')).filter((el) => {
          const cs = getComputedStyle(el);
          return cs.animationName !== 'none' && cs.animationDuration.split(',').some((d) => parseFloat(d) > 0.05);
        }).length,
      }));
      assert(rmStills.overflow <= 0 && rmStills.anim === 0, `reduced-motion welcome page has no horizontal overflow and no running CSS animations: ${JSON.stringify(rmStills)}`);
      await rctx.close();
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
    // Welcome home with 4 approved Shared builds + saved builds: real-build hero/Daily/Recommended/Community/More-like.
    await gotoWelcome(page);
    await page.waitForSelector('[data-welcome-hero][data-active-source="shared"]');
    await page.waitForSelector('[data-hero-dot]', { timeout: 10000 });
    assert((await page.locator('[data-welcome-home]').getAttribute('data-saved-count')) === '3', 'welcome home counts three saved builds');
    const savedDots = await page.locator('[data-hero-dot][data-slide-source="saved"]').count();
    const curatedDots = await page.locator('[data-hero-dot][data-slide-source="curated"]').count();
    const sharedDots = await page.locator('[data-hero-dot][data-slide-source="shared"]').count();
    assert(savedDots === 0 && curatedDots === 0 && sharedDots === 4 && (await page.locator('[data-hero-dot]').count()) === 4, `hero uses the 4 approved Shared builds (no saved/curated dots): ${sharedDots} shared`);
    const heroInfo = await page.evaluate(() => {
      const hero = document.querySelector('[data-welcome-hero]');
      return {
        source: hero?.getAttribute('data-active-source'),
        key: hero?.getAttribute('data-active-key'),
        roleDesc: hero?.getAttribute('aria-roledescription'),
        sourceChip: document.querySelectorAll('[data-slide-source-chip]').length,
        metrics: document.querySelectorAll('[data-hero-metrics], [data-hero-sim]').length,
        title: (hero?.querySelector('.w-name')?.textContent || '').trim(),
        hook: (hero?.querySelector('[data-hero-hook]')?.textContent || '').trim(),
        meta: Array.from(hero?.querySelectorAll('[data-hero-meta-cell]') ?? []).map((el) => el.getAttribute('data-hero-meta-cell')),
        metaText: (hero?.querySelector('[data-hero-meta]')?.textContent || '').replace(/\s+/g, ' ').trim(),
      };
    });
    assert(heroInfo.source === 'shared' && heroInfo.key === 'shared:smoke-evoker-blaze' && heroInfo.roleDesc === 'carousel' && heroInfo.sourceChip === 0 && heroInfo.metrics === 0 && heroInfo.title === 'Smoke Blaze Evoker' && /Smoke Author/.test(heroInfo.metaText) && heroInfo.meta.includes('author') && heroInfo.meta.includes('class') && heroInfo.meta.includes('spec') && heroInfo.meta.includes('era') && heroInfo.meta.includes('rd'), `real-build hero opens on Smoke Blaze Evoker with author/class/spec/era/rd meta, no metrics/source chip, carousel role: ${JSON.stringify(heroInfo)}`);
    const savedHeroCta = page.locator('[data-hero-cta]');
    assert((await savedHeroCta.getAttribute('data-hero-cta')) === 'shared' && (await savedHeroCta.innerText()).trim() === 'Open build' && (await savedHeroCta.getAttribute('href')) === '#/shared/smoke-evoker-blaze', `real-build hero CTA is Open build → #/shared/smoke-evoker-blaze: ${await savedHeroCta.getAttribute('data-hero-cta')} / ${await savedHeroCta.getAttribute('href')}`);
    assert((await page.locator('[data-hero-browse]').innerText()).trim() === 'Browse builds' && (await page.locator('[data-hero-browse]').getAttribute('href')) === '#/builds', 'hero Browse builds links to /builds');
    // Real approved hero carousel: dots jump, arrows step.
    await page.locator('[data-hero-dot]').nth(1).click();
    await page.waitForTimeout(200);
    assert((await page.locator('[data-welcome-hero]').getAttribute('data-active-index')) === '1' && (await page.locator('[data-welcome-hero] .w-name').innerText()).trim() === 'Smoke Ember Evoker' && (await savedHeroCta.getAttribute('href')) === '#/shared/smoke-evoker-ember', 'hero dot jumps to the second approved Shared slide');
    await page.locator('[data-hero-prev]').click();
    await page.waitForTimeout(200);
    assert((await page.locator('[data-welcome-hero]').getAttribute('data-active-index')) === '0', 'hero prev arrow steps back one slide');
    const atlasContinue = await page.locator('[data-continue-card]').first().getAttribute('data-continue-card');
    assert(atlasContinue === MAIN_BUILD.id && (await page.locator('[data-continue-open]').getAttribute('href')) === `#/build/${MAIN_BUILD.id}`, `Your Atlas continue card targets the newest saved build: ${atlasContinue}`);
    assert((await page.locator('[data-recent-builds]').count()) === 1 && (await page.locator('[data-recent-card]').count()) === 3 && (await page.locator('[data-recent-empty]').count()) === 0, 'Your Atlas recent builds panel lists all three saved builds when present');
    assert((await page.locator('.welcome-page .w-sec-kicker').count()) === 0 && !/in motion/i.test(norm(await page.locator('[data-welcome-home]').innerText())), 'saved welcome home keeps quiet headings with no in-motion copy');
    const dailyInfo = await page.evaluate(() => {
      const daily = document.querySelector('[data-daily-featured]');
      if (!daily) return null;
      return {
        slug: daily.getAttribute('data-daily-slug'),
        href: daily.getAttribute('href'),
        meta: (daily.querySelector('[data-daily-meta]')?.textContent || '').replace(/\s+/g, ' ').trim(),
        text: (daily.textContent || '').replace(/\s+/g, ' ').trim(),
      };
    });
    assert(dailyInfo && ['smoke-evoker-blaze', 'smoke-evoker-ember', 'smoke-evoker-frost', 'smoke-cleric-clean'].includes(dailyInfo.slug) && dailyInfo.href === `#/shared/${dailyInfo.slug}` && !/Simulated/i.test(dailyInfo.text) && /Daily featured/.test(dailyInfo.text), `Daily featured picks a real approved Shared build with no Simulated label: ${JSON.stringify(dailyInfo)}`);
    const recommendedInfo = await page.evaluate(() => {
      const rec = document.querySelector('[data-recommended]');
      return {
        cards: Array.from(document.querySelectorAll('[data-recommended] [data-rec-card]')).map((el) => ({ slug: el.getAttribute('data-rec-card'), href: el.getAttribute('href'), text: (el.textContent || '').replace(/\s+/g, ' ').trim() })),
        simChips: document.querySelectorAll('[data-recommended] .w-sim-chip').length,
        taglines: document.querySelectorAll('[data-recommended] .w-card-tagline').length,
        extra: document.querySelectorAll('[data-recommended] [data-rec-extra]').length,
        title: (rec?.querySelector('.w-sec-title')?.textContent || '').trim(),
      };
    });
    assert(recommendedInfo.title === 'Recommended' && recommendedInfo.cards.length === 4 && recommendedInfo.cards.map((c) => c.slug).join('|') === 'smoke-evoker-blaze|smoke-evoker-ember|smoke-evoker-frost|smoke-cleric-clean' && recommendedInfo.cards.every((c) => c.href === `#/shared/${c.slug}`) && recommendedInfo.cards.every((c) => !/Simulated/i.test(c.text)) && recommendedInfo.simChips === 0 && recommendedInfo.taglines === 0 && recommendedInfo.extra >= 4, `Recommended renders the 4 approved Shared builds (links #/shared/:slug, no Simulated chips/taglines, real metadata): ${JSON.stringify(recommendedInfo.cards.map((c) => c.slug))}`);
    const commApproved = await page.evaluate(() => {
      const comm = document.querySelector('[data-community]');
      return {
        mode: comm?.getAttribute('data-community-mode'),
        status: comm?.getAttribute('data-community-status'),
        cards: Array.from(document.querySelectorAll('[data-community-card]')).map((el) => ({ kind: el.getAttribute('data-community-card'), href: el.getAttribute('href'), badge: (el.querySelector('.w-badge')?.textContent || '').trim(), text: (el.textContent || '').replace(/\s+/g, ' ').trim() })),
        note: document.querySelectorAll('[data-community-note]').length,
        share: !!document.querySelector('[data-community-share]'),
        fallback: /Curated fallback/i.test(comm?.textContent || ''),
      };
    });
    assert(commApproved.mode === 'approved' && commApproved.status === 'ready' && commApproved.cards.length === 4 && commApproved.cards.every((c) => c.kind === 'approved' && c.href.startsWith('#/shared/') && c.badge === 'Community' && !/Simulated|Curated fallback/i.test(c.text)) && commApproved.note === 0 && commApproved.share && !commApproved.fallback, `Community builds renders 4 approved Shared cards (Community badge, #/shared/:slug, no fallback note/badges) + Share yours tile: ${JSON.stringify(commApproved.cards.map((c) => c.href))}`);
    assert((await page.locator('[data-more-like]').count()) === 1 && (await page.locator('[data-like-card]').count()) >= 1 && /More like your builds/i.test(norm(await page.locator('[data-more-like]').innerText())) && !/Open build|Matched from your saved builds/i.test(norm(await page.locator('[data-more-like]').innerText())), 'More like your builds appears with compact saved-build matches');
    const likeKinds = await page.locator('[data-like-card]').evaluateAll((els) => els.map((el) => ({ kind: el.getAttribute('data-like-kind'), reason: el.getAttribute('data-like-reason'), href: el.getAttribute('href') })));
    assert(likeKinds.every((k) => k.kind === 'community' && ['spec', 'class', 'theme'].includes(k.reason || '') && /^#\/shared\//.test(k.href || '')), `More like cards are approved Shared builds with real match kind/reason (§/shared links): ${JSON.stringify(likeKinds)}`);
    assert((await page.locator('[data-welcome-home] a[href^="#/showcase/"]').count()) === 0 && (await page.locator('[data-welcome-home] .w-sim-chip').count()) === 0 && !/Simulated/i.test(norm(await page.locator('[data-welcome-home]').innerText())), 'homepage with approved builds has no /showcase/ links, Simulated chips or Simulated copy');
    const savedHeroImgs = await welcomeHeroImagesLoaded(page, '[data-welcome-hero]');
    assert((await page.locator('[data-welcome-home] .w-spr').count()) >= 1 && savedHeroImgs.total >= 1 && savedHeroImgs.loaded >= 1, `real-build hero renders real game sprites: ${JSON.stringify(savedHeroImgs)}`);
    await shot(page, '01c-welcome-home-saved', false);

    // 1 approved Shared build: single static hero (no dots/arrows/carousel role), single Recommended/Community cards + Share yours.
    {
      const oneShard = { meta: { ...SHARED_SHARD.meta, count: 1 }, builds: [SHARED_RECORDS[0]] };
      const { context: oneCtx, page: onePage } = await newPage({ width: 1440, height: 1000 }, { sharedShard: oneShard, apiMock: { enabled: false } });
      await gotoWelcome(onePage);
      await onePage.waitForSelector('[data-welcome-hero][data-active-source="shared"]');
      const oneHero = await onePage.evaluate(() => {
        const hero = document.querySelector('[data-welcome-hero]');
        return {
          key: hero?.getAttribute('data-active-key'),
          roleDesc: hero?.getAttribute('aria-roledescription'),
          dots: hero?.querySelectorAll('[data-hero-dot], [data-hero-prev], [data-hero-next]').length || 0,
          title: (hero?.querySelector('.w-name')?.textContent || '').trim(),
          ctaHref: hero?.querySelector('[data-hero-cta]')?.getAttribute('href') ?? null,
          ctaText: (hero?.querySelector('[data-hero-cta]')?.textContent || '').trim(),
          idx0: hero?.getAttribute('data-active-index'),
        };
      });
      assert(oneHero.key === 'shared:smoke-evoker-blaze' && oneHero.roleDesc === null && oneHero.dots === 0 && oneHero.title === 'Smoke Blaze Evoker' && oneHero.ctaHref === '#/shared/smoke-evoker-blaze' && oneHero.ctaText === 'Open build', `1 approved build renders a single static hero (no dots/arrows/carousel role): ${JSON.stringify(oneHero)}`);
      await onePage.waitForTimeout(400);
      assert((await onePage.locator('[data-welcome-hero]').getAttribute('data-active-index')) === oneHero.idx0, 'single static hero never auto-advances');
      const oneState = await onePage.evaluate(() => ({
        daily: document.querySelectorAll('[data-daily-featured]').length,
        dailyHref: document.querySelector('[data-daily-featured]')?.getAttribute('href') ?? null,
        recCards: Array.from(document.querySelectorAll('[data-recommended] [data-rec-card]')).map((el) => el.getAttribute('href')),
        recSingle: document.querySelectorAll('[data-recommended] .w-rec-grid.is-single').length,
        commCards: Array.from(document.querySelectorAll('[data-community-card="approved"]')).map((el) => el.getAttribute('href')),
        commSingle: document.querySelectorAll('[data-community] .w-comm-grid.is-single').length,
        commShare: !!document.querySelector('[data-community-share]'),
        commNote: document.querySelectorAll('[data-community-note]').length,
        moreLike: document.querySelectorAll('[data-more-like]').length,
        sim: /Simulated/i.test(document.querySelector('[data-welcome-home]')?.textContent || ''),
      }));
      assert(oneState.daily === 1 && oneState.dailyHref === '#/shared/smoke-evoker-blaze' && oneState.recCards.join('|') === '#/shared/smoke-evoker-blaze' && oneState.recSingle === 1 && oneState.commCards.join('|') === '#/shared/smoke-evoker-blaze' && oneState.commSingle === 1 && oneState.commShare && oneState.commNote === 0 && oneState.moreLike === 0 && !oneState.sim, `1 approved build renders single Daily/Recommended/Community cards + Share yours, no Simulated/More-like: ${JSON.stringify(oneState)}`);
      await oneCtx.close();
    }

    // Curated showcase sheet `/showcase/:slug` + Copy to my builds (separate context).
    {
      const { context: scCtx, page: scPage } = await newPage({ width: 1440, height: 1000 });
      await gotoRoute(scPage, '/showcase/dawnward-choir');
      await scPage.waitForSelector('[data-showcase-page]');
      await scPage.waitForTimeout(400);
      assert((await scPage.locator('[data-showcase-page]').getAttribute('data-showcase-slug')) === 'dawnward-choir' && /Curated showcase/i.test(norm(await scPage.locator('.w-showcase-wrap').innerText())), 'showcase route renders the read-only curated build');
      assert((await scPage.locator('[data-showcase-copy]').count()) === 1 && (await scPage.locator('[data-showcase-browse]').getAttribute('href')) === '#/builds', 'showcase offers Copy to my builds + Browse builds → /builds');
      const sheetText = norm(await scPage.locator('.w-showcase-sheet').innerText());
      assert(/Party/i.test(sheetText) && /Artifacts/i.test(sheetText) && /Spec & perks/i.test(sheetText), `showcase renders the real build sheet preview: ${sheetText.slice(0, 160)}`);
      await scPage.locator('[data-showcase-copy]').click();
      await scPage.waitForSelector('[data-showcase-open-editor]');
      const copyHref = await scPage.locator('[data-showcase-open-editor]').getAttribute('href');
      assert(/^#\/build\//.test(copyHref || '') && /Saved/.test(norm(await scPage.locator('.w-showcase-notice').innerText())), `Copy to my builds saves a copy and offers Open in editor: ${copyHref}`);
      const storedCopy = await waitStoredList(scPage, (l) => l.length === 1, 'showcase copy saved locally');
      assert(storedCopy.length === 1 && storedCopy[0].name.includes('Dawnward Choir'), `copied showcase build saved locally: ${storedCopy.map((b) => b.name).join(', ')}`);
      await scPage.locator('.brand').click();
      await scPage.waitForSelector('[data-welcome-home]');
      assert(scPage.url().includes('#/') && !scPage.url().includes('#/builds'), 'brand from showcase returns to welcome home');
      assert((await scPage.locator('[data-welcome-home]').getAttribute('data-saved-count')) === '1', 'welcome home reflects the copied showcase build');
      await assertNoOverflow(scPage, 'Showcase');
      await scCtx.close();
    }

    await gotoRoute(page, '/builds');
    await page.waitForSelector('.home');
    await page.waitForTimeout(450);
    assert((await page.locator('.build-card').count()) === 3, 'three saved rows listed');
    assert(/Builds 3/.test(norm(await page.locator('.home-tab', { hasText: 'Builds' }).innerText())), 'Builds tab shows 3');
    assert((await page.locator('.home-tab', { hasText: 'Shared' }).count()) === 1, 'Shared tab always present');
    assert((await page.locator('.build-list.view-cards, .home-view-btn, .h-saved-card').count()) === 0, 'no Cards/Rows view toggle or cards');
    assert((await page.locator('.hl-table.hl-saved-table').count()) === 1 && (await page.locator('.hl-saved-row').count()) === 3, 'dense saved table rows');
    const rowH = Math.round((await page.locator('.hl-saved-row').first().boundingBox()).height);
    assert(rowH >= 28 && rowH <= 50, `saved rows dense: ${rowH}px`);
    const heroRow = page.locator('.hl-saved-row', { hasText: MAIN_BUILD.name }).first();
    const heroText = norm(await heroRow.innerText());
    assert(heroText.includes(MAIN_BUILD.name) && heroText.includes('Evoker'), `saved row shows name + spec: ${heroText.slice(0, 220)}`);
    assert(!/\bLegal\b/.test(heroText) && !/6\/6 slots/.test(heroText), 'full legal row drops redundant Legal/6-of-6 chips');
    assert((await heroRow.locator('.hl-party .hl-mini').count()) === 6, 'saved row shows six mini party sprites');
    assert((await heroRow.locator('.hl-spec-inline .gi-img').count()) >= 1, 'saved row shows spec icon');
    assert(/Approved/.test(norm(await heroRow.locator('.hl-submission-chip').innerText())), 'Approved receipt chip shown on saved row');
    const alphaRow = page.locator('.hl-saved-row', { hasText: ALPHA_BUILD.name }).first();
    assert(/In review/.test(norm(await alphaRow.locator('.hl-submission-chip').innerText())), 'In review receipt chip shown on saved row');
    assert(heroText.includes('Jun 3'), `saved row shows updated date: ${heroText.slice(-80)}`);
    assert((await heroRow.locator('.home-open-link').count()) === 1 && (await heroRow.locator('.card-menu-trigger').count()) === 1, 'row actions Open + More menu');
    assert((await heroRow.locator('.home-playbook-link, .home-numbers-link, a.home-submit-link').count()) === 0, 'lean row has no Playbook/Numbers links and Submit lives in More menu');

    // Master-detail visual preview rail: selected row + collapsible/remembered rail.
    const master = page.locator('.builds-master');
    assert((await master.count()) === 1 && (await master.locator('.builds-master-list').count()) === 1 && (await master.locator('.builds-rail-pane .builds-rail-body').count()) === 1, 'Builds renders master list + right preview rail');
    assert((await heroRow.getAttribute('aria-current')) === 'true' && (await heroRow.evaluate((el) => el.classList.contains('is-selected'))), 'first saved row is selected by default');
    const railBody = page.locator('.builds-rail-pane .builds-rail-body');
    const railText = norm(await railBody.innerText());
    assert((await railBody.locator('.bp-title').innerText()) === MAIN_BUILD.name && /saved build/i.test(railText) && /Evoker/.test(railText), `preview rail shows the selected build header: ${railText.slice(0, 180)}`);
    assert((await railBody.locator('.bp-party-tile').count()) === 6 && (await railBody.locator('.bp-party-tile .sprite, .bp-party-tile .sprite-fallback').count()) >= 1, 'preview rail renders 6 visual party tiles with sprites');
    const railSections = (await railBody.locator('.bp-sec-kicker').allInnerTexts()).map(norm);
    for (const section of ['Party', 'Artifacts', 'Netherstones', 'Spell Gems', 'Relics', 'Cards', 'Guilds', 'Spec & perks', 'Notes', 'Checks', 'Acquisition']) {
      assert(railSections.some((s) => s.toLowerCase() === section.toLowerCase()), `preview rail section ${section} present: ${railSections.join(' | ')}`);
    }
    assert(/Smoke fixture user note/.test(norm(await railBody.locator('.bp-notes').innerText())), 'preview rail shows build notes');
    const railActions = page.locator('.builds-rail-pane .bp-actions');
    assert((await railActions.locator('.bp-action-primary').innerText()).includes('Open build') && (await railActions.locator('button', { hasText: 'Share…' }).count()) === 1 && (await railActions.locator('a', { hasText: 'Submit…' }).count()) === 1, 'preview rail footer offers Open/Share/Submit actions');
    const railWide = Math.round((await page.locator('.builds-rail-pane').boundingBox()).width);
    await page.locator('.builds-rail-pane .builds-rail-toggle').click();
    await page.waitForTimeout(250);
    assert((await master.evaluate((el) => el.classList.contains('is-rail-collapsed'))) && (await page.locator('.builds-rail-body').count()) === 0 && await page.locator('.builds-rail-expand').isVisible(), 'Hide preview rail collapses it to an expand button');
    assert((await page.evaluate(() => localStorage.getItem('siralim.atlas.builds.railCollapsed'))) === '1', 'collapsed rail state persisted');
    const listWideCollapsed = Math.round((await page.locator('.builds-master-list').boundingBox()).width);
    await page.locator('.builds-rail-expand').click();
    await page.waitForTimeout(250);
    assert((await page.locator('.builds-rail-body').count()) === 1 && (await page.evaluate(() => localStorage.getItem('siralim.atlas.builds.railCollapsed'))) === '0', 'Show preview rail expands it + persists');
    const listWideOpen = Math.round((await page.locator('.builds-master-list').boundingBox()).width);
    assert(listWideCollapsed > listWideOpen + 100, `collapsing the rail widens the master list: ${listWideOpen} -> ${listWideCollapsed}`);
    // Selecting another row switches the rail + persists selection on reload.
    await alphaRow.click();
    await page.waitForTimeout(250);
    assert((await railBody.locator('.bp-title').innerText()) === ALPHA_BUILD.name && (await alphaRow.getAttribute('aria-current')) === 'true', 'selecting a row switches the preview rail');
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('.build-card');
    await page.waitForTimeout(350);
    assert((await page.locator('.builds-rail-pane').count()) === 1 && (await page.locator('.builds-master.is-rail-collapsed').count()) === 0 && (await page.locator('.hl-saved-row.is-selected').getAttribute('data-build-id')) === MAIN_BUILD.id && (await page.locator('.builds-rail-body .bp-title').innerText()) === MAIN_BUILD.name, 'reload keeps the expanded rail with the first row selected');
    await page.locator('.builds-rail-pane .builds-rail-toggle').click();
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('.build-card');
    await page.waitForTimeout(300);
    assert((await page.locator('.builds-master.is-rail-collapsed').count()) === 1 && (await page.locator('.builds-rail-expand').isVisible()), 'collapsed preview rail restores after reload');
    await page.locator('.builds-rail-expand').click();
    await page.waitForTimeout(250);
    const heroRow2 = page.locator('.hl-saved-row', { hasText: MAIN_BUILD.name }).first();
    await heroRow2.click();
    await page.waitForTimeout(200);
    await shot(page, '01c-home-saved-desktop', false);

    // Lean More menu (4 actions: Share…, Duplicate build, Submit build…, Delete build…; no Export JSON/code).
    const menuTrigger = page.locator('.hl-saved-row', { hasText: MAIN_BUILD.name }).first().locator('.card-menu-trigger');
    await menuTrigger.click();
    const menu = page.locator('.card-menu-pop');
    await menu.waitFor();
    const menuItems = (await menu.locator('.card-menu-item').allInnerTexts()).map(norm);
    assert(menuItems.join('|') === 'Share…|Duplicate build|Submit build…|Delete build…', `lean More menu has 4 items: ${menuItems.join(' | ')}`);
    assert(!menuItems.some((m) => /Export|JSON/i.test(m)), 'More menu has no Export JSON');
    assert((await menu.locator('.home-submit-link').getAttribute('href')) === `#/build/${MAIN_BUILD.id}/submit`, 'More menu Submit targets build-context route');
    assert((await menu.locator('.home-upgrade-link, .home-optimize-link, .home-compare-link').count()) === 0, 'More menu has no Optimize/Upgrade/Compare items');
    await menu.locator('.card-menu-item', { hasText: /^Share/ }).click();
    await page.waitForSelector('.modal-card .share-modal');
    const shareText = norm(await page.locator('.modal-card').innerText());
    assert(shareText.includes('Share build') && shareText.includes('Share link') && shareText.includes('Copy link') && shareText.includes('Submit build'), `Share modal copy (link + Submit only): ${shareText}`);
    assert(!/Share code|Export JSON|build JSON|\.json/i.test(shareText), 'Share modal has no share-code or build-JSON export');
    const shareVals = await page.locator('.modal-card textarea').evaluateAll((els) => els.map((e) => e.value));
    assert(shareVals.length === 1 && shareVals[0].includes('#/import/SA1'), 'Share modal has exactly one share-link textarea');
    sharedCode = shareVals[0].slice(shareVals[0].indexOf('#/import/') + '#/import/'.length);
    assert(sharedCode.startsWith('SA1') && sharedCode.length > 200, 'share link carries the compact SA1 code');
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
    await assertNoStaleCopy(page, 'Builds saved');
    await assertFontFloor(page, 'Builds saved');
    ok('Builds saved (master-detail): Builds/Shared/Compare tabs, dense rows + 6 sprites/spec/attachment chips, Approved + In review chips, master list + collapsible/remembered visual preview rail (Party sprites + 11 sections + footer actions), 4-item More menu (Share…/Duplicate/Submit…/Delete…, no Export JSON), Share modal link+Submit only (one link textarea, no code/JSON), search/filters/sort/rename, duplicate/delete cancel+confirm persistence, receipts modal');
    await context.close();

    // Profile local receipts: truthful local submission statuses + live link for approved match.
    {
      const { context: pctx, page: pp } = await newPage(
        { width: 1440, height: 1000 },
        {
          sharedShard: SHARED_SHARD,
          apiMock: { enabled: false },
          seedStorage: {
            [RECEIPTS_KEY]: [
              { id: 'sub_smokeapproved0001', title: 'Smoke Blaze Evoker', slugHint: 'smoke-evoker-blaze', createdAt: '2026-12-10T10:00:00.000Z', buildId: MAIN_BUILD.id, status: 'in-review' },
              { id: 'sub_inreview0001', title: 'Smoke Cleric Pending', slugHint: 'smoke-cleric-pending', createdAt: '2026-12-11T10:00:00.000Z', buildId: ALPHA_BUILD.id, status: 'in-review' },
              { id: 'sub_changes0001', title: 'Smoke Needs Changes', createdAt: '2026-12-12T10:00:00.000Z', buildId: BETA_BUILD.id, status: 'needs-changes', reviewerNote: 'Add relic tiers.' },
            ],
          },
        },
      );
      await gotoRoute(pp, '/profile');
      await pp.waitForSelector('.profile-local-submissions');
      await pp.waitForTimeout(300);
      const localPanel = pp.locator('.profile-local-submissions');
      const localRows = localPanel.locator('.receipt-row');
      assert((await localRows.count()) === 3, 'Profile Local submissions lists three receipts');
      const approvedRow = localRows.filter({ hasText: 'Smoke Blaze Evoker' });
      assert(/Approved/.test(norm(await approvedRow.innerText())) && (await approvedRow.locator('a.receipt-open-link').getAttribute('href')) === '#/shared/smoke-evoker-blaze', 'Profile receipt matches approved shared record + exposes View live link');
      assert(/In review/.test(norm(await localRows.filter({ hasText: 'Smoke Cleric Pending' }).innerText())) && (await localRows.filter({ hasText: 'Smoke Cleric Pending' }).locator('a.receipt-open-link').count()) === 0, 'pending receipt stays In review with no live link');
      const changesRow = localRows.filter({ hasText: 'Smoke Needs Changes' });
      assert(/Needs changes/.test(norm(await changesRow.innerText())) && /Add relic tiers/.test(norm(await changesRow.innerText())), 'needs-changes receipt shows reviewer note');
      await assertNoStaleCopy(pp, 'Profile');
      await assertNoNativeTitles(pp, 'Profile');
      await pctx.close();
    }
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
    assert(cats.join('|') === 'Creatures|Equipment|World|Formulas|Data 7,612', `Codex categories Creatures/Equipment/World/Formulas/Data 7,612: ${cats.join(' | ')}`);
    assert((await page.locator('.codex-cats .codex-cat.is-active').innerText()).trim() === 'Creatures', 'Creatures category active by default');
    const tabTexts = (await page.locator('.codex-tabs .codex-tab').allInnerTexts()).map((t) => norm(t));
    for (const expected of [/^Creatures 1,362$/, /^Traits 1,780$/, /^Spells 747$/, /^Relics 31$/, /^Specializations 43$/, /^Perks 661$/]) {
      assert(tabTexts.some((t) => expected.test(t)), `Creatures category tab ${expected} present: ${tabTexts.join(' | ')}`);
    }
    const dataCat = page.locator('#codex-cat-data');
    assert(norm(await dataCat.innerText()) === 'Data 7,612' && (await dataCat.getAttribute('aria-label')) === 'Data, 7,612 indexed records', `Data category shows 7,612 indexed records: ${norm(await dataCat.innerText())}`);
    assert((await page.locator('.codex-master').count()) === 1 && (await page.locator('.codex-rail-pane .codex-rail.is-empty').count()) === 1, 'Codex renders master list + persistent detail rail');
    assert(/^details$/i.test(norm(await page.locator('.codex-rail-bar .codex-rail-bar-label').innerText())) && (await page.locator('.codex-rail-toggle').getAttribute('aria-label')) === 'Hide details rail', 'Codex rail uses the collapsible Details bar');
    const quickChips = await page.locator('.codex-quickchips .codex-chip').evaluateAll((els) => els.map((el) => ({
      label: (el.textContent || '').replace(/\d[\d,]*/g, '').trim(),
      count: (el.querySelector('.chip-count')?.textContent || '').trim(),
      visible: el.getBoundingClientRect().width > 0 && el.getBoundingClientRect().height > 0,
    })));
    assert(quickChips.length === 6 && quickChips.every((c) => c.visible) && quickChips.map((c) => c.label).join('|') === 'All|Chaos|Death|Life|Nature|Sorcery', `all 5 class chips (+All) render visibly (no clipped classes): ${JSON.stringify(quickChips)}`);
    assert(quickChips.map((c) => c.count).join('|') === '1,362|260|259|226|301|316', `class chip counts match snapshot: ${quickChips.map((c) => `${c.label} ${c.count}`).join(' | ')}`);
    assert((await page.locator('.codex-drawer-layer, .codex-modal, .codex-trait-preview').count()) === 0, 'Codex has no modal drawer layer or hover preview overlay');
    assert(/Showing 1\u201330 of 1,362 creatures . Page 1 of 46/.test(norm(await page.locator('.codex-shelf-summary').innerText())), `creature pagination summary: ${norm(await page.locator('.codex-shelf-summary').innerText())}`);
    assert((await page.locator('.codex-creature-grid').count()) === 1 && (await page.locator('.codex-creature-row').count()) === 30, 'visual creature stat grid renders 30 rows');
    const headCols = (await page.locator('.codex-grid-head [role="columnheader"]').allInnerTexts()).map((t) => norm(t).toUpperCase());
    assert(headCols.join('|') === 'CREATURE|HP|ATK|INT|DEF|SPD|TOTAL|TRAIT', `visual creature grid columns: ${headCols.join(' | ')}`);
    const firstCreatureRow = page.locator('.codex-creature-row').first();
    const firstRowText = norm(await firstCreatureRow.innerText());
    assert(/Abomination Brute/.test(firstRowText) && /Flesh Rot/.test(firstRowText) && /Brute Stitches/.test(firstRowText), `first creature row content: ${firstRowText.slice(0, 160)}`);
    const rowIcons = await iconImagesLoaded(firstCreatureRow, 1);
    assert(rowIcons.ok, `Codex creature row icons load: ${JSON.stringify(rowIcons)}`);
    // Codex rows carry the shared ContextMenu (Open / favorite / Copy name / Copy link); Esc restores focus.
    await firstCreatureRow.click({ button: 'right' });
    await page.waitForSelector('.ctx-menu[role="menu"]', { timeout: 4000 });
    const codexRowMenu = norm(await page.locator('.ctx-menu[role="menu"]').first().innerText());
    assert(/Open/.test(codexRowMenu) && /Add to favorites/.test(codexRowMenu) && /Copy name/.test(codexRowMenu) && /Copy link/.test(codexRowMenu), `Codex creature row ContextMenu offers Open/Add to favorites/Copy name/Copy link: ${codexRowMenu}`);
    await page.keyboard.press('Escape');
    await page.waitForSelector('.ctx-menu', { state: 'detached', timeout: 3000 });
    await firstCreatureRow.locator('.codex-creature-open').focus();
    await page.keyboard.press('Shift+F10');
    await page.waitForSelector('.ctx-menu[role="menu"]', { timeout: 4000 });
    await page.keyboard.press('Escape');
    await page.waitForSelector('.ctx-menu', { state: 'detached', timeout: 3000 });
    assert((await page.locator('.ctx-menu').count()) === 0, 'Codex row Shift+F10 opens ContextMenu and Esc closes it');

    // No hover preview overlay: hovering never opens a popup over the list; clicking swaps the rail in place.
    await assertNoNativeTitles(page, 'Codex');
    const traitTrigger = firstCreatureRow.locator('.codex-trait-trigger');
    await traitTrigger.hover();
    await page.waitForTimeout(350);
    assert((await page.locator('.codex-trait-preview').count()) === 0, 'hovering the row never opens a preview overlay');
    const fleshTrait = TRAITS.find((t) => t.name === 'Flesh Rot');
    assert(!!fleshTrait && (await firstCreatureRow.innerText()).includes('Flesh Rot'), 'creature row shows its trait name');

    // Collapsible, remembered right rail.
    await page.locator('.codex-rail-toggle').click();
    await page.waitForTimeout(200);
    assert((await page.locator('.codex-master.is-rail-collapsed').count()) === 1 && (await page.locator('.codex-rail-expand').getAttribute('aria-label')) === 'Show details rail' && (await page.evaluate(() => localStorage.getItem('siralim.atlas.codex.railCollapsed'))) === '1', 'Hide details rail collapses the Codex rail + persists');
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('.codex-page');
    await page.waitForTimeout(450);
    assert((await page.locator('.codex-master.is-rail-collapsed').count()) === 1 && (await page.locator('.codex-rail-expand').isVisible()), 'collapsed Codex rail restores after reload');
    await page.locator('.codex-rail-expand').click();
    await page.waitForTimeout(200);
    assert((await page.locator('.codex-rail-bar').count()) === 1 && (await page.locator('.codex-rail-pane .codex-rail.is-empty').count()) === 1 && (await page.evaluate(() => localStorage.getItem('siralim.atlas.codex.railCollapsed'))) === '0', 'Show details rail expands Codex rail again + persists');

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

    // In-place right rail: favorite, next entry, header Close clears deep link; list stays beside it.
    await firstCreatureRow.locator('.codex-creature-open').click();
    const railDetail = page.locator('.codex-rail-pane .codex-drawer.codex-rail');
    await railDetail.waitFor();
    await page.waitForTimeout(300);
    assert(/Abomination Brute/.test(norm(await railDetail.innerText())) && (await railDetail.getAttribute('role')) === 'region', 'creature detail opens in the right rail');
    await railDetail.locator('.codex-drawer-head').click({ button: 'right' });
    await page.waitForSelector('.ctx-menu[role="menu"]', { timeout: 4000 });
    const codexDetailMenu = norm(await page.locator('.ctx-menu[role="menu"]').first().innerText());
    assert(/(Add to|Remove from) favorites/.test(codexDetailMenu) && /Copy name/.test(codexDetailMenu) && /Copy link/.test(codexDetailMenu), `Codex detail ContextMenu offers favorite + Copy name/Copy link: ${codexDetailMenu}`);
    await page.keyboard.press('Escape');
    await page.waitForSelector('.ctx-menu', { state: 'detached', timeout: 3000 });
    assert((await page.locator('.codex-browse-pane .codex-creature-row').count()) === 30 && (await page.locator('.codex-drawer-layer, .codex-modal').count()) === 0, 'master list stays visible; no modal overlay');
    const drawerText = norm(await railDetail.innerText());
    assert(!/Back to results/i.test(drawerText) && (await railDetail.locator('.codex-drawer-foot button', { hasText: /^Close$/ }).count()) === 0, 'Codex detail has no Back to results or footer Close');
    assert((await railDetail.locator('button[aria-label="Close entry"]').count()) === 1, 'Codex detail uses header X only');
    assert((await railDetail.locator('details.codex-more-details').count()) <= 1, 'Codex detail keeps at most one More details disclosure');
    await assertNoNativeTitles(page, 'Codex rail');
    const railCreatureDomText = norm(await railDetail.evaluate((el) => el.textContent || ''));
    assert(!/Bars compare against|shown at the 50% mark|The trait can also be used through the slots below/i.test(railCreatureDomText), 'Codex creature detail drops removed stat/usage prose sentences');
    assert(/entry=/.test(page.url()) && /entryTab=/.test(page.url()), 'detail persists in URL');
    const favBtn = railDetail.locator('button', { hasText: /^(Favorite|Favorited)$/ }).first();
    assert((await favBtn.count()) === 1, 'creature detail has Favorite toggle');
    await favBtn.click();
    await page.waitForTimeout(200);
    assert(/Favorited/.test(norm(await favBtn.innerText())), 'Favorite toggle switches to Favorited');
    const nextBtn = railDetail.locator('button[aria-label="Next entry"]').first();
    assert((await nextBtn.count()) === 1 && !(await nextBtn.isDisabled()), 'rail exposes Next entry');
    await nextBtn.click();
    await page.waitForTimeout(250);
    assert(/entry=/.test(page.url()), 'Next entry navigates');
    // Trait shortcut swaps the rail to the trait entry (never a hover popup).
    await firstCreatureRow.locator('.codex-trait-trigger').click();
    await page.waitForSelector('.codex-rail-pane .codex-drawer[data-entry-tab="traits"]');
    assert(/entryTab=traits/.test(page.url()) && /Flesh Rot/.test(norm(await page.locator('.codex-rail-pane').innerText())), 'trait shortcut swaps rail to trait detail');
    await page.locator('.codex-rail-pane button[aria-label="Close entry"]').click();
    await page.waitForTimeout(250);
    assert((await page.locator('.codex-rail-pane .codex-rail.is-empty').count()) === 1 && !/entryTab=|&entry=/.test(page.url()), 'closing clears entry params and restores rail placeholder');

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
    assert(/codex\?tab=terms/.test(artifactRulesHref || '') && /entryTab=terms/.test(artifactRulesHref || '') && /entry=term%3Aartifact/.test(artifactRulesHref || ''), `Artifact rules links to the Artifact glossary term (no Data overview link): ${artifactRulesHref}`);
    await page.locator('.codex-filters-close').click();
    await page.waitForSelector('#codex-filters-panel', { state: 'detached' });

    // World category: Scenarios 1,003 + Reference 324.
    await page.locator('.codex-cats .codex-cat', { hasText: 'World' }).click();
    await page.waitForTimeout(350);
    const worldTabs = (await page.locator('.codex-tabs .codex-tab').allInnerTexts()).map((t) => norm(t));
    assert(worldTabs.some((t) => /^Scenarios 1,003$/.test(t)) && worldTabs.some((t) => /^Reference 354$/.test(t)), `World tabs Scenarios 1,003 + Reference 354: ${worldTabs.join(' | ')}`);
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
    await page.waitForSelector('.codex-rail-pane .codex-drawer.codex-rail[data-entry-tab="scenarios"]');
    await page.waitForTimeout(250);
    assert((await page.locator('.codex-rail-pane .codex-drawer .codex-simulate-btn').count()) === 1, 'scenario detail rail exposes Simulate control');
    await page.locator('.codex-rail-pane button[aria-label="Close entry"]').click();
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
    await page.waitForSelector('.codex-rail-pane .codex-drawer.codex-rail[data-entry-tab="terms"]');
    await page.waitForTimeout(250);
    assert(/entryTab=terms/.test(page.url()) && /entry=term%3Astardust/i.test(page.url()) && /Stardust/.test(norm(await page.locator('.codex-rail-pane .codex-drawer').innerText())), `Term card opens deep-linked detail rail: ${page.url().split('#')[1]}`);
    await page.locator('.codex-rail-pane button[aria-label="Close entry"]').click();
    await page.waitForTimeout(200);
    assert((await page.locator('.codex-rail-pane .codex-rail.is-empty').count()) === 1, 'closing term detail restores rail placeholder');
    await page.locator('.codex-search-clear').click();
    await page.waitForTimeout(250);
    // v4.5 Fusion glossary: rounded-down per-stat average rule in summary + detail.
    await page.locator('#codex-search').fill('Fusion');
    await page.waitForTimeout(350);
    const fusionTerm = page.locator('.codex-term-card[aria-label="Open glossary entry Fusion (Creature system)"]');
    assert((await fusionTerm.count()) === 1 && /rounded down/.test(norm(await fusionTerm.innerText())), `Fusion glossary card shows the rounded-down rule: ${norm(await fusionTerm.innerText().catch(() => '')).slice(0, 180)}`);
    await fusionTerm.click();
    await page.waitForSelector('.codex-rail-pane .codex-drawer.codex-rail[data-entry-tab="terms"]');
    await page.waitForTimeout(250);
    const fusionTermDetail = norm(await page.locator('.codex-rail-pane .codex-drawer').innerText());
    assert(/entry=term%3Afusion/i.test(page.url()) && /rounded down per stat/.test(fusionTermDetail) && /Total is the sum of the rounded-down stats/.test(fusionTermDetail), `Fusion glossary rail deep-links with the full rounded-down definition: ${fusionTermDetail.slice(0, 220)}`);
    await page.locator('.codex-rail-pane button[aria-label="Close entry"]').click();
    await page.waitForTimeout(200);
    await page.locator('.codex-search-clear').click();
    await page.waitForTimeout(250);

    // v4.5 Formulas category: Fusion base stats card visible, searchable and deep-linked.
    await page.locator('.codex-cats .codex-cat', { hasText: 'Formulas' }).click();
    await page.waitForSelector('.codex-formulas');
    await page.waitForTimeout(350);
    const allFormulaCards = await page.locator('.codex-formula-card').count();
    assert(allFormulaCards === 9, `Formulas lists all ${allFormulaCards} formula cards across groups`);
    const fusionFormulaCard = page.locator('.codex-formula-card[data-formula-id="fusion-base-stats"]');
    const fusionCardText = norm(await fusionFormulaCard.innerText());
    assert((await fusionFormulaCard.count()) === 1 && /Fusion base stats/.test(fusionCardText) && /Game/.test(fusionCardText) && /floor\(/.test(fusionCardText) && /36/.test(fusionCardText) && /107/.test(fusionCardText), `Fusion base stats formula card visible with Game label, floor rule and worked example: ${fusionCardText.slice(0, 200)}`);
    await page.locator('#codex-search').fill('fusion base stats');
    await page.waitForTimeout(400);
    assert((await page.locator('.codex-formula-card').count()) === 1 && (await page.locator('.codex-formula-card[data-formula-id="fusion-base-stats"]').count()) === 1 && /1 formula/.test(norm(await page.locator('.codex-search-count').innerText())), `Formulas search finds Fusion base stats: ${norm(await page.locator('.codex-search-count').innerText())}`);
    await page.locator('.codex-formula-card[data-formula-id="fusion-base-stats"] .codex-formula-open').click();
    await page.waitForSelector('.codex-rail-pane .codex-drawer[data-entry-tab="formulas"]');
    await page.waitForTimeout(300);
    const fusionDetail = page.locator('.codex-formula-detail[data-formula-detail="fusion-base-stats"]');
    const fusionDetailText = norm(await fusionDetail.innerText());
    const fusionRailText = norm(await page.locator('.codex-rail-pane .codex-drawer').innerText());
    assert((await fusionDetail.count()) === 1 && /Fusion base stats/.test(fusionRailText) && /Game/.test(fusionDetailText) && /rounded down/.test(fusionDetailText) && /Total = the sum of the five rounded-down stats/.test(fusionDetailText) && /Abomination Brute \+ Aegis Angel/.test(fusionDetailText) && /107/.test(fusionDetailText) && /entry=formula%3Afusion-base-stats/i.test(page.url()), `Fusion base stats detail rail deep-links with rounding rule + worked example: ${fusionRailText.slice(0, 220)}`);
    await page.locator('.codex-rail-pane button[aria-label="Close entry"]').click();
    await page.waitForTimeout(200);
    await page.locator('.codex-search-clear').click();
    await page.waitForTimeout(250);

    // Folded Data category: Data explorer ONLY (no Overview/trust/provenance; legacy overview URLs alias to explorer:all).
    await page.locator('#codex-cat-data').click();
    await page.waitForSelector('.codex-data');
    await page.waitForTimeout(450);
    assert((await page.locator('.codex-title').innerText()) === 'Data', 'Data category renders Data heading');
    assert((await page.locator('.data-md-nav .data-md-item').count()) === 13, 'Data section list shows 13 explorer entries only (All + 12 categories)');
    const dataToolbar = norm(await page.locator('.codex-data-toolbar').innerText());
    assert(dataToolbar === 'Data explorer · All indexed records' && !/Overview/.test(dataToolbar), `Data toolbar is explorer-only: ${dataToolbar}`);
    assert((await page.locator('#codex-data-view-tab-overview, .data-trust-tile, .codex-data [role="tablist"]').count()) === 0, 'Data tab has no Overview tab/trust tiles/tablist');
    const explorerText = norm(await page.locator('.codex-data').innerText());
    assert(/7,612 indexed records = 6,609 catalog records \+ 1,003 scenarios/.test(explorerText), 'Data explorer explains 7,612 = 6,609 catalog + 1,003 scenarios');
    assert(/All sources/.test(explorerText) && /Game 235/.test(norm(explorerText)) && /Wiki 6,153/.test(norm(explorerText)) && /Game \+ Wiki 1,190/.test(norm(explorerText)) && !/Unknown 34/.test(norm(explorerText)), 'Data explorer source totals present without the Unknown filter/count');
    const srcChips = (await page.locator('.data-source-chips .data-src-chip').allInnerTexts()).map(norm);
    assert(srcChips.length === 4 && srcChips.some((c) => c.startsWith('All sources')) && srcChips.some((c) => c.startsWith('Game')) && srcChips.some((c) => c.startsWith('Wiki')) && srcChips.some((c) => c.startsWith('Game + Wiki')) && srcChips.every((c) => !/Unknown/.test(c)), `Data explorer has 4 source filter chips (no Unknown chip): ${srcChips.join(' | ')}`);
    // DataExplorer rows/detail: no Source URL / raw record JSON / provenance; neutral "Not documented" for unknown; ContextMenu on rows.
    const dataRowsText = norm(await page.locator('.data-explorer-results').innerText());
    assert(!/\bUnknown\b/.test(dataRowsText) && !/Source URL|Raw record|Provenance|snapshot/i.test(dataRowsText), `Data explorer rows omit Unknown badges + Source URL/raw JSON/provenance: ${dataRowsText.slice(0, 180)}`);
    const notDocumented = await page.locator('.data-ex-source-none').count();
    assert(notDocumented === 0 || (await page.locator('.data-ex-source-none').first().innerText()).trim() === 'Not documented', `Unknown source rows use neutral "Not documented" when present (${notDocumented} rows on page 1)`);
    const firstDataRow = page.locator('.data-explorer-row').first();
    await firstDataRow.click();
    await page.waitForSelector('.data-record-panel');
    const dataDetailText = norm(await page.locator('.data-record-panel').innerText());
    assert(/Fields|Rules text|Trait text|Scenario description|Effect/i.test(dataDetailText) && !/Source URL|Raw record|Provenance|snapshot/i.test(dataDetailText) && (await page.locator('.data-record-panel pre').count()) === 0, `Data record detail omits Source URL/raw JSON/provenance: ${dataDetailText.slice(0, 160)}`);
    await firstDataRow.click({ button: 'right' });
    await page.waitForSelector('[role="menu"]', { timeout: 4000 });
    const dataMenuItems = (await page.locator('[role="menu"] [role="menuitem"]').allInnerTexts()).map(norm).filter(Boolean);
    assert(dataMenuItems.includes('Open details') && dataMenuItems.includes('Copy name') && dataMenuItems.includes('Copy link'), `Data explorer row ContextMenu lists Open details/Copy name/Copy link: ${dataMenuItems.join(' | ')}`);
    await page.keyboard.press('Escape');
    await page.waitForSelector('[role="menu"]', { state: 'detached', timeout: 3000 });
    // Legacy overview URL aliases to explorer:all and never renders overview chrome.
    await gotoRouteFresh(page, '/codex?tab=data&dataView=overview&dataSection=coverage');
    await page.waitForSelector('.codex-data');
    await page.waitForTimeout(400);
    const legacyOverview = await page.evaluate(() => ({
      active: (document.querySelector('.data-md-item.is-active .data-md-item-label')?.textContent || '').trim(),
      items: document.querySelectorAll('.data-md-nav .data-md-item').length,
      trust: document.querySelectorAll('.data-trust-tile').length,
      overviewTab: document.querySelectorAll('#codex-data-view-tab-overview').length,
      hash: location.hash,
    }));
    assert(legacyOverview.active === 'All indexed records' && legacyOverview.items === 13 && legacyOverview.trust === 0 && legacyOverview.overviewTab === 0 && /tab=data/.test(legacyOverview.hash), `legacy dataView=overview/dataSection=coverage aliases to explorer:all: ${JSON.stringify(legacyOverview)}`);
    assertNoBannedVisible(norm(await page.locator('.codex-indexbar').innerText()), 'Codex chrome');
    await assertNoStaleCopy(page, 'Codex');
    await assertNoNativeTitles(page, 'Codex');
    await assertFontFloor(page, 'Codex');
    await shot(page, '03b-codex-data-explorer', false);
    ok('Codex v4.5/v5.2: 4 content categories (Creatures/Equipment/World/Formulas) + Data 7,612 folded at end, all 5 class chips (+All) visible with counts, master list + collapsible/remembered right detail rail (no modal/hover overlay), Terms tab (134 glossary entries/search/deep-linked rail incl Fusion rounded-down rule), Formulas category (9 cards incl Fusion base stats Game label/floor/worked example, searchable + deep-linked rail), visual creature stat grid (30/page, stat/usage prose trimmed), trait shortcut swaps rail, favorite/next/close, persistent search, Spells facet, Artifacts 64 + rules link → glossary term:artifact, Scenarios 1,003 + category counts + rail Simulate, Reference 354 rows, Data tab explorer-only (13 explorer nav entries, toolbar "Data explorer · All indexed records", 4 source chips without Unknown, rows use "Not documented" and omit Source URL/raw JSON/provenance + row ContextMenu, legacy dataView=overview aliases to explorer:all, no Overview/trust tiles)');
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
    await page.waitForTimeout(400);
    assert(/Shared 4/.test(norm(await page.locator('.home-tab.is-active').innerText())), 'Shared tab shows 4 recorded builds');
    assert((await page.locator('.shared-row').count()) === 4, 'four shared rows render');
    assert((await page.locator('.shared-segment').count()) === 0, 'approved-only Shared shows no status segments');
    assert(/approved builds/i.test(norm(await page.locator('.shared-toolbar').innerText())), 'Shared toolbar labels Approved builds');
    assert(apiCalls.length === 0, `static mode makes no API calls: ${apiCalls.join(', ')}`);
    const sharedSortLabels = (await page.locator('.home-shared-sort').locator('option').allInnerTexts()).map(norm);
    assert(sharedSortLabels.join('|') === 'Curated order|Most upvoted ↓|Least upvoted ↑|Newest first ↓|Oldest first ↑|Name ↑ (A–Z)|Name ↓ (Z–A)|Spec ↑ (A–Z)|Spec ↓ (Z–A)|Party ↓ (most creatures)|Party ↑ (fewest creatures)|Realm Depth ↑ (low → high)|Realm Depth ↓ (high → low)' && (await page.locator('.home-shared-sort').getAttribute('aria-label')) === 'Sort shared builds (ascending or descending)', `Shared sort select offers curated + bidirectional columns: ${sharedSortLabels.join(' | ')}`);
    assert((await page.locator('.home-shared-sort').inputValue()) === 'default', 'Shared default sort is Curated order');

    // Shared master-detail preview rail.
    const sharedMaster = page.locator('.builds-master');
    const sharedRailBody = page.locator('.builds-rail-pane[aria-label="Shared build preview"] .builds-rail-body');
    assert((await sharedMaster.locator('.builds-master-list.hl-shared-table').count()) === 1 && (await sharedRailBody.locator('.bp-body').count()) === 1, 'Shared renders master list + right preview rail');
    const blazeRow = page.locator('.shared-row', { hasText: 'Smoke Blaze Evoker' }).first();
    const blazeText = norm(await blazeRow.innerText());
    assert(blazeText.includes('Smoke Author') && /Evoker/.test(blazeText) && /Guilds/i.test(blazeText) && /RD 430/.test(blazeText), `shared row byline shows spec/stage/submitter + RD: ${blazeText.slice(0, 240)}`);
    assert(blazeText.includes('Revision 2'), 'shared row shows Revision 2 badge');
    assert(blazeText.includes('Open') && blazeText.includes('Save a copy'), 'shared row has Open + Save a copy actions');
    assert((await blazeRow.locator('.vote-badge').count()) === 1, 'shared row includes Votes badge');
    assert((await blazeRow.locator('.vote-badge').getAttribute('title')) === null, 'VoteBadge emits no native title attribute');
    const badgeLabel = await blazeRow.locator('.vote-badge').getAttribute('aria-label') || '';
    assert(/Net \+3/.test(badgeLabel) && /Up 5/.test(badgeLabel) && /Down 2/.test(badgeLabel) && /Total 8/.test(badgeLabel) && /snapshot/i.test(badgeLabel), `vote badge aria-label tooltip: ${badgeLabel}`);
    assert((await blazeRow.locator('.lib-row-actions a.shared-open-link').count()) === 1 && (await blazeRow.locator('.lib-row-actions button.shared-save-copy-btn').count()) === 1, 'shared row has Open + Save a copy');
    assert((await blazeRow.getAttribute('aria-current')) === 'true' && (await sharedRailBody.locator('.bp-title').innerText()) === 'Smoke Blaze Evoker', 'first shared row is selected and shown in the preview rail');
    const sharedRailText = norm(await sharedRailBody.innerText());
    assert(/shared build/i.test(sharedRailText) && /Approved/.test(sharedRailText) && /Revision 2/.test(sharedRailText), `shared rail header shows Shared build/Approved/Revision: ${sharedRailText.slice(0, 180)}`);
    assert(/Endgame/i.test(sharedRailText) && /Boss killer/i.test(sharedRailText) && /Combo/i.test(sharedRailText) && /Speed farm/i.test(sharedRailText), 'shared rail shows all tags');
    assert((await sharedRailBody.locator('.bp-vote-breakdown .vote-react').count()) === 8, 'shared rail shows vote badge + 8-field reaction breakdown');
    assert(/Full-gear Evoker smoke fixture/.test(norm(await sharedRailBody.locator('.bp-sec').filter({ hasText: 'Summary' }).innerText())), 'shared rail shows summary text');
    assert((await sharedRailBody.locator('.bp-party-tile').count()) === 6 && (await sharedRailBody.locator('.bp-sec-kicker').count()) >= 8, 'shared rail renders visual party tiles + build sections');
    const sharedRailActions = page.locator('.builds-rail-pane[aria-label="Shared build preview"] .bp-actions');
    assert((await sharedRailActions.locator('.bp-action-primary').innerText()).includes('Open build') && (await sharedRailActions.locator('button.shared-rail-save-copy').count()) === 1, 'shared rail footer offers Open build + Save a copy');
    // Select a different shared row -> rail follows.
    const frostRow = page.locator('.shared-row', { hasText: 'Smoke Frost Evoker' }).first();
    await frostRow.click();
    await page.waitForTimeout(250);
    assert((await frostRow.getAttribute('aria-current')) === 'true' && (await sharedRailBody.locator('.bp-title').innerText()) === 'Smoke Frost Evoker', 'selecting a shared row switches the preview rail');
    await blazeRow.click();
    await page.waitForTimeout(200);
    // Collapse/expand + remember the Shared rail.
    await page.locator('.builds-rail-pane[aria-label="Shared build preview"] .builds-rail-toggle').click();
    await page.waitForTimeout(200);
    assert((await sharedMaster.evaluate((el) => el.classList.contains('is-rail-collapsed'))) && (await page.locator('.builds-rail-expand').count()) === 1 && (await page.evaluate(() => localStorage.getItem('siralim.atlas.builds.railCollapsed'))) === '1', 'Hide preview rail collapses Shared rail + persists');
    await page.locator('.builds-rail-expand').click();
    await page.waitForTimeout(200);
    assert((await sharedRailBody.count()) === 1 && (await page.evaluate(() => localStorage.getItem('siralim.atlas.builds.railCollapsed'))) === '0', 'Show preview rail expands Shared rail again');

    await page.locator('.home-shared-sort').selectOption('most-upvoted');
    await page.waitForTimeout(250);
    const upvotedOrder = (await page.locator('.shared-row .hl-name-link').allInnerTexts()).map(norm);
    assert(upvotedOrder.join('|') === 'Smoke Ember Evoker|Smoke Cleric Clean|Smoke Blaze Evoker|Smoke Frost Evoker', `Most upvoted snapshot order: ${upvotedOrder.join(' | ')}`);
    await page.locator('.home-shared-sort').selectOption('default');

    await page.locator('.home-filters-btn').click();
    await page.waitForSelector('.home-filters-pop');
    assert((await page.locator('.home-filters-pop select[aria-label="Filter shared builds by class"]').count()) === 1, 'Shared filters include Class (party) select');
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
    await page.locator('.shared-row', { hasText: 'Smoke Blaze Evoker' }).locator('.shared-open-link').click();
    await page.waitForSelector('.shared-page');
    await page.waitForTimeout(450);
    assert(/\/shared\/smoke-evoker-blaze$/.test(page.url()), `Open navigates to full /shared/:slug page: ${page.url()}`);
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
    assert(!(await details.evaluate((el) => el.open)), 'Party loadout & team setup details starts collapsed');
    assert((await details.locator('summary').innerText()).includes('Party loadout & team setup'), 'Details summary is "Party loadout & team setup"');
    await details.locator('summary').click();
    await page.waitForTimeout(250);
    const detailText = norm(await details.innerText());
    assert(/Party loadout/i.test(detailText) && /Team setup/i.test(detailText) && !/Sources|Source link|Planner link|supersedes|Revision history|provenance/i.test(detailText), `details expands party loadout + team setup only (no sources/planner/revision blocks): ${detailText.slice(0, 200)}`);
    assert((await page.locator('.shared-details a[href="https://example.com/smoke-blaze"], .shared-details a[href*="berated-bert.github.io/siralim-planner"]').count()) === 0, 'details no longer show source + planner links');
    assert((await page.locator('.shared-hero .shared-save-copy-btn').count()) === 1 && (await page.locator('.shared-copy-link-btn').count()) === 1, 'shared page hero offers Save a copy + Copy link');
    assert((await page.locator('.shared-acq-card').count()) === 1 && /Acquisition how-to/i.test(sharedPageText), 'shared page renders Acquisition how-to card');
    // Public provenance/private submission metadata removed from the shared page main column (VotingBar keeps its Snapshot label).
    const sharedMainText = norm(await page.locator('.shared-main-col').innerText());
    assert(!/Reviewer|Submission ID|Sources|Planner link|Source link|provenance/i.test(sharedMainText) && (await page.locator('.shared-snapshot-chip').count()) === 0, `shared page omits Snapshot chip, reviewer/ID card, Sources/Planner links and provenance hint: ${sharedMainText.slice(0, 220)}`);
    await page.locator('.shared-hero').click({ button: 'right' });
    await page.waitForSelector('[role="menu"]', { timeout: 4000 });
    const sharedMenuItems = (await page.locator('[role="menu"] [role="menuitem"]').allInnerTexts()).map(norm).filter(Boolean);
    assert(sharedMenuItems.includes('Copy link') && sharedMenuItems.includes('Copy build name') && sharedMenuItems.includes('Copy party loadout') && sharedMenuItems.every((m) => !/reviewer|submission/i.test(m)), `shared page ContextMenu offers public copy actions only: ${sharedMenuItems.join(' | ')}`);
    await page.keyboard.press('Escape');
    await page.waitForSelector('[role="menu"]', { state: 'detached', timeout: 3000 });
    assert(!/Vote on GitHub|Submit on GitHub|Official|Verified/.test(sharedPageText), 'shared page avoids stale GitHub/verified wording');
    await assertNoStaleCopy(page, 'Shared build page');
    await assertNoNativeTitles(page, 'Shared build page');
    await assertFontFloor(page, 'Shared build page');
    await shot(page, '01d-shared-page', true);
    ok('Shared offline snapshot + /shared/:slug page: static mode no API calls, approved-only Shared with no status segments, master list + collapsible/remembered visual preview rail (party sprites, votes, tags, summary/strategy, actions), lean rows with byline/votes/revision/actions, sort/filter/search, full page hero + VotingBar snapshot (6 reaction chips, no GitHub handoff) + EvidenceCharts + revision timeline + collapsed "Party loadout & team setup" details (no Sources/Planner/revision blocks) + Acquisition how-to, no Snapshot chip/reviewer/ID/provenance, page ContextMenu Copy link/Copy build name/Copy party loadout');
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
    const savedAfterCopy = await waitStoredList(page, (list) => list.length === 1 && list[0].originSharedId === 'shared:smoke-evoker-blaze', 'saved copy persists originSharedId in IndexedDB');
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
    ok('Shared copy: Save a copy from approved Shared row -> toast + originSharedId persisted, saved row shared origin chip, Playbook shared/approved attribution with author/reviewer');
    await context.close();
  }

  // ---------------------------------------------------------------- Shared live mocked API (approved-only) + live votes + Turnstile + vote
  if (want('shared-api')) {
    const approvedDetail = {
      id: 'sub_smokeapproved0001', status: 'approved', slug: 'smoke-evoker-blaze',
      meta: {
        title: 'Smoke Blaze Evoker', credit: 'Smoke Author', era: 'guilds',
        summary: 'Approved live detail fixture.', strategy: 'Burn the boss.',
        tags: ['endgame'], realmDepth: 430,
      },
      votes: V4_ID_VOTES.sub_smokeapproved0001,
      createdAt: '2026-12-10T12:00:00.000Z', updatedAt: '2026-12-11T12:00:00.000Z',
      approvedAt: '2026-12-11T12:00:00.000Z', reviewer: 'IrulanSB',
    };
    const api = {
      pending: MOCK_PENDING_V4,
      idVotes: V4_ID_VOTES,
      useDefaultIdVotes: true,
      details: { sub_smokeapproved0001: approvedDetail },
    };
    const { context, page, apiCalls } = await newPage(
      { width: 1440, height: 1000 },
      { sharedShard: SHARED_SHARD, apiMock: api, permissions: ['clipboard-read', 'clipboard-write'] },
    );
    await gotoHome(page);
    await page.locator('.home-tab', { hasText: 'Shared' }).click();
    await page.waitForSelector('.shared-row');
    await page.waitForFunction(() => {
      const row = Array.from(document.querySelectorAll('.shared-row')).find((el) => el.textContent?.includes('Smoke Blaze Evoker'));
      return !!row && /12/.test(row.querySelector('.vote-badge')?.textContent || '');
    }, null, { timeout: 7000 });
    await page.waitForTimeout(300);
    assert(api.calls.some((c) => c.startsWith('GET /v1/atlas/votes?ids=')), `fetches id-based live votes: ${api.calls.join(' | ')}`);
    assert(api.calls.some((c) => c === 'GET /v1/atlas/submissions?status=approved'), 'fetches approved live feed when API enabled');
    assert(!api.calls.some((c) => /\/v1\/atlas\/pending/.test(c)), `approved-only Shared never fetches pending queue: ${api.calls.join(' | ')}`);
    assert(!api.calls.some((c) => /\/v1\/atlas\/submissions\?status=(?!approved)/.test(c)), `approved-only Shared never fetches other status feeds: ${api.calls.join(' | ')}`);
    assert((await page.locator('.shared-segment').count()) === 0 && (await page.locator('.hl-pending-row').count()) === 0, 'no status segments or pending rows in approved-only Shared');
    const blazeRow = page.locator('.shared-row', { hasText: 'Smoke Blaze Evoker' }).first();
    assert(/12/.test(norm(await blazeRow.locator('.vote-badge').innerText())) && /Net \+12/.test(await blazeRow.locator('.vote-badge').getAttribute('aria-label') || '') && (await blazeRow.locator('.vote-badge').getAttribute('title')) === null, 'Blaze row shows live net +12 via aria-label with no native title');
    const frostRow = page.locator('.shared-row', { hasText: 'Smoke Frost Evoker' }).first();
    assert(await frostRow.locator('.vote-badge').evaluate((el) => el.classList.contains('is-stale')), 'stale live vote badge marked stale');
    // Preview rail votes use the merged live vote.
    assert(/Net \+12/.test(await page.locator('.builds-rail-pane').locator('.bp-vote-block .vote-badge').getAttribute('aria-label') || ''), 'preview rail shows live merged votes');

    // In-review / unapproved ids are not found (never published).
    await gotoRoute(page, '/shared/sub_pending001');
    await page.waitForSelector('.shared-missing');
    await page.waitForTimeout(250);
    const missingText = norm(await page.locator('.shared-missing').innerText());
    assert(/Build not found/.test(missingText) && /Not an approved shared build\./.test(missingText), `in-review id shows Build not found (approved-only): ${missingText}`);
    assert((await page.locator('.shared-missing a', { hasText: 'Shared builds' }).getAttribute('href')) === '#/builds?tab=shared', 'missing shared page links back to Shared list');
    assert(!api.calls.some((c) => /\/v1\/atlas\/pending/.test(c)), 'pending queue still never fetched after missing route');

    // Approved live detail page: VotingBar + interaction-only Turnstile + vote POST.
    await gotoRoute(page, '/shared/smoke-evoker-blaze');
    await page.waitForSelector('.shared-title');
    await page.waitForFunction(() => {
      const up = document.querySelector('.vote-bar .vote-choice.is-up');
      return !!up && !up.disabled;
    }, null, { timeout: 7000 });
    await page.waitForSelector('.vote-bar-turnstile .fake-turnstile', { timeout: 6000 });
    await page.waitForTimeout(200);
    assert(api.calls.some((c) => c === 'GET /v1/atlas/submissions/sub_smokeapproved0001'), `approved detail fetched: ${api.calls.join(' | ')}`);
    const voteBar2 = page.locator('.vote-bar');
    const sites = await page.evaluate(() => window.__turnstileSites || []);
    const apps = await page.evaluate(() => window.__turnstileApps || []);
    assert(sites.includes(TURNSTILE_SITE_KEY) && apps.includes('interaction-only'), `Turnstile renders with configured site key + interaction-only appearance: sites=${JSON.stringify(sites)} apps=${JSON.stringify(apps)}`);
    assert((await page.locator('.turnstile-box').count()) === 1, 'Turnstile widget is mounted on the approved Shared page');
    assert(!(await voteBar2.locator('.vote-choice.is-up').isDisabled()) && !(await voteBar2.locator('.vote-choice.is-down').isDisabled()), 'live voting enabled for approved record with reachable detail');
    await voteBar2.locator('.vote-choice.is-up').click();
    await page.waitForFunction(() => /Vote saved\./.test(document.querySelector('.vote-bar-notice')?.textContent || ''), null, { timeout: 5000 });
    assert(/Net \+13/.test(norm(await voteBar2.innerText())), `vote updates net to +13: ${norm(await voteBar2.innerText()).slice(0, 180)}`);
    assert(api.calls.some((c) => c === 'POST /v1/atlas/submissions/sub_smokeapproved0001/vote'), `vote POST called: ${api.calls.join(' | ')}`);
    const ballotRaw = await page.evaluate(() => localStorage.getItem('siralim-atlas.iru.ballots.v1:sub_smokeapproved0001'));
    assert(ballotRaw && JSON.parse(ballotRaw).token === 'ballot_smoke_1', 'ballot token persisted in localStorage (persistent account/ballot key, not cache)');
    const lsIruScan = await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('siralim-atlas.iru.')));
    assert(lsIruScan.length > 0 && lsIruScan.every((k) => k === 'siralim-atlas.iru.ballots.v1:sub_smokeapproved0001'), `only persistent ballot key stays in localStorage; API response caches are not localStorage: ${lsIruScan.join(', ')}`);
    await waitForIdbValue(page, 'siralim-atlas.iru.subvotes.v1:sub_smokeapproved0001');
    await waitForIdbValue(page, 'siralim-atlas.iru.submission.v1:sub_smokeapproved0001');
    const idbIruScan = Object.keys(await readIdbEntries(page)).filter((k) => k.startsWith('siralim-atlas.iru.'));
    assert(idbIruScan.includes('siralim-atlas.iru.subvotes.v1:sub_smokeapproved0001') && idbIruScan.includes('siralim-atlas.iru.submission.v1:sub_smokeapproved0001'), `API response caches (votes + submission detail) live in IndexedDB siralim-atlas-cache/kv: ${idbIruScan.join(', ')}`);
    assert(api.voteRequests?.[0]?.body?.turnstileToken === 'smoke-turnstile-token', 'vote request carried Turnstile token');
    await page.waitForTimeout(200);
    const turnstileAfterVote = await page.evaluate(() => ({ renders: window.__turnstileRenders, resets: window.__turnstileResets, removes: window.__turnstileRemoves }));
    assert(turnstileAfterVote.renders === 1, `vote never re-renders the Turnstile widget: ${JSON.stringify(turnstileAfterVote)}`);
    assert((await page.locator('.vote-bar-turnstile .turnstile-box').count()) === 0 && turnstileAfterVote.removes === 1, `ballot token hides/removes the first-ballot Turnstile widget for later votes: ${JSON.stringify(turnstileAfterVote)}`);
    await assertNoStaleCopy(page, 'Shared API page');
    await assertNoNativeTitles(page, 'Shared API page');
    await assertFontFloor(page, 'Shared API page');
    await shot(page, '01e-shared-live-api', false);
    ok('Shared mocked API (approved-only): live approved feed + id-based votes (no pending/status fetches, no segments/pending rows), stale marker, rail live votes, in-review id shows Build not found, approved page VotingBar enabled + interaction-only Turnstile from config key (single render, hidden after ballot token), vote POST updates net +13 + ballot token persisted in localStorage while API response caches (votes/detail) live in IndexedDB kv (no cache keys in localStorage)');
    await context.close();
  }

  // ---------------------------------------------------------------- Workbench (4-tab rail, grouped box grid + Inspector item-focus editors, top-rail Acquisition, gems/advice, Artifact order, sources on tooltips)
  if (want('workbench')) {
    const WARN_BUILD = makeBuild({
      id: 'build_smoke_warn', name: 'Smoke Stack Watch', specId: 'spec:evoker',
      creatureIds: ['creature:diamond-paragon', 'creature:diamond-paragon', 'creature:abomination-brute', 'creature:aegis-angel', 'creature:asura-gutslasher', 'creature:asura-fleshstomper'],
      gear: 'full', updatedAt: '2026-05-30T12:00:00.000Z',
    });
    WARN_BUILD.party[0].fusionId = 'creature:abomination-brute';
    WARN_BUILD.party[0].artifactTraitId = 'trait:diamond-attunement';
    WARN_BUILD.party[0].notes = 'Peek slot note.';
    const EMPTY_BOX_BUILD = makeBuild({
      id: 'build_smoke_emptyboxes', name: 'Smoke Empty Boxes', specId: null,
      creatureIds: [], gear: 'none', updatedAt: '2026-05-31T12:00:00.000Z', notes: '',
    });
    const UNKNOWN_SRC_BUILD = makeBuild({
      id: 'build_smoke_unknownsrc', name: 'Smoke Unknown Source', specId: null,
      creatureIds: ['creature:not-in-smoke-snapshot', null, null, null, null, null],
      gear: 'none', updatedAt: '2026-05-31T13:00:00.000Z', notes: '',
    });
    const HELL_KNIGHT_BUILD = makeBuild({
      id: 'build_smoke_hk_spec', name: 'Smoke Hell Knight Spec', specId: 'spec:hell-knight',
      creatureIds: SET_A, gear: 'light', updatedAt: '2026-05-31T14:00:00.000Z', notes: '',
    });
    HELL_KNIGHT_BUILD.perkRanks = {
      'perk:hell-knight:enduring-rage': 1,
      'perk:hell-knight:magma-diver': 1,
      'perk:hell-knight:reckless-abandon': 1,
      'perk:hell-knight:death-sentence': 30,
      'perk:hell-knight:executioner': 50,
      'perk:hell-knight:indomitable': 1,
      'perk:hell-knight:dreadnaught': 1,
      'perk:hell-knight:hellion': 1,
    };
    HELL_KNIGHT_BUILD.perkOrder = Object.keys(HELL_KNIGHT_BUILD.perkRanks);
    HELL_KNIGHT_BUILD.anointments = [
      'perk:hell-knight:enduring-rage', 'perk:hell-knight:magma-diver', 'perk:hell-knight:reckless-abandon',
      'perk:animator:anguish-through-awareness', 'perk:animator:cogmind',
    ];
    const NO_PERKS_BUILD = makeBuild({
      id: 'build_smoke_noperks', name: 'Smoke Spec No Perks', specId: 'spec:evoker',
      creatureIds: SET_A, gear: 'light', updatedAt: '2026-05-31T15:00:00.000Z', notes: '',
    });
    const { context, page } = await newPage({ width: 1440, height: 1000 }, { seedBuilds: [MAIN_BUILD, WARN_BUILD, GEM_BUILD, BAD_FUSION_BUILD, EMPTY_BOX_BUILD, UNKNOWN_SRC_BUILD, HELL_KNIGHT_BUILD, NO_PERKS_BUILD], permissions: ['clipboard-read', 'clipboard-write'] });
    await openSavedBuildFromHome(page, MAIN_BUILD.name);
    const buildId = page.url().split('/build/')[1].split('/')[0];
    assert(buildId === MAIN_BUILD.id, 'opened main saved build');
    const navTabs = (await page.locator('.build-nav-tab').allInnerTexts()).map((t) => norm(t));
    assert(navTabs.join('|') === 'Sheet|Numbers|Playbook|Acquisition', `workspace rail 4 tabs Sheet/Numbers/Playbook/Acquisition (Optimize + Upgrade folded into Numbers; no Team/Submit/Compare): ${navTabs.join(' | ')}`);
    assert((await page.locator('.build-nav-tab').count()) === 4 && (await page.locator('.build-nav-mobile-item').count()) === 4 && (await page.locator('.build-nav-tab', { hasText: /Upgrade|Optimize|Team|Submit|Compare/ }).count()) === 0 && (await page.locator('.build-nav a[href*="/upgrade"], .build-nav a[href*="/optimize"]').count()) === 0, 'workspace rail + mobile dropdown have 4 tabs without Upgrade/Optimize/Team/Submit/Compare');
    assert((await page.locator('.build-nav-tab.is-active').allInnerTexts()).map(norm).join('|') === 'Sheet' && (await page.locator(`.build-nav-tab[href="#/build/${MAIN_BUILD.id}"]`).getAttribute('aria-current')) === 'page' && (await page.locator(`.build-nav-tab[href*="mode=team"]`).count()) === 0, 'Sheet is the active rail tab on /build/:id with no Team mode link');
    const editTopNav = await page.evaluate(() => {
      const links = Array.from(document.querySelectorAll('.topnav-link'));
      return links.map((a) => ({ label: a.getAttribute('aria-label'), text: (a.textContent || '').trim(), href: a.getAttribute('href'), active: a.classList.contains('is-active') }));
    });
    assert(editTopNav.map((l) => l.label).join('|') === 'Builds|Codex' && editTopNav.every((l) => l.text === '') && editTopNav[0].href === '#/builds' && editTopNav[1].href === '#/codex' && editTopNav[0].active && !editTopNav[1].active, `top nav is icon-only Builds/Codex with Builds active on build routes: ${JSON.stringify(editTopNav)}`);
    assert((await page.locator('.wb-name-input').inputValue()) === MAIN_BUILD.name, 'saved build name loaded');
    assert((await page.locator('.wb-spec-chip-label').innerText()) === 'Evoker' && /Evoker .* open Spec & Perks/.test(await page.locator('.wb-spec-chip').getAttribute('aria-label') || ''), 'header spec chip shows Evoker + opens Spec & Perks');
    assert((await page.locator('[data-save-chip="saved"]').count()) === 1 && (await page.locator('[data-save-chip]').getAttribute('aria-label')) === 'Save status: Saved. Open save status details.' && (await page.locator('[data-save-chip]').getAttribute('aria-haspopup')) === 'dialog' && (await page.locator('[data-save-chip]').getAttribute('aria-expanded')) === 'false' && (await page.locator('[data-save-chip]').innerText()).trim() === '', 'saved status lives in the single icon-only topbar Saved chip (state + aria opens save status details, no visible text)');
    assert((await page.locator('.wb-head-more-btn').count()) === 1 && (await page.locator('.wb-head-maximize, .wb-head-undo').count()) === 0, 'header uses Build actions menu and drops legacy Maximize/Undo chrome');
    await page.locator('.wb-head-more-btn').click();
    await page.waitForSelector('.wb-head-more-pop');
    const actionItems = (await page.locator('.wb-head-more-pop .wb-head-more-item').allInnerTexts()).map(norm);
    assert(actionItems.join('|') === 'Share…|Duplicate build|Submit build…|Delete build…', `Build actions menu offers 4 items (no Export JSON): ${actionItems.join(' | ')}`);
    assert((await page.locator(`.wb-head-more-pop a[href="#/build/${MAIN_BUILD.id}/submit"]`).count()) === 1 && /Submit build…/.test(actionItems[2]), 'Submit build lives only in the Build actions menu → /build/:id/submit');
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
    // v5.1 Option D roster: no slot index/right markers, single primary-class rail, clean sprite,
    // inline class GameIcon before the name, family/RD meta (no class word), 2×2 gear micro-rail.
    const mainGemCount = MAIN_BUILD.party[0].gems.filter((g) => !!g.spellId).length;
    const optionDMain = await page.evaluate(() => {
      const roster = document.querySelector('.wb-roster');
      const row = document.querySelector('.wb-row[data-slot-index="0"]');
      const main = row?.querySelector('.wb-row-main');
      const creatureWrap = row?.querySelector('.wb-row-creature-wrap');
      const gearEl = row?.querySelector('.wb-row-gear');
      const sprite = row?.querySelector('.wb-row-sprite-wrap')?.getBoundingClientRect();
      const gearRect = gearEl?.getBoundingClientRect();
      const wrapRect = creatureWrap?.getBoundingClientRect();
      const gearCells = Array.from(gearEl?.querySelectorAll('.wb-gear-cell') ?? []).map((cell) => {
        const btn = cell.querySelector('button.wb-gear-badge');
        const img = cell.querySelector('.gi-relic img.gi-img');
        return {
          cls: btn ? Array.from(btn.classList).filter((c) => /^is-(relic|artifact|nether-on|nether-off|gems)$/.test(c)).join(' ') : '',
          label: btn?.getAttribute('aria-label') || '',
          count: (cell.querySelector('.wb-gear-count')?.textContent || '').trim(),
          iconKind: cell.querySelector('.gi')?.getAttribute('data-icon-kind') || '',
          iconSrc: img?.getAttribute('src') || '',
          titleAttr: !!cell.querySelector('[title]') || !!btn?.hasAttribute('title'),
          nestedBtn: !!cell.querySelector('button button'),
        };
      });
      const nameIcon = row?.querySelector('.wb-row-name > .gi-class');
      const nameTextEl = row?.querySelector('.wb-row-name-text');
      const meta = row?.querySelector('.wb-row-meta');
      const rail = row?.querySelector('.wb-row-classrail');
      const railRect = rail?.getBoundingClientRect();
      const railCs = rail ? getComputedStyle(rail) : null;
      return {
        markers: document.querySelectorAll('.wb-row-markers, .wb-marker').length,
        idxCount: document.querySelectorAll('.wb-row-idx').length,
        badgeCount: document.querySelectorAll('.wb-roster .c-badge, .wb-roster .c-badge-slot, .wb-roster .c-badge-count').length,
        nativeTitles: roster ? roster.querySelectorAll('[title]').length : -1,
        rowH: row ? Math.round(row.getBoundingClientRect().height) : 0,
        creatureW: wrapRect ? Math.round(wrapRect.width) : 0,
        cols: main ? getComputedStyle(main).gridTemplateColumns : '',
        tileCols: main ? getComputedStyle(row.querySelector('.wb-row-traits')).gridTemplateColumns.split(' ').length : 0,
        nested: row ? row.querySelectorAll('.wb-row-creature button, .wb-row-creature .info-tip').length : -1,
        inspectBtnEmpty: row?.querySelector('button.wb-row-creature')?.childElementCount === 0,
        spriteControls: row ? row.querySelectorAll('.wb-row-sprite-wrap button, .wb-row-sprite-wrap .info-tip, .wb-row-sprite-wrap .c-badge, .wb-row-sprite-wrap .wb-gear-badge').length : -1,
        railCount: row?.querySelectorAll('.wb-row-classrail').length ?? -1,
        railSegs: row?.querySelectorAll('.wb-row-classrail-seg').length ?? -1,
        railStyle: rail?.getAttribute('style') || '',
        railBg: railCs?.backgroundColor || '',
        railW: railRect ? Math.round(railRect.width) : 0,
        nameText: (nameTextEl?.textContent || '').trim(),
        nameIconKind: nameIcon?.getAttribute('data-icon-kind') || '',
        nameIconId: nameIcon?.getAttribute('data-icon-id') || '',
        nameIconLabel: nameIcon?.getAttribute('aria-label') || '',
        nameIconSrc: nameIcon?.querySelector('img.gi-img')?.getAttribute('src') || '',
        nameIconBeforeText: !!(nameIcon && nameTextEl && (nameIcon.compareDocumentPosition(nameTextEl) & Node.DOCUMENT_POSITION_FOLLOWING)),
        nameTextHasClass: /\bLife\b/.test(nameTextEl?.textContent || ''),
        metaText: (row?.querySelector('.wb-row-meta-text')?.textContent || '').trim(),
        metaHasClass: /\bLife\b/.test(row?.querySelector('.wb-row-meta-text')?.textContent || ''),
        gearCount: gearEl?.querySelectorAll('.wb-gear-cell').length ?? 0,
        gearRole: gearEl?.getAttribute('role') || '',
        gearAria: gearEl?.getAttribute('aria-label') || '',
        gearCols: gearEl ? getComputedStyle(gearEl).gridTemplateColumns.split(' ').length : 0,
        gearW: gearRect ? Math.round(gearRect.width) : 0,
        gearH: gearRect ? Math.round(gearRect.height) : 0,
        gearAtRightEdge: !!(gearRect && wrapRect && Math.abs(gearRect.right - wrapRect.right) <= 4 && gearRect.left > sprite.right),
        cells: gearCells,
        metaLastCls: meta && meta.children.length ? meta.children[meta.children.length - 1].className : '',
        persChip: !!row?.querySelector('.wb-row-personality'),
      };
    });
    const expectedMainGear = [
      { cls: 'is-relic', label: `Relic bearer — ${RELICS[0].name}`, count: '', iconKind: 'relic' },
      { cls: 'is-artifact', label: 'Artifact planned', count: '', iconKind: '' },
      ...(mainGemCount > 0 ? [{ cls: 'is-gems', label: `${mainGemCount} Spell Gem${mainGemCount > 1 ? 's' : ''} socketed`, count: String(mainGemCount), iconKind: '' }] : []),
    ];
    assert(optionDMain.markers === 0 && optionDMain.idxCount === 0 && optionDMain.badgeCount === 0 && optionDMain.nativeTitles === 0 && optionDMain.rowH === 58 && optionDMain.creatureW >= 230 && optionDMain.creatureW <= 272 && optionDMain.cols.split(' ').length === 3 && optionDMain.cols.startsWith('12px ') && optionDMain.tileCols === 3 && optionDMain.nested === 0 && optionDMain.inspectBtnEmpty && optionDMain.spriteControls === 0 && optionDMain.railCount === 1 && optionDMain.railSegs === 0 && optionDMain.railStyle.includes('--class-life') && optionDMain.railBg !== 'rgba(0, 0, 0, 0)' && optionDMain.railW === 2, `Option D roster drops slot index/sprite badges/right markers (58px rows, 230-272px creature cell, single 2px primary-class rail, clean sprite, 3-column trait grid, zero titles): ${JSON.stringify({ ...optionDMain, cells: undefined })}`);
    assert(optionDMain.nameText === 'Aegis Angel' && optionDMain.nameIconKind === 'class' && optionDMain.nameIconId === 'life' && optionDMain.nameIconLabel === 'Life' && /sprites\/icons\/classes\/life\.png$/.test(optionDMain.nameIconSrc) && optionDMain.nameIconBeforeText && !optionDMain.nameTextHasClass && optionDMain.metaText === 'Angel · RD 25' && !optionDMain.metaHasClass && optionDMain.metaLastCls.includes('wb-row-meta-note') === false && optionDMain.persChip === false, `Option D row names use inline class icon before the name + clean family/RD meta with no duplicated class word: ${JSON.stringify({ nameText: optionDMain.nameText, nameIconId: optionDMain.nameIconId, metaText: optionDMain.metaText })}`);
    assert(optionDMain.gearRole === 'group' && optionDMain.gearAria === 'Slot 01 gear' && optionDMain.gearCount === expectedMainGear.length && optionDMain.gearCols === 2 && optionDMain.gearAtRightEdge && optionDMain.gearW > 0 && optionDMain.gearH >= 24 && optionDMain.cells.length === expectedMainGear.length && expectedMainGear.every((exp, i) => {
      const got = optionDMain.cells[i];
      return got && got.cls === exp.cls && got.label === exp.label && got.count === exp.count && got.iconKind === exp.iconKind && !got.titleAttr && !got.nestedBtn;
    }) && optionDMain.cells[0].iconKind === 'relic' && /sprites\/icons\/relics\/[^/]+\.png$/.test(optionDMain.cells[0].iconSrc), `Option D row 0 gear rail is a 2×2 grid at the creature cell right edge in kind order (relic → artifact → gems) with real relic icon + InfoTip labels only: ${JSON.stringify(optionDMain.cells)}`);
    assert((await page.locator('.wb-synergy, .wb-syn-matrix, .wb-syn-row').count()) === 0 && !/party synergy/i.test(norm(await page.locator('.wb-sheet').innerText())), 'Party synergy matrix is removed from the Sheet');
    const teamChrome = await page.evaluate(() => {
      const pick = [...document.querySelectorAll('.wb-head, .teamw-tabs, .wb-dock-tabs, .wb-gear-ctx')];
      const labels = pick.flatMap((el) => (el.innerText || '').split('\n')).map((s) => s.trim()).filter((s) => /\bTeam\b/.test(s));
      const aria = [...document.querySelectorAll('.wb-head [aria-label], .teamw [aria-label], .wb-dock [aria-label], .wb-roster [aria-label]')]
        .map((el) => el.getAttribute('aria-label') || '').filter((s) => /\bTeam\b/.test(s));
      return { labels: labels.slice(0, 5), aria: aria.slice(0, 5) };
    });
    assert(teamChrome.labels.length === 0 && teamChrome.aria.length === 0, `no Team visible/aria labels in Workbench chrome: ${JSON.stringify(teamChrome)}`);
    assert((await page.locator('.wb-roster-foot').count()) === 0 && !/click a creature for details below/i.test(norm(await page.locator('.wb-roster').innerText())), 'lean Sheet roster drops the helper footer');
    // Header-free visual boxes replace the old flat category tabs; editing happens in Inspector item-focus surfaces.
    assert((await page.locator('.teamw-group-head, .teamw-group-count, .teamw-group-hint').count()) === 0, 'box groups drop header bars, counts and helper sentences');
    const groupAria = await page.locator('.teamw-group').evaluateAll((els) => els.map((el) => el.getAttribute('aria-label')));
    assert(groupAria.join('|') === 'Loadout|Build-wide', `two header-free groups Loadout|Build-wide: ${groupAria.join(' | ')}`);
    const boxOrder = await page.locator('.wb-box').evaluateAll((els) => els.map((el) => el.getAttribute('data-box')));
    assert(boxOrder.join('|') === 'artifact|nether|gems|relics|cards|guilds|macros|notes|spec', `nine grouped boxes in order (Loadout then Build-wide ending Spec & Perks): ${boxOrder.join(' | ')}`);
    const removedBoxChrome = await page.locator('.wb-box-head, .teamw-box-head, .teamw-box-head-main, .wb-box-title, .wb-box-meta, .wb-box-acq, .teamw-box-actions, .wb-box-extra, .wb-box-note, .wb-box-inline-actions, .wb-box-foot, .wb-box-open').count();
    assert(removedBoxChrome === 0, `boxes drop title bars, acquisition mirrors, inline notes/actions and footer labels (${removedBoxChrome})`);
    const boxMainInfo = await page.locator('.wb-box .wb-box-main').evaluateAll((els) => els.map((el) => ({
      tag: el.tagName,
      label: el.getAttribute('aria-label'),
      text: (el.innerText || '').replace(/\s+/g, ' ').trim(),
    })));
    assert(boxMainInfo.length === 9 && boxMainInfo.every((b) => b.tag === 'BUTTON' && /open in Inspector$/i.test(b.label || '') && !/Open in Inspector/i.test(b.text)), `every box body is a whole-box button opening Inspector with no bottom Open label: ${JSON.stringify(boxMainInfo.map((b) => b.label))}`);
    assert((await page.locator('.wb-box-open, .wb-box-foot').count()) === 0 && !/Open in Inspector/i.test(norm(await page.locator('.teamw').innerText())), 'box grid removes the bottom Open in Inspector label/helper rows');
    assert((await page.locator('.teamw-group-hint').count()) === 0, 'box group headers drop helper sentences');
    assert((await page.locator('.wb-box .wb-box-main .wb-box-body').count()) === 9 && (await page.locator('.wb-box[data-box="artifact"] .wb-box-arttype').count()) === 1 && (await page.locator('.wb-box[data-box="relics"] .wb-box-tile').count()) >= 1, 'boxes render visual summaries (artifact type icon, relic tile, chips/sprites)');
    const mainEmptyBoxes = await page.locator('.wb-box-empty').evaluateAll((els) => els.map((el) => ({
      box: el.closest('.wb-box')?.getAttribute('data-box'),
      text: (el.innerText || '').replace(/\s+/g, ' ').trim(),
      ico: el.querySelectorAll('.wb-box-empty-ico svg').length,
    })));
    assert(mainEmptyBoxes.length === 2 && mainEmptyBoxes.find((e) => e.box === 'nether')?.text === 'Netherstone off' && mainEmptyBoxes.find((e) => e.box === 'macros')?.text === 'No macros saved' && mainEmptyBoxes.every((e) => e.ico === 1), `empty boxes render dashed placeholder tile + icon + label: ${JSON.stringify(mainEmptyBoxes)}`);
    const boxMainFills = await page.locator('.wb-box').evaluateAll((els) => els.map((box) => {
      const main = box.querySelector('.wb-box-main');
      const body = box.querySelector('.wb-box-body');
      if (!main || !body) return false;
      const br = box.getBoundingClientRect();
      const mr = main.getBoundingClientRect();
      const cs = getComputedStyle(main);
      return Math.abs(mr.width - (br.width - parseFloat(getComputedStyle(box).borderLeftWidth) - parseFloat(getComputedStyle(box).borderRightWidth))) <= 2
        && Math.abs(mr.height - (br.height - parseFloat(getComputedStyle(box).borderTopWidth) - parseFloat(getComputedStyle(box).borderBottomWidth))) <= 2
        && cs.flexGrow === '1';
    }));
    assert(boxMainFills.length === 9 && boxMainFills.every(Boolean), `whole-box .wb-box-main flex-fills every box (blank corners clickable): ${boxMainFills.join(',')}`);
    assert((await page.locator('.wb-box input, .wb-box textarea, .wb-box select, .wb-box .notefield-input').count()) === 0 && (await page.locator('.wb-box button:not(.wb-box-main)').count()) === 0, 'boxes are read-only visual summaries with no inline inputs/notes/action buttons');
    assert(!/Rarity budget|How Nether Stones work|Match rarity|Plan a Nether Stone|Rarity is the budget/i.test(norm(await page.locator('.teamw').innerText())), 'box grid keeps visual summaries only (no stat/math prose sentences)');
    assert((await page.locator('.teamw-tab, [data-team-tab], [data-team-panel], .teamw .wb-gear-panel').count()) === 0 && (await page.locator('.teamw [role="tab"]').count()) === 0, 'Sheet box grid has no legacy category tabs/panels or inner tablist');
    assert((await page.locator('.wb-box.is-selected').count()) === 0 && (await page.locator('.wb-insp-focus').count()) === 0, 'fresh Sheet opens on the creature Inspector view, not a box editor');
    const mainSpecBox = page.locator('.wb-box[data-box="spec"]');
    const mainSpecText = norm(await mainSpecBox.innerText());
    assert(mainSpecText.includes('Evoker') && /\d+ pts · \d+\/\d+ perks ranked · /.test(mainSpecText) && (await mainSpecBox.locator('.wb-box-acq').count()) === 0, `Spec box (last) shows Evoker + points/perks/tag line without an acquisition mirror: ${mainSpecText.slice(0, 160)}`);
    assert((await mainSpecBox.locator('.wb-box-spec-seal [data-icon-kind="spec"]').count()) === 1 && (await mainSpecBox.locator('.wb-box-spec-seal img.gi-img').count()) === 1 && /specs\/evoker\.png/.test(await mainSpecBox.locator('.wb-box-spec-seal img.gi-img').getAttribute('src') || ''), 'Spec box shows real spec seal icon + image');
    const mainSpecMeters = await mainSpecBox.locator('.wb-spec-meter').evaluateAll((els) => els.map((el) => ({
      cls: el.className,
      text: (el.innerText || '').replace(/\s+/g, ' ').trim(),
      v: (el.querySelector('.wb-spec-meter-v')?.textContent || '').trim(),
      on: el.querySelectorAll('.wb-spec-meter-bar i.is-on').length,
      segs: el.querySelectorAll('.wb-spec-meter-bar i').length,
    })));
    const mainAnMeter = mainSpecMeters.find((m) => m.cls.includes('is-violet'));
    const mainAscMeter = mainSpecMeters.find((m) => m.cls.includes('is-gold'));
    assert(!!mainAnMeter && /Anointments/i.test(mainAnMeter.text) && /^\d+\/\d+ cap$/.test(mainAnMeter.v) && mainAnMeter.on === 1 && mainAnMeter.segs >= 5, `Spec box shows violet Anointments meter capped at 1/N: ${JSON.stringify(mainAnMeter)}`);
    assert(mainAscMeter === undefined && mainSpecMeters.length === 1 && !/0\/1|0\/\d+ cap/.test(mainSpecText), `Spec box hides the zero-value Ascension meter/fractions (only the 1/5 Anointments meter shows): ${JSON.stringify(mainSpecMeters)}`);
    const mainSpecRows = await mainSpecBox.locator('[data-perk-id]').evaluateAll((rows) => rows.map((row) => ({
      id: row.getAttribute('data-perk-id'),
      marks: row.querySelectorAll('.wb-spec-an-mark').length,
      rankN: (row.querySelector('.wb-spec-rank-n')?.textContent || '').trim(),
      pips: row.querySelectorAll('.wb-spec-pips i').length,
      bar: row.querySelectorAll('.wb-spec-rankbar').length,
    })));
    assert(mainSpecRows.length >= 1 && mainSpecRows.every((r) => r.marks === 1 && /^\d+\/\d+$/.test(r.rankN) && (r.pips >= 1 || r.bar >= 1)) && mainSpecRows[0].pips >= 1 && mainSpecRows[0].rankN === `1/${mainSpecRows[0].pips}`, `Spec box ranked rows include anointment diamond + numeric rank/max: ${JSON.stringify(mainSpecRows)}`);
    assert((await page.locator('.wb-roster-head, .wb-roster-foot').count()) === 0 && !/Party roster/i.test(norm(await page.locator('.wb-roster').innerText())), 'roster keeps rows only (no Party roster header bar or helper footer)');

    // Dock: Inspector tabs, reserved handle rail with zero overlap, collapse/expand.
    assert((await page.locator('.wb-dock').getAttribute('aria-label')) === 'Inspector', 'docked side panel defaults to Inspector');
    const inspText = norm(await page.locator('.wb-insp').innerText());
    assert(/Aegis Angel/i.test(inspText) && /Hand of Light/i.test(inspText), 'Inspector shows selected creature + trait');
    const dockTabLabels = (await page.locator('.wb-dock-tab').allInnerTexts()).map(norm);
    const dockTabIds = await page.locator('.wb-dock-tabs [role="tab"]').evaluateAll((els) => els.map((el) => el.id));
    assert(dockTabLabels.length === 3 && dockTabIds.join('|') === 'wb-tab-inspector|wb-tab-advisor|wb-tab-checks' && dockTabLabels[0].startsWith('Inspector') && dockTabLabels[1].startsWith('Advisor') && dockTabLabels[2].startsWith('Checks') && !dockTabLabels.some((t) => /Sources/i.test(t)) && (await page.locator('#wb-tab-sources, .wb-dock-tab', { hasText: /Sources/i }).count()) === 0 && (await page.locator('.wb-src-link, .wb-src-btn, .wb-source-role').count()) === 0 && (await page.locator('.wb-dock-tabs').getAttribute('aria-label')) === 'Inspector, advisor and checks', `dock exposes 3 tabs Inspector/Advisor/Checks and zero Sources tab/buttons: ${dockTabLabels.join(' | ')}`);
    // SourceChip InfoTip popovers: trait-row chip (claims) and slot gear-line chip (grouped entries).
    assert((await page.locator('.wb-insp .wb-source-trigger').count()) >= 2, 'Inspector renders SourceChip InfoTip triggers in trait rows + gear line');
    const innTraitChip = page.locator('.wb-insp [data-insp-trait-block="innate"] .wb-source-trigger').first();
    await innTraitChip.hover();
    await page.waitForSelector('.info-tip-pop.wb-source-tip-pop .source-block', { timeout: 4000 });
    const traitChipPop = await page.locator('.info-tip-pop.wb-source-tip-pop .source-block').evaluate((el) => ({
      label: el.getAttribute('data-source-label'),
      count: Number(el.getAttribute('data-source-count')),
      badge: (el.querySelector('.source-block-head .source-badge')?.textContent || '').trim(),
      claims: el.querySelectorAll('.claim').length,
      header: (el.querySelector('.source-block-subject')?.textContent || '').replace(/\s+/g, ' ').trim(),
      text: (el.textContent || '').replace(/\s+/g, ' ').trim(),
    }));
    assert(['Game', 'Wiki', 'Game + Wiki'].includes(traitChipPop.label) && traitChipPop.count >= 1 && traitChipPop.claims === traitChipPop.count && traitChipPop.badge === traitChipPop.label && !/\bUnknown\b/.test(traitChipPop.text) && /Innate trait/i.test(traitChipPop.header) && /Hand of Light/i.test(traitChipPop.header), `trait-row SourceChip InfoTip shows documented evidence chip + count + claim cards (no Unknown): ${traitChipPop.header} / ${traitChipPop.label} / ${traitChipPop.count}`);
    await page.keyboard.press('Escape');
    await page.waitForSelector('.wb-source-tip-pop', { state: 'detached' });
    await page.mouse.move(700, 500);
    await page.waitForTimeout(150);
    await page.locator('.wb-insp-gear-line .wb-source-trigger').click();
    await page.waitForSelector('.info-tip-pop.wb-source-tip-pop .source-block-group', { timeout: 4000 });
    const slotChipGroups = await page.locator('.wb-source-tip-pop .source-block-group').evaluateAll((els) => els.map((el) => el.getAttribute('data-source-group')));
    const slotChipBlock = await page.locator('.wb-source-tip-pop .source-block').evaluate((el) => ({ label: el.getAttribute('data-source-label'), count: Number(el.getAttribute('data-source-count')), groups: el.querySelectorAll('.source-block-group').length }));
    assert(slotChipGroups.join('|') === 'creature|trait-innate|gem-0-spell|gem-1-spell|gem-2-spell' && slotChipBlock.groups === 5 && slotChipBlock.count > 0 && ['Game', 'Wiki', 'Game + Wiki'].includes(slotChipBlock.label), `gear-line SourceChip InfoTip shows grouped documented slot sources (no nether when off, no Unknown): ${slotChipGroups.join(' | ')}`);
    await page.keyboard.press('Escape');
    await page.waitForSelector('.wb-source-tip-pop', { state: 'detached' });
    await page.mouse.move(700, 500);
    await page.waitForTimeout(150);
    const collapseBtn = page.locator('.wb-dock-collapse');
    assert((await page.locator('.wb-dock-handle').count()) === 0 && (await collapseBtn.count()) === 1 && (await collapseBtn.getAttribute('aria-label')) === 'Hide inspector panel', 'dock uses the tab-bar Hide inspector panel control (legacy handle rail removed)');
    await page.mouse.move(720, 18);
    await page.waitForTimeout(350);
    assert((await page.locator('.wb-peek').count()) === 0, 'roster hover peek closes after pointer leaves');
    const rosterWOpen = await page.locator('.wb-roster').evaluate((el) => el.getBoundingClientRect().width);
    await collapseBtn.click();
    await page.waitForTimeout(250);
    assert((await page.locator('.wb-sheet.is-dock-collapsed').count()) === 1 && !(await page.locator('.wb-dock-tabs').isVisible().catch(() => false)) && await page.locator('.wb-team-panel').isVisible() && (await page.locator('.teamw-group').count()) === 2, 'collapsing hides the Inspector dock while roster + box grid stay visible');
    const reopenBtn = page.locator('.wb-insp-open');
    assert(await reopenBtn.isVisible() && (await page.locator('.wb-head .wb-insp-open').count()) === 1 && (await reopenBtn.getAttribute('aria-label')) === 'Open inspector' && (await reopenBtn.innerText()).trim() === '', 'workbench header exposes icon-only Open inspector button while collapsed');
    const rosterWClosed = await page.locator('.wb-roster').evaluate((el) => el.getBoundingClientRect().width);
    assert(rosterWClosed > rosterWOpen + 150, `collapsed dock widens the roster: ${Math.round(rosterWOpen)} → ${Math.round(rosterWClosed)}`);
    await reopenBtn.click();
    await page.waitForTimeout(250);
    assert((await page.locator('.wb-sheet.is-dock-collapsed').count()) === 0 && await page.locator('.wb-dock-tabs').isVisible(), 'Open Inspector panel expands the dock back to Inspector');
    await shot(page, '10-workbench-desktop', false);

    // Whole-box click: every box blank corner (bottom-right inside the card) opens its Inspector editor.
    const cornerBoxes = ['artifact', 'nether', 'gems', 'relics', 'cards', 'guilds', 'macros', 'notes', 'spec'];
    const cornerOpened = [];
    for (const box of cornerBoxes) {
      const boxLoc = page.locator(`.wb-box[data-box="${box}"]`);
      await boxLoc.scrollIntoViewIfNeeded();
      const bb = await boxLoc.boundingBox();
      assert(bb && bb.width > 20 && bb.height > 20, `box ${box} has a measurable rect`);
      await page.mouse.click(bb.x + bb.width - 5, bb.y + bb.height - 5);
      await page.waitForSelector(`.wb-insp-focus[data-box-focus="${box}"]`, { timeout: 4000 });
      cornerOpened.push(box);
      await page.locator('.wb-insp-back').click();
      await page.waitForSelector('.wb-insp-focus', { state: 'detached', timeout: 4000 });
    }
    assert(cornerOpened.join('|') === cornerBoxes.join('|'), `blank corner of every box opens its Inspector editor: ${cornerOpened.join(' | ')}`);
    // Spec & Perks whole-box keyboard Enter + ContextMenu keeps Open in Inspector only.
    const specMainBtn = page.locator('.wb-box[data-box="spec"] .wb-box-main');
    await specMainBtn.focus();
    await page.keyboard.press('Enter');
    await page.waitForSelector('.wb-insp-focus[data-box-focus="spec"]', { timeout: 4000 });
    assert((await page.evaluate(() => document.activeElement?.classList.contains('wb-box-main'))) === true, 'Enter on focused Spec & Perks box opens its Inspector editor');
    await page.locator('.wb-insp-back').click();
    await page.waitForSelector('.wb-insp-focus', { state: 'detached', timeout: 4000 });
    await specMainBtn.click({ button: 'right' });
    await page.waitForSelector('.ctx-menu');
    const specBoxMenu = page.locator('.ctx-menu').first();
    const specBoxMenuItems = (await specBoxMenu.locator('.ctx-menu-item').allInnerTexts()).map(norm);
    assert(specBoxMenuItems.length === 1 && /Open in Inspector/.test(specBoxMenuItems[0]), `Spec & Perks box ContextMenu exposes Open in Inspector only: ${specBoxMenuItems.join(' | ')}`);
    await specBoxMenu.locator('.ctx-menu-item', { hasText: /Open in Inspector/ }).click();
    await page.waitForSelector('.wb-insp-focus[data-box-focus="spec"]', { timeout: 4000 });
    await page.locator('.wb-insp-back').click();
    await page.waitForSelector('.wb-insp-focus', { state: 'detached', timeout: 4000 });
    await page.mouse.move(700, 500);
    await page.waitForTimeout(150);

    // Remembered visual box + slot selection (reload, revisit, legacy gear → Artifact).
    await page.locator('.wb-box[data-box="nether"] .wb-box-main').click();
    await page.waitForSelector('.wb-insp-focus[data-box-focus="nether"]');
    await page.waitForTimeout(200);
    assert((await page.locator('.wb-box.is-selected').getAttribute('data-box')) === 'nether' && (await page.evaluate(() => localStorage.getItem('siralim.atlas.wb.teamTab'))) === 'nether', 'box selection persists to localStorage');
    const row1 = page.locator('.wb-row[data-slot-index="1"]');
    await rosterRowClick(page, 1);
    await page.waitForTimeout(250);
    const inspKicker02 = norm(await page.locator('.wb-insp-kicker').innerText());
    assert((await row1.getAttribute('class') || '').includes('is-selected') && /Slot 02/i.test(inspKicker02) && (await page.locator('.wb-insp-focus').count()) === 0 && /Diamond Paragon/i.test(norm(await page.locator('.wb-insp-title').innerText())), `Selecting slot 02 updates the creature Inspector (no box header context bar): ${inspKicker02}`);
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('.wb-row');
    await page.waitForTimeout(350);
    const focusKickerReload = norm(await page.locator('.wb-insp-focus-kicker').innerText());
    assert((await page.locator('.wb-box.is-selected').getAttribute('data-box')) === 'nether' && (await page.locator('.wb-insp-focus[data-box-focus="nether"]').count()) === 1 && /Slot 01/i.test(focusKickerReload) && /Aegis Angel/i.test(focusKickerReload) && /Netherstone Builder/i.test(focusKickerReload), `remembered Nether box restores after reload with slot selection reset: ${focusKickerReload}`);
    await page.evaluate(() => localStorage.setItem('siralim.atlas.wb.teamTab', 'gear'));
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('.wb-row');
    await page.waitForTimeout(350);
    assert((await page.locator('.wb-box.is-selected').getAttribute('data-box')) === 'artifact' && (await page.locator('.wb-insp-focus[data-box-focus="artifact"]').count()) === 1, 'legacy stored gear category migrates to Artifact box');

    // Artifact order + flattened gear categories (no inner Artifact | Nether | Spell Gems | Notes tab bar).
    const artLabels = (await page.locator('.wb-artslot-label').allInnerTexts()).map(norm);
    assert(artLabels.join('|') === 'Stat Slot I|Stat Slot II|Stat Slot III|Trick Slot I|Trick Slot II|Trait Slot|Spell Slot|Nether Slot', `Artifact fields render stats → tricks → trait → spell → nether: ${artLabels.join(' | ')}`);
    assert((await page.locator('.wb-insp-focus [role="tablist"], .wb-insp-focus [data-gear-tab]').count()) === 0, 'flattened Artifact inspector has no inner gear sub-tab bar');
    assert((await page.locator('.teamw-box-head-main, .teamw-box-actions, .wb-slot-menu-btn, .wb-slot-menu').count()) === 0, 'box grid removes title bars and inline slot action buttons (actions live in Inspector + ContextMenu)');
    // Slot/gear actions live in the roster row ContextMenu (Copy/Paste gear keep Alt+C/Alt+V).
    await rosterRowContextMenu(page, 0);
    await page.waitForSelector('.ctx-menu');
    const gearMenu = page.locator('.ctx-menu').first();
    const gearMenuText = norm(await gearMenu.innerText());
    const gearMenuShortcuts = (await gearMenu.locator('.ctx-menu-shortcut').allInnerTexts()).map(norm);
    assert(/Select/.test(gearMenuText) && /Change creature…/.test(gearMenuText) && /Change fusion…/.test(gearMenuText) && /Change artifact trait…/.test(gearMenuText) && /Copy slot/.test(gearMenuText) && /Copy gear/.test(gearMenuText) && /Paste gear/.test(gearMenuText) && /Move\/Swap slot to/.test(gearMenuText) && /Move\/Swap gear to slot/.test(gearMenuText) && /Apply artifact to empty slots/.test(gearMenuText) && /Reset Spell Gems…/.test(gearMenuText) && /Clear gear…/.test(gearMenuText) && /Clear slot…/.test(gearMenuText), `roster row context menu carries slot + gear actions: ${gearMenuText.slice(0, 280)}`);
    assert(gearMenuShortcuts.includes('Alt+C') && gearMenuShortcuts.includes('Alt+V'), `gear copy/paste keep Alt+C / Alt+V shortcut hints: ${gearMenuShortcuts.join(' ')}`);
    assert((await gearMenu.locator('.ctx-menu-item.is-disabled', { hasText: 'Paste gear' }).count()) === 1 && (await gearMenu.locator('.ctx-menu-item.is-disabled', { hasText: 'Paste slot' }).count()) === 1, 'Paste gear/slot are disabled with an empty clipboard');
    await gearMenu.locator('.ctx-menu-item', { hasText: /^Copy gear/ }).click();
    await page.waitForTimeout(250);
    assert(/Copied Artifact, Nether blueprint and 3 Spell Gems from Slot 01/.test(norm(await page.locator('.wb-toast').innerText())), `row ContextMenu Copy gear copies gear: ${norm(await page.locator('.wb-toast').innerText())}`);
    await rosterRowContextMenu(page, 1);
    await page.waitForSelector('.ctx-menu');
    const pasteGearItem = page.locator('.ctx-menu').first().locator('.ctx-menu-item', { hasText: /^Paste gear/ });
    assert(!(await pasteGearItem.getAttribute('class') || '').includes('is-disabled'), 'row ContextMenu Paste gear enables after Copy gear');
    await pasteGearItem.click();
    await waitStored(page, buildId, "b.party[1].artifact.typeId === 'sword'");
    await page.waitForTimeout(200);
    await page.keyboard.press('Control+z');
    await waitStored(page, buildId, "b.party[1].artifact.typeId === 'staff'");
    await page.keyboard.press('Alt+c');
    await page.waitForTimeout(200);
    assert(/Copied Artifact, Nether blueprint and 3 Spell Gems/.test(norm(await page.locator('.wb-toast').innerText())), 'Alt+C still copies gear for the active slot');

    // Select slot 2, open primary creature picker: Enter applies highlighted row, click previews only, Use applies.
    await rosterRowClick(page, 1);
    await page.waitForTimeout(250);
    assert(/Diamond Paragon/i.test(norm(await page.locator('.wb-insp-title').innerText())), 'selecting slot 2 updates Inspector');
    await row1.locator('.wb-tslot[data-trait-slot="innate"] .wb-tslot-change').click();
    await page.waitForSelector('.dp.wb-dock-picker');
    await page.waitForTimeout(300);
    assert((await page.locator('.picker-modal').count()) === 0 && (await page.locator('.wb-dock').getAttribute('aria-label')) === 'Docked picker', 'picker opens docked in panel, not modal');
    assert((await page.locator('.dp-title').innerText()).includes('Replace Diamond Paragon'), `picker header names slot: ${await page.locator('.dp-title').innerText()}`);
    assert((await page.locator('.dp-back').count()) === 1 && (await page.locator('.dp-use').count()) === 1 && (await page.locator('.dp-use-next').count()) === 1, 'creature picker exposes Back + Use + Use & next');
    const dpSearch = page.locator('.dp-search input');
    // Keyword lookup is contextual only: picker Keywords opens the in-context overlay and filters this picker.
    assert((await page.locator('.wb-head-keywords').count()) === 0 && (await page.locator('.wb-head .icon-btn button, .wb-head button').filter({ has: page.locator('svg.lucide-search') }).count()) === 0, 'Workbench header has no standalone keyword browse magnifier');
    const pickerKeywordsBtn = page.locator('.dp-keywords-btn');
    assert((await pickerKeywordsBtn.count()) === 1 && /Keywords/.test(norm(await pickerKeywordsBtn.innerText())) && (await pickerKeywordsBtn.getAttribute('aria-label')) === 'Search keywords and filter this picker', 'picker exposes the contextual Keywords button');
    await pickerKeywordsBtn.click();
    await page.waitForSelector('.kw-card');
    const kwCardText = norm(await page.locator('.kw-card').innerText());
    assert(/In-context keyword lookup/.test(kwCardText) && /Filter this picker/.test(kwCardText) && /Replace Diamond Paragon/.test(kwCardText), `contextual keyword overlay names the picker context + Filter this picker: ${kwCardText.slice(0, 140)}`);
    const kwInput = page.locator('.kw-search input');
    await page.waitForFunction(() => document.activeElement === document.querySelector('.kw-search input'), null, { timeout: 3000 });
    assert(await kwInput.evaluate((el) => document.activeElement === el), 'keyword overlay focuses its search input');
    await kwInput.fill('Agile');
    await page.waitForFunction(() => document.querySelectorAll('.kw-row').length >= 1, null, { timeout: 5000 });
    await kwInput.press('Enter');
    await page.waitForSelector('.kw-card', { state: 'detached' });
    await page.waitForTimeout(250);
    assert((await dpSearch.inputValue()) === 'Agile' && (await page.locator('.dp.wb-dock-picker').count()) === 1, 'keyword overlay Filter this picker applies the query to the open picker search');
    await dpSearch.fill('');
    await page.waitForTimeout(150);
    await dpSearch.fill('Abomination Brute');
    await page.waitForTimeout(350);
    assert((await page.locator('.dp-list .dp-row').count()) === 2 && (await page.locator('.dp-list .dp-row.is-current').innerText()).includes('Diamond Paragon') && (await page.locator('.dp-list .dp-row.is-active').innerText()).includes('Abomination Brute'), 'picker search keeps current row pinned and highlights first matching row');
    await dpSearch.press('Enter');
    await waitStored(page, buildId, "b.party[1].creatureId === 'creature:abomination-brute'");
    await page.waitForSelector('.dp.wb-dock-picker', { state: 'detached' });
    await page.waitForTimeout(250);
    assert(/Abomination Brute/.test(norm(await row1.innerText())), 'Enter applies the highlighted picker row and updates roster row');
    await page.keyboard.press('Control+z');
    await waitStored(page, buildId, "b.party[1].creatureId === 'creature:diamond-paragon'");
    await page.waitForTimeout(250);
    // Reopen: Esc clears search first; click pins preview only; hover peek; Use applies.
    await row1.locator('.wb-tslot[data-trait-slot="innate"] .wb-tslot-change').click();
    await page.waitForSelector('.dp.wb-dock-picker');
    await dpSearch.fill('Abomination Brute');
    await page.waitForTimeout(300);
    await dpSearch.press('Escape');
    await page.waitForTimeout(200);
    assert((await page.locator('.dp.wb-dock-picker').count()) === 1 && (await dpSearch.inputValue()) === '', 'Esc clears picker search first and keeps picker open');
    await dpSearch.fill('Abomination Brute');
    await page.waitForTimeout(300);
    const abomRow = page.locator('.dp-list .dp-row', { hasText: 'Abomination Brute' }).first();
    await abomRow.click();
    await page.waitForTimeout(250);
    assert((await page.locator('.dp.wb-dock-picker').count()) === 1 && (await readStoredBuild(page, buildId))?.party[1].creatureId === 'creature:diamond-paragon', 'clicking a picker row only pins the preview (picker stays open, build unchanged)');
    assert(/Abomination Brute/.test(norm(await page.locator('.dp-preview .dp-preview-name').innerText())), 'clicked row updates pinned preview');
    // Pinned preview band: SourceChip popover + PreviewTrait dialog carry grouped creature/trait sources.
    const pinnedPreviewChip = page.locator('.dp-preview .dp-preview-source .wb-source-trigger');
    assert((await pinnedPreviewChip.count()) === 1 && /Sources for Abomination Brute/.test(await pinnedPreviewChip.getAttribute('aria-label') || ''), 'pinned creature preview renders SourceChip with candidate sources');
    await pinnedPreviewChip.click();
    await page.waitForSelector('.info-tip-pop.wb-source-tip-pop .source-block-group', { timeout: 4000 });
    const pinnedChipGroups = await page.locator('.wb-source-tip-pop .source-block-group').evaluateAll((els) => els.map((el) => el.getAttribute('data-source-group')));
    const pinnedChipTitle = norm(await page.locator('.wb-source-tip-pop [data-source-group="creature"] .source-block-title').innerText());
    assert(pinnedChipGroups.join('|') === 'creature|trait-innate' && pinnedChipTitle === 'Abomination Brute' && (await page.locator('.wb-source-tip-pop [data-source-group="trait-innate"] .source-block-title').innerText()) === 'Flesh Rot', `pinned preview SourceChip InfoTip lists creature + innate trait sources: ${pinnedChipGroups.join(' | ')}`);
    await page.keyboard.press('Escape');
    await page.waitForSelector('.wb-source-tip-pop', { state: 'detached' });
    await page.mouse.move(700, 500);
    await page.waitForTimeout(150);
    assert((await page.locator('.dp.wb-dock-picker').count()) === 1, 'Esc closes the source popup and keeps the docked picker open');
    // Keyboard standardization: a hovered/trigger-focused InfoTip closes without consuming Esc,
    // so the picker clears its search too; re-pin the candidate before probing the pinned preview.
    await dpSearch.fill('Abomination Brute');
    await page.waitForTimeout(250);
    await page.locator('.dp-list .dp-row', { hasText: 'Abomination Brute' }).first().click();
    await page.waitForTimeout(200);
    assert(/Abomination Brute/.test(norm(await page.locator('.dp-preview .dp-preview-name').innerText())), 're-pinned candidate preview before trait dialog check');
    const previewTraitTrigger = page.locator('.dp-preview .dp-preview-trait-text').first();
    await previewTraitTrigger.hover();
    await page.waitForSelector('.info-tip-pop.dp-preview-trait-pop .source-block-group', { timeout: 4000 });
    const previewTraitPop = await page.locator('.dp-preview-trait-pop').evaluate((el) => ({
      text: (el.querySelector('.dp-preview-fulltext')?.textContent || '').replace(/\s+/g, ' ').trim(),
      groups: Array.from(el.querySelectorAll('.source-block-group')).map((g) => g.getAttribute('data-source-group')),
      blockCount: el.querySelectorAll('.source-block').length,
    }));
    assert(/After an enemy is afflicted/.test(previewTraitPop.text) && previewTraitPop.groups.join('|') === 'creature|trait-innate' && previewTraitPop.blockCount === 1, `PreviewTrait dialog shows full trait text + SourcesBlock: ${previewTraitPop.groups.join(' | ')} | blocks=${previewTraitPop.blockCount} text=${previewTraitPop.text.slice(0, 80)}`);
    await page.keyboard.press('Escape');
    await page.waitForSelector('.dp-preview-trait-pop', { state: 'detached' });
    await dpSearch.fill('Abomination Brute');
    await page.waitForTimeout(250);
    await page.locator('.dp-list .dp-row', { hasText: 'Abomination Brute' }).first().click();
    await page.waitForTimeout(200);
    await abomRow.hover();
    await page.waitForSelector('.wb-pick-peek');
    const peekText = norm(await page.locator('.wb-pick-peek').innerText());
    assert((await page.locator('.wb-pick-peek').getAttribute('role')) === 'tooltip' && /Abomination Brute/.test(peekText) && /Flesh Rot/.test(peekText) && /After an enemy is afflicted/.test(peekText), `hover card shows hovered creature trait text: ${peekText.slice(0, 160)}`);
    const pickPeekSources = await page.locator('.wb-pick-peek .wb-pick-peek-sources .source-block').evaluate((el) => ({
      label: el.getAttribute('data-source-label'),
      count: Number(el.getAttribute('data-source-count')),
      groups: Array.from(el.querySelectorAll('.source-block-group')).map((g) => g.getAttribute('data-source-group')),
      titles: Array.from(el.querySelectorAll('.source-block-group .source-block-title')).map((t) => (t.textContent || '').trim()),
      claims: el.querySelectorAll('.claim').length,
    }));
    assert(pickPeekSources.groups.join('|') === 'creature|trait-innate' && pickPeekSources.titles.join('|') === 'Abomination Brute|Flesh Rot' && pickPeekSources.count > 0 && pickPeekSources.claims === pickPeekSources.count && ['Game', 'Wiki', 'Game + Wiki'].includes(pickPeekSources.label), `picker hover peek carries shared SourcesBlock for creature + trait: ${pickPeekSources.titles.join(' | ')} (${pickPeekSources.label}, ${pickPeekSources.count})`);
    await page.locator('.dp-use').click();
    await waitStored(page, buildId, "b.party[1].creatureId === 'creature:abomination-brute'");
    await page.waitForSelector('.dp.wb-dock-picker', { state: 'detached' });
    await page.waitForTimeout(250);
    assert(/Abomination Brute/.test(norm(await row1.innerText())), 'Use applies picker and updates roster row');
    assert(new URL(page.url()).hash === `#/build/${MAIN_BUILD.id}` && (await page.locator('.build-nav-tab.is-active').allInnerTexts()).map(norm).join('|') === 'Sheet', 'docked picker Use returns to the Sheet');
    await page.keyboard.press('Control+z');
    await waitStored(page, buildId, "b.party[1].creatureId === 'creature:diamond-paragon'");
    await page.waitForTimeout(250);

    // Fusion picker: previews partner and Use & next applies + advances sideways (same slot artifact trait).
    await row0.locator('.wb-tslot[data-trait-slot="fused"] .wb-tslot-change').click();
    await page.waitForSelector('.dp.wb-dock-picker');
    assert((await page.locator('.dp-title').innerText()).includes('Fusion partner for Aegis Angel'), `fusion picker opens for slot 01: ${await page.locator('.dp-title').innerText()}`);
    await page.locator('.dp-search input').fill('Abomination Brute');
    await page.waitForTimeout(350);
    await page.locator('.dp-list .dp-row', { hasText: 'Abomination Brute' }).first().click();
    await page.waitForTimeout(200);
    assert((await page.locator('.dp-preview.is-fusion').count()) === 1 && /Abomination Brute/.test(norm(await page.locator('.dp-preview .dp-preview-name').innerText())), 'fusion picker pins partner preview');
    assert(norm(await page.locator('.dp-use').innerText()).includes('Use partner'), 'fusion picker labels apply action Use partner');
    await page.locator('.dp-use-next').click();
    await waitStored(page, buildId, "b.party[0].fusionId === 'creature:abomination-brute'");
    await page.waitForTimeout(350);
    assert((await page.locator('.dp.wb-dock-picker').count()) === 1 && (await page.locator('.dp-title').innerText()).includes('Slot 01 · Artifact trait'), 'Use & next applies partner and advances to the same slot artifact trait');
    await page.locator('.dp-back').click();
    await page.waitForSelector('.dp.wb-dock-picker', { state: 'detached' });
    await page.keyboard.press('Control+z');
    await waitStored(page, buildId, "b.party[0].fusionId === null");
    await page.waitForTimeout(200);

    // Sheet Artifact trait picker stays on Sheet: Esc closes filters first, click pins preview, Use adds, Undo reverts.
    await row0.locator('.wb-tslot[data-trait-slot="artifact"] .wb-tslot-change').click();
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
    await row0.locator('.wb-tslot[data-trait-slot="innate"] .wb-tslot-main').focus();
    await page.keyboard.press('Alt+ArrowDown');
    await waitStored(page, buildId, "b.party[0].creatureId === 'creature:diamond-paragon' && b.party[1].creatureId === 'creature:aegis-angel'");
    await page.waitForTimeout(250);
    assert(/Diamond Paragon/.test(norm(await row0.innerText())) && /Aegis Angel/.test(norm(await row1.innerText())), 'Alt+ArrowDown swaps same-kind innate traits between adjacent slots');
    assert((await page.locator('.wb-toast').count()) === 1 && /Swapped creatures/.test(norm(await page.locator('.wb-toast').innerText())), `swap notice + Undo: ${norm(await page.locator('.wb-toast').innerText())}`);
    await page.keyboard.press('Control+z');
    await waitStored(page, buildId, "b.party[0].creatureId === 'creature:aegis-angel' && b.party[1].creatureId === 'creature:diamond-paragon'");
    await page.waitForTimeout(250);

    // Header spec chip -> Inspector item-focus Spec & Perks editor on the Sheet.
    await page.locator('.wb-spec-chip').click();
    await page.waitForSelector('.wb-insp-focus[data-box-focus="spec"] .setup');
    await page.waitForSelector('[data-setup-anointments]');
    await page.waitForTimeout(200);
    assert(new URL(page.url()).hash === `#/build/${MAIN_BUILD.id}` && (await page.locator('.build-nav-tab.is-active').allInnerTexts()).map(norm).join('|') === 'Sheet' && (await page.locator('.wb-box.is-selected').getAttribute('data-box')) === 'spec' && (await page.evaluate(() => localStorage.getItem('siralim.atlas.wb.teamTab'))) === 'spec', 'spec chip opens Spec & Perks box in Inspector without leaving /build/:id');
    // v5.1 guided Spec & Perks stack: saved build with ranked perks opens on a compact chosen-spec
    // header with Anointments promoted above a collapsed one-line Perks section, chooser hidden.
    const guidedInitial = await page.evaluate(() => {
      const root = document.querySelector('.setup');
      const chosen = root?.querySelector('[data-setup-chosen]');
      const desc = root?.querySelector('.setup-chosen-desc');
      const codex = root?.querySelector('.setup-codex-link');
      const anoints = root?.querySelector('[data-setup-anointments]');
      const perks = root?.querySelector('[data-setup-section="perks"]');
      const perksToggle = root?.querySelector('[data-setup-perks-toggle]');
      const changeSpec = root?.querySelector('[data-setup-change-spec]');
      const order = Array.from(root?.querySelectorAll('[data-setup-section]') ?? []).map((s) => s.getAttribute('data-setup-section'));
      return {
        stage: root?.getAttribute('data-setup-stage'),
        bodyCls: root?.querySelector('.setup-body')?.className || '',
        chosenText: (chosen?.innerText || '').replace(/\s+/g, ' ').trim(),
        pts: (chosen?.querySelector('.setup-chosen-pts')?.textContent || '').trim(),
        codexHref: codex?.getAttribute('href') || '',
        codexLabel: codex?.getAttribute('aria-label') || '',
        descOpen: !!desc,
        descSummary: (desc?.querySelector('summary')?.textContent || '').trim(),
        descText: (desc?.querySelector('.setup-desc')?.textContent || '').trim(),
        order,
        leftCount: root?.querySelectorAll('.setup-left, [data-spec-id]').length ?? -1,
        perksExpanded: perksToggle?.getAttribute('aria-expanded'),
        perksText: (perks?.innerText || '').replace(/\s+/g, ' ').trim(),
        perkRows: root?.querySelectorAll('[data-perk-id]').length ?? -1,
        anointExpanded: anoints?.querySelector('[data-anoint-toggle]')?.getAttribute('aria-expanded'),
        anointFirst: !!(anoints && perks && (anoints.compareDocumentPosition(perks) & Node.DOCUMENT_POSITION_FOLLOWING)),
        changeAfterBoth: !!(changeSpec && perks && anoints && (perks.compareDocumentPosition(changeSpec) & Node.DOCUMENT_POSITION_FOLLOWING) && (anoints.compareDocumentPosition(changeSpec) & Node.DOCUMENT_POSITION_FOLLOWING)),
        text: (root?.innerText || '').replace(/\s+/g, ' ').trim(),
      };
    });
    assert(guidedInitial.stage === 'perks' && guidedInitial.bodyCls.includes('is-guided') && guidedInitial.chosenText.includes('Evoker') && /^\d+ pts$/.test(guidedInitial.pts) && guidedInitial.codexHref === '#/codex?entry=spec%3Aevoker' && guidedInitial.codexLabel === 'Evoker in Codex' && guidedInitial.descOpen && guidedInitial.descSummary === 'Description' && guidedInitial.descText.length > 20, `Guided Spec & Perks editor opens on compact chosen-spec header (seal/name/points/Codex link/Description details): ${JSON.stringify({ ...guidedInitial, text: undefined })}`);
    assert(guidedInitial.order.join('|') === 'anointments|perks' && guidedInitial.anointFirst && guidedInitial.changeAfterBoth && guidedInitial.leftCount === 0 && guidedInitial.perksExpanded === 'false' && guidedInitial.perkRows === 0 && /Edit$/.test(guidedInitial.perksText) && /\d+ pts · 1\/\d+ ranked/.test(guidedInitial.perksText) && guidedInitial.anointExpanded === 'true', `Saved build with ranked perks promotes Anointments above collapsed one-line Perks (Edit) + pinned Change spec, chooser hidden: ${JSON.stringify({ ...guidedInitial, text: undefined })}`);
    assert(!/Recommended picks/i.test(guidedInitial.text) && (await page.locator('.setup').getByText(/Recommended picks/i).count()) === 0, 'Setup perks no longer show Recommended picks');
    // Change spec reopens the chooser (43 spec rows + detail pane); Back to perks returns to the guided stack.
    await page.locator('[data-setup-change-spec]').click();
    await page.waitForSelector('.setup[data-setup-stage="chooser"]', { timeout: 3000 });
    await page.waitForTimeout(150);
    const chooserInfo = await page.evaluate(() => {
      const root = document.querySelector('.setup');
      const detail = root?.querySelector('.setup-detail');
      return {
        stage: root?.getAttribute('data-setup-stage'),
        bodyCls: root?.querySelector('.setup-body')?.className || '',
        rows: root?.querySelectorAll('[data-spec-id]').length ?? -1,
        listRows: root?.querySelectorAll('.setup-row').length ?? -1,
        search: root?.querySelectorAll('input[aria-label="Search specializations"]').length ?? 0,
        filters: Array.from(root?.querySelectorAll('.setup-filter') ?? []).map((b) => (b.textContent || '').replace(/\s+/g, ' ').trim()),
        detailText: (detail?.innerText || '').replace(/\s+/g, ' ').trim(),
        backBtn: !!root?.querySelector('[data-setup-back-to-perks]'),
        anoints: root?.querySelectorAll('[data-setup-anointments]').length ?? 0,
        perkRows: root?.querySelectorAll('[data-perk-id]').length ?? 0,
      };
    });
    assert(chooserInfo.stage === 'chooser' && chooserInfo.bodyCls.includes('is-choosing') && chooserInfo.rows === SPECS.length && chooserInfo.rows === 43 && chooserInfo.listRows === 43 && chooserInfo.search === 1 && chooserInfo.filters.length >= 4 && chooserInfo.filters[0].startsWith('All') && /Evoker/.test(chooserInfo.detailText) && /Current/.test(chooserInfo.detailText) && /DESCRIPTION/i.test(chooserInfo.detailText) && chooserInfo.backBtn && chooserInfo.anoints === 0 && chooserInfo.perkRows === 0, `Change spec reopens the 43-row chooser with search/filters/detail and hides guided sections: ${JSON.stringify(chooserInfo)}`);
    await page.locator('[data-setup-back-to-perks]').click();
    await page.waitForSelector('.setup[data-setup-stage="perks"]', { timeout: 3000 });
    await page.waitForTimeout(150);
    // Expanding Perks shows Max normal / Clear / Include Ascension / rank inputs; collapsing restores the promoted order.
    await page.locator('[data-setup-perks-toggle]').click();
    await page.waitForFunction(() => document.querySelector('[data-setup-perks-toggle]')?.getAttribute('aria-expanded') === 'true' && document.querySelectorAll('[data-perk-id]').length > 5, null, { timeout: 3000 });
    const expandedPerks = await page.evaluate(() => {
      const root = document.querySelector('.setup');
      const perks = root?.querySelector('[data-setup-section="perks"]');
      const text = (perks?.innerText || '').replace(/\s+/g, ' ').trim();
      return {
        order: Array.from(root?.querySelectorAll('[data-setup-section]') ?? []).map((s) => s.getAttribute('data-setup-section')),
        toggleText: (root?.querySelector('[data-setup-perks-toggle]')?.innerText || '').replace(/\s+/g, ' ').trim(),
        hasMax: /Max normal/.test(text) && /Include Ascension/.test(text) && /Clear/.test(text),
        rankInputs: root?.querySelectorAll('.setup-rank-input').length ?? 0,
        perkRows: root?.querySelectorAll('[data-perk-id]').length ?? 0,
        quickActions: root?.querySelectorAll('.setup-perks-actions button').length ?? 0,
      };
    });
    assert(expandedPerks.order.join('|') === 'perks|anointments' && /Collapse$/.test(expandedPerks.toggleText) && expandedPerks.hasMax && expandedPerks.rankInputs >= 5 && expandedPerks.perkRows >= 5 && expandedPerks.quickActions === 2, `Expanding Perks reveals Max normal / Clear / Include Ascension / rank inputs and leads the guided stack: ${JSON.stringify(expandedPerks)}`);
    await page.locator('[data-setup-perks-toggle]').click();
    await page.waitForFunction(() => document.querySelector('[data-setup-perks-toggle]')?.getAttribute('aria-expanded') === 'false' && document.querySelectorAll('.setup [data-perk-id]').length === 0, null, { timeout: 3000 });

    // Anointments v5: dedicated section above Perks, meter/pips, removable chips, cross-spec
    // searchable multi-add combobox (excludes dupes/ineligible, disables at cap), Back guard + Save.
    const specBefore = await readStoredBuild(page, buildId);
    const initialAnoints = [...(specBefore?.anointments ?? [])];
    const perkById = new Map(PERKS.map((p) => [p.id, p]));
    const specById = new Map(SPECS.map((s) => [s.id, s]));
    const eligiblePerks = PERKS.filter((p) => p.anointmentEligible && !p.anointmentExcludedBy2_0);
    const anointMeterRe = /^(\d+)\/(\d+)$/;
    const meter0 = norm(await page.locator('[data-anoint-meter]').innerText());
    const meter0Match = meter0.match(anointMeterRe);
    assert(meter0Match && Number(meter0Match[1]) === initialAnoints.length && Number(meter0Match[2]) === 5, `Anointments meter shows current/cap (${meter0} expected ${initialAnoints.length}/5)`);
    const anointCap = Number(meter0Match[2]);
    const anointLayout = await page.evaluate(() => {
      const sec = document.querySelector('[data-setup-anointments]');
      const head = document.querySelector('.setup-perks-head');
      return {
        beforePerks: !!(sec && head && (sec.compareDocumentPosition(head) & Node.DOCUMENT_POSITION_FOLLOWING)),
        oldRowButtons: document.querySelectorAll('.setup-anoint-btn').length,
        pips: document.querySelectorAll('[data-setup-anointments] .setup-pip').length,
        pipsOn: document.querySelectorAll('[data-setup-anointments] .setup-pip.is-on').length,
        chips: Array.from(document.querySelectorAll('[data-setup-anointments] .setup-anoint-chip')).map((li) => ({
          id: li.getAttribute('data-anoint-id'),
          name: (li.querySelector('.setup-anoint-chip-name')?.textContent || '').trim(),
          spec: (li.querySelector('.setup-anoint-chip-spec')?.textContent || '').trim(),
          remove: li.querySelector('.setup-anoint-chip-x')?.getAttribute('aria-label') || '',
        })),
      };
    });
    assert(anointLayout.beforePerks && anointLayout.oldRowButtons === 0 && anointLayout.pips === anointCap && anointLayout.pipsOn === initialAnoints.length, `Dedicated Anointments section sits above Perks with ${anointCap} violet pips (${initialAnoints.length} on) and the old per-row + Anoint buttons are removed: ${JSON.stringify(anointLayout)}`);
    assert(anointLayout.chips.length === initialAnoints.length && anointLayout.chips.every((c) => initialAnoints.includes(c.id) && c.name && c.spec && c.remove === `Remove ${c.name} from Anointments`), `Equipped Anointment chips list perk + owning spec + remove button: ${JSON.stringify(anointLayout.chips)}`);
    const addAnointBtn = page.locator('[data-anoint-add]');
    await addAnointBtn.click();
    await page.waitForSelector('[data-anoint-panel]');
    await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Search Anointments' && document.querySelectorAll('[data-anoint-panel] [role="option"]').length > 0, null, { timeout: 4000 });
    const anointPanel = page.locator('[data-anoint-panel]');
    const expectedAnointChoices = eligiblePerks.length - initialAnoints.filter((id) => eligiblePerks.some((p) => p.id === id)).length;
    const anointChoiceCount = await anointPanel.locator('[role="option"]').count();
    assert(anointChoiceCount === expectedAnointChoices && anointChoiceCount > 100, `Anointment combobox lists every eligible cross-spec perk (${anointChoiceCount} of ${eligiblePerks.length} minus equipped)`);
    const ineligiblePerk = PERKS.find((p) => !p.anointmentEligible);
    const excludedPerk = PERKS.find((p) => p.anointmentExcludedBy2_0);
    const absentIds = [...initialAnoints, ...(ineligiblePerk ? [ineligiblePerk.id] : []), ...(excludedPerk ? [excludedPerk.id] : [])];
    for (const id of absentIds) {
      assert((await anointPanel.locator(`[data-anoint-id=${JSON.stringify(id)}]`).count()) === 0, `Anointment combobox excludes equipped/ineligible/excluded perk ${id}`);
    }
    const crossPerk = PERKS.find((p) => p.anointmentEligible && !p.anointmentExcludedBy2_0 && p.specId !== specBefore.specializationId);
    assert(!!crossPerk, 'fixture has an eligible cross-spec Anointment perk');
    const crossSpecName = specById.get(crossPerk.specId)?.name ?? crossPerk.specName ?? crossPerk.specId;
    const anointSearch = anointPanel.locator('input[type="search"]');
    await anointSearch.fill(crossPerk.name);
    const crossOpt = anointPanel.locator(`[data-anoint-id=${JSON.stringify(crossPerk.id)}]`);
    await crossOpt.waitFor({ timeout: 4000 });
    const crossOptText = norm(await crossOpt.innerText());
    assert(crossOptText.includes(crossPerk.name) && crossOptText.includes(crossSpecName) && crossOptText.length > crossPerk.name.length + crossSpecName.length + 10, `Anointment search shows cross-spec option with perk name, owning spec and effect: ${crossOptText.slice(0, 180)}`);
    await crossOpt.click();
    const crossChipSel = `[data-setup-anointments] .setup-anoint-chip[data-anoint-id=${JSON.stringify(crossPerk.id)}]`;
    await page.waitForSelector(crossChipSel, { timeout: 3000 });
    const chipInfo = await page.evaluate(({ sel, id }) => {
      const chip = document.querySelector(sel);
      return {
        name: (chip?.querySelector('.setup-anoint-chip-name')?.textContent || '').trim(),
        spec: (chip?.querySelector('.setup-anoint-chip-spec')?.textContent || '').trim(),
        meter: (document.querySelector('[data-anoint-meter]')?.textContent || '').trim(),
        pipsOn: document.querySelectorAll('[data-setup-anointments] .setup-pip.is-on').length,
        panelOpen: !!document.querySelector('[data-anoint-panel]'),
        focusedSearch: document.activeElement?.getAttribute('aria-label') === 'Search Anointments',
        optionStillListed: Array.from(document.querySelectorAll('[data-anoint-panel] [data-anoint-id]')).some((el) => el.getAttribute('data-anoint-id') === id),
      };
    }, { sel: crossChipSel, id: crossPerk.id });
    assert(chipInfo.name === crossPerk.name && chipInfo.spec === crossSpecName && chipInfo.meter === `${initialAnoints.length + 1}/${anointCap}` && chipInfo.pipsOn === initialAnoints.length + 1, `Adding cross-spec Anointment updates chip (${crossPerk.name} · ${crossSpecName}) + meter/pips: ${JSON.stringify(chipInfo)}`);
    assert(chipInfo.panelOpen && chipInfo.focusedSearch && !chipInfo.optionStillListed, `Anointment combobox stays open, keeps search focus and removes the added perk from options: ${JSON.stringify(chipInfo)}`);
    await page.keyboard.press('Escape');
    await page.waitForSelector('[data-anoint-panel]', { state: 'detached', timeout: 3000 });
    assert(await addAnointBtn.evaluate((el) => document.activeElement === el), 'Esc closes the Anointment panel and restores focus to + Add anointment');
    const removeCrossBtn = page.locator(`button[aria-label=${JSON.stringify(`Remove ${crossPerk.name} from Anointments`)}]`);
    await removeCrossBtn.click();
    await page.waitForFunction(({ sel, expected }) => !document.querySelector(sel) && document.querySelector('[data-anoint-meter]')?.textContent?.trim() === expected, { sel: crossChipSel, expected: meter0 }, { timeout: 3000 });
    const afterRemove = await page.evaluate(() => ({
      chips: document.querySelectorAll('[data-setup-anointments] .setup-anoint-chip').length,
      pipsOn: document.querySelectorAll('[data-setup-anointments] .setup-pip.is-on').length,
      meter: (document.querySelector('[data-anoint-meter]')?.textContent || '').trim(),
    }));
    assert(afterRemove.chips === initialAnoints.length && afterRemove.pipsOn === initialAnoints.length && afterRemove.meter === meter0, `Removing the Anointment chip restores meter/pips: ${JSON.stringify(afterRemove)}`);
    // Fill to cap through the still-multi-add combobox; options become disabled with cap messaging.
    await addAnointBtn.click();
    await page.waitForSelector('[data-anoint-panel]');
    const fillPerks = eligiblePerks.filter((p) => !initialAnoints.includes(p.id)).slice(0, anointCap - initialAnoints.length);
    for (let i = 0; i < fillPerks.length; i += 1) {
      const p = fillPerks[i];
      await page.locator('[data-anoint-panel] input[type="search"]').fill(p.name);
      const opt = page.locator(`[data-anoint-panel] [data-anoint-id=${JSON.stringify(p.id)}]`);
      await opt.waitFor({ timeout: 4000 });
      await opt.click();
      await page.waitForFunction((n) => document.querySelectorAll('[data-setup-anointments] .setup-anoint-chip').length === n, initialAnoints.length + i + 1, { timeout: 3000 });
    }
    // Clear the search so the remaining eligible options are visible (all disabled at cap).
    await page.locator('[data-anoint-panel] input[type="search"]').fill('');
    await page.waitForFunction((n) => document.querySelectorAll('[data-anoint-panel] [role="option"]').length === n, expectedAnointChoices - (anointCap - initialAnoints.length), { timeout: 4000 });
    const capInfo = await page.evaluate((expectedMeter) => {
      const panel = document.querySelector('[data-anoint-panel]');
      const opts = panel ? Array.from(panel.querySelectorAll('[role="option"]')) : [];
      return {
        meter: (document.querySelector('[data-anoint-meter]')?.textContent || '').trim(),
        expectedMeter,
        fullText: (document.querySelector('[data-setup-anointments] .setup-anoints-full')?.textContent || '').trim(),
        hint: (panel?.querySelector('.setup-anoint-panel-hint')?.textContent || '').trim(),
        options: opts.length,
        disabled: opts.filter((o) => o.disabled === true && o.getAttribute('aria-disabled') === 'true').length,
        triggerDisabledWhileOpen: document.querySelector('[data-anoint-add]')?.disabled === true,
      };
    }, `${anointCap}/${anointCap}`);
    assert(capInfo.meter === `${anointCap}/${anointCap}` && /Cap 5 reached/.test(capInfo.fullText) && /Cap 5 reached — remove one first/.test(capInfo.hint) && capInfo.options > 0 && capInfo.options === capInfo.disabled, `At the Anointment cap the combobox disables every remaining option with Cap reached messaging: ${JSON.stringify(capInfo)}`);
    await page.keyboard.press('Escape');
    await page.waitForSelector('[data-anoint-panel]', { state: 'detached', timeout: 3000 });
    const cappedTrigger = await addAnointBtn.evaluate((el) => ({ disabled: el.disabled, label: el.getAttribute('aria-label'), text: (el.textContent || '').trim() }));
    assert(cappedTrigger.disabled === true && /Anointment cap 5 reached, remove one first/.test(cappedTrigger.label || '') && cappedTrigger.text === '+ Add anointment', `At cap the closed + Add anointment trigger is disabled with explanatory aria-label: ${JSON.stringify(cappedTrigger)}`);
    // Remove the filler Anointments (chips) then re-add one cross-spec Anointment for persistence checks.
    for (const p of fillPerks) {
      await page.locator(`button[aria-label=${JSON.stringify(`Remove ${p.name} from Anointments`)}]`).click();
    }
    await page.waitForFunction((n) => document.querySelectorAll('[data-setup-anointments] .setup-anoint-chip').length === n, initialAnoints.length, { timeout: 3000 });
    await addAnointBtn.click();
    await page.waitForSelector('[data-anoint-panel]');
    await page.locator('[data-anoint-panel] input[type="search"]').fill(crossPerk.name);
    await anointPanel.locator(`[data-anoint-id=${JSON.stringify(crossPerk.id)}]`).click();
    await page.waitForSelector(crossChipSel, { timeout: 3000 });
    await page.keyboard.press('Escape');
    await page.waitForSelector('[data-anoint-panel]', { state: 'detached', timeout: 3000 });
    const preSaveAnoints = (await readStoredBuild(page, buildId))?.anointments ?? [];
    assert(JSON.stringify(preSaveAnoints) === JSON.stringify(initialAnoints), `Unsaved Anointment edits stay in the draft until Save (stored build unchanged): ${JSON.stringify(preSaveAnoints)}`);
    const exitModalText = async () => {
      await page.waitForSelector('.modal-card', { timeout: 4000 });
      return page.evaluate(() => ({
        title: (document.querySelector('.modal-card .modal-title')?.textContent || '').trim(),
        body: (document.querySelector('.modal-card')?.textContent || '').replace(/\s+/g, ' ').trim(),
        buttons: Array.from(document.querySelectorAll('.modal-card .modal-foot button')).map((b) => (b.textContent || '').replace(/\s+/g, ' ').trim()),
      }));
    };
    await page.locator('.wb-insp-back').click();
    const exitInfo = await exitModalText();
    assert(exitInfo.title === 'Save changes before leaving?' && /Your specialization, perk and Anointment edits are not saved yet\./.test(exitInfo.body) && /Save valid picks before returning to the sheet, or discard them\./.test(exitInfo.body) && exitInfo.buttons.join('|') === 'Cancel|Discard & close|Save & close', `Unsaved Spec & Perks Back guard opens Save changes before leaving? modal: ${JSON.stringify(exitInfo)}`);
    await page.locator('.modal-card .modal-foot button', { hasText: /^Cancel$/ }).click();
    await page.waitForSelector('.modal-card', { state: 'detached', timeout: 3000 });
    assert((await page.locator('.wb-insp-focus[data-box-focus="spec"]').count()) === 1 && (await page.locator(crossChipSel).count()) === 1 && JSON.stringify((await readStoredBuild(page, buildId))?.anointments ?? []) === JSON.stringify(initialAnoints), 'Cancel keeps the editor open with the unsaved cross-spec Anointment draft');
    await page.locator('.wb-insp-back').click();
    await exitModalText();
    await page.locator('.modal-card .modal-foot button', { hasText: /^Save & close$/ }).click();
    await page.waitForSelector('.modal-card', { state: 'detached', timeout: 4000 });
    await page.waitForSelector('.wb-insp-focus', { state: 'detached', timeout: 4000 });
    await waitStored(page, buildId, `Array.isArray(b.anointments) && b.anointments.length === ${initialAnoints.length + 1} && b.anointments.includes(${JSON.stringify(crossPerk.id)})`);
    const savedAnoints = (await readStoredBuild(page, buildId))?.anointments ?? [];
    assert(savedAnoints.length === initialAnoints.length + 1 && initialAnoints.every((id) => savedAnoints.includes(id)) && savedAnoints.includes(crossPerk.id), `Save & close persists cross-spec b.anointments to the build: ${JSON.stringify(savedAnoints)}`);
    assert((await page.locator('.wb-insp-focus').count()) === 0 && /Diamond Paragon|Aegis Angel/.test(norm(await page.locator('.wb-insp-title').innerText())), 'Save & close returns from box editor to creature Inspector');
    // Reopen to verify the persisted Anointment, then remove it and Save & close to restore baseline.
    await page.locator('.wb-spec-chip').click();
    await page.waitForSelector('.wb-insp-focus[data-box-focus="spec"] .setup');
    await page.waitForSelector(crossChipSel, { timeout: 3000 });
    assert(norm(await page.locator('[data-anoint-meter]').innerText()) === `${initialAnoints.length + 1}/${anointCap}` && (await page.locator(crossChipSel).count()) === 1, 'Saved cross-spec Anointment reopens intact in the editor with updated meter');
    await page.locator(`button[aria-label=${JSON.stringify(`Remove ${crossPerk.name} from Anointments`)}]`).click();
    await page.locator('.wb-insp-back').click();
    await page.waitForSelector('.modal-card', { timeout: 4000 });
    await page.locator('.modal-card .modal-foot button', { hasText: /^Save & close$/ }).click();
    await page.waitForSelector('.modal-card', { state: 'detached', timeout: 4000 });
    await page.waitForSelector('.wb-insp-focus', { state: 'detached', timeout: 4000 });
    await waitStored(page, buildId, `Array.isArray(b.anointments) && b.anointments.length === ${initialAnoints.length} && !b.anointments.includes(${JSON.stringify(crossPerk.id)})`);
    const restoredAnoints = (await readStoredBuild(page, buildId))?.anointments ?? [];
    assert(initialAnoints.every((id) => restoredAnoints.includes(id)) && restoredAnoints.length === initialAnoints.length, `Removing and saving restores the original Anointment list: ${JSON.stringify(restoredAnoints)}`);
    assert((await page.locator('.wb-insp-focus').count()) === 0 && /Diamond Paragon|Aegis Angel/.test(norm(await page.locator('.wb-insp-title').innerText())), 'Back returns from box editor to creature Inspector');

    // Grouped boxes open their editors in the right-rail Inspector item-focus surfaces.
    await rosterRowClick(page, 0);
    await page.waitForTimeout(250);

    // v5.1 personality picker: Inspector trigger opens the 5×5 matrix popover (no native select),
    // Esc/outside close, choosing persists + row stat-pair chip InfoTip, unset clears the chip.
    const persPre = await page.evaluate(() => ({
      selectCount: document.querySelectorAll('.wb-insp-personality select, #wb-personality-0, .wb-insp-personality-select').length,
      trigger: document.querySelector('.wb-pers-trigger')?.getAttribute('aria-label') || '',
      popup: document.querySelectorAll('[data-personality-matrix]').length,
      how: document.querySelector('.wb-insp-personality .wb-how-link')?.getAttribute('href') || '',
      rowChip: document.querySelectorAll('.wb-row[data-slot-index="0"] .wb-row-personality').length,
    }));
    assert(persPre.selectCount === 0 && persPre.trigger === 'Personality: Unset / Global baseline. Change personality.' && persPre.popup === 0 && /entry=formula%3Astat-level-growth/.test(persPre.how) && persPre.rowChip === 0, `Inspector renders the personality picker trigger (no native select) with unset state + How? Codex link: ${JSON.stringify(persPre)}`);
    await page.locator('.wb-pers-trigger').click();
    await page.waitForSelector('[data-personality-matrix]');
    const matrixOpen = await page.evaluate(() => {
      const pop = document.querySelector('[data-personality-matrix]');
      const trigger = document.querySelector('.wb-pers-trigger');
      const link = pop?.querySelector('a.wb-pers-link');
      return {
        role: pop?.getAttribute('role'),
        label: pop?.getAttribute('aria-label'),
        options: pop?.querySelectorAll('[data-personality-id]').length ?? -1,
        diagonalDisabled: pop?.querySelectorAll('.wb-pers-cell.is-diagonal[disabled]').length ?? -1,
        disabled: pop?.querySelectorAll('.wb-pers-cell[disabled]').length ?? -1,
        unset: pop?.querySelectorAll('[data-personality-unset]').length ?? -1,
        unsetSelected: pop?.querySelector('[data-personality-unset]')?.getAttribute('aria-pressed'),
        preview: (pop?.querySelector('.wb-pers-preview')?.textContent || '').trim(),
        linkText: (link?.textContent || '').trim(),
        linkHref: link?.getAttribute('href') || '',
        expanded: trigger?.getAttribute('aria-expanded'),
        controls: trigger?.getAttribute('aria-controls') || '',
        popId: pop?.id || '',
        focusedInside: !!pop && pop.contains(document.activeElement),
      };
    });
    assert(matrixOpen.role === 'dialog' && matrixOpen.label === 'Personality matrix — Slot 01' && matrixOpen.options === 20 && matrixOpen.diagonalDisabled === 5 && matrixOpen.disabled === 5 && matrixOpen.unset === 1 && matrixOpen.unsetSelected === 'true' && matrixOpen.preview === 'Unset / Global baseline — no personality growth change.' && matrixOpen.linkText === 'Personality glossary → Codex' && /entry=formula%3Astat-level-growth/.test(matrixOpen.linkHref) && matrixOpen.expanded === 'true' && matrixOpen.controls === matrixOpen.popId && matrixOpen.popId, `Personality matrix popover renders 20 option cells + 5 disabled neutral diagonal cells + Unset + Codex link and wires trigger aria: ${JSON.stringify(matrixOpen)}`);
    await page.keyboard.press('Escape');
    await page.waitForSelector('[data-personality-matrix]', { state: 'detached', timeout: 3000 });
    assert(await page.locator('.wb-pers-trigger').evaluate((el) => document.activeElement === el) && (await page.locator('.wb-pers-trigger').getAttribute('aria-expanded')) === 'false', 'Escape closes the personality matrix and restores focus to the trigger');
    // Outside click closes too.
    await page.locator('.wb-pers-trigger').click();
    await page.waitForSelector('[data-personality-matrix]');
    await page.locator('.wb-insp-title').click();
    await page.waitForSelector('[data-personality-matrix]', { state: 'detached', timeout: 3000 });
    // Choose Brave (Attack +, Defense −) and verify persistence + row stat-pair chip InfoTip.
    await page.locator('.wb-pers-trigger').click();
    await page.waitForSelector('[data-personality-matrix]');
    const braveCell = page.locator('[data-personality-id="personality:brave"]');
    assert((await braveCell.count()) === 1 && (await braveCell.getAttribute('aria-label')) === 'Brave: +40% Attack growth / 20% Defense growth', `Personality matrix labels Brave cell with its growth effect: ${await braveCell.getAttribute('aria-label')}`);
    await braveCell.click();
    await page.waitForSelector('[data-personality-matrix]', { state: 'detached', timeout: 3000 });
    await waitStored(page, buildId, 'b.party[0].personality === "personality:brave"');
    await page.waitForTimeout(300);
    const persAfter = await page.evaluate(() => {
      const trigger = document.querySelector('.wb-pers-trigger');
      const row = document.querySelector('.wb-row[data-slot-index="0"]');
      const chip = row?.querySelector('.wb-row-meta .wb-row-personality');
      const pair = chip?.querySelector('.wb-pers-pair');
      const up = pair?.querySelector('.wb-pers-stat.is-up');
      const down = pair?.querySelector('.wb-pers-stat.is-down');
      return {
        triggerLabel: trigger?.getAttribute('aria-label'),
        triggerText: (trigger?.innerText || '').replace(/\s+/g, ' ').trim(),
        expanded: trigger?.getAttribute('aria-expanded'),
        focusedTrigger: document.activeElement === trigger,
        chipLabel: chip?.getAttribute('aria-label') || '',
        chipText: (chip?.innerText || '').replace(/\s+/g, ' ').trim(),
        hasPair: !!pair,
        upId: up?.querySelector('.gi')?.getAttribute('data-icon-id') || '',
        downId: down?.querySelector('.gi')?.getAttribute('data-icon-id') || '',
        upSign: (up?.querySelector('.wb-pers-sign')?.textContent || '').trim(),
        downSign: (down?.querySelector('.wb-pers-sign')?.textContent || '').trim(),
        chipInMeta: !!chip && !!row?.querySelector('.wb-row-meta')?.contains(chip),
        chipAfterMetaText: !!(chip && row?.querySelector('.wb-row-meta-text') && (row.querySelector('.wb-row-meta-text').compareDocumentPosition(chip) & Node.DOCUMENT_POSITION_FOLLOWING)),
      };
    });
    assert(persAfter.triggerLabel === 'Personality: Brave (+40% Attack growth / 20% Defense growth). Change personality.' && /Brave/.test(persAfter.triggerText) && persAfter.expanded === 'false' && persAfter.focusedTrigger && persAfter.chipLabel === 'Personality: Brave (+40% Attack growth / 20% Defense growth)' && !/Brave/.test(persAfter.chipText) && persAfter.hasPair && persAfter.upId === 'attack' && persAfter.downId === 'defense' && persAfter.upSign === '+' && persAfter.downSign === '−' && persAfter.chipInMeta && persAfter.chipAfterMetaText, `Choosing Brave persists to the build, updates the Inspector trigger and the roster meta stat-pair chip (no name text; InfoTip aria): ${JSON.stringify(persAfter)}`);
    await page.locator('.wb-row[data-slot-index="0"] .wb-row-personality').click();
    await page.waitForSelector('.info-tip-pop', { timeout: 4000 });
    const persTip = norm(await page.locator('.info-tip-pop').last().innerText());
    assert(persTip === 'Brave: +40% Attack growth / 20% Defense growth', `Roster personality stat-pair InfoTip explains the effect: ${persTip}`);
    await page.keyboard.press('Escape');
    await page.waitForSelector('.info-tip-pop', { state: 'detached', timeout: 3000 });
    await page.mouse.move(700, 500);
    await page.waitForTimeout(120);
    // Unset clears the row chip and returns the trigger/matrix to the global baseline.
    await page.locator('.wb-pers-trigger').click();
    await page.waitForSelector('[data-personality-matrix]');
    await page.locator('[data-personality-unset]').click();
    await page.waitForSelector('[data-personality-matrix]', { state: 'detached', timeout: 3000 });
    await waitStored(page, buildId, 'b.party[0].personality == null');
    await page.waitForTimeout(250);
    const persUnset = await page.evaluate(() => ({
      trigger: document.querySelector('.wb-pers-trigger')?.getAttribute('aria-label'),
      chip: document.querySelectorAll('.wb-row[data-slot-index="0"] .wb-row-personality').length,
    }));
    assert(persUnset.trigger === 'Personality: Unset / Global baseline. Change personality.' && persUnset.chip === 0, `Unset clears the roster personality chip and restores the baseline trigger: ${JSON.stringify(persUnset)}`);

    // Whole visual box summary area opens Inspector (clicking the summary body, not a dedicated button).
    await page.locator('.wb-box[data-box="artifact"] .wb-box-body').click();
    await page.waitForSelector('.wb-insp-focus[data-box-focus="artifact"]');
    await page.waitForTimeout(150);
    assert((await page.locator('.wb-box.is-selected').getAttribute('data-box')) === 'artifact', 'clicking the Artifact box visual summary opens its Inspector editor');
    await page.locator('.wb-insp-back').click();
    await page.waitForTimeout(150);

    await page.locator('.wb-box[data-box="nether"] .wb-box-main').click();
    await page.waitForSelector('.wb-insp-focus[data-box-focus="nether"]');
    await page.waitForTimeout(200);
    const netherPane = norm(await page.locator('.wb-insp-focus').innerText());
    assert(/Nether Stone/.test(netherPane) && /Plan a Nether Stone/.test(netherPane) && /Targets only; rolls random\./.test(netherPane), `Netherstone box opens the Netherstone Builder in Inspector: ${netherPane.slice(0, 200)}`);
    assert(/Back to Slot 01 · Aegis Angel creature/.test(await page.locator('.wb-insp-back').innerText()), 'Inspector item-focus exposes a Back to Slot 01 · Aegis Angel creature bar');
    await page.locator('.wb-insp-back').click();
    await page.waitForTimeout(200);
    assert((await page.locator('.wb-insp-focus').count()) === 0 && (await page.locator('.wb-box.is-selected').count()) === 0, 'Back exits item-focus and restores the creature Inspector');

    // v4.5: Slot note box removed; Slot note field lives in the creature Inspector view.
    assert((await page.locator('.wb-box[data-box="slot"]').count()) === 0 && (await page.locator('.wb-box .notefield-input').count()) === 0, 'no Slot note box or inline box note fields in the box grid');
    const inspNote = page.locator('.wb-insp .wb-insp-slot-note .notefield-input');
    assert((await inspNote.count()) === 1 && /Slot 01 note/i.test(norm(await page.locator('.wb-insp-slot-note').innerText())) && /Playbook \+ Submit\./.test(norm(await page.locator('.wb-insp-slot-note').innerText())), 'creature Inspector hosts the Slot note NoteField');
    await inspNote.fill('Slot smoke note');
    await waitStored(page, buildId, 'b.party[0].notes === "Slot smoke note"');
    assert((await inspNote.inputValue()) === 'Slot smoke note' && /1[0-5]\/500/.test(norm(await page.locator('.wb-insp-slot-note .notefield-count').innerText())), 'Slot note in Inspector writes the build slot note and updates its char count');
    await inspNote.fill('');
    await waitStored(page, buildId, 'b.party[0].notes === ""');
    assert((await inspNote.inputValue()) === '', 'clearing the Inspector Slot note clears the slot note');
    assert(!/Averaged with the fusion partner|Base stats before fusion|base total|overrides baseline toggle/i.test(norm(await page.locator('.wb-insp').innerText())), 'Inspector drops stat/personality prose sentences (numbers + labels only)');

    await page.locator('.wb-box[data-box="gems"] .wb-box-main').click();
    await page.waitForSelector('.wb-insp-focus[data-box-focus="gems"]');
    await page.waitForTimeout(200);
    const gemPaneText = norm(await page.locator('.wb-insp-focus').innerText());
    assert(/3 Spell Gem slots/.test(gemPaneText) && /3 base/.test(gemPaneText) && (await page.locator('.wb-insp-focus .wb-gem').count()) === 3, `Spell Gems box opens the gem editor with capacity + 3 gem cards: ${gemPaneText.slice(0, 160)}`);
    const gemSpellBefore = (await readStoredBuild(page, buildId))?.party?.[0]?.gems?.[0]?.spellId ?? null;
    await page.locator('.wb-insp-focus .wb-gem').first().locator('button', { hasText: /^Change$/ }).click();
    await page.waitForSelector('.dp.wb-dock-picker');
    assert(new URL(page.url()).hash === `#/build/${MAIN_BUILD.id}` && (await page.locator('.dp-title').innerText()).includes('Gem 1 spell'), 'Spell Gem picker opens docked on the Sheet');
    await page.locator('.dp-list .dp-row:not(.is-current)').first().click();
    await page.waitForTimeout(200);
    assert((await page.locator('.dp.wb-dock-picker').count()) === 1 && ((await readStoredBuild(page, buildId))?.party?.[0]?.gems?.[0]?.spellId ?? null) === gemSpellBefore, 'Spell Gem picker row click previews without applying');
    await page.locator('.dp-use').click();
    await page.waitForSelector('.dp.wb-dock-picker', { state: 'detached' });
    await page.waitForTimeout(250);
    assert((await page.locator('.wb-box.is-selected').getAttribute('data-box')) === 'gems' && (await page.locator('.wb-insp-focus[data-box-focus="gems"]').count()) === 1, 'Gear picker Use returns to the same Spell Gems box in Inspector');
    await waitStored(page, buildId, gemSpellBefore
      ? `b.party[0].gems[0].spellId !== ${JSON.stringify(gemSpellBefore)} && !!b.party[0].gems[0].spellId`
      : '!!b.party[0].gems[0].spellId');
    await page.keyboard.press('Control+z');
    await waitStored(page, buildId, `b.party[0].gems[0].spellId === ${JSON.stringify(gemSpellBefore)}`);
    await page.waitForTimeout(150);

    await rosterRowClick(page, 1);
    await page.waitForTimeout(200);
    await page.locator('.wb-box[data-box="relics"] .wb-box-main').click();
    await page.waitForSelector('.wb-insp-focus[data-box-focus="relics"]');
    await page.waitForTimeout(150);
    assert((await page.locator('.wb-insp-focus .teamw-relic').count()) >= 1 && (await page.locator('.wb-insp-focus button', { hasText: 'Add Relic' }).count()) === 1, 'Relics box opens the relic editor in Inspector');
    // Relics v5 package: bearer rules + Attune quick action, smart default bearer banner,
    // rank-10 preview + all 10 rank effects, facets, sorts, claims search, Use & next multi-add + per-add Undo.
    const relicBaseline = (await readStoredBuild(page, buildId))?.relics ?? [];
    const firstRelicName = RELICS[0].name;
    const bearerInfo = await page.locator('.wb-insp-focus .teamw-relic').first().evaluate((card) => {
      const sel = card.querySelector('select');
      const labelRow = card.querySelector('.wb-relic-label-row');
      return {
        selectLabel: sel?.getAttribute('aria-label') ?? null,
        tipLabel: labelRow?.querySelector('button.info-tip-trigger')?.getAttribute('aria-label') ?? null,
        options: sel ? Array.from(sel.options).map((o) => ({ value: o.value, text: (o.textContent || '').trim(), disabled: o.disabled })) : [],
      };
    });
    assert(bearerInfo.selectLabel === `${firstRelicName} bearer` && bearerInfo.tipLabel === 'Relic bearer rules' && bearerInfo.options.length === 7 && bearerInfo.options[0].value === '' && bearerInfo.options[0].text.includes('Unattuned') && bearerInfo.options[1].value === '0' && /Slot 01 — Aegis Angel/.test(bearerInfo.options[1].text), `Relic card Bearer select + bearer rules InfoTip list 6 slots + Unattuned: ${JSON.stringify(bearerInfo)}`);
    const attuneBtn = page.locator('.wb-insp-focus .wb-relic-attune-btn');
    assert((await attuneBtn.count()) === 1 && (await attuneBtn.innerText()).trim() === 'Attune to active slot' && (await attuneBtn.getAttribute('aria-label')) === `Attune ${firstRelicName} to active Slot 02 — Diamond Paragon`, `Relic card offers Attune to active slot for the selected slot: ${await attuneBtn.getAttribute('aria-label')}`);
    await attuneBtn.click();
    await waitStored(page, buildId, 'b.relics[0].bearer === 1');
    await page.waitForTimeout(200);
    const attuneToast = norm(await page.locator('.wb-toast').innerText());
    assert(/Attuned .+ to Slot 02 — Diamond Paragon\./.test(attuneToast), `Attune to active slot updates bearer with toast: ${attuneToast}`);
    await page.keyboard.press('Control+z');
    await waitStored(page, buildId, 'b.relics[0].bearer === 0');
    await page.waitForTimeout(200);
    assert((await page.locator('.wb-insp-focus .wb-relic-attune-btn').count()) === 1, 'Undo restores original Relic bearer and the Attune quick action');

    // Add Relic picker: smart default bearer banner + rank-10 Piety preview.
    await page.locator('.wb-insp-focus button', { hasText: 'Add Relic' }).click();
    await page.waitForSelector('.dp.wb-dock-picker[data-picker-kind="teamRelic"]');
    await page.waitForTimeout(250);
    const relicPicker = page.locator('.dp.wb-dock-picker[data-picker-kind="teamRelic"]');
    const bannerInfo = await relicPicker.evaluate((root) => ({
      title: (root.querySelector('.dp-title')?.textContent || '').trim(),
      placeholder: root.querySelector('.dp-search input')?.getAttribute('placeholder') ?? null,
      banner: (root.querySelector('.wb-relic-pick-banner')?.textContent || '').replace(/\s+/g, ' ').trim(),
      hasUseNext: !!root.querySelector('.dp-use-next'),
      useNextText: (root.querySelector('.dp-use-next')?.textContent || '').trim(),
      sortLabel: root.querySelector('.dp-sort select')?.getAttribute('aria-label') ?? null,
      sortOptions: Array.from(root.querySelectorAll('.dp-sort select option')).map((o) => ({ value: o.value, label: (o.textContent || '').trim() })),
    }));
    assert(bannerInfo.title === 'Add Relic' && bannerInfo.placeholder === 'Search relics by name, god, stat, effect or source…' && /default bearer: Slot 02 — Diamond Paragon/.test(bannerInfo.banner) && /Rank 10 · [\d,]+ Piety \([\d,]+ unlock \+ [\d,]+ upgrades\)/.test(bannerInfo.banner) && /Use & next adds it and advances to the next free slot\. One Relic per creature\./.test(bannerInfo.banner), `Relic picker banner shows smart default bearer + rank-10 Piety breakdown + Use & next note: ${JSON.stringify(bannerInfo)}`);
    assert(bannerInfo.hasUseNext && bannerInfo.useNextText === 'Use & next' && bannerInfo.sortLabel === 'Sort results' && bannerInfo.sortOptions.map((o) => o.value).join('|') === 'name-asc|stat-asc|cost-asc' && bannerInfo.sortOptions[0].label === 'Name A–Z' && bannerInfo.sortOptions[1].label === 'Stat bonus' && bannerInfo.sortOptions[2].label === 'Rank-100 cost', `Relic picker exposes Use & next + Name/Stat/Rank-100 cost sorts: ${JSON.stringify({ sortOptions: bannerInfo.sortOptions, hasUseNext: bannerInfo.hasUseNext })}`);
    const sortedRelicIds = RELICS.slice().sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id)).map((r) => r.id);
    const firstSortedRelic = RELICS.find((r) => r.id === sortedRelicIds[0]);
    const pickerPreview = await relicPicker.evaluate((root) => ({
      name: (root.querySelector('.dp-preview.is-relic .dp-preview-name')?.textContent || '').trim(),
      cost: (root.querySelector('.dp-preview.is-relic .dp-cost')?.textContent || '').trim(),
      rankCount: root.querySelectorAll('.dp-preview.is-relic [data-relic-rank]').length,
      ranks: Array.from(root.querySelectorAll('.dp-preview.is-relic [data-relic-rank]')).map((el) => Number(el.getAttribute('data-relic-rank'))),
      firstRow: root.querySelector('.dp-list .dp-row')?.getAttribute('data-id') ?? null,
      rows: root.querySelectorAll('.dp-list .dp-row').length,
    }));
    assert(pickerPreview.firstRow === sortedRelicIds[0] && pickerPreview.name === firstSortedRelic.name && /^R10 · [\d,]+ Piety$/.test(pickerPreview.cost) && pickerPreview.rankCount === 10 && pickerPreview.ranks.join(',') === '10,20,30,40,50,60,70,80,90,100' && pickerPreview.rows === RELICS.length, `Relic picker preview band shows rank-10 cost + all 10 rank effects and name-sorted rows (${RELICS.length}): ${JSON.stringify(pickerPreview)}`);
    await relicPicker.locator('.dp-list .dp-row').first().hover();
    await page.waitForSelector('.wb-pick-peek', { timeout: 4000 });
    const relicPeek = await page.evaluate(() => {
      const peek = document.querySelector('.wb-pick-peek');
      return {
        text: (peek?.textContent || '').replace(/\s+/g, ' ').trim(),
        ranks: peek ? Array.from(peek.querySelectorAll('[data-relic-rank]')).map((el) => Number(el.getAttribute('data-relic-rank'))) : [],
      };
    });
    assert(/Rank effects · 10/.test(relicPeek.text) && relicPeek.ranks.join(',') === '10,20,30,40,50,60,70,80,90,100', `Relic hover peek lists all 10 rank effects: ${relicPeek.text.slice(0, 140)}`);
    await page.mouse.move(720, 500);
    await page.waitForTimeout(200);
    // Facets: Stat bonus + Availability counts; Already attuned narrows to the planned Relic.
    await relicPicker.locator('.dp-filters-btn').click();
    await page.waitForSelector('.dp-filter-overlay');
    const facetInfo = await relicPicker.evaluate((root) => {
      const group = (label) => Array.from(root.querySelectorAll(`.dp-facet-group[aria-label="${label}"] .dp-chip`)).map((el) => (el.textContent || '').replace(/\s+/g, ' ').trim());
      return { stats: group('Stat bonus'), availability: group('Availability') };
    });
    const usedRelicId = relicBaseline[0]?.relicId ?? RELICS[0].id;
    const usedRelicCount = new Set((relicBaseline || []).map((r) => r.relicId).filter(Boolean)).size;
    assert(facetInfo.stats.length === 5 && facetInfo.stats.every((t) => /^(Health|Attack|Intelligence|Defense|Speed) \d+$/.test(t)) && facetInfo.availability.join('|') === [`Available ${RELICS.length - usedRelicCount}`, `Already attuned ${usedRelicCount}`].join('|'), `Relic picker facets show Stat bonus counts + Availability (Available/Already attuned): ${JSON.stringify(facetInfo)}`);
    await relicPicker.locator('.dp-facet-group[aria-label="Availability"] .dp-chip', { hasText: 'Already attuned' }).click();
    await page.waitForTimeout(150);
    await relicPicker.locator('.dp-filter-overlay .dp-filter-head button', { hasText: 'Done' }).click();
    await page.waitForSelector('.dp-filter-overlay', { state: 'detached' });
    await page.waitForTimeout(150);
    const attunedRows = await relicPicker.locator('.dp-list .dp-row').evaluateAll((els) => els.map((el) => el.getAttribute('data-id')));
    assert(attunedRows.length === usedRelicCount && attunedRows.includes(usedRelicId), `Availability facet Already attuned filters to the planned Relic: ${JSON.stringify(attunedRows)}`);
    await relicPicker.locator('.dp-filters-btn').click();
    await page.waitForSelector('.dp-filter-overlay');
    await relicPicker.locator('.dp-filter-overlay .dp-reset').click();
    await relicPicker.locator('.dp-filter-overlay .dp-filter-head button', { hasText: 'Done' }).click();
    await page.waitForSelector('.dp-filter-overlay', { state: 'detached' });
    await page.waitForTimeout(150);
    assert((await relicPicker.locator('.dp-list .dp-row').count()) === RELICS.length, 'Clear filters restores all Relics');
    // Sorts: stat bonus + rank-100 cost + name.
    const sortSelect = relicPicker.locator('.dp-sort select');
    const expectedStatFirst = RELICS.slice().sort((a, b) => a.statBonus.localeCompare(b.statBonus) || a.name.localeCompare(b.name) || a.id.localeCompare(b.id))[0].id;
    await sortSelect.selectOption('stat-asc');
    await page.waitForFunction((id) => document.querySelector('.dp.wb-dock-picker .dp-list .dp-row')?.getAttribute('data-id') === id, expectedStatFirst, { timeout: 3000 });
    const statSortedFirst = await relicPicker.locator('.dp-list .dp-row').first().getAttribute('data-id');
    await sortSelect.selectOption('cost-asc');
    await page.waitForFunction((id) => document.querySelector('.dp.wb-dock-picker .dp-list .dp-row')?.getAttribute('data-id') === id, sortedRelicIds[0], { timeout: 3000 });
    const costSortedFirst = await relicPicker.locator('.dp-list .dp-row').first().getAttribute('data-id');
    await sortSelect.selectOption('name-asc');
    await page.waitForTimeout(150);
    await page.waitForFunction((id) => document.querySelector('.dp.wb-dock-picker .dp-list .dp-row')?.getAttribute('data-id') === id, sortedRelicIds[0], { timeout: 3000 });
    assert(statSortedFirst === expectedStatFirst && costSortedFirst === sortedRelicIds[0], `Relic sorts reorder rows by stat bonus (${statSortedFirst}) and rank-100 cost tie-name (${costSortedFirst})`);
    // Claims search: source terms narrow to claims matches; selecting a free Relic + Use & next adds it.
    const relicSearch = relicPicker.locator('.dp-search input');
    await relicSearch.fill('post-game');
    await page.waitForFunction((n) => (document.querySelector('.dp-count')?.textContent || '').includes(`${n} matches`) && document.querySelectorAll('.dp.wb-dock-picker .dp-list .dp-row').length === n, RELICS.length, { timeout: 3000 });
    await relicSearch.fill('Amalgam post-game');
    await page.waitForFunction(() => document.querySelectorAll('.dp.wb-dock-picker .dp-list .dp-row').length === 1 && document.querySelector('.dp.wb-dock-picker .dp-list .dp-row')?.getAttribute('data-id') === 'relic:amalgam', null, { timeout: 3000 });
    const claimsHit = await relicPicker.evaluate((root) => ({
      count: (root.querySelector('.dp-count')?.textContent || '').replace(/\s+/g, ' ').trim(),
      rows: Array.from(root.querySelectorAll('.dp-list .dp-row')).map((r) => r.getAttribute('data-id')),
    }));
    assert(/1 match/.test(claimsHit.count) && claimsHit.rows.join('|') === 'relic:amalgam', `Relic search matches claim/source text (post-game + name): ${JSON.stringify(claimsHit)}`);
    const amalgamRow = relicPicker.locator('.dp-list .dp-row[data-id="relic:amalgam"]');
    await amalgamRow.click();
    await page.waitForTimeout(200);
    const selectedRelicPreview = await relicPicker.evaluate((root) => ({
      name: (root.querySelector('.dp-preview.is-relic .dp-preview-name')?.textContent || '').trim(),
      cost: (root.querySelector('.dp-preview.is-relic .dp-cost')?.textContent || '').trim(),
      rankCount: root.querySelectorAll('.dp-preview.is-relic [data-relic-rank]').length,
    }));
    assert(selectedRelicPreview.name === 'Amalgam' && /^R10 · [\d,]+ Piety$/.test(selectedRelicPreview.cost) && selectedRelicPreview.rankCount === 10, `Selected Relic preview pins Amalgam rank-10 cost + 10 ranks: ${JSON.stringify(selectedRelicPreview)}`);
    await relicPicker.locator('.dp-use-next').click();
    await waitStored(page, buildId, "Array.isArray(b.relics) && b.relics.length === 2 && b.relics[1].relicId === 'relic:amalgam' && b.relics[1].bearer === 1 && b.relics[1].rank === 10");
    await page.waitForTimeout(250);
    const afterNextBanner = await relicPicker.evaluate((root) => ({
      open: !!document.querySelector('.dp.wb-dock-picker[data-picker-kind="teamRelic"]'),
      banner: (root.querySelector('.wb-relic-pick-banner')?.textContent || '').replace(/\s+/g, ' ').trim(),
      useNext: !!root.querySelector('.dp-use-next'),
    }));
    const useNextToast = norm(await page.locator('.wb-toast').innerText());
    assert(afterNextBanner.open && afterNextBanner.useNext && afterNextBanner.banner.includes('default bearer: Slot 03 — Asura Blooddrinker') && useNextToast.includes('Added Relic Amalgam — Slot 02 — Diamond Paragon. Next: Slot 03 — Asura Blooddrinker.'), `Use & next advances to next free slot, keeps picker open + updates banner/toast: ${JSON.stringify({ ...afterNextBanner, toast: useNextToast })}`);
    assert((await page.locator('.wb-toast-undo').count()) === 1, 'Use & next toast offers an Undo action for the added Relic');
    await page.locator('.wb-toast-undo').click();
    await waitStored(page, buildId, 'Array.isArray(b.relics) && b.relics.length === 1 && b.relics[0].bearer === 0');
    await page.waitForTimeout(200);
    assert((await page.locator('.dp.wb-dock-picker[data-picker-kind="teamRelic"]').count()) === 1, 'One Undo step removes the Use & next Relic and keeps the picker open');
    await page.locator('.dp-back').click();
    await page.waitForSelector('.dp.wb-dock-picker', { state: 'detached' });
    await page.waitForSelector('.wb-insp-focus[data-box-focus="relics"]', { timeout: 4000 });
    // Add a second Relic via Use so both bearer selects annotate/disable occupied slots.
    await rosterRowClick(page, 1);
    await page.waitForTimeout(200);
    await page.locator('.wb-box[data-box="relics"] .wb-box-main').click();
    await page.waitForSelector('.wb-insp-focus[data-box-focus="relics"]');
    await page.locator('.wb-insp-focus button', { hasText: 'Add Relic' }).click();
    await page.waitForSelector('.dp.wb-dock-picker[data-picker-kind="teamRelic"]');
    await page.locator('.dp.wb-dock-picker .dp-search input').fill('Arbiter');
    await page.waitForFunction(() => document.querySelectorAll('.dp.wb-dock-picker .dp-list .dp-row').length === 1 && document.querySelector('.dp.wb-dock-picker .dp-list .dp-row')?.getAttribute('data-id') === 'relic:arbiter', null, { timeout: 3000 });
    await page.locator('.dp.wb-dock-picker .dp-list .dp-row[data-id="relic:arbiter"]').click();
    await page.waitForTimeout(200);
    await page.locator('.dp.wb-dock-picker .dp-use').click();
    await page.waitForSelector('.dp.wb-dock-picker', { state: 'detached' });
    await waitStored(page, buildId, "Array.isArray(b.relics) && b.relics.length === 2 && b.relics[1].relicId === 'relic:arbiter' && b.relics[1].bearer === 1 && b.relics[1].rank === 10");
    await page.waitForSelector('.wb-insp-focus[data-box-focus="relics"]');
    await page.waitForTimeout(250);
    const bearerMatrix = await page.evaluate(() => Array.from(document.querySelectorAll('.wb-insp-focus[data-box-focus="relics"] .teamw-relic')).map((card) => {
      const sel = card.querySelector('select');
      return {
        name: (card.querySelector('.teamw-relic-id h4')?.textContent || '').trim(),
        options: sel ? Array.from(sel.options).map((o) => ({ value: o.value, text: (o.textContent || '').trim(), disabled: o.disabled })) : [],
        conflict: (card.querySelector('.wb-relic-bearer-conflict')?.textContent || '').replace(/\s+/g, ' ').trim(),
      };
    }));
    const cardOne = bearerMatrix.find((c) => c.name === '5740-NG');
    const cardTwo = bearerMatrix.find((c) => c.name === 'Arbiter');
    const cardOneOptOne = cardOne?.options.find((o) => o.value === '1');
    const cardOneOptZero = cardOne?.options.find((o) => o.value === '0');
    const cardTwoOptZero = cardTwo?.options.find((o) => o.value === '0');
    const cardTwoOptOne = cardTwo?.options.find((o) => o.value === '1');
    assert(!!cardOne && !!cardTwo && cardOneOptOne?.disabled === true && /has Arbiter/.test(cardOneOptOne?.text || '') && cardOneOptZero?.disabled === false && cardTwoOptZero?.disabled === true && /has 5740-NG/.test(cardTwoOptZero?.text || '') && cardTwoOptOne?.disabled === false && !cardOne.conflict && !cardTwo.conflict, `Relic card Bearer selects annotate + disable slots holding another Relic (own bearer enabled): ${JSON.stringify({ cardOne, cardTwo })}`);
    await page.locator('.wb-insp-focus button[aria-label="Remove Arbiter"]').click();
    await waitStored(page, buildId, 'Array.isArray(b.relics) && b.relics.length === 1 && b.relics[0].relicId === "relic:5740-ng" && b.relics[0].bearer === 0');
    await page.waitForTimeout(200);
    assert((await page.locator('.wb-insp-focus .teamw-relic').count()) === 1, 'Removing the second Relic restores the baseline relic plan');
    await rosterRowClick(page, 0);
    await page.waitForTimeout(200);

    await page.locator('.wb-box[data-box="cards"] .wb-box-main').click();
    await page.waitForSelector('.wb-insp-focus[data-box-focus="cards"]');
    await page.waitForTimeout(150);
    assert((await page.locator('.wb-insp-focus .teamw-card-set').count()) >= 1 && (await page.locator('.wb-insp-focus button', { hasText: 'Add Card' }).count()) === 1, 'Cards box opens targeted card sets + Add Card in Inspector');

    await page.locator('.wb-box[data-box="guilds"] .wb-box-main').click();
    await page.waitForSelector('.wb-insp-focus[data-box-focus="guilds"]');
    await page.waitForTimeout(150);
    assert((await page.locator('.wb-insp-focus .teamw-guild').count()) === 5 && (await page.locator('.wb-insp-focus button', { hasText: 'Max to 50' }).count()) === 1, 'Guilds box opens all guilds + Max to 50 in Inspector');

    const macrosBoxText = norm(await page.locator('.wb-box[data-box="macros"]').innerText());
    assert(/No macros saved/.test(macrosBoxText) && !/planning reference only/i.test(macrosBoxText) && !/Plan verbatim/i.test(macrosBoxText) && (await page.locator('.wb-box[data-box="macros"] button').count()) === 1, `Macros box summarizes saved macros with lean copy and no inline Add macro button: ${macrosBoxText.slice(0, 140)}`);
    await page.locator('.wb-box[data-box="macros"] .wb-box-main').click();
    await page.waitForSelector('.wb-insp-focus[data-box-focus="macros"]');
    await page.waitForTimeout(150);
    const macroFocusText = norm(await page.locator('.wb-insp-focus').innerText());
    const addMacroBtn = page.locator('.wb-insp-focus button', { hasText: 'Add macro' });
    assert(/Planning only; Atlas does not run macros\./.test(macroFocusText) && /In-game guide \(5 pages, verbatim\)/.test(macroFocusText) && /0 \/ 24 saved/.test(macroFocusText) && (await addMacroBtn.count()) === 1, `Macros box opens the planning-reference Macro builder with Add macro in Inspector: ${macroFocusText.slice(0, 180)}`);
    await addMacroBtn.click();
    await waitStored(page, buildId, 'Array.isArray(b.macros) && b.macros.length === 1');
    await page.waitForTimeout(200);
    assert((await page.locator('.wb-insp-focus .wbm-macro-row').count()) === 1 && /1 \/ 24 saved/.test(norm(await page.locator('.wb-insp-focus').innerText())), 'Add macro in Inspector saves a macro on the build');
    await page.keyboard.press('Control+z');
    await waitStored(page, buildId, '!Array.isArray(b.macros) || b.macros.length === 0');
    await page.waitForTimeout(200);

    const notesBox = page.locator('.wb-box[data-box="notes"]');
    assert((await notesBox.locator('.notefield-input').count()) === 0 && norm(await notesBox.innerText()).includes(MAIN_BUILD.notes), 'Build notes box shows a text preview only (no inline NoteField)');
    await notesBox.locator('.wb-box-main').click();
    await page.waitForSelector('.wb-insp-focus[data-box-focus="notes"]');
    await page.waitForTimeout(150);
    const notesFocusText = norm(await page.locator('.wb-insp-focus').innerText());
    const noteChips = (await page.locator('.wb-insp-focus .wbxd-shortcut-row .chip').allInnerTexts()).map(norm);
    assert((await page.locator('.wb-insp-focus .notefield-input').inputValue()) === MAIN_BUILD.notes && noteChips.join('|') === 'Artifact|Nether|Gems|Relics|Cards|Guilds' && /item notes/i.test(notesFocusText) && /playbook \+ submit/i.test(notesFocusText), `Build notes box opens its Inspector editor + 6 item-note shortcuts: ${noteChips.join(' | ')}`);
    await page.locator('.wb-insp-focus .notefield-input').fill('Smoke build notes v4.5');
    await waitStored(page, buildId, 'b.notes === "Smoke build notes v4.5"');
    assert(norm(await notesBox.innerText()).includes('Smoke build notes v4.5'), 'build notes written in Inspector update the box text preview');
    await page.locator('.wb-insp-focus .notefield-input').fill(MAIN_BUILD.notes);
    await waitStored(page, buildId, `b.notes === ${JSON.stringify(MAIN_BUILD.notes)}`);
    await page.locator('.wb-insp-back').click();
    await page.waitForTimeout(150);

    // Acquisition expanded: Farm board default (route cards, full-build shopping list, Copy menu, filters, route bulk)
    // + Route command toggle (phase-first route map, Next up, Unknown group, per-phase bulk Undo) + reset-on-copy prompt.
    await page.locator(`.build-nav-tab[href="#/build/${MAIN_BUILD.id}/acquisition"]`).click();
    await page.waitForSelector('.acq-page .acq-panel');
    await page.waitForTimeout(300);
    assert(new URL(page.url()).hash === `#/build/${MAIN_BUILD.id}/acquisition` && (await page.locator('.build-nav-tab.is-active').innerText()).trim() === 'Acquisition' && (await page.locator('.acq-page-title').innerText()) === 'Acquisition', 'Acquisition is a top workspace rail route with its own page');
    const acqPanel = page.locator('.acq-panel');
    const acqCountText = norm(await acqPanel.locator('.acq-progress-count').innerText());
    const acqTotalMatch = acqCountText.match(/^0\s*\/\s*(\d+)\s+done$/);
    assert(acqTotalMatch, `Acquisition progress starts at 0/total done: ${acqCountText}`);
    const acqTotal = Number(acqTotalMatch[1]);
    const viewButtons = await acqPanel.locator('[data-acq-view]').evaluateAll((els) => els.map((el) => ({ id: el.getAttribute('data-acq-view'), pressed: el.getAttribute('aria-pressed'), text: (el.textContent || '').trim() })));
    assert(viewButtons.length === 2 && viewButtons.map((v) => v.id).join('|') === 'farm|route' && viewButtons[0].pressed === 'true' && viewButtons[1].pressed === 'false' && viewButtons[0].text.includes('Farm board') && viewButtons[1].text.includes('Route command'), `Acquisition opens on the Farm board view by default with a Farm/Route toggle: ${JSON.stringify(viewButtons)}`);
    assert((await acqPanel.locator('.acq-farm').count()) === 1 && (await acqPanel.locator('.acq-route').count()) === 0, 'Farm board is the default view (Route command not mounted)');
    assert(acqTotal >= 10 && (await acqPanel.getAttribute('aria-label')) === 'Acquisition checklist' && /0%/.test(norm(await acqPanel.locator('.acq-progress-pct').innerText())) && (await acqPanel.locator('[role="progressbar"]').count()) === 1, `Acquisition page shows done/total ${acqTotal}, 0%, progressbar`);
    const acqSub = norm(await acqPanel.locator('.acq-progress-sub').innerText());
    const unknownMatch = acqSub.match(/(\d+)\s+no-source/);
    assert(unknownMatch && /Saved with this build/.test(acqSub) && /\d+ left/.test(acqSub) && !/unknown/i.test(acqSub), `Acquisition summary summarizes saved-with-build, left and no-source counts: ${acqSub}`);
    const acqUnknownCount = Number(unknownMatch[1]);
    assert((await acqPanel.locator('.acq-task').count()) === acqTotal && (await acqPanel.locator('.acq-details').count()) === acqTotal && (await acqPanel.locator('.acq-source').count()) >= 1, 'Farm board renders every task with How to get & sources + aggregate source labels');
    assert((await acqPanel.locator('[data-acq-nextup], [data-acq-unknown-group]').count()) === 0, 'Next up spotlight + Unknown group belong to Route command only (absent in Farm default)');
    assert((await acqPanel.locator('input[aria-label="Search acquisition items"]').count()) === 1 && (await acqPanel.locator('.acq-reset').isDisabled()) && (await acqPanel.locator('[data-acq-playbook-link]').first().getAttribute('href')) === `#/build/${MAIN_BUILD.id}/playbook` && (await acqPanel.locator('[data-acq-print]').getAttribute('href')) === `#/build/${MAIN_BUILD.id}/playbook`, 'Acquisition exposes search, disabled Reset when empty plus Playbook/Print links');
    // Farm board: summary strip, route-stage/budget/category sidebar, route cards, dashed Unknown card, full-width shopping list + Copy menu.
    const farmInfo = await acqPanel.evaluate((el) => ({
      summary: (el.querySelector('.acq-summary')?.innerText || '').replace(/\s+/g, ' ').trim(),
      stages: Array.from(el.querySelectorAll('[data-stage-filter]')).map((b) => b.getAttribute('data-stage-filter')),
      routeCards: Array.from(el.querySelectorAll('[data-acq-route-card]')).map((c) => ({ id: c.getAttribute('data-acq-route-card'), unknown: c.classList.contains('is-unknown'), text: (c.querySelector('.acq-route-card-title h3')?.textContent || '').trim() })),
      unknownCard: (() => { const c = el.querySelector('[data-acq-route-card="unknown"]'); return c ? { cls: c.className, text: (c.innerText || '').replace(/\s+/g, ' ').trim(), tasks: c.querySelectorAll('.acq-task').length, copyUnknown: c.querySelectorAll('[data-acq-copy-direct="unknown"]').length } : null; })(),
      shopping: (() => { const s = el.querySelector('.acq-shopping-card'); return s ? { text: (s.innerText || '').replace(/\s+/g, ' ').trim(), copy: s.querySelectorAll('[data-acq-copy-direct]').length } : null; })(),
      copyMenu: el.querySelectorAll('[data-acq-copy-menu]').length,
      resultCount: (el.querySelector('[data-acq-result]')?.textContent || '').trim(),
      categoryRows: el.querySelectorAll('[data-acq-cat-row]').length,
      budget: !!el.querySelector('[aria-label="Build budget"]'),
      byCategory: !!el.querySelector('[aria-label="Progress by category"]'),
    }));
    assert(farmInfo.summary.includes('Farm run board') && /missing · \d+ routes/.test(farmInfo.summary) && /no-source left/.test(farmInfo.summary) && /No source recorded/.test(farmInfo.summary) && !/unknown/i.test(farmInfo.summary) && /Saved with this build/.test(farmInfo.summary), `Farm board summary strip shows missing/routes/no-source/saved chips: ${farmInfo.summary.slice(0, 220)}`);
    assert(farmInfo.stages.length >= 2 && farmInfo.budget && farmInfo.byCategory && farmInfo.categoryRows >= 2 && /not tick-adjusted/i.test(norm(await acqPanel.locator('[aria-label="Build budget"]').innerText())), `Farm board sidebar has route stages, full-build budget + category bars: ${JSON.stringify({ stages: farmInfo.stages, categoryRows: farmInfo.categoryRows })}`);
    assert(farmInfo.routeCards.length >= 2 && farmInfo.routeCards.some((c) => c.id !== 'unknown') && farmInfo.unknownCard && /is-unknown/.test(farmInfo.unknownCard.cls) && farmInfo.unknownCard.tasks === acqUnknownCount && farmInfo.unknownCard.copyUnknown === 1 && /No sources recorded — track manually/i.test(farmInfo.unknownCard.text) && /Copy no-source list/.test(farmInfo.unknownCard.text) && !/Unknown sources/i.test(farmInfo.unknownCard.text), `Farm board renders source-route cards + dashed No source recorded card (${acqUnknownCount} no-source) with Copy no-source list: ${JSON.stringify(farmInfo.routeCards.slice(0, 4))} / ${JSON.stringify(farmInfo.unknownCard)}`);
    assert(farmInfo.shopping && /Shopping list/.test(farmInfo.shopping.text) && /full build/i.test(farmInfo.shopping.text) && /not reduced by ticks/i.test(farmInfo.shopping.text) && farmInfo.shopping.copy >= 4, `Farm board shows the full-width full-build Shopping list explicitly not tick-adjusted: ${JSON.stringify(farmInfo.shopping).slice(0, 260)}`);
    assert(farmInfo.copyMenu === 1 && /Showing \d+ of \d+ items/.test(farmInfo.resultCount), `Farm board exposes the Copy menu + result count: ${farmInfo.resultCount}`);
    const farmStateChips = await acqPanel.locator('[data-acq-state-filter]').evaluateAll((els) => els.map((el) => ({ state: el.getAttribute('data-acq-state-filter'), active: el.classList.contains('is-active'), text: (el.textContent || '').replace(/\s+/g, ' ').trim() })));
    assert(farmStateChips.map((c) => c.state).join('|') === 'all|missing|done|unknown' && farmStateChips.find((c) => c.state === 'all')?.active && farmStateChips.find((c) => c.state === 'all')?.text === `All ${acqTotal}` && farmStateChips.find((c) => c.state === 'unknown')?.text === `No source ${acqUnknownCount}` && !farmStateChips.some((c) => /Unknown/.test(c.text)), `Farm state chips All/Missing/Done/No source with real counts (no public Unknown wording): ${JSON.stringify(farmStateChips)}`);
    assert((await acqPanel.locator('select[aria-label="Filter acquisition by category"]').count()) === 1 && (await acqPanel.locator('select[aria-label="Filter acquisition by source"]').count()) === 1, 'Farm board exposes category + source selects');
    await acqPanel.locator('input[aria-label="Search acquisition items"]').fill('zzz-no-such-item');
    await page.waitForTimeout(200);
    assert((await acqPanel.locator('.acq-task').count()) === 0 && /No acquisition items match these filters/.test(norm(await acqPanel.innerText())), 'Farm search filters the checklist with a no-match state');
    await acqPanel.locator('.acq-clear-filters.acq-clear-btn').click();
    await page.waitForTimeout(200);
    assert((await acqPanel.locator('.acq-task').count()) === acqTotal && /Showing \d+ of \d+ items/.test(norm(await acqPanel.locator('[data-acq-result]').innerText())), 'Clear search & filters restores every Farm task + result count');
    await acqPanel.locator('[data-stage-filter]').first().click();
    await page.waitForTimeout(200);
    const stageFilteredCount = await acqPanel.locator('.acq-task').count();
    assert(stageFilteredCount > 0 && stageFilteredCount < acqTotal && /Stage: /.test(norm(await acqPanel.locator('.acq-subfilters').innerText())), `Farm stage filter narrows tasks (${stageFilteredCount}/${acqTotal})`);
    await acqPanel.locator('[data-stage-all]').click();
    await page.waitForTimeout(200);
    assert((await acqPanel.locator('.acq-task').count()) === acqTotal, 'Show all phases clears the Farm stage filter');
    // Farm route bulk Mark route done -> completed-last ordering + Show done -> exact previous-tick Undo.
    const farmRouteCard = acqPanel.locator('[data-acq-route-card]:not([data-acq-route-card="unknown"])').first();
    const farmRouteId = await farmRouteCard.getAttribute('data-acq-route-card');
    const farmRouteTaskIds = await farmRouteCard.locator('.acq-task').evaluateAll((els) => els.map((el) => el.getAttribute('data-acq-id')));
    assert(farmRouteTaskIds.length >= 1, `Farm first route card contains tasks (${farmRouteTaskIds.length})`);
    await farmRouteCard.locator('[data-acq-route-bulk="done"]').click();
    await page.waitForTimeout(300);
    await waitStored(page, buildId, `Array.isArray(b.acquisitionDone) && b.acquisitionDone.length === ${farmRouteTaskIds.length}`);
    const farmDoneStored = await readStoredBuild(page, buildId);
    assert([...farmRouteTaskIds].sort().join('|') === [...(farmDoneStored.acquisitionDone || [])].sort().join('|'), 'Farm Mark route done ticks every task in the route and saves exact ids');
    assert(/Undo: .*done/i.test(await acqPanel.locator('[data-acq-undo]').getAttribute('aria-label') || ''), 'Farm route bulk exposes labeled Undo');
    const orderAfterRouteDone = await acqPanel.locator('.acq-board-grid [data-acq-route-card]').evaluateAll((els) => els.map((el) => el.getAttribute('data-acq-route-card')));
    const routeCardCompleteLast = orderAfterRouteDone[orderAfterRouteDone.length - 1] === farmRouteId && (await acqPanel.locator(`[data-acq-route-card="${farmRouteId}"]`).evaluate((el) => el.classList.contains('is-complete')));
    const showDoneBtn = acqPanel.locator(`[data-acq-route-show-done="${farmRouteId}"]`);
    const doneHiddenBeforeShow = (await showDoneBtn.count()) === 1 && /Show done \(/.test(norm(await showDoneBtn.innerText())) && (await acqPanel.locator(`[data-acq-route-card="${farmRouteId}"] .acq-task.is-done`).first().isHidden());
    if (await showDoneBtn.count()) {
      await showDoneBtn.click();
      await page.waitForTimeout(150);
    }
    assert(routeCardCompleteLast && doneHiddenBeforeShow && (await acqPanel.locator(`[data-acq-route-card="${farmRouteId}"] .acq-task.is-done`).first().isVisible()) && /Hide done \(/.test(norm(await showDoneBtn.innerText())), `completed route renders last with Complete state + Show done (n) reveal: ${orderAfterRouteDone.join(', ')}`);
    await acqPanel.locator('[data-acq-undo]').click();
    await page.waitForTimeout(300);
    await waitStored(page, buildId, 'b.acquisitionDone === undefined || b.acquisitionDone.length === 0');
    assert((await acqPanel.locator('.acq-progress-count').innerText()).includes(`0/${acqTotal}`), 'Farm route bulk Undo restores the exact previous tick set');
    // Farm Copy menu -> Copy remaining (locked plaintext format) + direct unknown copy.
    await acqPanel.locator('[data-acq-copy-menu]').click();
    await page.waitForSelector('[data-acq-copy-menu-item="remaining"]');
    const copyMenuItems = await acqPanel.locator('[data-acq-copy-menu-item]').allInnerTexts();
    const copyMenuJoined = copyMenuItems.map((t) => norm(t).split(' ').slice(0, 4).join(' '));
    assert(copyMenuItems.length === 4 && copyMenuItems[0].includes('Copy remaining') && copyMenuItems[1].includes('Copy shopping list') && copyMenuItems[2].includes('Copy by farm route') && copyMenuItems[3].includes('Copy no-source list'), `Copy menu lists Remaining default / Shopping list / By farm route / Copy no-source list: ${copyMenuJoined.join(' | ')}`);
    await acqPanel.locator('[data-acq-copy-menu-item="remaining"]').click();
    await page.waitForTimeout(250);
    const farmClipboard = await page.evaluate(() => navigator.clipboard.readText());
    assert(farmClipboard.startsWith(`${MAIN_BUILD.name} — Acquisition remaining (${acqTotal}/${acqTotal} left)`) && /- .+ · (?:Game|Wiki|Game \+ Wiki|No source recorded)/.test(farmClipboard) && /· No source recorded/.test(farmClipboard) && !/· Unknown/.test(farmClipboard) && !/TODO/.test(farmClipboard), `Farm Copy remaining writes plaintext buildName — Acquisition remaining (N/M left) + phase blocks using No source recorded labels: ${farmClipboard.slice(0, 140)}`);
    assert(/Copied \d+ remaining items?/.test(norm(await acqPanel.locator('.acq-copy-status').innerText())), `Farm Copy remaining reports status: ${norm(await acqPanel.locator('.acq-copy-status').innerText())}`);
    // Switch to Route command view (persists in localStorage) and run the phase-first checks.
    await acqPanel.locator('[data-acq-view="route"]').click();
    await page.waitForSelector('.acq-page .acq-panel .acq-route');
    await page.waitForTimeout(300);
    const acqViewPrefs = await readStorageJson(page, `atlas.acquisition.ui.${encodeURIComponent(buildId)}.v1`);
    assert(acqViewPrefs && acqViewPrefs.view === 'route' && (await acqPanel.locator('[data-acq-view="route"]').getAttribute('aria-pressed')) === 'true', `Route command toggle persists view in atlas.acquisition.ui.<id>.v1: ${JSON.stringify(acqViewPrefs && { view: acqViewPrefs.view })}`);
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('.acq-page .acq-panel .acq-route');
    await page.waitForTimeout(350);
    assert((await page.locator('.acq-panel [data-acq-view="route"]').getAttribute('aria-pressed')) === 'true' && (await page.locator('[data-acq-nextup]').count()) === 1, 'Route command view persists after reload');
    const acqSubRoute = norm(await acqPanel.locator('.acq-progress-sub').innerText());
    assert(/Saved with this build/.test(acqSubRoute) && /\d+ left/.test(acqSubRoute) && /no-source/.test(acqSubRoute) && !/unknown/i.test(acqSubRoute), `Route command header summarizes progress/left/no-source: ${acqSubRoute}`);
    const acqPhaseSections = await acqPanel.locator('[data-acq-phase-section]').evaluateAll((els) => els.map((el) => el.getAttribute('data-acq-phase-section')));
    const acqRouteNodes = await acqPanel.locator('[data-acq-route-node]').evaluateAll((els) => els.map((el) => el.getAttribute('data-acq-route-node')));
    assert(acqPhaseSections.length >= 2 && acqRouteNodes.join('|') === acqPhaseSections.join('|'), `Route command phase sections and route-map nodes match in route order: ${acqRouteNodes.join(', ')}`);
    assert((await acqPanel.locator('.acq-bulk-done').count()) === acqPhaseSections.length && (await acqPanel.locator('.acq-bulk-clear').count()) === acqPhaseSections.length && (await acqPanel.locator('.acq-bulk-clear:disabled').count()) === acqPhaseSections.length, 'every Route phase offers Mark done + disabled Clear bulk actions when nothing is ticked');
    assert((await acqPanel.locator('.acq-route-summary, .acq-toggle-done').count()) === 0 && !/Hide done/i.test(norm(await acqPanel.innerText())), 'legacy route summary + Hide done toggle are removed');
    const acqUnknownGroup = acqPanel.locator('[data-acq-unknown-group]');
    const acqUnknownGroupText = norm(await acqUnknownGroup.innerText());
    assert(acqUnknownCount >= 1 && (await acqUnknownGroup.count()) === 1 && /No source recorded/i.test(acqUnknownGroupText) && /No sources recorded — track manually/i.test(acqUnknownGroupText) && /Copy no-source list/i.test(acqUnknownGroupText) && !/Unknown/i.test(acqUnknownGroupText), `claim-less items live in the dashed No source recorded group (${acqUnknownCount} no-source)`);
    assert((await acqUnknownGroup.locator('.acq-task').count()) === acqUnknownCount && (await acqUnknownGroup.locator('.acq-task[data-acq-source="Unknown"]').count()) === acqUnknownCount && /0 claims?/.test(norm(await acqUnknownGroup.locator('.acq-claim-count').first().innerText())), 'No source group rows keep internal Unknown data source + 0 claims');
    assert((await acqUnknownGroup.locator('.acq-task .acq-source').first().innerText()).trim() === 'No source recorded' && !/Unknown/.test(norm(await acqUnknownGroup.locator('.acq-task').first().innerText())), 'No source group rows show the public "No source recorded" label');
    assert((await acqPanel.locator('.acq-task').count()) === acqTotal, 'Route command renders every task (phase sections + No source recorded group)');
    const firstTaskId = await acqPanel.locator('.acq-task').first().getAttribute('data-acq-id');
    const nextUpInfo = await acqPanel.locator('[data-acq-nextup]').evaluate((el) => ({ id: el.getAttribute('data-acq-nextup'), text: (el.textContent || '').replace(/\s+/g, ' ').trim() }));
    assert(nextUpInfo.id === firstTaskId && /Next up/.test(nextUpInfo.text), `Next up points at the first missing task in route order: ${JSON.stringify(nextUpInfo).slice(0, 160)}`);
    assert((await acqPanel.locator('[data-acq-queue-task]').count()) >= 1, 'Route command shows the next-in-route-order queue');
    await acqPanel.locator('[data-acq-route-filter]').first().click();
    await page.waitForTimeout(200);
    const routeFilterCount = await acqPanel.locator('.acq-task').count();
    assert(routeFilterCount > 0 && routeFilterCount < acqTotal && (await acqPanel.locator('.acq-clear-filters').count()) === 1, `Where to find rail filter narrows Route tasks (${routeFilterCount}/${acqTotal})`);
    await acqPanel.locator('.acq-clear-filters').first().click();
    await page.waitForTimeout(200);
    assert((await acqPanel.locator('.acq-task').count()) === acqTotal, 'Clear filters restores every Route task');
    const acqCollapsePhase = acqPhaseSections[0];
    const acqCollapseBtn = acqPanel.locator(`[data-acq-phase-collapse="${acqCollapsePhase}"]`);
    const beforeCollapsed = await acqCollapseBtn.getAttribute('aria-expanded');
    await acqCollapseBtn.click();
    await page.waitForTimeout(200);
    const afterCollapsed = await acqCollapseBtn.getAttribute('aria-expanded');
    const collapsedPrefs = await readStorageJson(page, `atlas.acquisition.ui.${encodeURIComponent(buildId)}.v1`);
    assert(beforeCollapsed !== afterCollapsed && collapsedPrefs && collapsedPrefs.phaseCollapsed && typeof collapsedPrefs.phaseCollapsed[acqCollapsePhase] === 'boolean', `phase collapse persists in atlas.acquisition.ui.<id>.v1: ${JSON.stringify(collapsedPrefs && collapsedPrefs.phaseCollapsed)}`);
    await acqCollapseBtn.click();
    await page.waitForTimeout(150);
    const copyRemainingBtn = acqPanel.locator('[data-acq-copy-menu]');
    assert(!(await copyRemainingBtn.isDisabled()), 'Copy menu is enabled while items are missing');
    await acqPanel.locator('.acq-check').first().click();
    await waitStored(page, buildId, `Array.isArray(b.acquisitionDone) && b.acquisitionDone.length === 1 && b.acquisitionDone[0] === ${JSON.stringify(firstTaskId)}`);
    await page.waitForTimeout(200);
    assert(norm(await acqPanel.locator('.acq-progress-count').innerText()).includes(`1/${acqTotal}`) && (await acqPanel.locator('.acq-task.is-done').count()) === 1 && (await acqPanel.locator('.acq-task.is-done').getAttribute('data-acq-id')) === firstTaskId, 'ticking a task updates progress and saves the stable id on Build.acquisitionDone');
    const nextUpAfter = await acqPanel.locator('[data-acq-nextup]').getAttribute('data-acq-nextup');
    assert(nextUpAfter && nextUpAfter !== firstTaskId, `Next up advances after ticking the first task: ${nextUpAfter}`);
    assert((await acqPanel.locator('[data-acq-undo]').count()) === 1 && /Ticked /.test(await acqPanel.locator('.acq-undo-label').innerText()), 'single tick exposes a labeled one-step Undo');
    await copyRemainingBtn.click();
    await page.waitForSelector('[data-acq-copy-menu-item="remaining"]');
    await acqPanel.locator('[data-acq-copy-menu-item="remaining"]').click();
    await page.waitForTimeout(250);
    const acqClipboard = await page.evaluate(() => navigator.clipboard.readText());
    assert(acqClipboard.startsWith(`${MAIN_BUILD.name} — Acquisition remaining (${acqTotal - 1}/${acqTotal} left)`) && /- .+ · (?:Game|Wiki|Game \+ Wiki|No source recorded)/.test(acqClipboard) && /· No source recorded/.test(acqClipboard) && !/· Unknown/.test(acqClipboard) && !/TODO/.test(acqClipboard), `Copy remaining writes plaintext buildName — Acquisition remaining (N/M left) + phase blocks using No source recorded labels: ${acqClipboard.slice(0, 140)}`);
    assert(/Copied 1 remaining item|Copied \d+ remaining items/.test(norm(await acqPanel.locator('.acq-copy-status').innerText())), `Copy remaining reports status: ${norm(await acqPanel.locator('.acq-copy-status').innerText())}`);
    await acqPanel.locator('input[aria-label="Search acquisition items"]').fill('zzz-no-such-item');
    await page.waitForTimeout(200);
    assert((await acqPanel.locator('.acq-task').count()) === 0 && /No acquisition items match these filters/.test(norm(await acqPanel.innerText())), 'search filters the unified checklist with a no-match state');
    await acqPanel.locator('.acq-clear-filters.acq-clear-btn').click();
    await page.waitForTimeout(200);
    assert((await acqPanel.locator('.acq-task').count()) === acqTotal, 'Clear search & filters restores all tasks');
    await acqPanel.locator('[data-acq-state-filter="done"]').click();
    await page.waitForTimeout(200);
    assert((await acqPanel.locator('.acq-task').count()) === 1 && (await acqPanel.locator('.acq-task.is-done').count()) === 1, 'Done state chip shows only ticked tasks');
    await acqPanel.locator('[data-acq-state-filter="missing"]').click();
    await page.waitForTimeout(200);
    assert((await acqPanel.locator('.acq-task').count()) === acqTotal - 1, 'Missing state chip hides ticked tasks');
    await acqPanel.locator('[data-acq-state-filter="unknown"]').click();
    await page.waitForTimeout(200);
    assert((await acqPanel.locator('.acq-task').count()) === acqUnknownCount && (await acqPanel.locator('.acq-task[data-acq-source="Unknown"]').count()) === acqUnknownCount && !/Unknown/.test(norm(await acqPanel.locator('[data-acq-state-filter="unknown"]').innerText())) && /^No source\b/.test(norm(await acqPanel.locator('[data-acq-state-filter="unknown"]').innerText())), 'No source state chip shows only claim-less tasks with public No source label');
    await acqPanel.locator('[data-acq-state-filter="all"]').click();
    await page.waitForTimeout(200);
    const acqCategorySelect = acqPanel.locator('select[aria-label="Filter acquisition by category"]');
    const firstCategoryValue = await acqCategorySelect.locator('option').nth(1).getAttribute('value');
    await acqCategorySelect.selectOption(String(firstCategoryValue));
    await page.waitForTimeout(200);
    const catTaskCount = await acqPanel.locator('.acq-task').count();
    assert(catTaskCount > 0 && catTaskCount < acqTotal, `category select narrows tasks (${catTaskCount}/${acqTotal})`);
    await acqCategorySelect.selectOption('all');
    await page.waitForTimeout(200);
    assert((await acqPanel.locator('.acq-task').count()) === acqTotal, 'category select All restores every task');
    const acqSourceSelect = acqPanel.locator('select[aria-label="Filter acquisition by source"]');
    if (acqUnknownCount > 0) {
      await acqSourceSelect.selectOption('unknown');
      await page.waitForTimeout(200);
      const sourceOptText = ((await acqPanel.locator('select[aria-label="Filter acquisition by source"] option[value="unknown"]').textContent()) || '').trim();
      const sourceTaskCount = await acqPanel.locator('.acq-task').count();
      assert(sourceTaskCount === acqUnknownCount && /^No source(?: \(\d+\))?$/.test(sourceOptText) && !/Unknown/.test(sourceOptText), `source select (No source) filters to claim-less tasks: count=${sourceTaskCount}/${acqUnknownCount} opt="${sourceOptText}"`);
      await acqSourceSelect.selectOption('all');
      await page.waitForTimeout(200);
      assert((await acqPanel.locator('.acq-task').count()) === acqTotal, 'source select All restores every task');
    }
    // Per-phase bulk Mark done / Clear with exact single-step Undo.
    const firstPhase = acqPhaseSections[0];
    const firstPhaseTasks = await acqPanel.locator(`[data-acq-phase-section="${firstPhase}"] .acq-task`).evaluateAll((els) => els.map((el) => el.getAttribute('data-acq-id')));
    assert(firstPhaseTasks.length >= 1, `first phase contains tasks (${firstPhaseTasks.length})`);
    await acqPanel.locator(`[data-acq-phase-section="${firstPhase}"] .acq-bulk-done`).click();
    await page.waitForTimeout(250);
    await waitStored(page, buildId, `Array.isArray(b.acquisitionDone) && b.acquisitionDone.length === ${firstPhaseTasks.length}`);
    const phaseDoneStored = await readStoredBuild(page, buildId);
    assert([...firstPhaseTasks].sort().join('|') === [...(phaseDoneStored.acquisitionDone || [])].sort().join('|'), 'Mark done ticks every task in the phase and saves exact ids');
    assert(norm(await acqPanel.locator('.acq-progress-count').innerText()).includes(`${firstPhaseTasks.length}/${acqTotal}`) && (await acqPanel.locator(`[data-acq-route-node="${firstPhase}"]`).evaluate((el) => el.classList.contains('is-done'))) && /Undo: .* done/i.test(await acqPanel.locator('[data-acq-undo]').getAttribute('aria-label') || ''), 'Mark done updates progress, route node and labels Undo');
    await acqPanel.locator('[data-acq-undo]').click();
    await page.waitForTimeout(250);
    await waitStored(page, buildId, `Array.isArray(b.acquisitionDone) && b.acquisitionDone.length === 1 && b.acquisitionDone[0] === ${JSON.stringify(firstTaskId)}`);
    assert(norm(await acqPanel.locator('.acq-progress-count').innerText()).includes(`1/${acqTotal}`), 'Undo restores the exact previous tick set after Mark done');
    await acqPanel.locator(`[data-acq-phase-section="${firstPhase}"] .acq-bulk-clear`).click();
    await page.waitForTimeout(250);
    await waitStored(page, buildId, 'b.acquisitionDone === undefined || b.acquisitionDone.length === 0');
    assert(norm(await acqPanel.locator('.acq-progress-count').innerText()).includes(`0/${acqTotal}`) && /Undo: Cleared /i.test(await acqPanel.locator('[data-acq-undo]').getAttribute('aria-label') || ''), 'Clear phase removes its ticks and labels Undo');
    await acqPanel.locator('[data-acq-undo]').click();
    await page.waitForTimeout(250);
    await waitStored(page, buildId, `Array.isArray(b.acquisitionDone) && b.acquisitionDone.length === 1 && b.acquisitionDone[0] === ${JSON.stringify(firstTaskId)}`);
    assert(norm(await acqPanel.locator('.acq-progress-count').innerText()).includes(`1/${acqTotal}`), 'Undo restores the exact tick set after Clear phase');
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('.acq-page .acq-panel');
    await page.waitForTimeout(350);
    assert((await page.locator('.acq-panel .acq-progress-count').innerText()).includes(`1/${acqTotal}`) && (await page.locator('.acq-task.is-done').count()) === 1, 'Acquisition ticks restore after reload');
    await page.locator('.acq-task[data-acq-category="relic"] .acq-check').first().evaluate((el) => el.click());
    await waitStored(page, buildId, 'Array.isArray(b.acquisitionDone) && b.acquisitionDone.length === 2');
    await page.waitForTimeout(200);
    assert((await page.locator('.acq-panel .acq-progress-count').innerText()).includes(`2/${acqTotal}`) && (await page.locator('.acq-task.is-done').count()) === 2 && (await page.locator('.acq-task[data-acq-category="relic"].is-done').count()) === 1, 'second tick (Relics task) updates progress to 2/total');
    // Copy prompt on duplicate from the Workbench Build actions menu (Cancel / Reset progress / Keep progress).
    const seedCountBeforeCopy = (await readStoredBuilds(page)).length;
    await gotoRoute(page, `/build/${MAIN_BUILD.id}`);
    await page.waitForSelector('.wb-head');
    await waitSaved(page);
    await page.locator('.wb-head-more-btn').click();
    await page.locator('.wb-head-more-pop .wb-head-more-item', { hasText: 'Duplicate build' }).click();
    await page.waitForSelector('.acq-copy-modal');
    const copyPromptText = norm(await page.locator('.acq-copy-modal').innerText());
    assert(/Copy build with acquisition progress\?/i.test(copyPromptText) && /has 2 acquisition items ticked/.test(copyPromptText) && (await page.locator('.acq-copy-cancel').count()) === 1 && (await page.locator('.acq-copy-reset').count()) === 1 && (await page.locator('.acq-copy-keep').count()) === 1, `Duplicate with ticks opens the Reset/Keep/Cancel copy prompt: ${copyPromptText}`);
    await page.locator('.acq-copy-cancel').click();
    await page.waitForSelector('.acq-copy-modal', { state: 'detached' });
    assert((await readStoredBuilds(page)).length === seedCountBeforeCopy && new URL(page.url()).hash === `#/build/${MAIN_BUILD.id}`, 'Cancel on the copy prompt creates no copy');
    await page.locator('.wb-head-more-btn').click();
    await page.locator('.wb-head-more-pop .wb-head-more-item', { hasText: 'Duplicate build' }).click();
    await page.waitForSelector('.acq-copy-modal');
    await page.locator('.acq-copy-reset').click();
    await page.waitForFunction((prevId) => !location.hash.startsWith(`#/build/${prevId}`), MAIN_BUILD.id, { timeout: 6000 });
    await page.waitForSelector('.wb-head');
    await waitSaved(page);
    const afterResetStored = await waitStoredList(page, (l) => l.length === seedCountBeforeCopy + 1, 'reset copy saved');
    const resetCopy = afterResetStored.find((b) => b.name.includes('(copy)'));
    assert(afterResetStored.length === seedCountBeforeCopy + 1 && !!resetCopy && (resetCopy.acquisitionDone === undefined || resetCopy.acquisitionDone.length === 0), 'Reset progress copy starts with no ticks');
    await gotoRoute(page, `/build/${MAIN_BUILD.id}`);
    await page.waitForSelector('.wb-head');
    await waitSaved(page);
    await page.locator('.wb-head-more-btn').click();
    await page.locator('.wb-head-more-pop .wb-head-more-item', { hasText: 'Duplicate build' }).click();
    await page.waitForSelector('.acq-copy-modal');
    await page.locator('.acq-copy-keep').click();
    await page.waitForFunction((prevId) => !location.hash.startsWith(`#/build/${prevId}`), MAIN_BUILD.id, { timeout: 6000 });
    await page.waitForSelector('.wb-head');
    await waitSaved(page);
    const afterKeepStored = await waitStoredList(page, (l) => l.length === seedCountBeforeCopy + 2, 'keep copy saved');
    const keepCopy = afterKeepStored.find((b) => b.name.includes('(copy)') && Array.isArray(b.acquisitionDone) && b.acquisitionDone.length === 2);
    assert(afterKeepStored.length === seedCountBeforeCopy + 2 && !!keepCopy && keepCopy.id !== MAIN_BUILD.id, 'Keep progress copy carries the same two ticks');
    await gotoRoute(page, `/build/${MAIN_BUILD.id}/acquisition`);
    await page.waitForSelector('.acq-page .acq-panel');
    await page.waitForTimeout(250);
    // v4.5: box grid renders no acquisition mirror badges; scoped progress shows in the Inspector focus bar.
    await page.locator(`.build-nav-tab[href="#/build/${MAIN_BUILD.id}"]`).click();
    await page.waitForSelector('.wb-row');
    await page.waitForTimeout(300);
    assert((await page.locator('.wb-box-acq').count()) === 0 && !/Acquisition checklist:/.test(norm(await page.locator('.teamw').innerText())), 'Sheet boxes drop acquisition mirror badges');
    await page.locator('.wb-box[data-box="relics"] .wb-box-main').click();
    await page.waitForSelector('.wb-insp-focus[data-box-focus="relics"] .wb-insp-acq');
    await page.waitForTimeout(150);
    const relicsAcqLabel = await page.locator('.wb-insp-focus .wb-insp-acq').getAttribute('aria-label');
    assert(/^Acquisition checklist for this box: 1 of 1 done$/.test(relicsAcqLabel || ''), `Inspector focus bar shows scoped acquisition progress for the opened box: ${relicsAcqLabel}`);
    await page.goto(`${BASE}#/build/${MAIN_BUILD.id}/acquisition`, { waitUntil: 'networkidle' });
    await page.waitForSelector('.acq-page .acq-panel');
    await page.waitForTimeout(250);
    await page.locator('.acq-panel .acq-reset').click();
    await page.waitForSelector('.acq-reset-confirm');
    const confirmText = norm(await page.locator('.acq-reset-confirm').innerText());
    assert(/Clear 2 ticks\?/.test(confirmText) && (await page.locator('.acq-reset-confirm .acq-reset-yes').count()) === 1, `Reset asks for confirmation before clearing ticks: ${confirmText}`);
    await page.locator('.acq-reset-confirm .acq-reset-yes').click();
    await page.waitForTimeout(300);
    await waitStored(page, buildId, 'b.acquisitionDone === undefined || b.acquisitionDone.length === 0');
    assert((await page.locator('.acq-panel .acq-progress-count').innerText()).includes(`0/${acqTotal}`) && (await page.locator('.acq-task.is-done').count()) === 0 && (await page.locator('.acq-panel .acq-reset').isDisabled()) && /Undo: Reset progress/i.test(await page.locator('[data-acq-undo]').getAttribute('aria-label') || ''), 'Confirm reset clears all Acquisition ticks back to 0/total and exposes Undo');
    await page.locator('[data-acq-undo]').click();
    await page.waitForTimeout(300);
    await waitStored(page, buildId, 'Array.isArray(b.acquisitionDone) && b.acquisitionDone.length === 2');
    assert((await page.locator('.acq-panel .acq-progress-count').innerText()).includes(`2/${acqTotal}`), 'Undo restores the two ticks after confirmed Reset');
    await page.locator('.acq-panel .acq-reset').click();
    await page.waitForSelector('.acq-reset-confirm');
    await page.locator('.acq-reset-confirm .acq-reset-yes').click();
    await page.waitForTimeout(300);
    await waitStored(page, buildId, 'b.acquisitionDone === undefined || b.acquisitionDone.length === 0');
    assert((await page.locator('.acq-panel .acq-progress-count').innerText()).includes(`0/${acqTotal}`), 'Reset again clears ticks back to 0/total');
    // Legacy Sheet acquisition query canonicalizes to the top-rail route.
    await gotoRoute(page, `/build/${MAIN_BUILD.id}?tab=acquisition`);
    await page.waitForSelector('.acq-page .acq-panel');
    assert(new URL(page.url()).hash === `#/build/${MAIN_BUILD.id}/acquisition`, 'legacy Sheet ?tab=acquisition redirects to the top-rail Acquisition page');

    // Spell Gem capacity from real perks/traits (Animator + Animatus + Gray Matter rank 3 + Nether 1 = 7), overflow + quick remove + Undo, perk-aware advice.
    await gotoRoute(page, `/build/${GEM_BUILD.id}`);
    await page.waitForSelector('.wb-row');
    await page.waitForTimeout(400);
    // v5.1 Option D gear micro-rail on GEM_BUILD: slot 0 has all four kinds (relic → artifact → nether on → 7 gems), slot 1 has artifact + 3 gems.
    const optionDGems = await page.evaluate(() => {
      const collect = (idx) => {
        const row = document.querySelector(`.wb-row[data-slot-index="${idx}"]`);
        const gear = row?.querySelector('.wb-row-gear');
        return {
          hasGear: !!gear,
          labels: Array.from(gear?.querySelectorAll('button.wb-gear-badge') ?? []).map((btn) => btn.getAttribute('aria-label') || ''),
          classes: Array.from(gear?.querySelectorAll('button.wb-gear-badge') ?? []).map((btn) => Array.from(btn.classList).filter((c) => /^is-(relic|artifact|nether-on|nether-off|gems)$/.test(c)).join(' ')),
          counts: Array.from(gear?.querySelectorAll('.wb-gear-count') ?? []).map((el) => (el.textContent || '').trim()),
        };
      };
      const row0 = document.querySelector('.wb-row[data-slot-index="0"]');
      return {
        markers: document.querySelectorAll('.wb-row-markers, .wb-marker').length,
        idx: document.querySelectorAll('.wb-row-idx').length,
        badges: document.querySelectorAll('.wb-roster .c-badge, .wb-roster .c-badge-slot, .wb-roster .c-badge-count').length,
        nativeTitles: document.querySelectorAll('.wb-roster [title]').length,
        row0GearNested: row0?.querySelectorAll('.wb-row-creature button, .wb-row-creature .info-tip').length ?? -1,
        spriteClean: row0?.querySelectorAll('.wb-row-sprite-wrap .info-tip, .wb-row-sprite-wrap button, .wb-row-sprite-wrap .c-badge').length ?? -1,
        row0: collect(0),
        row1: collect(1),
      };
    });
    const gemRow1Gems = GEM_BUILD.party[1].gems.filter((g) => !!g.spellId).length;
    assert(optionDGems.markers === 0 && optionDGems.idx === 0 && optionDGems.badges === 0 && optionDGems.nativeTitles === 0 && optionDGems.row0GearNested === 0 && optionDGems.spriteClean === 0 && optionDGems.row0.hasGear && optionDGems.row1.hasGear, `Option D roster removes slot index/right markers/sprite badges + keeps gear InfoTips as siblings on GEM_BUILD: ${JSON.stringify({ ...optionDGems, row0: undefined, row1: undefined })}`);
    assert(optionDGems.row0.labels.join('|') === `Relic bearer — ${RELICS[0].name}|Artifact planned|Nether blueprint on — entries planned|7 Spell Gems socketed` && optionDGems.row0.classes.join('|') === 'is-relic|is-artifact|is-nether-on|is-gems' && optionDGems.row0.counts.join(',') === '7', `Option D slot 1 renders four gear-rail cells in kind order (relic, artifact, nether on, gems count 7): ${JSON.stringify(optionDGems.row0)}`);
    const expectedRow1Labels = gemRow1Gems > 0 ? `Artifact planned|${gemRow1Gems} Spell Gem${gemRow1Gems > 1 ? 's' : ''} socketed` : 'Artifact planned';
    const expectedRow1Counts = gemRow1Gems > 0 ? String(gemRow1Gems) : '';
    assert(optionDGems.row1.labels.join('|') === expectedRow1Labels && optionDGems.row1.counts.join(',') === expectedRow1Counts, `Option D slot 2 renders artifact + gem count cells without a nether cell: ${JSON.stringify(optionDGems.row1)}`);
    const netherBadge = page.locator('.wb-row[data-slot-index="0"] .wb-gear-badge.is-nether-on');
    await netherBadge.click();
    await page.waitForSelector('.info-tip-pop[data-variant="tooltip"]', { timeout: 4000 });
    const badgeTipText = norm(await page.locator('.info-tip-pop[data-variant="tooltip"]').last().innerText());
    assert(badgeTipText === 'Nether blueprint on — entries planned' && (await page.locator('.wb-dock-picker').count()) === 0 && (await page.locator('.wb-row.is-selected[data-slot-index="0"]').count()) === 1, `Option D gear cell is a real InfoTip tap target (no picker opened, row selection unchanged): ${badgeTipText}`);
    await page.keyboard.press('Escape');
    await page.waitForSelector('.info-tip-pop', { state: 'detached' });
    await page.mouse.move(700, 500);
    await page.waitForTimeout(150);
    await page.locator('.wb-box[data-box="gems"] .wb-box-main').click();
    await page.waitForSelector('.wb-insp-focus[data-box-focus="gems"] .wb-gems-explain');
    await page.waitForTimeout(200);
    const gemExplain = norm(await page.locator('.wb-gems-explain').innerText());
    assert(/7 Spell Gem slots/.test(gemExplain) && /3 base/.test(gemExplain) && /\+1 Nether Stone/.test(gemExplain) && /\+3 Gray Matter \(Animator\)/.test(gemExplain) && (await page.locator('.wb-insp-focus .wb-gem').count()) === 7 && (await page.locator('.wb-insp-focus .wb-gem.is-over-capacity').count()) === 0, `Animatus capacity shows base + Nether + Gray Matter = 7 slots: ${gemExplain}`);
    // Gem editor SourceChip opens its sources in the shared InfoTip dialog.
    const gemSpellChip = page.locator('.wb-insp-focus .wb-gem .wb-source-trigger').first();
    await gemSpellChip.click();
    await page.waitForSelector('.info-tip-pop.wb-source-tip-pop .source-block', { timeout: 4000 });
    const gemChipPop = await page.locator('.wb-source-tip-pop .source-block').evaluate((el) => ({
      label: el.getAttribute('data-source-label'),
      count: Number(el.getAttribute('data-source-count')),
      claims: el.querySelectorAll('.claim').length,
      subject: (el.querySelector('.source-block-subject')?.textContent || '').replace(/\s+/g, ' ').trim(),
    }));
    assert(gemChipPop.count >= 1 && gemChipPop.claims === gemChipPop.count && ['Game', 'Wiki', 'Game + Wiki'].includes(gemChipPop.label) && /Gem 1 spell/i.test(gemChipPop.subject), `Gem editor SourceChip InfoTip shows documented spell sources only (no public Unknown label): ${gemChipPop.subject} / ${gemChipPop.label} / ${gemChipPop.count}`);
    await page.keyboard.press('Escape');
    await page.waitForSelector('.wb-source-tip-pop', { state: 'detached' });
    await page.mouse.move(700, 500);
    await page.waitForTimeout(150);
    // Inline searchable multi-select gem-property combobox (first gem seeded tier 15 -> 3 open slots).
    const gem1 = page.locator('.wb-insp-focus .wb-gem').first();
    await gem1.locator('.wb-gem-props-acc .obs-acc-head').click();
    await page.waitForSelector('.wb-insp-focus .wb-gem .wb-gemp-combo[data-gem-prop-combobox="add"]');
    const addPropBtn = gem1.locator('[data-gem-prop-combobox="add"] button[role="combobox"]');
    assert(!(await addPropBtn.isDisabled()) && /Add property/.test(norm(await addPropBtn.innerText())), 'tier-15 gem exposes enabled Add property combobox trigger');
    await addPropBtn.click();
    const addPanel = gem1.locator('.wb-gemp-panel[data-gem-prop-panel="add"]');
    await addPanel.waitFor();
    assert((await addPanel.locator('.wb-gemp-panel-title').innerText()) === 'Gem 1 properties' && /All 3 property slots open/.test(norm(await addPanel.locator('.wb-gemp-panel-hint').innerText())), 'gem property panel shows title + capacity hint');
    assert((await addPanel.locator('.wb-gemp-group').count()) >= 5 && (await addPanel.locator('.wb-gemp-opt').count()) === 28, `gem property combobox groups families + all 28 properties (${await addPanel.locator('.wb-gemp-group').count()} groups)`);
    const propSearch = addPanel.locator('input[role="combobox"]');
    assert(await propSearch.evaluate((el) => document.activeElement === el), 'opening gem property combobox focuses its search input');
    await propSearch.fill('Magnetic');
    await page.waitForTimeout(200);
    assert((await addPanel.locator('.wb-gemp-opt').count()) === 1, 'gem property search narrows to one matching option');
    const magOpt = addPanel.locator('.wb-gemp-opt').first();
    assert((await magOpt.locator('.wb-gemp-opt-name').innerText()) === 'Magnetic' && /potency is increased by 15%/.test(norm(await magOpt.locator('.wb-gemp-opt-effect').innerText())), `option shows verbatim Magnetic effect: ${norm(await magOpt.innerText()).slice(0, 160)}`);
    await propSearch.press('Enter');
    await waitStored(page, GEM_BUILD.id, 'b.party[0].gems[0].propertyIds[0] === "gemprop:magnetic"');
    await page.waitForTimeout(200);
    assert((await addPanel.count()) === 1 && (await addPanel.locator('.wb-gemp-opt[disabled]').count()) >= 1, 'Enter adds property, keeps panel open for multi-add and disables the picked property');
    assert(await propSearch.evaluate((el) => document.activeElement === el), 'multi-add keeps keyboard focus in the property search');
    assert((await gem1.locator('.wb-gemp-chip').count()) === 1 && /P1/.test(norm(await gem1.locator('.wb-gemp-chip').innerText())) && /Magnetic/.test(norm(await gem1.locator('.wb-gemp-chip').innerText())), 'selected property appears as a visual P1 chip');
    await propSearch.fill('Generous');
    await page.waitForTimeout(200);
    await propSearch.press('Enter');
    await waitStored(page, GEM_BUILD.id, 'b.party[0].gems[0].propertyIds[1] === "gemprop:shared"');
    await page.waitForTimeout(200);
    assert((await gem1.locator('.wb-gemp-chip').count()) === 2 && (await addPanel.count()) === 1, 'second Enter adds another property chip into the next open slot');
    await propSearch.press('Escape');
    await page.waitForTimeout(150);
    assert((await addPanel.count()) === 0 && await addPropBtn.evaluate((el) => document.activeElement === el), 'Escape closes the combobox and restores focus to its trigger');
    await page.keyboard.press('Control+z');
    await waitStored(page, GEM_BUILD.id, 'b.party[0].gems[0].propertyIds[0] === "gemprop:magnetic" && b.party[0].gems[0].propertyIds[1] === null');
    await page.waitForTimeout(200);
    assert((await gem1.locator('.wb-gemp-chip').count()) === 1, 'one Undo removes one property pick');
    await gem1.locator('[data-gem-prop-combobox="change"] button[role="combobox"]').first().click();
    const changePanel = gem1.locator('.wb-gemp-panel[data-gem-prop-panel="change"]');
    await changePanel.waitFor();
    const changeSearch = changePanel.locator('input[role="combobox"]');
    await changeSearch.fill('Potency');
    await page.waitForTimeout(200);
    const firstEnabled = changePanel.locator('.wb-gemp-opt:not([disabled])').first();
    assert((await firstEnabled.count()) === 1, 'change combobox lists enabled replacement properties');
    await firstEnabled.click();
    await waitStored(page, GEM_BUILD.id, '!!b.party[0].gems[0].propertyIds[0] && b.party[0].gems[0].propertyIds[0] !== "gemprop:magnetic"');
    await page.waitForTimeout(200);
    assert((await changePanel.count()) === 0 && !/Magnetic/.test(norm(await gem1.locator('.wb-gemp-chip').innerText())), 'Change picks a new property, closes the panel and updates the P1 chip');
    assert(/Potency/.test(norm(await gem1.locator('.wb-prop-text').first().innerText())) || norm(await gem1.locator('.wb-prop-text').first().innerText()).length > 20, 'chosen property row shows its resolved effect text');
    await page.locator('.wb-dock-tab', { hasText: 'Checks' }).click();
    await page.waitForTimeout(300);
    const checksScopes = norm(await page.locator('.wb-check-filters').first().innerText());
    assert(/\bBuild\b/.test(checksScopes) && !/\bTeam\b/.test(checksScopes), `Checks scope filter reads Build (no Team): ${checksScopes}`);
    const checksClean = norm(await page.locator('.wb-dock-body').innerText());
    assert(!/Spell Gems listed, but only/.test(checksClean) && !/choose.*fusion partner/i.test(checksClean) && !/fusion partner/i.test(checksClean), `GEM_BUILD Checks has no gem overflow or bogus fusion-partner warning: ${checksClean.slice(0, 200)}`);
    await page.locator('.wb-dock-tab', { hasText: 'Advisor' }).click();
    await page.waitForSelector('.wb-dock-body [data-advisor-fingerprint]', { timeout: 8000 });
    await page.waitForTimeout(250);
    const advScopes = norm(await page.locator('.adv-filters').first().innerText());
    assert(/Build/.test(advScopes) && !/\bTeam\b/.test(advScopes), `Advisor scope filter reads Build (no Team): ${advScopes}`);
    const advClean = norm(await page.locator('.wb-dock-body').innerText());
    assert(!/choose.*fusion partner/i.test(advClean) && !/Fix fusion setup/i.test(advClean) && !/\bTeam\b/.test(advClean), 'Animatus/Endowment gets no bogus choose-fusion warning in Advisor');
    // v5.1 Advisor triage feed: stat chips, 3 top cards, grouped/compact rows, expandable details,
    // category toggle, dismiss/restore; old flat dashboard chrome is gone.
    const advTriage = await page.evaluate(() => {
      const body = document.querySelector('.wb-dock-body');
      const q = (s) => Array.from(body?.querySelectorAll(s) ?? []);
      const topCards = q('[data-advisor-top="true"]');
      const group = body?.querySelector('[data-advisor-group="true"]');
      const groupToggle = group?.querySelector('.adv-group-toggle');
      return {
        chips: q('.adv-stat-chip').map((el) => ({
          cls: el.className, text: (el.innerText || '').replace(/\s+/g, ' ').trim(), aria: el.getAttribute('aria-label') || '', pressed: el.getAttribute('aria-pressed'),
        })),
        topCards: topCards.length,
        topTitles: topCards.map((c) => (c.querySelector('.adv-title')?.textContent || '').trim()),
        topHasPrimary: topCards.every((c) => !!c.querySelector('.adv-action')),
        topHasDismiss: topCards.every((c) => !!c.querySelector('.adv-dismiss')),
        topHasToggle: topCards.every((c) => !!c.querySelector('.adv-details-toggle')),
        topPanelsHidden: topCards.every((c) => c.querySelector('.adv-details-panel')?.hidden === true),
        topSection: !!body?.querySelector('[data-advisor-section="top"]'),
        moreSection: !!body?.querySelector('[data-advisor-section="more"]'),
        groups: q('[data-advisor-group="true"]').length,
        rows: q('[data-advisor-row="true"]').length,
        groupToggleExpanded: groupToggle?.getAttribute('aria-expanded'),
        groupPanelHidden: group?.querySelector('.adv-group-panel')?.hidden,
        oldChrome: q('.adv-stats, .adv-stat, .adv-priority, .adv-foot, .adv-why').length,
        filters: (body?.querySelector('.adv-filters')?.innerText || '').replace(/\s+/g, ' ').trim(),
      };
    });
    assert(advTriage.chips.length === 3 && advTriage.chips.every((c) => /\badv-stat-chip\b/.test(c.cls) && /^\d+ (FIX|IMPROVE|VERIFY)$/.test(c.text) && /toggle visibility$/i.test(c.aria) && c.pressed === 'true') && advTriage.filters.includes('All') && advTriage.filters.includes('This slot') && advTriage.filters.includes('Build') && advTriage.filters.includes('High') && advTriage.filters.includes('Modeled'), `Advisor triage shows 3 find/fix/improve stat chips + filters: ${JSON.stringify(advTriage.chips)}`);
    assert(advTriage.topSection && advTriage.moreSection && advTriage.topCards === 3 && advTriage.topTitles.every((t) => t.length > 0) && advTriage.topHasPrimary && advTriage.topHasDismiss && advTriage.topHasToggle && advTriage.topPanelsHidden && advTriage.groups >= 1 && advTriage.rows >= 1 && advTriage.groupToggleExpanded === 'false' && advTriage.groupPanelHidden === true && advTriage.oldChrome === 0, `Advisor triage renders 3 top-priority cards (collapsed details) + grouped compact rows and removes old adv-stats/priority/foot/why chrome: ${JSON.stringify({ ...advTriage, chips: undefined })}`);
    // Category chip toggles visibility (verify rows/group hide + restore).
    const verifyChip = page.locator('.adv-stat-chip.is-verify');
    assert((await verifyChip.getAttribute('aria-pressed')) === 'true', 'Verify category chip starts pressed/visible');
    await verifyChip.click();
    await page.waitForTimeout(250);
    const verifyOff = await page.evaluate(() => ({
      pressed: document.querySelector('.adv-stat-chip.is-verify')?.getAttribute('aria-pressed'),
      off: !!document.querySelector('.adv-stat-chip.is-verify.is-off'),
      more: (document.querySelector('[data-advisor-section="more"]')?.innerText || '').replace(/\s+/g, ' '),
      rows: document.querySelectorAll('[data-advisor-row="true"]').length,
    }));
    assert(verifyOff.pressed === 'false' && verifyOff.off && !/Approx coverage/.test(verifyOff.more) && verifyOff.rows < advTriage.rows, `Advisor verify stat chip toggles verify items off: ${JSON.stringify({ ...verifyOff, more: verifyOff.more.slice(0, 120) })}`);
    await verifyChip.click();
    await page.waitForTimeout(250);
    assert((await verifyChip.getAttribute('aria-pressed')) === 'true' && !(await verifyChip.evaluate((el) => el.classList.contains('is-off'))) && (await page.locator('[data-advisor-row="true"]').count()) === advTriage.rows, 'Advisor verify stat chip restores verify items');
    // Top card details toggle expands WHY/evidence panel.
    const topCard = page.locator('[data-advisor-top="true"]').first();
    const topToggle = topCard.locator('.adv-details-toggle');
    await topToggle.click();
    await page.waitForTimeout(200);
    const topDetail = await topCard.evaluate((el) => ({
      expanded: el.querySelector('.adv-details-toggle')?.getAttribute('aria-expanded'),
      toggle: (el.querySelector('.adv-details-toggle')?.innerText || '').replace(/\s+/g, ' ').trim(),
      hidden: el.querySelector('.adv-details-panel')?.hidden,
      text: (el.querySelector('.adv-details-panel')?.innerText || '').replace(/\s+/g, ' ').slice(0, 320),
    }));
    assert(topDetail.expanded === 'true' && /Hide details/.test(topDetail.toggle) && topDetail.hidden === false && /WHY/i.test(topDetail.text), `Advisor top card details toggle expands the WHY/evidence panel: ${JSON.stringify(topDetail)}`);
    await topToggle.click();
    await page.waitForTimeout(150);
    // Group row expands to show its compact rows; row main expands details.
    const group = page.locator('[data-advisor-group="true"]').first();
    const groupCount = Number(await group.getAttribute('data-advisor-group-count'));
    await group.locator('.adv-group-toggle').click();
    await page.waitForTimeout(250);
    const groupOpen = await group.evaluate((el) => ({
      expanded: el.querySelector('.adv-group-toggle')?.getAttribute('aria-expanded'),
      hidden: el.querySelector('.adv-group-panel')?.hidden,
      h: Math.round(el.querySelector('.adv-group-panel')?.getBoundingClientRect().height || 0),
      rows: el.querySelectorAll('[data-advisor-row="true"]').length,
    }));
    assert(groupOpen.expanded === 'true' && groupOpen.hidden === false && groupOpen.h > 0 && groupOpen.rows === groupCount, `Advisor grouped rows expand to show ${groupCount} compact items: ${JSON.stringify(groupOpen)}`);
    const groupRow = group.locator('[data-advisor-row="true"]').first();
    await groupRow.locator('.adv-row-main').click();
    await page.waitForTimeout(200);
    const rowOpen = await groupRow.evaluate((el) => ({
      expanded: el.querySelector('.adv-row-main')?.getAttribute('aria-expanded'),
      hidden: el.querySelector('.adv-row-details')?.hidden,
      text: (el.querySelector('.adv-row-details')?.innerText || '').replace(/\s+/g, ' ').slice(0, 300),
      dismiss: !!el.querySelector('.adv-row-dismiss'),
    }));
    assert(rowOpen.expanded === 'true' && rowOpen.hidden === false && /WHY/i.test(rowOpen.text) && rowOpen.dismiss, `Advisor compact row expands inline details + dismiss action: ${JSON.stringify(rowOpen)}`);
    // Dismiss a direct row (persisted hash) and Show dismissed restores it.
    const directRow = page.locator('[data-advisor-section="more"] .adv-feed > li[data-advisor-row="true"]').first();
    const dismissedId = await directRow.getAttribute('data-advice-id');
    const dismissedHash = await directRow.getAttribute('data-evidence-hash');
    assert(!!dismissedId && !!dismissedHash, 'Advisor direct compact row identifies advice id + evidence hash');
    const rowsBeforeDismiss = await page.locator('[data-advisor-row="true"]').count();
    await directRow.locator('.adv-dismiss').click();
    await page.waitForFunction((id) => !document.querySelector(`[data-advice-id="${CSS.escape(id)}"]`), dismissedId, { timeout: 3000 });
    const dismissedKey = `atlas.advisor.dismissed.v1.${GEM_BUILD.id}`;
    const dismissedInfo = await page.evaluate((key) => ({
      note: (document.querySelector('.adv-dismissed-note')?.innerText || '').replace(/\s+/g, ' ').trim(),
      rows: document.querySelectorAll('[data-advisor-row="true"]').length,
      stored: localStorage.getItem(key),
    }), dismissedKey);
    assert(/1 dismissed\./.test(dismissedInfo.note) && /Show dismissed/.test(dismissedInfo.note) && dismissedInfo.rows === rowsBeforeDismiss - 1 && !!dismissedInfo.stored && dismissedInfo.stored.includes(dismissedHash), `Advisor dismiss removes the row, persists its evidence hash and shows the dismissed note: ${JSON.stringify({ ...dismissedInfo, stored: dismissedInfo.stored?.slice(0, 120) })}`);
    await page.locator('.adv-dismissed-note button').click();
    await page.waitForFunction((id) => !!document.querySelector(`[data-advice-id="${CSS.escape(id)}"]`) && !document.querySelector('.adv-dismissed-note'), dismissedId, { timeout: 3000 });
    assert((await page.locator('[data-advisor-row="true"]').count()) === rowsBeforeDismiss && (await readStorageJson(page, dismissedKey)) == null, 'Advisor Show dismissed restores the dismissed row and clears persisted dismissal');
    // Sources live on tooltips: full-slot hover card groups follow Artifact order stats → tricks → trait → spell → nether → gems.
    await page.mouse.move(700, 500);
    await page.waitForTimeout(200);
    await page.locator('.wb-row[data-slot-index="0"] .wb-row-creature').hover();
    await page.waitForSelector('.wb-peek[data-peek-kind="full"] .wb-peek-sources .source-block');
    const fullSourceGroups = await page.locator('.wb-peek .wb-peek-sources .source-block-group').evaluateAll((els) => els.map((el) => ({
      key: el.getAttribute('data-source-group'),
      role: (el.querySelector('.source-block-role')?.textContent || '').replace(/\s+/g, ' ').trim(),
      claims: el.querySelectorAll('.claim').length,
    })));
    const expectedSourceKeys = ['creature', 'trait-innate', 'stat-0', 'trick-0', 'artifact-trait', 'artifact-spell', 'nether-trait-0', 'nether-spell-0', 'gem-0-spell'];
    const sourceRoles = fullSourceGroups.map((g) => g.role.toLowerCase());
    const srcOrder = ['creature', 'innate trait', 'stat slot i', 'trick slot i', 'artifact trait slot', 'artifact spell slot', 'nether stone · trait 1', 'nether stone · spell 1'];
    assert(expectedSourceKeys.every((k, i) => fullSourceGroups[i]?.key === k) && fullSourceGroups.some((g) => g.key === 'gem-6-spell') && srcOrder.every((role, i) => sourceRoles[i] === role) && sourceRoles.some((r) => r.startsWith('gem ')) && fullSourceGroups.every((g) => g.claims >= 1), `full-slot tooltip SourcesBlock follows Artifact order stats → tricks → trait → spell → nether → gems (nether only while enabled): ${sourceRoles.slice(0, 12).join(' | ')}`);
    await page.keyboard.press('Escape');
    await page.waitForSelector('.wb-peek', { state: 'detached' });
    // Artifact + Nether editor SourceChips open grouped/claim sources via InfoTip popovers.
    await page.locator('.wb-box[data-box="artifact"] .wb-box-main').click();
    await page.waitForSelector('.wb-insp-focus[data-box-focus="artifact"] .wb-source-trigger');
    await page.waitForTimeout(200);
    assert((await page.locator('.wb-insp-focus .wb-source-trigger').count()) >= 4, 'Artifact editor exposes SourceChip triggers for artifact stat/trick/trait/spell slots');
    await page.locator('.wb-insp-focus .wb-source-trigger').first().click();
    await page.waitForSelector('.wb-source-tip-pop .source-block', { timeout: 4000 });
    const artChipText = norm(await page.locator('.wb-source-tip-pop .source-block').innerText());
    assert(/Stat Slot 1/i.test(artChipText) && (await page.locator('.wb-source-tip-pop .claim').count()) >= 1, `Artifact editor SourceChip InfoTip shows stat material sources: ${artChipText.slice(0, 120)}`);
    await page.keyboard.press('Escape');
    await page.waitForSelector('.wb-source-tip-pop', { state: 'detached' });
    await page.locator('.wb-insp-back').click();
    await page.waitForSelector('.wb-insp-focus', { state: 'detached' });
    await page.locator('.wb-box[data-box="nether"] .wb-box-main').click();
    await page.waitForSelector('.wb-insp-focus[data-box-focus="nether"] .wb-source-trigger');
    await page.waitForTimeout(200);
    assert((await page.locator('.wb-insp-focus .wb-source-trigger').count()) >= 2, 'Nether editor exposes SourceChip triggers for nether traits + spells');
    await page.locator('.wb-insp-focus .wb-source-trigger').first().click();
    await page.waitForSelector('.wb-source-tip-pop .source-block', { timeout: 4000 });
    const netherChipText = norm(await page.locator('.wb-source-tip-pop .source-block').innerText());
    assert(/Nether Stone trait 1/i.test(netherChipText) && /Flesh Rot/i.test(netherChipText) && (await page.locator('.wb-source-tip-pop .claim').count()) >= 1, `Nether editor SourceChip InfoTip shows nether trait sources: ${netherChipText.slice(0, 120)}`);
    await page.keyboard.press('Escape');
    await page.waitForSelector('.wb-source-tip-pop', { state: 'detached' });
    await page.locator('.wb-insp-back').click();
    await page.waitForSelector('.wb-insp-focus', { state: 'detached' });
    await page.locator('.wb-box[data-box="gems"] .wb-box-main').click();
    await page.waitForSelector('.wb-insp-focus[data-box-focus="gems"] .wb-gem');
    await page.waitForTimeout(200);
    await page.locator('.wb-insp-focus .wb-gem .wb-gem-act').first().click();
    await page.waitForTimeout(350);
    assert((await page.locator('.wb-insp-focus .wb-gem').count()) === 8 && (await page.locator('.wb-insp-focus .wb-gem.is-over-capacity').count()) === 1 && /over capacity/i.test(norm(await page.locator('.wb-insp-focus .wb-gem.is-over-capacity').innerText())) && /8 gems listed · 7 slots open\./i.test(norm(await page.locator('.wb-insp-focus .wb-hint.is-warn').first().innerText())), 'Duplicating a gem creates an overflow gem past the 7-slot capacity with lean warning');
    assert(/now lists 8 gems for 7 slots/.test(norm(await page.locator('.wb-toast').innerText())) && /Undo/.test(norm(await page.locator('.wb-toast').innerText())), `Quick duplicate toast reports overflow with Undo: ${norm(await page.locator('.wb-toast').innerText()).slice(0, 140)}`);
    await page.locator('.wb-dock-tab', { hasText: 'Checks' }).click();
    await page.waitForTimeout(300);
    const overflowChecks = norm(await page.locator('.wb-dock-body').innerText());
    assert(/8 Spell Gems listed, but only 7 slots are available/.test(overflowChecks) && /base 3; Nether Stone .* \+1, Gray Matter \(Animator\).* \+3/.test(overflowChecks), `Checks flags gem overflow with real capacity breakdown: ${overflowChecks.slice(0, 260)}`);
    await page.locator('.wb-box[data-box="gems"] .wb-box-main').click();
    await page.waitForSelector('.wb-insp-focus .wb-gem.is-over-capacity');
    await page.waitForTimeout(150);
    assert((await page.locator('.wb-insp-focus .wb-gem.is-over-capacity .wb-gem-remove').count()) === 1, 'Overflow gem exposes quick remove button');
    await page.locator('.wb-insp-focus .wb-gem.is-over-capacity .wb-gem-remove').first().click();
    await page.waitForTimeout(300);
    assert((await page.locator('.wb-insp-focus .wb-gem').count()) === 7 && (await page.locator('.wb-insp-focus .wb-gem.is-over-capacity').count()) === 0 && /Removed Gem 8 from Slot 01/.test(norm(await page.locator('.wb-toast').innerText())), 'Quick remove deletes the overflow gem back to 7 slots');
    await page.locator('.wb-toast-undo').click();
    await page.waitForTimeout(300);
    assert((await page.locator('.wb-insp-focus .wb-gem').count()) === 8 && (await page.locator('.wb-insp-focus .wb-gem.is-over-capacity').count()) === 1, 'Undo restores the quick-removed gem');

    // Perk-aware advice control: another creature with a real self-fusion error still gets fusion advice.
    await gotoRoute(page, `/build/${BAD_FUSION_BUILD.id}`);
    await page.waitForSelector('.wb-row');
    await page.waitForTimeout(350);
    await page.locator('.wb-dock-tab', { hasText: 'Checks' }).click();
    await page.waitForTimeout(300);
    const badChecks = norm(await page.locator('.wb-dock-body').innerText());
    assert(/Slot 2: a creature cannot be fused with itself/.test(badChecks) && /Choose fusion partner/.test(badChecks), 'Other creature self-fusion error still appears in Checks with Choose fusion partner');
    await page.locator('.wb-dock-tab', { hasText: 'Advisor' }).click();
    await page.waitForSelector('.wb-dock-body [data-advisor-fingerprint]', { timeout: 8000 });
    await page.waitForTimeout(250);
    const badAdvice = await page.evaluate(() => {
      const body = document.querySelector('.wb-dock-body');
      const top = body?.querySelector('[data-advisor-top="true"]');
      const pickerAction = top?.querySelector('.adv-action[data-action-kind="picker"]');
      return {
        topTitle: (top?.querySelector('.adv-title')?.textContent || '').trim(),
        topAction: (pickerAction?.textContent || '').replace(/—.*$/, '').trim(),
        pickerAction: !!pickerAction,
        text: (body?.innerText || '').replace(/\s+/g, ' '),
      };
    });
    assert(/Fix fusion setup in Slot 2/.test(badAdvice.topTitle) && /Choose fusion partner/.test(badAdvice.topAction) && badAdvice.pickerAction && /Slot 2: a creature cannot be fused with itself/.test(badAdvice.text), `Advisor triage top card still offers the fusion fix for another creature real fusion error: ${JSON.stringify({ topTitle: badAdvice.topTitle, topAction: badAdvice.topAction })}`);
    // Picker action opens the docked fusion picker; Back closes it without changing the build.
    await page.locator('[data-advisor-top="true"] .adv-action[data-action-kind="picker"]').first().click();
    await page.waitForSelector('.dp.wb-dock-picker');
    const badFusionPickerTitle = norm(await page.locator('.dp-title').innerText());
    assert(/Fusion partner/i.test(badFusionPickerTitle), `Advisor picker action opens the fusion picker: ${badFusionPickerTitle}`);
    await page.locator('.dp-back').click();
    await page.waitForSelector('.dp.wb-dock-picker', { state: 'detached' });

    // Trait no-stack warnings live in Inspector/Checks (not Synergy); trait context menu swaps cross-slot with Undo.
    await gotoRoute(page, `/build/${WARN_BUILD.id}`);
    await page.waitForSelector('.wb-row');
    await page.waitForTimeout(300);
    // v5.1 Option D: slot note FileText InfoTip sits at the END of the meta line (11px icon),
    // single primary-class rail, no slot index/old badges; sprite click still inspects.
    const warnRoster = await page.evaluate(() => {
      const row = document.querySelector('.wb-row[data-slot-index="0"]');
      const meta = row?.querySelector('.wb-row-meta');
      const noteBtn = meta?.querySelector('button.c-meta-note');
      const svg = noteBtn?.querySelector('svg');
      const rail = row?.querySelector('.wb-row-classrail');
      return {
        markers: document.querySelectorAll('.wb-row-markers, .wb-marker').length,
        idx: document.querySelectorAll('.wb-row-idx').length,
        badges: document.querySelectorAll('.wb-roster .c-badge, .wb-roster .c-badge-slot').length,
        titles: row ? row.querySelectorAll('[title]').length : -1,
        metaLastCls: meta && meta.children.length ? meta.children[meta.children.length - 1].className : '',
        noteLabel: noteBtn?.getAttribute('aria-label') || '',
        noteSvgW: svg?.getAttribute('width') || '',
        noteSvgH: svg?.getAttribute('height') || '',
        noteInMeta: !!noteBtn && !!meta && meta.contains(noteBtn),
        railCount: row?.querySelectorAll('.wb-row-classrail').length ?? -1,
        railSegs: row?.querySelectorAll('.wb-row-classrail-seg, .wb-row-classrail .is-fusion').length ?? -1,
        railStyle: rail?.getAttribute('style') || '',
        gearCells: row?.querySelectorAll('.wb-row-gear .wb-gear-cell').length ?? 0,
        metaText: (meta?.querySelector('.wb-row-meta-text')?.textContent || '').trim(),
      };
    });
    assert(warnRoster.markers === 0 && warnRoster.idx === 0 && warnRoster.badges === 0 && warnRoster.titles === 0 && warnRoster.noteInMeta && /wb-row-meta-note/.test(warnRoster.metaLastCls) && warnRoster.noteLabel === 'Slot note exists' && warnRoster.noteSvgW === '11' && warnRoster.noteSvgH === '11' && warnRoster.railCount === 1 && warnRoster.railSegs === 0 && /--class-/.test(warnRoster.railStyle) && warnRoster.gearCells >= 2 && /· RD \d+$/.test(warnRoster.metaText) && !/\b(?:Life|Chaos|Death)\b/.test(warnRoster.metaText), `Option D fused row keeps one primary-class rail (no fusion segment), gear rail, clean meta ending in an 11px slot-note InfoTip trigger (no idx/markers/badges/titles): ${JSON.stringify(warnRoster)}`);
    const warnSpriteBox = await page.locator('.wb-row[data-slot-index="2"] .wb-row-sprite-wrap').boundingBox();
    assert(!!warnSpriteBox, 'Option D row 2 sprite box is present');
    await page.mouse.click(warnSpriteBox.x + warnSpriteBox.width / 2, warnSpriteBox.y + warnSpriteBox.height / 2);
    await page.waitForTimeout(200);
    assert((await page.locator('.wb-row.is-selected[data-slot-index="2"]').count()) === 1 && /Abomination Brute/.test(norm(await page.locator('.wb-insp').innerText())), 'Option D clean-sprite overlay keeps the sprite/row click-inspect target working');
    await rosterRowClick(page, 0);
    await page.waitForTimeout(250);
    assert((await page.locator('.wb-synergy, .wb-syn-matrix').count()) === 0 && !/party synergy/i.test(norm(await page.locator('.wb-sheet').innerText())), 'Sheet has no Party synergy matrix on warning build');
    const warnInsp = norm(await page.locator('.wb-insp').innerText());
    assert(/does not stack/i.test(warnInsp) && /Diamond Attunement/.test(warnInsp), `Inspector marks the duplicate non-stacking trait: ${warnInsp.slice(0, 220)}`);
    assert(!/Averaged with the fusion partner|Base stats before fusion|base total|overrides baseline toggle/i.test(warnInsp), 'Inspector drops stat/personality prose sentences for fused slots');

    // v4.5 scoped hover cards: left creature block = full slot; Innate / Fused / Artifact tiles = their own scope only.
    await page.mouse.move(700, 500);
    await page.waitForTimeout(200);
    const peekTextFor = async (selector, kind) => {
      await page.locator(selector).hover();
      await page.waitForSelector(`.wb-peek[data-peek-kind="${kind}"]`);
      const text = norm(await page.locator('.wb-peek').evaluate((el) => {
        const clone = el.cloneNode(true);
        clone.querySelectorAll('.wb-peek-sources').forEach((node) => node.remove());
        return clone.textContent || '';
      }));
      const kickers = await page.locator('.wb-peek .wb-peek-k').evaluateAll((els) => els.map((el) => (el.textContent || '').replace(/\s+/g, ' ').trim()));
      const statsCount = await page.locator('.wb-peek-stats').count();
      const sources = await page.locator('.wb-peek .wb-peek-sources .source-block').evaluateAll((els) => (els.length ? {
        label: els[0].getAttribute('data-source-label'),
        count: Number(els[0].getAttribute('data-source-count')),
        keys: Array.from(els[0].querySelectorAll('.source-block-group')).map((g) => g.getAttribute('data-source-group')),
        roles: Array.from(els[0].querySelectorAll('.source-block-group .source-block-role')).map((r) => (r.textContent || '').replace(/\s+/g, ' ').trim()),
        titles: Array.from(els[0].querySelectorAll('.source-block-group .source-block-title')).map((t) => (t.textContent || '').trim()),
        claims: els[0].querySelectorAll('.claim').length,
        text: (els[0].textContent || '').replace(/\s+/g, ' ').trim(),
      } : null));
      await page.keyboard.press('Escape');
      await page.waitForSelector('.wb-peek', { state: 'detached', timeout: 3000 });
      return { text, kickers, statsCount, sources };
    };
    const fullPeek = await peekTextFor('.wb-row[data-slot-index="0"] .wb-row-creature', 'full');
    assert(fullPeek.kickers.join('|') === 'Personality|Innate trait|Fused trait · via Abomination Brute|Artifact|Spell Gems|Slot notes' && /Diamond Paragon/.test(fullPeek.text) && /Flesh Rot/.test(fullPeek.text) && /Abomination Brute/.test(fullPeek.text) && /Sword/.test(fullPeek.text) && /Diamond Attunement/.test(fullPeek.text) && /Peek slot note/.test(fullPeek.text) && fullPeek.statsCount === 1, `left creature-block hover card shows the full slot summary: ${fullPeek.kickers.join(' | ')}`);
    assert(fullPeek.sources && fullPeek.sources.keys.join('|') === 'creature|trait-innate|fusion|trait-fused|artifact-trait|gem-0-spell|gem-1-spell|gem-2-spell' && fullPeek.sources.claims === fullPeek.sources.count && fullPeek.sources.count >= 8 && ['Game', 'Wiki', 'Game + Wiki'].includes(fullPeek.sources.label) && !/\bUnknown\b/.test(fullPeek.sources.text) && /Abomination Brute/.test(fullPeek.sources.text) && /Flesh Rot/.test(fullPeek.sources.text) && /Diamond Attunement/.test(fullPeek.sources.text) && fullPeek.sources.keys.every((k) => !k.startsWith('nether-')), `full-slot hover card includes scoped documented sources for every slot entry (nether omitted while off, no Unknown): ${fullPeek.sources?.keys.join(' | ')}`);
    const innatePeek = await peekTextFor('.wb-row[data-slot-index="0"] .wb-tslot[data-trait-slot="innate"] .wb-tslot-main', 'innate');
    assert(innatePeek.kickers.join('|') === 'Personality|Innate trait' && /Diamond Paragon/.test(innatePeek.text) && /Diamond Attunement/.test(innatePeek.text) && !/Fused trait/.test(innatePeek.text) && !/Flesh Rot/.test(innatePeek.text) && !/Abomination Brute/.test(innatePeek.text) && !/Artifact · Slot/.test(innatePeek.text) && !/Sword/.test(innatePeek.text) && !/Slot notes/.test(innatePeek.text) && !/Peek slot note/.test(innatePeek.text) && innatePeek.statsCount === 1, `Innate tile hover card is scoped to the primary creature/innate trait only: ${innatePeek.kickers.join(' | ')}`);
    assert(innatePeek.sources && innatePeek.sources.keys.join('|') === 'creature|trait-innate' && innatePeek.sources.titles.join('|') === 'Diamond Paragon|Diamond Attunement' && innatePeek.sources.count >= 2, `Innate tooltip sources stay scoped to creature + innate trait (no fusion/artifact/gem/nether leakage): ${innatePeek.sources?.keys.join(' | ')}`);
    const fusedPeek = await peekTextFor('.wb-row[data-slot-index="0"] .wb-tslot[data-trait-slot="fused"] .wb-tslot-main', 'fused');
    assert(fusedPeek.kickers.join('|') === 'Fused trait' && /Abomination Brute/.test(fusedPeek.text) && /Flesh Rot/.test(fusedPeek.text) && !/Innate trait/.test(fusedPeek.text) && !/Diamond Attunement/.test(fusedPeek.text) && !/Artifact/.test(fusedPeek.text) && !/Personality/.test(fusedPeek.text) && !/Slot notes/.test(fusedPeek.text) && !/Peek slot note/.test(fusedPeek.text) && fusedPeek.statsCount === 1, `Fused tile hover card shows only the fusion partner + fused trait: ${fusedPeek.kickers.join(' | ')}`);
    assert(fusedPeek.sources && fusedPeek.sources.keys.join('|') === 'fusion|trait-fused' && fusedPeek.sources.titles.join('|') === 'Abomination Brute|Flesh Rot' && fusedPeek.sources.count >= 2, `Fused tooltip sources stay scoped to partner + fused trait: ${fusedPeek.sources?.keys.join(' | ')}`);
    const artifactPeek = await peekTextFor('.wb-row[data-slot-index="0"] .wb-tslot[data-trait-slot="artifact"] .wb-tslot-main', 'artifact');
    assert(artifactPeek.kickers.length === 0 && artifactPeek.statsCount === 0 && /Artifact · Slot 01/.test(artifactPeek.text) && /Sword · Tier 1/.test(artifactPeek.text) && /Diamond Attunement/.test(artifactPeek.text) && !/Fused trait/.test(artifactPeek.text) && !/Flesh Rot/.test(artifactPeek.text) && !/Abomination Brute/.test(artifactPeek.text) && !/Innate trait/.test(artifactPeek.text) && !/Personality/.test(artifactPeek.text) && !/Slot notes/.test(artifactPeek.text) && !/Peek slot note/.test(artifactPeek.text), `Artifact tile hover card shows only the artifact + artifact trait: ${artifactPeek.text.slice(0, 200)}`);
    assert(artifactPeek.sources && artifactPeek.sources.keys.join('|') === 'artifact-trait' && artifactPeek.sources.titles.join('|') === 'Diamond Attunement' && artifactPeek.sources.count >= 1, `Artifact tooltip sources stay scoped to artifact fields only: ${artifactPeek.sources?.keys.join(' | ')}`);
    await page.mouse.move(700, 500);
    await page.waitForTimeout(200);
    await page.locator('.wb-dock-tab', { hasText: 'Checks' }).click();
    await page.waitForTimeout(250);
    const warnChecks = norm(await page.locator('.wb-dock-body').innerText());
    assert(/Diamond Attunement does not stack/i.test(warnChecks) && /2 slots \(Innate, Artifact Trait\)/.test(warnChecks), `Checks lists duplicate non-stacking trait warning: ${warnChecks.slice(0, 220)}`);
    await page.locator('.wb-dock-tab', { hasText: 'Inspector' }).click();
    await page.waitForTimeout(200);
    const beforeSwap = JSON.stringify((await readStoredBuild(page, WARN_BUILD.id)).party.map((s) => [s.creatureId, s.fusionId, s.artifactTraitId]));
    await page.locator('.wb-row[data-slot-index="0"] .wb-tslot[data-trait-slot="innate"] .wb-tslot-main').click({ button: 'right' });
    await page.waitForSelector('.ctx-menu');
    const traitMenuText = norm(await page.locator('.ctx-menu').first().innerText());
    assert(/Inspect/.test(traitMenuText) && /Change…/.test(traitMenuText) && /Clear/.test(traitMenuText) && /Swap with slot/.test(traitMenuText), `trait context menu offers Inspect/Change/Clear/Swap with slot: ${traitMenuText}`);
    await page.locator('.ctx-menu .ctx-menu-item', { hasText: 'Swap with slot' }).first().hover();
    await page.waitForSelector('.ctx-menu-sub');
    const swapOptions = page.locator('.ctx-menu-sub .ctx-menu-item');
    assert((await swapOptions.count()) === 5 && (await page.locator('.ctx-menu-sub .ctx-menu-item:not(.is-disabled)').count()) >= 1, 'Swap with slot submenu lists the other 5 slots with valid destinations enabled');
    await page.locator('.ctx-menu-sub .ctx-menu-item:not(.is-disabled)').first().click();
    await waitStored(page, WARN_BUILD.id, `JSON.stringify(b.party.map((s) => [s.creatureId, s.fusionId, s.artifactTraitId])) !== ${JSON.stringify(beforeSwap)}`);
    await page.waitForTimeout(250);
    const swapToast = norm(await page.locator('.wb-toast').innerText());
    assert(/Swapped/i.test(swapToast) && /Undo/i.test(swapToast), `cross-slot trait swap shows Undo toast: ${swapToast}`);
    await page.keyboard.press('Control+z');
    await waitStored(page, WARN_BUILD.id, `JSON.stringify(b.party.map((s) => [s.creatureId, s.fusionId, s.artifactTraitId])) === ${JSON.stringify(beforeSwap)}`);
    await page.waitForTimeout(200);
    await assertNoStaleCopy(page, 'Workbench');
    await assertNoNativeTitles(page, 'Workbench');
    await assertFontFloor(page, 'Workbench');
    await context.close();

    // Relic bearer conflict: two planned Relics at the same slot surface warning line + conflict InfoTip.
    {
      const { context: rctx, page: rp } = await newPage({ width: 1440, height: 1000 }, { seedBuilds: [RELIC_CONFLICT_BUILD] });
      await gotoRoute(rp, `/build/${RELIC_CONFLICT_BUILD.id}`);
      await rp.waitForSelector('.wb-row');
      await rp.waitForTimeout(350);
      await rp.locator('.wb-box[data-box="relics"] .wb-box-main').click();
      await rp.waitForSelector('.wb-insp-focus[data-box-focus="relics"]');
      await rp.waitForTimeout(200);
      const conflictInfo = await rp.evaluate(() => Array.from(document.querySelectorAll('.wb-insp-focus .teamw-relic')).map((card) => ({
        name: (card.querySelector('.teamw-relic-id h4')?.textContent || '').trim(),
        conflict: (card.querySelector('.wb-relic-bearer-conflict')?.textContent || '').replace(/\s+/g, ' ').trim(),
        tip: card.querySelector('.wb-relic-bearer-conflict button.info-tip-trigger')?.getAttribute('aria-label') ?? null,
        bearer: card.querySelector('select')?.value ?? null,
      })));
      assert(conflictInfo.length === 2 && conflictInfo.every((c) => /Slot 01 — Aegis Angel already has /i.test(c.conflict) && /one Relic per creature\./.test(c.conflict) && c.tip === 'Relic bearer conflict' && c.bearer === '0') && /has Amalgam/.test(conflictInfo[0].conflict) && /has 5740-NG/.test(conflictInfo[1].conflict), `Conflicting Relic bearers render warning line + conflict InfoTip on both cards: ${JSON.stringify(conflictInfo)}`);
      await rp.locator('.wb-insp-focus .wb-relic-bearer-conflict button.info-tip-trigger').first().hover();
      await rp.waitForSelector('.info-tip-pop', { timeout: 4000 });
      const conflictTipText = norm(await rp.locator('.info-tip-pop').last().innerText());
      assert(/A creature can only be attuned to one Relic at a time\. Pick a free slot or clear the other Relic first\./.test(conflictTipText), `Relic bearer conflict InfoTip explains resolution: ${conflictTipText}`);
      await rp.keyboard.press('Escape');
      await assertNoNativeTitles(rp, 'Relic conflict');
      await rctx.close();
    }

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
    // Empty boxes: all nine render a dashed placeholder tile + icon + existing labels; unknown/empty source claims stay hidden publicly.
    {
      const { context: ectx, page: ep } = await newPage(
        { width: 1440, height: 1000 },
        { seedBuilds: [EMPTY_BOX_BUILD, UNKNOWN_SRC_BUILD, HELL_KNIGHT_BUILD, NO_PERKS_BUILD] },
      );
      await gotoRoute(ep, `/build/${EMPTY_BOX_BUILD.id}`);
      await ep.waitForSelector('.wb-row');
      await ep.waitForTimeout(400);
      const emptyPlaceholders = await ep.locator('.wb-box-empty').evaluateAll((els) => els.map((el) => ({
        box: el.closest('.wb-box')?.getAttribute('data-box'),
        text: (el.innerText || '').replace(/\s+/g, ' ').trim(),
        ico: el.querySelectorAll('.wb-box-empty-ico svg').length,
        border: getComputedStyle(el).borderTopStyle,
        flexGrow: getComputedStyle(el).flexGrow,
      })));
      const expectedEmptyLabels = ['No Artifact planned', 'Netherstone off', 'No Spell Gems socketed', 'No Relics planned', 'No card sets targeted', 'No Guild targets', 'No macros saved', 'No build notes', 'No specialization'];
      assert(emptyPlaceholders.length === 9 && emptyPlaceholders.map((e) => e.box).join('|') === 'artifact|nether|gems|relics|cards|guilds|macros|notes|spec' && emptyPlaceholders.map((e) => e.text).join('|') === expectedEmptyLabels.join('|') && emptyPlaceholders.every((e) => e.ico === 1 && e.border === 'dashed' && e.flexGrow === '1'), `empty boxes render dashed full-bleed placeholder tile + icon + 9 existing labels: ${emptyPlaceholders.map((e) => e.text).join(' | ')}`);
      assert((await ep.locator('.wb-box-main').count()) === 9 && (await ep.locator('.wb-box button:not(.wb-box-main)').count()) === 0, 'empty boxes remain whole-box read-only buttons');
      // v5.1 zero-value fractions/counts stay hidden on empty Sheet boxes + empty box editors.
      const emptyTeamText = norm(await ep.locator('.teamw').innerText());
      assert(!/\b0\s*\/\s*\d+/.test(emptyTeamText) && !/\b0\s+(?:traits?|spells?|sets? targeted|planned|unlocked)\b/i.test(emptyTeamText) && !/·\s*0 Piety/.test(emptyTeamText) && !/\bSlots\b/i.test(emptyTeamText), `empty Sheet boxes hide zero-value fractions/counts (no 0/N, 0 traits/spells/sets, 0 planned/Piety, Slots): ${emptyTeamText.slice(0, 240)}`);
      // Initial Spec & Perks chooser on a spec-less build: 43 spec rows, CTA disabled, no perks/anointments yet.
      await ep.locator('.wb-box[data-box="spec"] .wb-box-main').click();
      await ep.waitForSelector('.wb-insp-focus[data-box-focus="spec"] .setup');
      await ep.waitForTimeout(150);
      const initialChooser = await ep.evaluate(() => {
        const root = document.querySelector('.setup');
        return {
          stage: root?.getAttribute('data-setup-stage'),
          rows: root?.querySelectorAll('[data-spec-id]').length ?? -1,
          sub: (root?.querySelector('.setup-head-sub')?.textContent || '').trim(),
          skip: !!root?.querySelector('.setup-skip'),
          ctaDisabled: root?.querySelector('.setup-cta')?.disabled === true,
          anoints: root?.querySelectorAll('[data-setup-anointments]').length ?? 0,
          perks: root?.querySelectorAll('[data-perk-id]').length ?? 0,
          detailText: (root?.querySelector('.setup-detail')?.innerText || '').replace(/\s+/g, ' ').trim(),
        };
      });
      assert(initialChooser.stage === 'chooser' && initialChooser.rows === SPECS.length && initialChooser.rows === 43 && /Choose a specialization/.test(initialChooser.sub) && initialChooser.skip && initialChooser.ctaDisabled && initialChooser.anoints === 0 && initialChooser.perks === 0 && /Select a specialization/.test(initialChooser.detailText) && /Perks and Anointments open after you choose/.test(initialChooser.detailText), `Spec-less build opens the guided Spec & Perks chooser first (43 rows, disabled CTA, no perks/anointments): ${JSON.stringify(initialChooser)}`);
      await ep.locator('.wb-insp-back').click();
      await ep.waitForSelector('.wb-insp-focus', { state: 'detached', timeout: 4000 });
      const emptyEditors = {};
      for (const box of ['relics', 'cards', 'guilds']) {
        await ep.locator(`.wb-box[data-box="${box}"] .wb-box-main`).click();
        await ep.waitForSelector(`.wb-insp-focus[data-box-focus="${box}"]`);
        await ep.waitForTimeout(150);
        emptyEditors[box] = norm(await ep.locator('.wb-insp-focus').innerText());
        await ep.locator('.wb-insp-back').click();
        await ep.waitForSelector('.wb-insp-focus', { state: 'detached', timeout: 4000 });
      }
      assert(/awaken/.test(emptyEditors.relics) && !/0 planned|·\s*0 Piety|0\s*\/\s*\d+\s*unlocked/i.test(emptyEditors.relics) && /No Relics planned/.test(emptyEditors.relics) && !/0 sets targeted/i.test(emptyEditors.cards) && /No card sets targeted/.test(emptyEditors.cards) && !/\b0\s*\/\s*\d+\s+targeted/i.test(emptyEditors.guilds) && /rank 0[–-]50/i.test(emptyEditors.guilds), `empty Relic/Card/Guild editors hide zero fractions/counts: ${JSON.stringify({ relics: emptyEditors.relics.slice(0, 140), cards: emptyEditors.cards.slice(0, 120), guilds: emptyEditors.guilds.slice(0, 140) })}`);
      // Spec & Perks rich summary: Hell Knight (691 pts, 8/16 ranked, 5/5 anointment cap, 1/1 ascension).
      await gotoRoute(ep, `/build/${HELL_KNIGHT_BUILD.id}`);
      await ep.waitForSelector('.wb-row');
      await ep.waitForTimeout(400);
      const hkSpecBox = await ep.locator('.wb-box[data-box="spec"]').evaluate((el) => {
        const clean = (s) => (s || '').replace(/\s+/g, ' ').trim();
        const meter = (sel) => {
          const m = el.querySelector(sel);
          if (!m) return null;
          return {
            text: clean(m.textContent),
            v: clean(m.querySelector('.wb-spec-meter-v')?.textContent),
            segs: Array.from(m.querySelectorAll('.wb-spec-meter-bar i')).map((i) => i.classList.contains('is-on')),
          };
        };
        return {
          text: clean(el.textContent),
          sealKind: el.querySelector('.wb-box-spec-seal [data-icon-kind="spec"]')?.getAttribute('data-icon-kind') ?? null,
          sealSrc: el.querySelector('.wb-box-spec-seal img.gi-img')?.getAttribute('src') ?? null,
          lead: clean(el.querySelector('.wb-box-lead')?.textContent),
          sub: clean(el.querySelector('.wb-box-sub')?.textContent),
          violet: meter('.wb-spec-meter.is-violet'),
          gold: meter('.wb-spec-meter.is-gold'),
          rows: Array.from(el.querySelectorAll('[data-perk-id]')).map((row) => ({
            id: row.getAttribute('data-perk-id'),
            name: clean(row.querySelector('.wb-spec-row-name')?.textContent),
            anointed: !!row.querySelector('.wb-spec-an-mark.is-on'),
            marks: row.querySelectorAll('.wb-spec-an-mark').length,
            pips: Array.from(row.querySelectorAll('.wb-spec-pips i')).map((i) => i.classList.contains('is-on')),
            hasRankbar: !!row.querySelector('.wb-spec-rankbar'),
            barWidth: row.querySelector('.wb-spec-rankbar i')?.getAttribute('style') ?? '',
            rankN: clean(row.querySelector('.wb-spec-rank-n')?.textContent),
          })),
          foot: clean(el.querySelector('.wb-spec-foot')?.textContent),
          chip: clean(el.querySelector('.wb-box-chip')?.textContent),
          mainTag: el.querySelector('.wb-box-main')?.tagName ?? '',
          mainLabel: el.querySelector('.wb-box-main')?.getAttribute('aria-label') ?? '',
          extraButtons: el.querySelectorAll('button:not(.wb-box-main)').length,
        };
      });
      assert(hkSpecBox.sealKind === 'spec' && /specs\/hell-knight\.png/.test(hkSpecBox.sealSrc || '') && hkSpecBox.lead === 'Hell Knight' && hkSpecBox.sub === '691 pts · 8/16 perks ranked · Fury', `Spec box shows seal + name + points/ranked/tag line: ${hkSpecBox.sub}`);
      assert(!!hkSpecBox.violet && /Anointments/.test(hkSpecBox.violet.text) && hkSpecBox.violet.v === '5/5 cap' && hkSpecBox.violet.segs.length === 5 && hkSpecBox.violet.segs.every(Boolean), `Spec box Anointments meter shows 5/5 cap segmented violet: ${JSON.stringify(hkSpecBox.violet)}`);
      assert(!!hkSpecBox.gold && /Ascension/.test(hkSpecBox.gold.text) && hkSpecBox.gold.v === '1/1' && hkSpecBox.gold.segs.length === 1 && hkSpecBox.gold.segs[0] === true, `Spec box Ascension meter shows 1/1 gold: ${JSON.stringify(hkSpecBox.gold)}`);
      assert(hkSpecBox.rows.length === 4 && hkSpecBox.rows.map((r) => r.id).join('|') === 'perk:hell-knight:enduring-rage|perk:hell-knight:magma-diver|perk:hell-knight:reckless-abandon|perk:hell-knight:death-sentence' && !hkSpecBox.text.includes('Executioner'), `Spec box ranks 4 perks in pick order (fifth hidden): ${hkSpecBox.rows.map((r) => r.name).join(' | ')}`);
      assert(hkSpecBox.rows.map((r) => r.anointed).join('|') === 'true|true|true|false' && hkSpecBox.rows.every((r) => r.marks === 1), `Spec box shows violet anointment markers on anointed rows: ${hkSpecBox.rows.map((r) => r.anointed).join(' | ')}`);
      assert(hkSpecBox.rows.slice(0, 3).every((r) => r.pips.length === 1 && r.pips[0] === true && !r.hasRankbar) && hkSpecBox.rows[3].pips.length === 0 && hkSpecBox.rows[3].hasRankbar && /width:\s*100%/.test(hkSpecBox.rows[3].barWidth), `Spec box uses pips for <=5-rank perks and gold bar for 30-rank perk: ${JSON.stringify(hkSpecBox.rows)}`);
      assert(hkSpecBox.rows.map((r) => r.rankN).join('|') === '1/1|1/1|1/1|30/30' && hkSpecBox.foot === '+4 more ranked' && hkSpecBox.chip === '' && hkSpecBox.mainTag === 'BUTTON' && /Spec & Perks .*open in Inspector/i.test(hkSpecBox.mainLabel) && hkSpecBox.extraButtons === 0, `Spec box shows numeric ranks, +N more ranked, whole-box button only: ${JSON.stringify({ ranks: hkSpecBox.rows.map((r) => r.rankN), foot: hkSpecBox.foot, label: hkSpecBox.mainLabel })}`);
      // Spec with no ranked perks: 'No perks ranked' chip, meters hidden.
      await gotoRoute(ep, `/build/${NO_PERKS_BUILD.id}`);
      await ep.waitForSelector('.wb-row');
      await ep.waitForTimeout(400);
      const noPerksSpec = await ep.locator('.wb-box[data-box="spec"]').evaluate((el) => ({
        lead: (el.querySelector('.wb-box-lead')?.textContent || '').trim(),
        sub: (el.querySelector('.wb-box-sub')?.textContent || '').replace(/\s+/g, ' ').trim(),
        chip: (el.querySelector('.wb-box-chip.is-muted')?.textContent || '').trim(),
        meters: el.querySelectorAll('.wb-spec-meters').length,
        rows: el.querySelectorAll('[data-perk-id]').length,
        marks: el.querySelectorAll('.wb-spec-an-mark').length,
        empty: el.querySelectorAll('.wb-box-empty').length,
        seal: el.querySelectorAll('.wb-box-spec-seal [data-icon-kind="spec"]').length,
      }));
      assert(noPerksSpec.lead === 'Evoker' && noPerksSpec.sub === '0 pts · Spell' && !/\b0\s*\/\s*\d+/.test(noPerksSpec.sub) && noPerksSpec.chip === 'No perks ranked' && noPerksSpec.meters === 0 && noPerksSpec.rows === 0 && noPerksSpec.marks === 0 && noPerksSpec.empty === 0 && noPerksSpec.seal === 1, `Spec without ranked perks hides zero fractions and shows 'No perks ranked' chip with meters hidden: ${JSON.stringify(noPerksSpec)}`);
      // v5.1 regression: open Spec & Perks on a 0-anointment build, add a cross-spec Anointment and
      // verify the Sheet Spec & Perks box previews it live BEFORE Save (0→1 cap meter, no 0/N);
      // Discard reverts, Save persists.
      assert(((await readStoredBuild(ep, NO_PERKS_BUILD.id))?.anointments ?? []).length === 0, 'NO_PERKS fixture starts with 0 Anointments');
      const crossPerk2 = PERKS.find((p) => p.anointmentEligible && !p.anointmentExcludedBy2_0 && p.specId !== 'spec:evoker');
      assert(!!crossPerk2, 'fixture has a cross-spec eligible Anointment perk');
      const openSpecEditor = async () => {
        await ep.locator('.wb-box[data-box="spec"] .wb-box-main').click();
        await ep.waitForSelector('.wb-insp-focus[data-box-focus="spec"] .setup');
        await ep.waitForSelector('[data-setup-anointments]');
        await ep.waitForTimeout(150);
      };
      const addCrossAnoint = async (perk) => {
        await ep.locator('[data-anoint-add]').click();
        await ep.waitForSelector('[data-anoint-panel]');
        await ep.locator('[data-anoint-panel] input[type="search"]').fill(perk.name);
        const opt = ep.locator(`[data-anoint-panel] [data-anoint-id=${JSON.stringify(perk.id)}]`);
        await opt.waitFor({ timeout: 4000 });
        await opt.click();
        await ep.waitForSelector(`[data-setup-anointments] .setup-anoint-chip[data-anoint-id=${JSON.stringify(perk.id)}]`, { timeout: 3000 });
        await ep.keyboard.press('Escape');
        await ep.waitForSelector('[data-anoint-panel]', { state: 'detached', timeout: 3000 });
      };
      const boxPreview = async () => ep.evaluate(() => {
        const box = document.querySelector('.wb-box[data-box="spec"]');
        return {
          text: (box?.innerText || '').replace(/\s+/g, ' ').trim(),
          meter: (box?.querySelector('.wb-spec-meter.is-violet .wb-spec-meter-v')?.textContent || '').trim(),
          meters: box?.querySelectorAll('.wb-spec-meters').length ?? 0,
          chip: (box?.querySelector('.wb-box-chip.is-muted')?.textContent || '').trim(),
        };
      });
      await openSpecEditor();
      const zeroEditor = await ep.evaluate(() => {
        const root = document.querySelector('.setup');
        const order = Array.from(root?.querySelectorAll('[data-setup-section]') ?? []).map((s) => s.getAttribute('data-setup-section'));
        return {
          stage: root?.getAttribute('data-setup-stage'),
          order,
          perksExpanded: root?.querySelector('[data-setup-perks-toggle]')?.getAttribute('aria-expanded'),
          perkRows: root?.querySelectorAll('[data-perk-id]').length ?? 0,
          maxNormal: /Max normal/.test(root?.innerText || ''),
          anMeter: (root?.querySelector('[data-anoint-meter]')?.textContent || '').trim(),
          headerSub: (root?.querySelector('.setup-head-sub')?.textContent || '').trim(),
        };
      });
      assert(zeroEditor.stage === 'perks' && zeroEditor.order.join('|') === 'perks|anointments' && zeroEditor.perksExpanded === 'true' && zeroEditor.perkRows > 5 && zeroEditor.maxNormal && zeroEditor.anMeter === '0/5' && zeroEditor.headerSub === 'Evoker · 0 pts', `Spec & Perks with zero ranked perks opens Perks expanded first + Anointments 0/5 and hides 0/5 from the header summary: ${JSON.stringify(zeroEditor)}`);
      const boxBeforeDraft = await boxPreview();
      assert(boxBeforeDraft.meters === 0 && boxBeforeDraft.chip === 'No perks ranked' && boxBeforeDraft.text.includes('Evoker') && /0 pts · Spell/.test(boxBeforeDraft.text), `Sheet Spec box starts with no meters / no zero fractions: ${JSON.stringify(boxBeforeDraft)}`);
      await addCrossAnoint(crossPerk2);
      const boxLive = await boxPreview();
      assert(boxLive.meters === 1 && boxLive.meter === '1/5 cap' && /Anointments/i.test(boxLive.text) && boxLive.chip === 'No perks ranked' && !/0\/5 cap|0\/1/.test(boxLive.text), `Live draft preview updates the Sheet Spec box meter to 1/5 cap BEFORE Save (fixed 0/5 bug): ${JSON.stringify(boxLive)}`);
      assert(((await readStoredBuild(ep, NO_PERKS_BUILD.id))?.anointments ?? []).length === 0, 'Live preview does not persist the draft to the build before Save');
      // Discard reverts the preview + restores the zero state.
      await ep.locator('.wb-insp-back').click();
      await ep.waitForSelector('.modal-card', { timeout: 4000 });
      assert((await ep.locator('.modal-card .modal-title').innerText()).trim() === 'Save changes before leaving?', 'Back with unsaved spec draft opens the leave guard');
      await ep.locator('.modal-card .modal-foot button', { hasText: /^Discard & close$/ }).click();
      await ep.waitForSelector('.modal-card', { state: 'detached', timeout: 3000 });
      await ep.waitForSelector('.wb-insp-focus', { state: 'detached', timeout: 4000 });
      await ep.waitForTimeout(200);
      const boxAfterDiscard = await boxPreview();
      assert(boxAfterDiscard.meters === 0 && !/1\/5 cap|0\/5 cap/.test(boxAfterDiscard.text) && boxAfterDiscard.chip === 'No perks ranked' && ((await readStoredBuild(ep, NO_PERKS_BUILD.id))?.anointments ?? []).length === 0, `Discard & close reverts the live preview to the saved zero-anointment box: ${JSON.stringify(boxAfterDiscard)}`);
      // Reopen, add again, Save & close persists the Anointment and leaves the box at 1/5 cap.
      await openSpecEditor();
      await addCrossAnoint(crossPerk2);
      const boxLive2 = await boxPreview();
      assert(boxLive2.meter === '1/5 cap' && boxLive2.meters === 1, `Second open previews 1/5 cap again before Save: ${JSON.stringify(boxLive2)}`);
      await ep.locator('.wb-insp-back').click();
      await ep.waitForSelector('.modal-card', { timeout: 4000 });
      await ep.locator('.modal-card .modal-foot button', { hasText: /^Save & close$/ }).click();
      await ep.waitForSelector('.modal-card', { state: 'detached', timeout: 4000 });
      await ep.waitForSelector('.wb-insp-focus', { state: 'detached', timeout: 4000 });
      await waitStored(ep, NO_PERKS_BUILD.id, `Array.isArray(b.anointments) && b.anointments.length === 1 && b.anointments[0] === ${JSON.stringify(crossPerk2.id)}`);
      await ep.waitForTimeout(250);
      const boxSaved = await boxPreview();
      assert(boxSaved.meters === 1 && boxSaved.meter === '1/5 cap' && boxSaved.chip === 'No perks ranked' && !/0\/5 cap|0\/1/.test(boxSaved.text) && (await ep.locator('.wb-insp-focus').count()) === 0, `Save & close persists the Anointment into the Sheet Spec box (1/5 cap, no zero fractions): ${JSON.stringify(boxSaved)}`);
      // Clear the remembered Spec box so the spec-less UNKNOWN build does not auto-open its setup editor.
      await ep.evaluate(() => localStorage.removeItem('siralim.atlas.wb.teamTab'));
      await gotoRoute(ep, `/build/${UNKNOWN_SRC_BUILD.id}`);
      await ep.waitForSelector('.wb-row');
      await ep.waitForTimeout(400);
      await ep.mouse.move(700, 500);
      await ep.waitForTimeout(150);
      await ep.locator('.wb-row[data-slot-index="0"] .wb-row-creature').hover();
      await ep.waitForSelector('.wb-peek');
      const unknownSources = await ep.evaluate(() => {
        const peek = document.querySelector('.wb-peek');
        return {
          sourceBlocks: document.querySelectorAll('.wb-peek .wb-peek-sources .source-block').length,
          sourceWrap: document.querySelectorAll('.wb-peek .wb-peek-sources').length,
          unknownChips: Array.from(document.querySelectorAll('.wb-peek .source-badge, .wb-peek .wb-source, .wb-peek [data-source-label]')).filter((el) => /\bUnknown\b/i.test(el.textContent || '')).length,
          text: (peek?.textContent || '').replace(/\s+/g, ' ').trim(),
        };
      });
      assert(unknownSources.sourceBlocks === 0 && unknownSources.unknownChips === 0 && !/No sources recorded for this item\./.test(unknownSources.text), `unknown/empty claims render no public Unknown chip/SourcesBlock or empty-claims copy: ${JSON.stringify({ sourceBlocks: unknownSources.sourceBlocks, sourceWrap: unknownSources.sourceWrap, unknownChips: unknownSources.unknownChips })}`);
      assert((await ep.locator('.wb-insp .wb-source-trigger, .wb-insp-focus .wb-source-trigger').filter({ hasText: /Unknown/ }).count()) === 0 && (await ep.locator('.wb-source-trigger').filter({ hasText: /Unknown/ }).count()) === 0, 'Inspector/editors render no public Unknown SourceChip for empty claims');
      await ep.keyboard.press('Escape');
      await ep.waitForSelector('.wb-peek', { state: 'detached' });
      await ectx.close();
    }
    // Workbench motion pack (v4.10.0): state-change-only motion — sprite chute on pick/swap/undo,
    // brass active-slot rail glider, stat count-up + changed-field flash, trait collapse/stamp, Checks badge
    // roll + summary roll, single primary-class rails; reduced motion lands end states instantly.
    {
      const { context: mctx, page: mp } = await newPage(
        { width: 1440, height: 1000 },
        { seedBuilds: [MAIN_BUILD, GEM_BUILD] },
      );
      await gotoRoute(mp, `/build/${MAIN_BUILD.id}`);
      await mp.waitForSelector('.wb-row');
      await mp.waitForTimeout(450);
      const startMotionProbe = () => mp.evaluate(() => {
        const seen = {
          chuteExit: 0, chuteEnter: 0, fusionChuteEnter: 0,
          chuteExitAnim: '', chuteEnterAnim: '', chuteExitHidden: false,
          chuteExitKlass: [], chuteEnterKlass: [],
          tslotLeaving: 0, tslotStamp: 0, tslotDup: false,
          inspLeaving: 0, inspStamp: 0, inspLeavingHidden: false, inspDup: false,
          statFlash: 0, statFlashAnim: '', statFrames: 0,
          checksRoll: 0, checkStatRoll: 0, railTransforms: [], railSlots: [],
        };
        window.__motionProbe = seen;
        let rafId = 0;
        let stopped = false;
        let lastStatKey = '';
        const addUnique = (arr, v) => { if (v && !arr.includes(v)) arr.push(v); };
        const tick = () => {
          if (stopped) return;
          const q = (s) => Array.from(document.querySelectorAll(s));
          const ex = q('.wb-row-chute-sprite.is-exit');
          const en = q('.wb-row-chute-sprite.is-enter');
          if (ex.length) {
            seen.chuteExit += 1;
            if (!seen.chuteExitAnim) seen.chuteExitAnim = getComputedStyle(ex[0]).animationName;
            if (ex.some((el) => el.getAttribute('aria-hidden') === 'true')) seen.chuteExitHidden = true;
            ex.forEach((el) => addUnique(seen.chuteExitKlass, el.querySelector('.sprite')?.getAttribute('data-klass')));
          }
          if (en.length) {
            seen.chuteEnter += 1;
            if (!seen.chuteEnterAnim) seen.chuteEnterAnim = getComputedStyle(en[0]).animationName;
            en.forEach((el) => addUnique(seen.chuteEnterKlass, el.querySelector('.sprite')?.getAttribute('data-klass')));
            if (q('.wb-row-fusion-sprite .wb-row-chute-sprite.is-enter').length) seen.fusionChuteEnter += 1;
          }
          if (q('.wb-tslot-body.is-leaving').length) seen.tslotLeaving += 1;
          if (q('.wb-tslot-body.is-stamp').length) seen.tslotStamp += 1;
          if (q('.wb-tslot').some((slot) => slot.querySelectorAll('.wb-tslot-body').length > 1)) seen.tslotDup = true;
          const inspLeave = q('.wb-insp-trait-block.is-leaving');
          if (inspLeave.length) {
            seen.inspLeaving += 1;
            if (inspLeave.every((el) => el.getAttribute('aria-hidden') === 'true')) seen.inspLeavingHidden = true;
            if (q('.wb-insp-traits-stack .wb-insp-trait-block').length > 3) seen.inspDup = true;
          }
          if (q('.wb-insp-trait-block.is-stamp').length) seen.inspStamp += 1;
          const flashes = q('.wb-insp-stat-v.is-flash');
          if (flashes.length) {
            seen.statFlash += 1;
            if (!seen.statFlashAnim) seen.statFlashAnim = getComputedStyle(flashes[0]).animationName;
          }
          const stats = q('.wb-insp-stat-v');
          if (stats.length) {
            const key = stats.map((el) => (el.textContent || '').trim()).join('|');
            if (key !== lastStatKey) { lastStatKey = key; seen.statFrames += 1; }
          }
          if (q('.wb-tab-count.is-roll').length) seen.checksRoll += 1;
          if (q('.wb-check-stat strong.is-roll').length) seen.checkStatRoll += 1;
          const rail = document.querySelector('.wb-roster-rail');
          if (rail) {
            if (rail.style.transform) addUnique(seen.railTransforms, rail.style.transform);
            addUnique(seen.railSlots, rail.getAttribute('data-rail-slot'));
          }
          rafId = requestAnimationFrame(tick);
        };
        rafId = requestAnimationFrame(tick);
        window.__stopMotionProbe = () => { stopped = true; cancelAnimationFrame(rafId); return seen; };
      });
      const stopMotionProbe = () => mp.evaluate(() => window.__stopMotionProbe());
      const statTexts = async () => mp.locator('.wb-insp-stat-v').evaluateAll((els) => els.map((el) => (el.textContent || '').trim()).join('|'));
      const expectedStats = (creatureId) => {
        const c = CREATURE_BY_ID.get(creatureId);
        return ['health', 'attack', 'intelligence', 'defense', 'speed', 'total'].map((k) => c.baseStats[k].toLocaleString('en-US')).join('|');
      };

      const mountHooks = await mp.locator('.wb-row-chute-sprite.is-exit, .wb-row-chute-sprite.is-enter, .wb-tslot-body.is-leaving, .wb-tslot-body.is-stamp, .wb-insp-trait-block.is-leaving, .wb-insp-trait-block.is-stamp, .wb-insp-stat-v.is-flash, .wb-tab-count.is-roll').count();
      assert(mountHooks === 0, `Workbench motion: no motion hooks on initial mount (${mountHooks})`);
      const railInit = await mp.evaluate(() => {
        const rail = document.querySelector('.wb-roster-rail');
        const cs = rail ? getComputedStyle(rail) : null;
        const instant = document.createElement('span');
        instant.className = 'wb-roster-rail is-instant';
        instant.style.visibility = 'hidden';
        document.body.appendChild(instant);
        const ics = getComputedStyle(instant);
        const instantDur = ics.transitionDuration;
        instant.remove();
        return {
          slot: rail?.getAttribute('data-rail-slot'), ariaHidden: rail?.getAttribute('aria-hidden'),
          transform: rail?.style.transform || '', height: rail?.style.height || '',
          prop: cs?.transitionProperty || '', dur: cs?.transitionDuration || '',
          instantDur,
        };
      });
      assert(railInit.slot === '0' && railInit.ariaHidden === 'true' && /translateY\(/.test(railInit.transform) && /px$/.test(railInit.height) && railInit.prop.includes('transform') && railInit.prop.includes('height') && railInit.dur.includes('0.22s') && railInit.dur.includes('0.18s'), `Workbench motion: active-slot rail is a 2px brass glider with 220ms transform / 180ms height ease-out: ${JSON.stringify(railInit)}`);
      assert(railInit.instantDur.split(',').every((d) => parseFloat(d) === 0), `Workbench motion: first rail placement has no transition: ${JSON.stringify(railInit)}`);

      const classRails = await mp.locator('.wb-row').evaluateAll((rows) => rows.map((row) => {
        const rail = row.querySelector('.wb-row-classrail');
        return {
          slot: row.getAttribute('data-slot-index'),
          railStyle: rail ? `${getComputedStyle(rail).position}/${getComputedStyle(rail).width}` : '',
          railCount: row.querySelectorAll('.wb-row-classrail').length,
          segCount: row.querySelectorAll('.wb-row-classrail-seg').length,
          railStyleAttr: rail?.getAttribute('style') || '',
          railBg: rail ? getComputedStyle(rail).backgroundColor : '',
          idxCount: row.querySelectorAll('.wb-row-idx').length,
        };
      }));
      assert(classRails.length === 6 && classRails.every((r) => r.railStyle === 'absolute/2px' && r.railCount === 1 && r.segCount === 0 && r.idxCount === 0 && r.railStyleAttr.includes('--class-') && r.railBg && r.railBg !== 'rgba(0, 0, 0, 0)'), `Workbench motion: every roster row carries a single 2px primary class-color rail (Option D, no split segments/slot idx): ${JSON.stringify(classRails)}`);
      assert(classRails[0].railStyleAttr.includes('--class-life') && classRails[2].railStyleAttr.includes('--class-chaos') && classRails[0].railBg !== classRails[2].railBg, `Workbench motion: class rails resolve distinct --class-* tokens (Life vs Chaos): ${classRails[0].railBg} vs ${classRails[2].railBg}`);

      // Active-slot rail glides on selection and preserves selected/aria-current semantics.
      await startMotionProbe();
      await rosterRowClick(mp, 1);
      await mp.waitForTimeout(450);
      const railSeen = await stopMotionProbe();
      const selState = await mp.evaluate(() => Array.from(document.querySelectorAll('.wb-row')).map((r) => ({
        i: r.getAttribute('data-slot-index'), selected: r.classList.contains('is-selected'), current: r.getAttribute('aria-current'),
      })));
      assert(railSeen.railSlots.includes('0') && railSeen.railSlots.includes('1') && new Set(railSeen.railTransforms).size >= 2 && railSeen.railTransforms[0] !== railSeen.railTransforms[railSeen.railTransforms.length - 1], `Workbench motion: selecting slot 2 glides the brass rail (transform changes, data-rail-slot 0→1): ${JSON.stringify(railSeen.railTransforms)}`);
      assert(selState[1].selected && selState[1].current === 'true' && !selState[0].selected && selState[0].current === null, `Workbench motion: active-slot rail change preserves is-selected + aria-current: ${JSON.stringify(selState.slice(0, 2))}`);

      // Picker apply: sprite chute (old Life exits, new Death enters), trait collapse/stamp, stat count-up + flash to exact final values.
      await startMotionProbe();
      await mp.locator('.wb-row[data-slot-index="1"] .wb-tslot[data-trait-slot="innate"] .wb-tslot-change').click();
      await mp.waitForSelector('.dp.wb-dock-picker');
      await mp.locator('.dp-search input').fill('Abomination Brute');
      await mp.waitForTimeout(300);
      await mp.locator('.dp-search input').press('Enter');
      await waitStored(mp, MAIN_BUILD.id, "b.party[1].creatureId === 'creature:abomination-brute'");
      await mp.waitForSelector('.dp.wb-dock-picker', { state: 'detached' });
      await mp.waitForTimeout(900);
      const pickSeen = await stopMotionProbe();
      assert(pickSeen.chuteExit > 0 && pickSeen.chuteEnter > 0 && pickSeen.chuteExitAnim === 'wb-chute-exit' && pickSeen.chuteEnterAnim === 'wb-chute-enter' && pickSeen.chuteExitHidden && pickSeen.chuteExitKlass.includes('Life') && pickSeen.chuteEnterKlass.includes('Death'), `Workbench motion: picker apply runs the one-shot sprite chute (old Life exits aria-hidden, new Death enters): ${JSON.stringify({ exit: pickSeen.chuteExit, enter: pickSeen.chuteEnter, exitAnim: pickSeen.chuteExitAnim, enterAnim: pickSeen.chuteEnterAnim, exK: pickSeen.chuteExitKlass, enK: pickSeen.chuteEnterKlass, hidden: pickSeen.chuteExitHidden })}`);
      assert(pickSeen.tslotLeaving > 0 && pickSeen.tslotStamp > 0 && !pickSeen.tslotDup, `Workbench motion: roster trait chip collapses then stamps with no duplicate body: ${JSON.stringify({ leaving: pickSeen.tslotLeaving, stamp: pickSeen.tslotStamp, dup: pickSeen.tslotDup })}`);
      assert(pickSeen.inspLeaving > 0 && pickSeen.inspStamp > 0 && pickSeen.inspLeavingHidden && !pickSeen.inspDup, `Workbench motion: Inspector trait collapses (temporary aria-hidden leaving block, no duplicate) then stamps: ${JSON.stringify({ leaving: pickSeen.inspLeaving, stamp: pickSeen.inspStamp, hidden: pickSeen.inspLeavingHidden, dup: pickSeen.inspDup })}`);
      assert(pickSeen.statFlash > 0 && pickSeen.statFlashAnim === 'wb-stat-flash', `Workbench motion: changed Inspector stat fields flash during count-up: ${JSON.stringify({ flash: pickSeen.statFlash, anim: pickSeen.statFlashAnim, frames: pickSeen.statFrames })}`);
      const abomFinal = await statTexts();
      assert(abomFinal === expectedStats('creature:abomination-brute') && /Abomination Brute/.test(norm(await mp.locator('.wb-row[data-slot-index="1"]').innerText())), `Workbench motion: stat count-up ends at exact final Abomination Brute values (${expectedStats('creature:abomination-brute')}): ${abomFinal}`);
      assert(pickSeen.statFrames >= 1, 'Workbench motion: stat count-up rendered numeric frames');

      // Undo restores with chute + trait stamp and exact restored stats.
      await startMotionProbe();
      await mp.keyboard.press('Control+z');
      await waitStored(mp, MAIN_BUILD.id, "b.party[1].creatureId === 'creature:diamond-paragon'");
      await mp.waitForTimeout(900);
      const undoSeen = await stopMotionProbe();
      assert(undoSeen.chuteExit > 0 && undoSeen.chuteEnter > 0 && undoSeen.tslotLeaving > 0 && undoSeen.tslotStamp > 0 && undoSeen.inspLeaving > 0 && undoSeen.inspStamp > 0, `Workbench motion: Undo restores with chute + trait collapse/stamp: ${JSON.stringify({ exit: undoSeen.chuteExit, enter: undoSeen.chuteEnter, tsLeave: undoSeen.tslotLeaving, tsStamp: undoSeen.tslotStamp, inLeave: undoSeen.inspLeaving, inStamp: undoSeen.inspStamp })}`);
      assert((await statTexts()) === expectedStats('creature:diamond-paragon') && /Diamond Paragon/.test(norm(await mp.locator('.wb-row[data-slot-index="1"]').innerText())), `Workbench motion: Undo restores Diamond Paragon row + exact stats: ${await statTexts()}`);

      // Alt+Arrow swap: chute on both rows, trait stamp, stat count-up to the incoming creature's exact values.
      await startMotionProbe();
      await mp.locator('.wb-row[data-slot-index="1"] .wb-tslot[data-trait-slot="innate"] .wb-tslot-main').focus();
      await mp.keyboard.press('Alt+ArrowDown');
      await waitStored(mp, MAIN_BUILD.id, "b.party[1].creatureId === 'creature:asura-blooddrinker' && b.party[2].creatureId === 'creature:diamond-paragon'");
      await mp.waitForTimeout(900);
      const swapSeen = await stopMotionProbe();
      assert(swapSeen.chuteExit > 0 && swapSeen.chuteEnter > 0 && swapSeen.chuteExitKlass.includes('Life') && swapSeen.chuteExitKlass.includes('Chaos') && swapSeen.chuteEnterKlass.includes('Life') && swapSeen.chuteEnterKlass.includes('Chaos') && swapSeen.tslotLeaving > 0 && swapSeen.tslotStamp > 0 && swapSeen.inspLeaving > 0 && swapSeen.inspStamp > 0 && swapSeen.statFlash > 0, `Workbench motion: Alt+ArrowDown swap chutes both swapped sprites + restamps traits + flashes stats: ${JSON.stringify({ exit: swapSeen.chuteExit, enter: swapSeen.chuteEnter, exK: swapSeen.chuteExitKlass, enK: swapSeen.chuteEnterKlass, tsL: swapSeen.tslotLeaving, tsS: swapSeen.tslotStamp, inL: swapSeen.inspLeaving, inS: swapSeen.inspStamp, flash: swapSeen.statFlash })}`);
      assert((await statTexts()) === expectedStats('creature:asura-blooddrinker') && /Asura Blooddrinker/.test(norm(await mp.locator('.wb-row[data-slot-index="1"]').innerText())), `Workbench motion: swap stat count-up ends at exact Asura Blooddrinker values: ${await statTexts()}`);
      await mp.keyboard.press('Control+z');
      await waitStored(mp, MAIN_BUILD.id, "b.party[1].creatureId === 'creature:diamond-paragon' && b.party[2].creatureId === 'creature:asura-blooddrinker'");
      await mp.waitForTimeout(350);

      // Fusion picker: fusion sprite chutes into its own socket + fused row gains a fusion class-color segment.
      await rosterRowClick(mp, 0);
      await mp.waitForTimeout(350);
      await startMotionProbe();
      await mp.locator('.wb-row[data-slot-index="0"] .wb-tslot[data-trait-slot="fused"] .wb-tslot-change').click();
      await mp.waitForSelector('.dp.wb-dock-picker');
      await mp.locator('.dp-search input').fill('Abomination Brute');
      await mp.waitForTimeout(300);
      await mp.locator('.dp-list .dp-row', { hasText: 'Abomination Brute' }).first().click();
      await mp.waitForTimeout(150);
      await mp.locator('.dp-use').click();
      await waitStored(mp, MAIN_BUILD.id, "b.party[0].fusionId === 'creature:abomination-brute'");
      await mp.waitForSelector('.dp.wb-dock-picker', { state: 'detached' });
      await mp.waitForTimeout(900);
      const fusSeen = await stopMotionProbe();
      const row0Rail = await mp.locator('.wb-row[data-slot-index="0"] .wb-row-classrail').evaluate((rail) => ({
        railCount: rail.closest('.wb-row')?.querySelectorAll('.wb-row-classrail').length ?? -1,
        segs: rail.querySelectorAll('.wb-row-classrail-seg').length,
        children: rail.children.length,
        style: rail.getAttribute('style') || '',
        bg: getComputedStyle(rail).backgroundColor,
      }));
      assert(fusSeen.fusionChuteEnter > 0 && fusSeen.chuteEnter > 0, `Workbench motion: fusion apply chutes the fusion sprite inside its socket: ${JSON.stringify({ fusionEnter: fusSeen.fusionChuteEnter, enter: fusSeen.chuteEnter })}`);
      assert(row0Rail.railCount === 1 && row0Rail.segs === 0 && row0Rail.children === 0 && row0Rail.style.includes('--class-life') && row0Rail.bg && row0Rail.bg !== 'rgba(0, 0, 0, 0)', `Workbench motion: fused row keeps a single primary-class 2px rail (Option D, no fused segment): ${JSON.stringify(row0Rail)}`);
      await mp.keyboard.press('Control+z');
      await waitStored(mp, MAIN_BUILD.id, 'b.party[0].fusionId === null');
      await mp.waitForTimeout(350);

      // Checks badge roll (150ms) + pulse (360ms) on issue change; Checks summary counts roll on undo while mounted.
      await gotoRoute(mp, `/build/${GEM_BUILD.id}`);
      await mp.waitForSelector('.wb-row');
      await mp.waitForTimeout(450);
      const checksBefore = parseInt(await mp.locator('#wb-tab-checks .wb-tab-count').innerText(), 10);
      await mp.locator('.wb-box[data-box="gems"] .wb-box-main').click();
      await mp.waitForSelector('.wb-insp-focus[data-box-focus="gems"] .wb-gem');
      await mp.waitForTimeout(200);
      await startMotionProbe();
      await mp.locator('.wb-insp-focus .wb-gem .wb-gem-act').first().click();
      await mp.waitForFunction(() => document.querySelectorAll('.wb-insp-focus .wb-gem').length === 8, null, { timeout: 4000 });
      await mp.waitForTimeout(550);
      const dupSeen = await stopMotionProbe();
      const checksAfter = parseInt(await mp.locator('#wb-tab-checks .wb-tab-count').innerText(), 10);
      assert(Number.isFinite(checksBefore) && Number.isFinite(checksAfter) && checksAfter > checksBefore, `Workbench motion: gem overflow duplicate increases Checks count ${checksBefore}→${checksAfter}`);
      assert(dupSeen.checksRoll > 0, `Workbench motion: Checks dock badge rolls + pulses (is-roll is-pop) when the issue count changes: ${dupSeen.checksRoll}`);
      await mp.locator('.wb-dock-tab', { hasText: 'Checks' }).click();
      await mp.waitForSelector('.wb-check-summary');
      await mp.waitForTimeout(200);
      await startMotionProbe();
      const undoToast = mp.locator('.wb-toast-undo');
      if (await undoToast.count()) await undoToast.first().click();
      else await mp.keyboard.press('Control+z');
      await waitStored(mp, GEM_BUILD.id, 'b.party[0].gems.length === 7');
      await mp.waitForTimeout(550);
      const checksUndoSeen = await stopMotionProbe();
      const checksUndoCount = parseInt(await mp.locator('#wb-tab-checks .wb-tab-count').innerText(), 10);
      assert(checksUndoCount === checksBefore && checksUndoSeen.checkStatRoll > 0, `Workbench motion: Checks summary counts roll (is-roll) when issue count drops back on undo: count=${checksUndoCount} roll=${checksUndoSeen.checkStatRoll}`);

      // Reduced motion: hooks/timers skip, CSS forces end states instantly, no animation classes appear.
      await mp.emulateMedia({ reducedMotion: 'reduce' });
      await mp.waitForTimeout(100);
      const rmCss = await mp.evaluate(() => {
        const rail = document.querySelector('.wb-roster-rail');
        const railCs = rail ? getComputedStyle(rail) : null;
        const chip = document.createElement('span');
        chip.className = 'wb-tslot-body is-leaving';
        document.body.appendChild(chip);
        const leaveAnim = getComputedStyle(chip).animationName;
        chip.className = 'wb-tslot-body is-stamp';
        const stampAnim = getComputedStyle(chip).animationName;
        chip.remove();
        const stat = document.createElement('span');
        stat.className = 'wb-insp-stat-v is-flash';
        document.body.appendChild(stat);
        const statAnim = getComputedStyle(stat).animationName;
        stat.remove();
        const classrail = document.querySelector('.wb-row-classrail');
        return {
          matches: matchMedia('(prefers-reduced-motion: reduce)').matches,
          leaveAnim, stampAnim, statAnim,
          railDur: railCs?.transitionDuration || '', classrailDur: classrail ? getComputedStyle(classrail).transitionDuration : '',
        };
      });
      assert(rmCss.matches && rmCss.leaveAnim === 'none' && rmCss.stampAnim === 'none' && rmCss.statAnim === 'none' && rmCss.railDur.split(',').every((d) => parseFloat(d) === 0) && rmCss.classrailDur.split(',').every((d) => parseFloat(d) === 0), `Workbench motion: reduced-motion CSS forces end states (no animation/transition): ${JSON.stringify(rmCss)}`);
      await gotoRoute(mp, `/build/${MAIN_BUILD.id}`);
      await mp.waitForSelector('.wb-row');
      await mp.waitForTimeout(400);
      await mp.locator('.wb-dock-tab', { hasText: 'Inspector' }).click();
      await mp.waitForTimeout(150);
      await rosterRowClick(mp, 1);
      await mp.waitForTimeout(100);
      const rmRail = await mp.locator('.wb-roster-rail').evaluate((rail) => ({ slot: rail.getAttribute('data-rail-slot'), transform: rail.style.transform, dur: getComputedStyle(rail).transitionDuration }));
      assert(rmRail.slot === '1' && /translateY\(/.test(rmRail.transform) && rmRail.dur.split(',').every((d) => parseFloat(d) === 0), `Workbench motion: reduced motion moves the rail instantly with no transition: ${JSON.stringify(rmRail)}`);
      await rosterRowClick(mp, 0);
      await mp.waitForTimeout(100);
      await startMotionProbe();
      await mp.locator('.wb-row[data-slot-index="0"] .wb-tslot[data-trait-slot="innate"] .wb-tslot-main').focus();
      await mp.keyboard.press('Alt+ArrowDown');
      await waitStored(mp, MAIN_BUILD.id, "b.party[0].creatureId === 'creature:diamond-paragon' && b.party[1].creatureId === 'creature:aegis-angel'");
      await mp.waitForTimeout(800);
      const rmSeen = await stopMotionProbe();
      assert(rmSeen.chuteExit === 0 && rmSeen.chuteEnter === 0 && rmSeen.tslotLeaving === 0 && rmSeen.tslotStamp === 0 && rmSeen.inspLeaving === 0 && rmSeen.inspStamp === 0 && rmSeen.statFlash === 0 && rmSeen.checksRoll === 0 && rmSeen.checkStatRoll === 0, `Workbench motion: reduced motion skips chute/trait/stat/checks hooks on swap: ${JSON.stringify({ exit: rmSeen.chuteExit, enter: rmSeen.chuteEnter, tsL: rmSeen.tslotLeaving, tsS: rmSeen.tslotStamp, inL: rmSeen.inspLeaving, inS: rmSeen.inspStamp, flash: rmSeen.statFlash, roll: rmSeen.checksRoll, sum: rmSeen.checkStatRoll })}`);
      assert((await statTexts()) === expectedStats('creature:diamond-paragon') && /Diamond Paragon/.test(norm(await mp.locator('.wb-row[data-slot-index="0"]').innerText())), `Workbench motion: reduced motion lands end states instantly (slot 1 = Diamond Paragon + exact stats): ${await statTexts()}`);
      await mp.emulateMedia({ reducedMotion: 'no-preference' });
      await mctx.close();
    }
    ok('Workbench v4.9/main: 4-tab workspace rail Sheet/Numbers/Playbook/Acquisition (icon-only Builds/Codex topbar, single topbar Saved chip with no .wb-saved, contextual picker/macro keyword lookup only, ?mode=team canonicalizes to Sheet, 4-item Build actions menu Share…/Duplicate/Submit…/Delete…), Option D helper-free roster 6 rows (no slot idx/right markers/sprite badges, single 2px primary-class rail with no fusion segment, clean sprite, inline class icon before larger name, family/RD meta without duplicated class word, 2×2 gear micro-rail InfoTips at creature cell right edge, stat-pair personality chip + note InfoTip at meta end) + header-free 9-box grid (Loadout Artifact/Netherstone/Spell Gems then Build-wide Relics/Cards/Guilds/Macros/Build notes/Spec & Perks, Zero fractions hidden on empty boxes + Relic/Card/Guild editors, Spec & Perks box real seal + points line + Anointments/Ascension meters + rank pips/bars + anointment markers + N more ranked + No specialization/No perks ranked states + live draft preview 0→1/5 cap before Save (Discard reverts, Save persists) + Enter/ContextMenu Open only, whole-box buttons open Inspector from blank corners, no title bars/inline notes/inline actions/acquisition mirrors, visual summaries only, dashed empty placeholder tile + icon + 9 labels), Inspector hosts Slot note + box notes editors + Add macro + 6 item-note chips + scoped acquisition badge + PersonalityPicker trigger/5×5 matrix (20 options + 5 disabled diagonal + Unset + Codex glossary link, Esc/outside close, persisted Brave + row stat-pair InfoTip, unset clears), guided Spec & Perks stacked editor (chooser first on spec-less build / 43-row Change spec chooser, compact chosen header + Codex link + Description details, Anointments promoted above collapsed Perks when ranked incl. Edit toggle/Max normal/Clear/Include Ascension/rank inputs, Save & close guard), roster row ContextMenu slot/gear actions (Copy/Paste gear Alt+C/Alt+V + paste/undo), scoped hover cards (full slot vs innate/fused/artifact only) carrying scoped SourcesBlock (full/innate/fused/artifact order stats→tricks→trait→spell→nether→gems, nether only when enabled, no cross-scope leakage), 3-tab dock Inspector/Advisor/Checks with zero Sources tab/buttons, Advisor triage feed (3 stat chips toggle category visibility, 3 top cards w/ primary actions + expandable details, grouped rows w/ expandable compact row details, dismiss hash + Show dismissed restore, picker action opens fusion picker), SourceChip InfoTip popovers (trait row, gear-line grouped slot, Gem/Artifact/Nether editors), picker hover peek + pinned preview SourceChip + PreviewTrait dialog sources, honest Unknown + "No sources recorded for this item." empty claims, no legacy tabs/Synergy matrix/Team labels, remembered box + legacy gear→Artifact + ?tab=acquisition redirect + Inspector dock collapse/expand (icon-only Open inspector), item-focus Inspector editors with Back bar, inline searchable family-grouped gem-property combobox (28 options, verbatim effects, Search/focus, Enter multi-add, duplicates disabled, P1 chips, Change, Esc restore focus, one Undo per pick), docked picker Enter/Alt+Enter Use & next/click preview/hover peek/filters Esc + Alt+Arrow swap, top-rail Acquisition page (Farm board default: summary strip, route-stage/budget/category sidebar, source-route cards, dashed Unknown card + Copy unknown, full-width full-build shopping list not tick-adjusted, Copy menu → Copy remaining locked format, route bulk Mark done + Let-last completion + Show done + exact previous-tick Undo, search/state/category/source/stage filters, view persists; Route command toggle: route-map nodes + phase sections, Next up + route-order queue, Unknown group, Where-to-find rail filter, phase collapse memory, per-phase Mark done/Clear + single-step Undo, state chips + category/source selects, Copy remaining + Playbook; copy prompt Cancel/Reset progress/Keep progress on duplicate, confirm Reset + Undo, persistence), 7-slot Animatus capacity + overflow Checks breakdown + quick remove/Undo, no bogus fusion warning with Endowment while self-fusion still gets advice, context-menu Swap with slot + Undo, no-stack warnings, glossary hover persistence + Open in Codex deep link, 11px floor + 0 native titles, Workbench motion pack (one-shot sprite chute on pick/Alt+Arrow swap/Undo/fusion socket with old exit + new enter sprites, 2px brass active-slot rail glider with transform change + preserved is-selected/aria-current and no first-placement transition, stat count-up ending at exact final values + changed-field flash, trait chip + Inspector collapse/stamp with temporary aria-hidden leaving element and no duplicate info, Checks badge roll + pulse and summary roll on issue count change, single 2px primary-class rails from --class-* tokens (Option D no fusion segment), reduced-motion CSS + hooks landing end states instantly with zero motion classes)');
  }

  // ---------------------------------------------------------------- Numbers Observatory Rail (one continuous page, no section nav/presets, real replay + tick benches)
  if (want('numbers')) {
    const { context, page } = await newPage({ width: 1440, height: 1000 }, { seedBuilds: [MAIN_BUILD, UPGRADE_TARGET] });
    const readNumbersRoute = async () => page.evaluate(() => {
      const hash = new URL(location.href).hash.slice(1);
      const qIdx = hash.indexOf('?');
      return { path: qIdx >= 0 ? hash.slice(0, qIdx) : hash, params: Object.fromEntries(new URLSearchParams(qIdx >= 0 ? hash.slice(qIdx + 1) : '')) };
    });
    const waitSectionLanded = async (p, id, label) => {
      await p.waitForFunction((sectionId) => {
        const el = document.getElementById(sectionId);
        if (!el) return false;
        const ws = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--workspace-h')) || 34;
        const top = el.getBoundingClientRect().top;
        const maxScroll = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
        const nearBottom = maxScroll > 0 && window.scrollY >= maxScroll - 150;
        return (top >= ws - 2 && top <= ws + 34) || (nearBottom && top >= ws - 2 && top < window.innerHeight * 0.75);
      }, id, { timeout: 12000 });
      assert(true, `${label}: #${id} lands below the workspace bar (legacy ?tab= scroll-once)`);
    };
    const scrollToSection = async (sectionId) => {
      await page.evaluate((id) => document.getElementById(id)?.scrollIntoView({ block: 'start', behavior: 'instant' }), sectionId);
      await page.waitForTimeout(250);
    };

    await gotoRoute(page, `/build/${MAIN_BUILD.id}/numbers`);
    await page.waitForSelector('.numbers-page .numbers-obs-rail');
    await page.waitForSelector('#numbers-panel-optimize .optimize-page', { timeout: 15000 });
    await page.waitForSelector('#numbers-panel-upgrade .upgrade-page', { timeout: 15000 });
    await page.waitForTimeout(500);

    // One continuous Observatory page: NO section nav / jump rail / scrollspy / tablist / presets / native <select>.
    assert((await page.locator('.numbers-tabsbar, .numbers-page [role="tablist"], .numbers-page [aria-selected], .numbers-page .obs-tab, .numbers-sticky-bar, .numbers-jump-bar, .numbers-jump-rail, .numbers-jump-static, .numbers-sticky-sentinel, .numbers-page select, .numbers-page .opt-preset-card, .numbers-page .up-preset').count()) === 0, 'Numbers has NO section nav/jump rail/scrollspy/tab strip/tablist/aria-selected/select/presets (incl. Optimize + Upgrade)');
    const numSections = await page.locator('.numbers-page [data-numbers-section]').evaluateAll((els) => els.map((el) => ({ id: el.getAttribute('data-numbers-section'), dom: el.id })));
    assert(numSections.map((s) => s.id).join('|') === 'overview|timeline|breakdown|advisor|coverage|log|optimize|upgrade' && numSections.map((s) => s.dom).join('|') === 'numbers-overview|numbers-panel-replay|numbers-panel-breakdown|numbers-panel-advisor|numbers-panel-coverage|numbers-panel-log|numbers-panel-optimize|numbers-panel-upgrade', `Numbers renders all eight sections in flow order: ${JSON.stringify(numSections)}`);
    // Optimize + Upgrade embedded lazy chunks load and stay mounted/visible (never hidden tab panels).
    const optChunkLoaded = await page.evaluate(() => performance.getEntriesByType('resource').some((r) => /\/assets\/OptimizePage-.*\.js$/.test(r.name)));
    const upgradeChunkLoaded = await page.evaluate(() => performance.getEntriesByType('resource').some((r) => /\/assets\/UpgradePage-.*\.js$/.test(r.name)));
    assert(optChunkLoaded && upgradeChunkLoaded, 'embedded Optimize and Upgrade lazy chunks load on initial Numbers mount');
    assert((await page.locator('#numbers-panel-optimize').isVisible()) && (await page.locator('#numbers-panel-upgrade').isVisible()), 'Optimize and Upgrade sections are visible in the one-page flow (no hidden tab panels)');

    // Observatory layout: main column + sticky right rail.
    const obsLayout = await page.evaluate(() => {
      const layout = document.querySelector('.numbers-obs-layout');
      const main = document.querySelector('.numbers-obs-main');
      const rail = document.querySelector('.numbers-obs-rail[data-numbers-rail]');
      const r = (el) => { const x = el.getBoundingClientRect(); return { x: Math.round(x.x), y: Math.round(x.y), w: Math.round(x.width), h: Math.round(x.height) }; };
      return {
        display: layout ? getComputedStyle(layout).display : '',
        cols: layout ? getComputedStyle(layout).gridTemplateColumns : '',
        main: main ? r(main) : null,
        rail: rail ? r(rail) : null,
        railPos: rail ? getComputedStyle(rail).position : '',
        overflow: document.documentElement.scrollWidth - window.innerWidth,
      };
    });
    assert(obsLayout.display === 'grid' && obsLayout.main && obsLayout.rail && obsLayout.rail.x > obsLayout.main.x + 200 && obsLayout.rail.w >= 280 && obsLayout.rail.w <= 320 && obsLayout.railPos === 'sticky' && obsLayout.overflow <= 0, `Numbers Observatory layout: main column + sticky 300px right rail: ${JSON.stringify(obsLayout)}`);
    const railInfo = await page.evaluate(() => {
      const rail = document.querySelector('[data-numbers-rail]');
      return {
        title: (rail?.querySelector('.numbers-hero-title')?.textContent || '').trim(),
        spec: !!rail?.querySelector('.numbers-hero-spec'),
        klass: !!rail?.querySelector('.numbers-class-chip'),
        badges: Array.from(rail?.querySelectorAll('.sim-badge') || []).map((b) => (b.textContent || '').trim()),
        kicker: rail?.querySelectorAll('.obs-kicker').length || 0,
        mode: (rail?.querySelector('.numbers-obs-head .numbers-panel-meta')?.textContent || '').trim(),
        dial: rail?.querySelectorAll('.numbers-obs-dial').length || 0,
        legend: rail?.querySelectorAll('.numbers-obs-leg').length || 0,
        facts: rail?.querySelectorAll('.numbers-obs-facts').length || 0,
        verdict: (() => {
          const v = rail?.querySelector('[data-observatory-verdict]');
          return v ? {
            cls: v.className,
            text: (v.textContent || '').replace(/\s+/g, ' ').trim(),
            turns: (v.querySelector('.numbers-obs-verdict-turns')?.textContent || '').trim(),
            state: (v.querySelector('.numbers-obs-verdict-state')?.textContent || '').trim(),
            art: v.querySelectorAll('.numbers-obs-verdict-art').length,
          } : null;
        })(),
        bars: Array.from(rail?.querySelectorAll('[data-observatory-bar]') || []).map((b) => ({
          key: b.getAttribute('data-observatory-bar'),
          text: (b.textContent || '').replace(/\s+/g, ' ').trim(),
          label: b.querySelector('.numbers-obs-bar')?.getAttribute('aria-label') || '',
        })),
        gauges: Array.from(rail?.querySelectorAll('[data-observatory-metric]') || []).map((g) => ({ key: g.getAttribute('data-observatory-metric'), label: (g.querySelector('.obs-tile-label')?.textContent || '').replace(/\s+/g, ' ').trim(), value: (g.querySelector('.obs-tile-value')?.textContent || '').trim() })),
        remember: (rail?.querySelector('[data-numbers-remember]')?.textContent || '').replace(/\s+/g, ' ').trim(),
        resetDisabled: !!rail?.querySelector('[data-reset-ticks]')?.disabled,
      };
    });
    assert(railInfo.title === MAIN_BUILD.name && railInfo.spec && railInfo.klass && railInfo.badges.includes('Simulated') && railInfo.kicker === 0 && railInfo.dial === 0 && railInfo.legend === 0 && railInfo.facts === 0 && railInfo.mode === 'expected run', `Observatory rail shows build identity, Simulated badge, expected run mode and removes kicker/radial dial/rings/quick facts: ${JSON.stringify(railInfo)}`);
    assert(railInfo.verdict && /is-(?:cleared|unclear)/.test(railInfo.verdict.cls) && railInfo.verdict.turns.length > 0 && /^(?:Cleared|Not cleared)$/.test(railInfo.verdict.state) && railInfo.verdict.art === 1 && /turns?|Not cleared/.test(railInfo.verdict.text), `Observatory verdict hero shows real sprite + turns + Cleared/Not cleared chip: ${JSON.stringify(railInfo.verdict)}`);
    assert(railInfo.bars.map((b) => b.key).join('|') === 'enemy|team|coverage' && /Enemy HP removed/.test(railInfo.bars[0].text) && /Team HP/.test(railInfo.bars[1].text) && /Coverage/.test(railInfo.bars[2].text) && /Enemy HP removed/.test(railInfo.bars[0].label) && /Team HP remaining/.test(railInfo.bars[1].label) && /Coverage .* exact/.test(railInfo.bars[2].label), `Observatory rail renders gold Enemy HP removed + green Team HP + stacked violet Coverage bars: ${JSON.stringify(railInfo.bars)}`);
    const gaugeKeys = railInfo.gauges.map((g) => g.key).join('|');
    assert(gaugeKeys === 'damage|survivability|consistency|range' && railInfo.gauges.map((g) => g.label).join('|') === 'Damage|Survivability|Consistency|Best / worst' && railInfo.gauges.every((g) => g.value.length > 0) && (await page.locator('[data-numbers-rail] [data-observatory-metric="turns"]').count()) === 0 && /Local-only ticks · not saved yet/.test(railInfo.remember) && railInfo.resetDisabled, `Observatory rail shows 4 compact stat rows (damage/survivability/consistency/range), empty local-only ticks chip + disabled Reset ticks: ${JSON.stringify(railInfo)}`);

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
    const numbersDomText = norm(await page.locator('.numbers-page').evaluate((el) => el.textContent || ''));
    assert(!/Worst-case floor divided by expected damage|Turns used to clear every wave|First turn the training dummy reaches zero HP|Dummy keeps absorbing after defeat|clear credit caps at remaining HP|Credited damage is capped at remaining enemy HP|no flat stat\/level multiplier/i.test(numbersDomText), 'Numbers drops removed stat/math prose sentences from the UI/DOM');
    assert((await page.locator('.numbers-page [aria-label="Turns to clear details"], .numbers-page [aria-label="Consistency details"], .numbers-page [aria-label="Time to kill details"]').count()) === 0, 'Numbers drops removed stat/math InfoTips (labels + numbers only)');
    const numbersFoot = (await page.locator('.numbers-foot-links a').allInnerTexts()).map(norm);
    assert(numbersFoot.join('|') === 'Playbook' && (await page.locator('.numbers-foot-links a[href*="/optimize"]').count()) === 0, `Numbers footer keeps Playbook only (no old Optimize link): ${numbersFoot.join(' | ')}`);

    // Real battle replay arena + ReplayControls + BattleTimeline lanes + Important/All events + Options popover.
    const timelineSection = page.locator('#numbers-panel-replay');
    assert((await timelineSection.count()) === 1 && (await timelineSection.evaluate((el) => el.classList.contains('numbers-obs-replay'))) && (await page.locator('.numbers-page .replay-panel').count()) === 0, 'Timeline section is the Observatory replay (no legacy embedded ReplayPanel)');
    const replayMeta = norm(await timelineSection.locator('.numbers-tl-strip-meta').innerText());
    assert(/events? .*turn/.test(replayMeta), `Timeline shows event/turn counts: ${replayMeta}`);
    const replayInfo = await timelineSection.evaluate((el) => ({
      stage: el.querySelectorAll('.replay-stage').length,
      units: el.querySelectorAll('.replay-stage .replay-unit').length,
      allyUnits: el.querySelectorAll('.replay-stage .replay-unit[data-side="ally"]').length,
      enemyUnits: el.querySelectorAll('.replay-stage .replay-unit[data-side="enemy"]').length,
      controls: el.querySelectorAll('.replay-transport .replay-ctl-btn').length,
      turnChips: el.querySelectorAll('.numbers-turn-chips .numbers-turn-chip').length,
      lanes: el.querySelectorAll('.numbers-replay-lanes .numbers-tl-lane').length,
      tlMarks: el.querySelectorAll('.numbers-replay-lanes .numbers-tl-mark').length,
      tlDots: el.querySelectorAll('.numbers-tl-dot').length,
      eventStrip: el.querySelectorAll('.numbers-event-strip').length,
      eventPosLegacy: el.querySelectorAll('.numbers-event-pos').length,
      turnDetailLegacy: el.querySelectorAll('.numbers-stage-turn-detail').length,
      filterCount: (el.querySelector('[data-filter-count]')?.textContent || '').replace(/\s+/g, ' ').trim(),
      presets: Array.from(el.querySelectorAll('[data-replay-preset]')).map((b) => ({ id: b.getAttribute('data-replay-preset'), text: (b.textContent || '').trim(), pressed: b.getAttribute('aria-pressed') })),
      optionsExpanded: el.querySelector('[data-replay-options]')?.getAttribute('aria-expanded') || '',
      filtersClosed: Array.from(el.querySelectorAll('[data-event-filter]')).map((i) => i.getAttribute('data-event-filter')),
      outcome: (el.querySelector('.replay-outcome')?.innerText || '').replace(/\s+/g, ' ').trim(),
      outcomeRole: el.querySelector('.replay-outcome')?.getAttribute('role') || '',
      beats: Number(el.getAttribute('data-beats') || '0'),
    }));
    assert(replayInfo.stage === 1 && replayInfo.units >= 2 && replayInfo.allyUnits >= 1 && replayInfo.enemyUnits >= 1 && replayInfo.controls >= 4 && replayInfo.turnChips >= 1 && replayInfo.lanes >= 2 && replayInfo.tlMarks >= 1 && replayInfo.tlDots === 0 && replayInfo.eventStrip === 0 && replayInfo.eventPosLegacy === 0 && replayInfo.turnDetailLegacy === 0, `Numbers replay renders the real arena, ReplayControls, turn chips and HP-lane BattleTimeline marks and removes old event strip/turn detail/dots: ${JSON.stringify(replayInfo)}`);
    assert(replayInfo.presets.length === 2 && replayInfo.presets.map((p) => p.id).join('|') === 'important|all' && replayInfo.presets.map((p) => p.text).join('|') === 'Important|All events' && replayInfo.presets[0].pressed === 'true' && replayInfo.presets[1].pressed === 'false' && replayInfo.optionsExpanded === 'false' && replayInfo.filtersClosed.length === 0, `Replay defaults to Important preset with compact closed Options popover and no filter checkbox row: ${JSON.stringify(replayInfo.presets)}`);
    assert(replayInfo.outcomeRole === 'status' && /^(CLEARED|FAILED|WIPED)/.test(replayInfo.outcome) && /turns?/.test(replayInfo.outcome) && /deaths?/.test(replayInfo.outcome) && /Enemy HP/.test(replayInfo.outcome) && /Expected run/.test(replayInfo.outcome), `Numbers replay outcome banner: ${replayInfo.outcome.slice(0, 180)}`);
    const totalEvents = replayInfo.beats;
    const countMatch = replayInfo.filterCount.match(/^Showing (\d+) of (\d+) events(?: · (\d+) hidden(?: \((\d+) routine\))?)? · click to seek$/);
    assert(totalEvents > 0 && countMatch && Number(countMatch[2]) === totalEvents, `event count text matches Showing X of Y events · N hidden (R routine) · click to seek: ${replayInfo.filterCount}`);
    const importantVisible = Number(countMatch[1]);
    const hiddenCount = replayInfo.filterCount.includes('hidden') ? Number(countMatch[3] || 0) : 0;
    assert(importantVisible >= 1 && importantVisible < totalEvents && hiddenCount === totalEvents - importantVisible, `Important preset hides noise events by default (${importantVisible} of ${totalEvents}, ${hiddenCount} hidden): ${replayInfo.filterCount}`);
    // Transport steps the arena position (no event strip).
    const stagePos = () => page.locator('.replay-stage .replay-event-pos').innerText().then(norm);
    const stagePosBefore = await stagePos();
    await timelineSection.locator('.replay-transport .replay-ctl-btn[aria-label^="Next event"]').click();
    await page.waitForTimeout(250);
    assert(/^Event \d+ \/ \d+$/.test(stagePosBefore) && (await stagePos()) !== stagePosBefore, `Replay transport steps the arena event position (${stagePosBefore} -> ${await stagePos()})`);
    const turnChipCount = await page.locator('.numbers-turn-chip').count();
    const lastChip = page.locator('.numbers-turn-chip').last();
    const lastChipLabel = await lastChip.getAttribute('aria-label');
    const lastTurn = Number((lastChipLabel || '').match(/Turn (\d+)/)?.[1]);
    await lastChip.click();
    await page.waitForTimeout(300);
    assert(turnChipCount >= 1 && lastTurn >= 1 && (await lastChip.getAttribute('aria-pressed')) === 'true' && /^Event \d+ \/ \d+$/.test(await stagePos()), `turn chips seek the arena (${lastChipLabel}) with active chip + event position`);
    // RNG modes switch the trace + outcome mode tag.
    const rngBtns = timelineSection.locator('.replay-rng-btn');
    assert((await rngBtns.allInnerTexts()).map(norm).join('|') === 'Expected|Best|Worst', 'Replay exposes Expected/Best/Worst RNG modes');
    await rngBtns.nth(1).click();
    await page.waitForTimeout(250);
    assert((await timelineSection.getAttribute('data-rng')) === 'best' && norm(await timelineSection.locator('.replay-outcome-mode').innerText()) === 'Best case run', 'Best RNG mode switches the replay trace + outcome banner mode tag');
    await rngBtns.nth(2).click();
    await page.waitForTimeout(250);
    assert((await timelineSection.getAttribute('data-rng')) === 'worst' && norm(await timelineSection.locator('.replay-outcome-mode').innerText()) === 'Worst case run', 'Worst RNG mode updates the outcome banner mode tag');
    await rngBtns.nth(0).click();
    await page.waitForTimeout(200);
    assert((await timelineSection.getAttribute('data-rng')) === 'expected' && norm(await timelineSection.locator('.replay-outcome-mode').innerText()) === 'Expected run', 'Expected RNG mode restores the Expected run mode tag');
    assert(!/1-turn clear/i.test(norm(await timelineSection.innerText())), 'Replay has no misleading 1-turn clear copy');

    // Event list: preview 10 + Show all/fewer count visible events; Options popover (Approx/Enemy/Jump/Key ↹); row seek.
    const eventsPanel = timelineSection.locator('.numbers-events-panel');
    const eventRowsInitial = await eventsPanel.locator('.numbers-events-row').count();
    assert(eventRowsInitial >= 1 && eventRowsInitial <= 10 && eventRowsInitial === Math.min(10, importantVisible), `events preview caps at 10 visible rows (${eventRowsInitial} of ${importantVisible} visible / ${totalEvents})`);
    if (importantVisible > 10) {
      const evBtn = eventsPanel.locator('.numbers-show-more');
      assert((await evBtn.count()) === 1 && norm(await evBtn.innerText()) === `Show all ${importantVisible} events`, `events offers Show all ${importantVisible} visible events: ${norm(await evBtn.innerText())}`);
      await evBtn.click();
      await page.waitForTimeout(200);
      assert((await eventsPanel.locator('.numbers-events-row').count()) === importantVisible && norm(await evBtn.innerText()) === 'Show fewer', 'events Show all expands to every visible event; Show fewer collapses');
      await evBtn.click();
      await page.waitForTimeout(200);
      assert((await eventsPanel.locator('.numbers-events-row').count()) === eventRowsInitial, 'events Show fewer restores the preview');
    }
    await timelineSection.locator('[data-replay-options]').click();
    await page.waitForSelector('.numbers-replay-pop[role="dialog"]');
    const optionsInfo = await page.evaluate(() => {
      const pop = document.querySelector('.numbers-replay-pop');
      return {
        filters: Array.from(pop?.querySelectorAll('[data-event-filter]') ?? []).map((i) => i.getAttribute('data-event-filter')),
        jump: !!pop?.querySelector('[data-jump-input]'),
        go: !!pop?.querySelector('[data-jump-go]'),
        keyPrev: !!pop?.querySelector('[data-key-prev]'),
        keyNext: !!pop?.querySelector('[data-key-next]'),
        text: (pop?.textContent || '').replace(/\s+/g, ' ').trim(),
      };
    });
    assert(optionsInfo.filters.join('|') === 'approx|enemy' && optionsInfo.jump && optionsInfo.go && optionsInfo.keyPrev && optionsInfo.keyNext && /Approx events/.test(optionsInfo.text) && /Enemy turns/.test(optionsInfo.text) && /Jump/.test(optionsInfo.text) && /Key/.test(optionsInfo.text), `Options popover holds Approx events + Enemy turns + Jump event # + Key prev/next: ${JSON.stringify(optionsInfo)}`);
    // Jump-to-event (visible ordinal) closes the popover and seeks; Key ›/‹ step visible key events.
    await timelineSection.locator('[data-jump-input]').fill('5');
    await timelineSection.locator('[data-jump-go]').click();
    await page.waitForTimeout(300);
    assert((await page.locator('.numbers-replay-pop').count()) === 0, 'Jump Go closes the Options popover');
    const afterJumpPos = await stagePos();
    const afterJumpIndex = Number(afterJumpPos.match(/^Event (\d+) \//)?.[1] || '0');
    assert(afterJumpIndex >= 5 && afterJumpIndex <= totalEvents, `jump-to-event 5 moves the replay to the 5th visible event (raw ${afterJumpPos})`);
    await timelineSection.locator('[data-replay-options]').click();
    await page.waitForSelector('.numbers-replay-pop[role="dialog"]');
    await timelineSection.locator('[data-key-next]').click();
    await page.waitForTimeout(300);
    const keyNextPos = await stagePos();
    const keyNextIndex = Number(keyNextPos.match(/^Event (\d+) \//)?.[1] || '0');
    assert(keyNextIndex > afterJumpIndex, `Key › jumps to the next visible key event (${afterJumpIndex} -> ${keyNextIndex})`);
    await timelineSection.locator('[data-key-prev]').click();
    await page.waitForTimeout(300);
    const keyPrevPos = await stagePos();
    const keyPrevIndex = Number(keyPrevPos.match(/^Event (\d+) \//)?.[1] || '0');
    assert(keyPrevIndex >= 1 && keyPrevIndex < keyNextIndex, `Key ‹ returns to the previous visible key event (${keyNextIndex} -> ${keyPrevIndex})`);
    await page.keyboard.press('Escape');
    await page.waitForSelector('.numbers-replay-pop', { state: 'detached', timeout: 3000 });
    assert((await timelineSection.locator('[data-replay-options]').getAttribute('aria-expanded')) === 'false', 'Esc closes the Options popover');
    const rowIndex = Number(await eventsPanel.locator('.numbers-events-row').nth(1).getAttribute('data-event-index'));
    await eventsPanel.locator('.numbers-events-row').nth(1).click();
    await page.waitForTimeout(250);
    assert((await stagePos()) === `Event ${rowIndex + 1} / ${totalEvents}`, `clicking an event row seeks the replay to that event (${await stagePos()})`);
    // All events preset shows every beat (including noise) via the same visible list; persists as local replayPreset.
    await timelineSection.locator('[data-replay-preset="all"]').click();
    await page.waitForTimeout(300);
    assert((await timelineSection.locator('[data-replay-preset="all"]').getAttribute('aria-pressed')) === 'true' && norm(await timelineSection.locator('[data-filter-count]').innerText()) === `Showing ${totalEvents} of ${totalEvents} events · click to seek` && (await readStorageJson(page, `atlas.numbers.ticks.${MAIN_BUILD.id}.v1`))?.replayPreset === 'all', `All events preset shows every beat (${totalEvents}) and saves local replayPreset: ${norm(await timelineSection.locator('[data-filter-count]').innerText())}`);
    // Context menus on turn chip + event row (Seek/Copy).
    await timelineSection.locator('.numbers-turn-chip').first().click({ button: 'right' });
    await page.waitForSelector('.ctx-menu[role="menu"]', { timeout: 4000 });
    const turnMenu = norm(await page.locator('.ctx-menu[role="menu"]').first().innerText());
    assert(/Seek to T1/.test(turnMenu) && /Copy turn summary/.test(turnMenu), `Numbers turn chip ContextMenu offers Seek/Copy: ${turnMenu}`);
    await page.keyboard.press('Escape');
    await page.waitForSelector('.ctx-menu', { state: 'detached', timeout: 3000 });
    await eventsPanel.locator('.numbers-events-row').first().click({ button: 'right' });
    await page.waitForSelector('.ctx-menu[role="menu"]', { timeout: 4000 });
    const eventMenu = norm(await page.locator('.ctx-menu[role="menu"]').first().innerText());
    assert(/Seek to event/.test(eventMenu) && /Copy event summary/.test(eventMenu), `Numbers event row ContextMenu offers Seek/Copy: ${eventMenu}`);
    await page.keyboard.press('Escape');
    await page.waitForSelector('.ctx-menu', { state: 'detached', timeout: 3000 });

    // Breakdown: charts, Damage types enemy-only "Simulated damage dealt", enemies/sources previews.
    await scrollToSection('numbers-panel-breakdown');
    assert((await page.locator('.numbers-chart-panel').count()) === 1 && (await page.locator('.numbers-party-row').count()) === 6, 'Breakdown renders turn chart + six party rows');
    assert((await page.locator('.numbers-enemies-panel').count()) === 1, 'Breakdown renders enemies panel');
    const breakdownText = norm(await page.locator('.numbers-breakdown-v4').innerText());
    assert((await page.locator('.numbers-viz-grid .numbers-viz-card').count()) === 4 && /Worst · Expected · Best/.test(breakdownText) && /Damage types/.test(breakdownText) && /Statuses by turn/.test(breakdownText) && /Event mix/.test(breakdownText) && /By source/.test(breakdownText), 'Breakdown renders Worst/Expected/Best, damage types, statuses by turn, event mix and by-source charts');
    const damageKindsMeta = norm(await page.locator('.numbers-viz-card[aria-label="Damage types"] .numbers-panel-meta').innerText());
    assert(damageKindsMeta === 'Simulated damage dealt' && (await page.locator('.numbers-viz-card[aria-label="Damage types"] [aria-label="Damage dealt to enemies by type"]').count()) >= 1, `Damage types is enemy-target only and labelled Simulated damage dealt: ${damageKindsMeta}`);
    assert(/Took /.test(norm(await page.locator('.numbers-outcome-panel').innerText())) && /took /.test(norm(await page.locator('[data-observatory-metric="survivability"]').innerText())), 'damageTaken stays separate (Outcome panel + rail survivability delta)');
    assert((await page.locator('.numbers-party-panel').count()) === 1 && (await page.locator('.numbers-party-panel .numbers-party-dmg').count()) >= 1, 'Party panel shows per-creature damage share from trace');
    await shot(page, '11-numbers-desktop', true);
    const enemiesPanel = page.locator('.numbers-enemies-panel');
    const enemyRowsInitial = await enemiesPanel.locator('.numbers-enemy-row').count();
    const enemyTotal = Number((norm(await enemiesPanel.locator('.numbers-panel-meta').innerText()).match(/^(\d+)/) || [])[1] || 0);
    assert(enemyRowsInitial >= 1 && enemyRowsInitial <= 12 && enemyRowsInitial <= enemyTotal, `enemies preview caps at 12 rows (${enemyRowsInitial} of ${enemyTotal})`);
    if (enemyTotal > 12) {
      const enBtn = enemiesPanel.locator('.numbers-show-more');
      assert((await enBtn.count()) === 1 && /Show all \d+ enemies/.test(norm(await enBtn.innerText())), 'enemies offers Show all');
      await enBtn.click();
      await page.waitForTimeout(200);
      assert((await enemiesPanel.locator('.numbers-enemy-row').count()) === enemyTotal && norm(await enBtn.innerText()) === 'Show fewer', 'enemies Show all expands + Show fewer');
      await enBtn.click();
      await page.waitForTimeout(150);
    }
    const sourcesPanel = page.locator('.numbers-source-panel');
    const sourceRowsInitial = await sourcesPanel.locator('.numbers-breakdown .sim-bar-row').count();
    assert(sourceRowsInitial >= 1 && sourceRowsInitial <= 10, `by-source preview caps at 10 rows (${sourceRowsInitial})`);
    if (await sourcesPanel.locator('.numbers-show-more').count()) {
      const srcBtn = sourcesPanel.locator('.numbers-show-more');
      assert(/Show all \d+ sources/.test(norm(await srcBtn.innerText())), 'by-source offers Show all sources');
      await srcBtn.click();
      await page.waitForTimeout(150);
      const sourceRowsExpanded = await sourcesPanel.locator('.numbers-breakdown .sim-bar-row').count();
      assert(sourceRowsExpanded > sourceRowsInitial && norm(await srcBtn.innerText()) === 'Show fewer', `by-source Show all expands (${sourceRowsInitial} -> ${sourceRowsExpanded})`);
      await srcBtn.click();
      await page.waitForTimeout(150);
    }

    // Advisor + Coverage sections.
    await scrollToSection('numbers-panel-advisor');
    assert((await page.locator('.numbers-advisor-strip').count()) === 1, 'Advisor section renders measured next steps strip');
    await scrollToSection('numbers-panel-coverage');
    assert((await page.locator('.numbers-coverage-tab .numbers-cov-panel').count()) === 2, 'Coverage section renders player + enemy modeled coverage panels');
    const covText = norm(await page.locator('.numbers-coverage-tab').innerText());
    assert(/Coverage/i.test(covText) && /modeled/i.test(covText), 'Coverage section shows modeled coverage copy');

    // Log section: preview 12 + Show all/fewer, filter, active-turn emphasis.
    await scrollToSection('numbers-panel-log');
    const logSection = page.locator('#numbers-panel-log');
    const logLinesInitial = await logSection.locator('.numbers-log-line').count();
    assert(logLinesInitial >= 1 && logLinesInitial <= 12, `Log previews at most 12 lines (${logLinesInitial})`);
    const logMore = logSection.locator('.numbers-show-more');
    if (await logMore.count()) {
      const logBtnText = norm(await logMore.innerText());
      assert(/Show all \d+ lines/.test(logBtnText), `Log offers ${logBtnText}`);
      await logMore.click();
      await page.waitForTimeout(200);
      assert((await logSection.locator('.numbers-log-line').count()) > logLinesInitial && norm(await logMore.innerText()) === 'Show fewer', 'Log Show all expands, Show fewer collapses');
      await logMore.click();
      await page.waitForTimeout(150);
      assert((await logSection.locator('.numbers-log-line').count()) === logLinesInitial, 'Log Show fewer restores the preview');
    }
    await logSection.locator('input[aria-label="Filter simulated turn log"]').fill('turn');
    await page.waitForTimeout(200);
    assert((await logSection.locator('.numbers-log-line').count()) > 0, 'log filter narrows lines');
    await logSection.locator('.numbers-log-search .search-clear').click();
    await page.waitForTimeout(200);
    assert((await logSection.locator('.numbers-log-line').count()) === logLinesInitial && (await logSection.locator('.numbers-log-line.is-active-turn').count()) >= 1, 'clearing log filter restores preview; active-turn lines are emphasized from playback');
    await page.locator('.numbers-turn-chip').first().click();
    await page.waitForTimeout(250);
    assert(/^Event \d+ \/ \d+$/.test(norm(await page.locator('.replay-stage .replay-event-pos').innerText())) && (await logSection.locator('.numbers-log-line.is-active-turn').first().innerText()).includes('T1'), 'turn chip seek updates the arena event position + log active-turn emphasis');

    // Optimize: tick cells + fine sliders sync, remembered ticks local store, planning caps single-choice, Reset ticks.
    const optSection = page.locator('#numbers-panel-optimize');
    const ticksKey = `atlas.numbers.ticks.${MAIN_BUILD.id}.v1`;
    assert((await optSection.locator('[data-goal-weight]').count()) === 8 && (await optSection.locator('[data-weight-cell]').count()) === 88 && (await optSection.locator('[data-weight-slider]').count()) === 8, 'Optimize exposes 8 goal weight rows as 0–10 tick cells synced with 8 fine sliders');
    assert((await optSection.locator('[data-weight-slider="damage"]').inputValue()) === (await optSection.locator('[data-weight-value="damage"]').innerText()).trim(), 'goal weight tick cell + slider + value start in sync');
    await optSection.locator('[data-weight-cell="damage:10"]').click();
    await page.waitForTimeout(200);
    assert((await optSection.locator('[data-weight-slider="damage"]').inputValue()) === '10' && (await optSection.locator('[data-weight-value="damage"]').innerText()).trim() === '10' && (await optSection.locator('[data-weight-cell="damage:10"]').getAttribute('aria-pressed')) === 'true', 'clicking weight cell 10 syncs the fine slider + value');
    await optSection.locator('[data-weight-slider="damage"]').fill('6');
    await page.waitForTimeout(200);
    assert((await optSection.locator('[data-weight-cell="damage:6"]').getAttribute('aria-pressed')) === 'true' && (await optSection.locator('[data-weight-value="damage"]').innerText()).trim() === '6', 'fine slider updates the synced tick cell');
    await optSection.locator('details.opt-advanced > summary').click();
    await page.waitForTimeout(200);
    assert((await optSection.locator('[data-opt-tick="gear:upgrade"]').count()) === 1 && (await optSection.locator('[data-opt-tick="gear:keep"]').count()) === 1 && (await optSection.locator('[data-stage-caps] [data-stage-cap]').count()) === 6, 'Optimize Advanced setup uses tick groups (gear policy + 6 single-choice planning caps), no selects/presets');
    await optSection.locator('[data-opt-tick="gear:upgrade"]').check();
    await optSection.locator('[data-stage-cap="early"]').check();
    await page.waitForTimeout(300);
    assert((await optSection.locator('[data-stage-cap="early"]').isChecked()) && (await optSection.locator('[data-stage-cap="none"]').isChecked()) === false && (await optSection.locator('[data-stage-caps] input:checked').count()) === 1, 'planning caps are single-choice (early checked, none unchecked)');
    assert(/Active planning cap:/.test(norm(await optSection.locator('.opt-caps-line').innerText())), 'selecting a planning cap shows the caps line');
    const optTicks = await readStorageJson(page, ticksKey);
    assert(optTicks && optTicks.goals?.damage === 6 && optTicks.stageId === 'early', `remembered ticks store weights + planning cap locally: ${JSON.stringify({ damage: optTicks?.goals?.damage, stageId: optTicks?.stageId })}`);
    const perBuildConfig = await readStorageJson(page, `atlas.optimize.config.build.${MAIN_BUILD.id}.v1`);
    assert(perBuildConfig && perBuildConfig.gearPolicy === 'upgrade' && perBuildConfig.stageId === 'early', 'Optimize saves per-build config override (gear policy + cap)');
    assert((await readStorageJson(page, OPTIMIZE_CONFIG_GLOBAL_KEY)) == null, 'Optimize does not write global defaults');
    assert(/Remembered for this build · saved locally/.test(norm(await page.locator('[data-numbers-rail] [data-numbers-remember]').innerText())) && (await page.locator('[data-numbers-rail] [data-numbers-remember] [data-save-state]').getAttribute('data-save-state')) === 'saved' && !(await page.locator('[data-numbers-rail] [data-reset-ticks]').isDisabled()), 'Observatory rail remembered-ticks chip reflects stored local ticks + Reset enabled');
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('#numbers-panel-optimize .optimize-page', { timeout: 15000 });
    await page.waitForTimeout(500);
    assert((await page.locator('#numbers-panel-optimize [data-weight-slider="damage"]').inputValue()) === '6' && (await page.locator('#numbers-panel-optimize [data-weight-cell="damage:6"]').getAttribute('aria-pressed')) === 'true' && (await page.locator('#numbers-panel-optimize [data-opt-tick="gear:upgrade"]').isChecked()) && (await page.locator('#numbers-panel-optimize [data-opt-tick="gear:upgrade"]').isChecked()) && (await page.locator('#numbers-panel-optimize [data-stage-cap="early"]').isChecked()), 'remembered Optimize ticks (weight, gear policy, planning cap) restore from localStorage after reload');
    assert((await page.locator('#numbers-panel-replay [data-replay-preset="all"]').getAttribute('aria-pressed')) === 'true' && (await page.locator('#numbers-panel-replay [data-replay-preset="important"]').getAttribute('aria-pressed')) === 'false', 'remembered replayPreset (All events) restores from the local ticks store after reload');
    await page.locator('[data-numbers-rail] [data-reset-ticks]').click();
    await page.waitForTimeout(350);
    assert((await readStorageJson(page, ticksKey)) == null && /Local-only ticks · not saved yet/.test(norm(await page.locator('[data-numbers-rail] [data-numbers-remember]').innerText())) && (await page.locator('[data-numbers-rail] [data-reset-ticks]').isDisabled()), 'Reset ticks clears atlas.numbers.ticks.<buildId>.v1 locally and resets the rail chip');
    assert((await page.locator('#numbers-panel-optimize [data-weight-slider="damage"]').inputValue()) === (await page.locator('#numbers-panel-optimize [data-weight-value="damage"]').innerText()).trim() && !(await page.locator('#numbers-panel-optimize [data-stage-cap="early"]').isChecked()) && (await page.locator('#numbers-panel-optimize [data-stage-cap="none"]').isChecked()), 'Reset ticks restores default weights + None planning cap in the mounted Optimize section');
    assert((await page.locator('#numbers-panel-replay [data-replay-preset="important"]').getAttribute('aria-pressed')) === 'true', 'Reset ticks restores the default Important replay preset');
    // Optimize config state survives scrolling / external URL changes (always mounted inline).
    const damageBefore = await optSection.locator('[data-weight-value="damage"]').innerText();
    await scrollToSection('numbers-overview');
    await page.waitForTimeout(300);
    assert((await optSection.isVisible()) && (await optSection.locator('[data-weight-value="damage"]').innerText()) === damageBefore, 'Optimize stays mounted with inline state while scrolling the one page');

    // Upgrade: 2-step Target -> Plan & Apply, target=saved:<id> URL persistence, Next best ticks, group All/None, unified count.
    await scrollToSection('numbers-panel-upgrade');
    const upSection = page.locator('#numbers-panel-upgrade');
    assert((await upSection.locator('.upgrade-page').isVisible()) && (await upSection.locator('[data-testid="upgrade-wizard-steps"] .up-wiz-step').count()) === 2 && norm(await upSection.innerText()).includes('Choose a target'), 'Upgrade section shows the embedded 2-step wizard on Target');
    const upSteps = await upSection.locator('[data-testid="upgrade-wizard-steps"] .up-wiz-step').evaluateAll((els) => els.map((el) => ({ step: el.getAttribute('data-step'), label: (el.querySelector('span')?.textContent || '').trim(), current: el.getAttribute('aria-current') })));
    assert(upSteps.map((s) => s.step).join('|') === 'target|plan' && upSteps.map((s) => s.label).join('|') === 'Target|Plan & Apply' && upSteps[0].current === 'step', `Upgrade has 2 steps Target → Plan & Apply: ${JSON.stringify(upSteps)}`);
    await upSection.locator('[data-testid="upgrade-target-combobox"]').click();
    await page.waitForSelector('[data-testid="upgrade-target-panel"]');
    const savedTab = upSection.locator('.up-target-tab', { hasText: /^Saved/ });
    if ((await savedTab.getAttribute('aria-selected')) !== 'true') await savedTab.click();
    await page.waitForSelector('.up-target-option');
    const targetEsc = UPGRADE_TARGET.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    await page.locator('.up-target-option').filter({ has: page.locator('strong', { hasText: new RegExp(`^${targetEsc}$`) }) }).click();
    await page.waitForTimeout(700);
    const pickedRoute = await readNumbersRoute();
    assert(pickedRoute.params.target === `saved:${UPGRADE_TARGET.id}`, `embedded Upgrade target picker stores target=saved:<id> in the URL: ${JSON.stringify(pickedRoute)}`);
    assert(norm(await upSection.locator('.up-target-summary').innerText()).includes(norm(UPGRADE_TARGET.name)) && (await upSection.locator('[data-testid="upgrade-next-plan"]').count()) === 1 && (await upSection.locator('[data-testid="upgrade-apply-bar"]').count()) === 0, 'embedded Upgrade Target step shows the selected target summary + Next: Plan & Apply and no Apply bar yet');
    // Scroll away and emulate external URL changes -> Upgrade stays mounted + target persists; Back/Forward restore entries.
    await scrollToSection('numbers-panel-log');
    await page.evaluate(([id, targetId]) => {
      window.history.pushState({}, '', `#/build/${id}/numbers?tab=upgrade&target=saved:${targetId}`);
      window.dispatchEvent(new PopStateEvent('popstate'));
    }, [MAIN_BUILD.id, UPGRADE_TARGET.id]);
    await page.waitForFunction(() => /(?:^|[?&])tab=upgrade(?:&|$)/.test(location.hash), null, { timeout: 6000 });
    await page.waitForTimeout(700);
    const extUpgrade = await readNumbersRoute();
    assert(extUpgrade.params.tab === 'upgrade' && extUpgrade.params.target === `saved:${UPGRADE_TARGET.id}` && (await upSection.locator('.up-target-summary').count()) === 1, `external URL popstate ?tab=upgrade&target= keeps Upgrade mounted + target param: ${JSON.stringify(extUpgrade)}`);
    await page.evaluate(([id, targetId]) => {
      window.history.pushState({}, '', `#/build/${id}/numbers?tab=log&target=saved:${targetId}`);
      window.dispatchEvent(new PopStateEvent('popstate'));
    }, [MAIN_BUILD.id, UPGRADE_TARGET.id]);
    await page.waitForFunction(() => /(?:^|[?&])tab=log(?:&|$)/.test(location.hash), null, { timeout: 6000 });
    await page.waitForTimeout(600);
    const afterExternalUrl = await readNumbersRoute();
    assert(afterExternalUrl.params.tab === 'log' && afterExternalUrl.params.target === `saved:${UPGRADE_TARGET.id}` && (await upSection.locator('.up-target-summary').count()) === 1 && norm(await upSection.locator('.up-target-summary').innerText()).includes(norm(UPGRADE_TARGET.name)), `external URL popstate to ?tab=log&target= keeps the Upgrade target mounted + target param: ${JSON.stringify(afterExternalUrl)}`);
    await waitSectionLanded(page, 'numbers-panel-log', 'external popstate ?tab=log');
    await page.evaluate(() => window.history.back());
    await page.waitForTimeout(700);
    const backRoute = await readNumbersRoute();
    assert(backRoute.params.tab === 'upgrade' && backRoute.params.target === `saved:${UPGRADE_TARGET.id}` && (await page.locator('#numbers-panel-upgrade .up-target-summary').count()) === 1, `browser Back restores the previously pushed Upgrade URL + target: ${JSON.stringify(backRoute)}`);
    await waitSectionLanded(page, 'numbers-panel-upgrade', 'browser Back to Upgrade');
    await page.evaluate(() => window.history.forward());
    await page.waitForTimeout(700);
    const fwdRoute = await readNumbersRoute();
    assert(fwdRoute.params.tab === 'log' && fwdRoute.params.target === `saved:${UPGRADE_TARGET.id}`, `browser Forward restores the Log URL + target: ${JSON.stringify(fwdRoute)}`);
    // Scenario library modal (1,003 scenarios, categories, Gate controls).
    await gotoRouteFresh(page, `/build/${MAIN_BUILD.id}/numbers`);
    await page.waitForSelector('.numbers-page .numbers-obs-rail');
    await page.waitForTimeout(400);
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

    // Run overrides drawer (tick groups, local-only, Settings link, no global writes).
    await page.locator('.numbers-settings-trigger').click();
    await page.waitForSelector('.numbers-drawer');
    await page.waitForTimeout(200);
    assert(norm(await page.locator('.numbers-drawer-title').innerText()) === 'Run overrides', 'Numbers Run overrides drawer opens');
    assert((await page.locator('.numbers-drawer .numbers-settings-link').getAttribute('href')) === '#/settings?section=sim', 'Run overrides links to Sim & replay settings');
    const drawerTicks = await page.evaluate(() => ({
      horizon: document.querySelector('.numbers-drawer input[aria-label="Turn horizon"]')?.value,
      gearBenchmark: !!document.querySelector('.numbers-drawer .sim-gear-tick.is-on input'),
      difficulty: document.querySelector('.numbers-drawer [data-override-tick="difficulty:0"]')?.checked,
      objective: Array.from(document.querySelectorAll('.numbers-drawer [data-override-tick^="objective:"]')).find((i) => i.checked)?.getAttribute('data-override-tick'),
      instability: document.querySelector('.numbers-drawer [data-override-tick="instability:0"]')?.checked,
      selects: document.querySelectorAll('.numbers-drawer select').length,
      tickGroups: document.querySelectorAll('.numbers-drawer .numbers-tick-choice').length,
    }));
    assert(drawerTicks.horizon === '20' && drawerTicks.gearBenchmark && drawerTicks.difficulty && drawerTicks.objective === 'objective:clear' && drawerTicks.instability && drawerTicks.selects === 0 && drawerTicks.tickGroups >= 3, `Run overrides starts at defaults 20 turns / benchmark gear / difficulty 0 / clear / instability 0 with tick groups (no selects): ${JSON.stringify(drawerTicks)}`);
    await page.locator('.numbers-drawer input[aria-label="Turn horizon"]').fill('12');
    await page.locator('.numbers-drawer input[aria-label="Turn horizon"]').press('Tab');
    await page.locator('.numbers-drawer .sim-gear-tick', { hasText: 'Max gear' }).locator('input').check();
    await page.waitForTimeout(350);
    await page.locator('.numbers-drawer-close').click();
    await page.waitForSelector('.numbers-drawer', { state: 'detached' });
    await page.waitForTimeout(200);
    assert(/12 turns/.test(norm(await page.locator('.numbers-context-meta').innerText())) && /Max/.test(norm(await page.locator('.numbers-context-meta').innerText())), 'context strip reflects 12 turns + Max gear');
    assert((await readStorageJson(page, SIM_OPTIONS_KEY)) == null, 'Numbers one-off override does not overwrite global SimOptions');
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('.numbers-page .numbers-obs-rail');
    await page.waitForTimeout(400);
    assert(/12 turns/.test(norm(await page.locator('.numbers-context-meta').innerText())) && /Max/.test(norm(await page.locator('.numbers-context-meta').innerText())) && /[?&]run=/.test(page.url()), 'reload preserves run overrides via run= URL token (12 turns / Max gear)');
    assert((await readStorageJson(page, SIM_OPTIONS_KEY)) == null, 'global SimOptions untouched after reload');

    // Legacy ?tab= landings scroll once on load (no nav UI) + preserve ?tab= / beat / rng / target; /optimize + /upgrade redirects.
    await gotoRouteFresh(page, `/build/${MAIN_BUILD.id}/numbers?tab=replay&beat=2&rng=best`);
    await page.waitForSelector('.numbers-page .numbers-obs-rail', { state: 'attached' });
    await waitSectionLanded(page, 'numbers-panel-replay', 'legacy ?tab=replay');
    await page.waitForTimeout(350);
    const legacyReplayRoute = await readNumbersRoute();
    assert(legacyReplayRoute.params.tab === 'replay' && legacyReplayRoute.params.beat === '2' && (await page.locator('#numbers-panel-replay').getAttribute('data-rng')) === 'best' && /Event 3 \/ \d+/.test(norm(await page.locator('.replay-stage .replay-event-pos').innerText())), `legacy ?tab=replay lands on Timeline keeping beat/rng: ${JSON.stringify(legacyReplayRoute)}`);
    await gotoRouteFresh(page, `/build/${MAIN_BUILD.id}/numbers?tab=breakdown`);
    await page.waitForSelector('.numbers-page', { timeout: 10000 });
    await waitSectionLanded(page, 'numbers-panel-breakdown', 'legacy ?tab=breakdown');
    const legacyBreakdownRoute = await readNumbersRoute();
    assert(legacyBreakdownRoute.params.tab === undefined, `legacy ?tab=breakdown lands on Breakdown (default tab canonicalized away): ${JSON.stringify(legacyBreakdownRoute)}`);
    await gotoRouteFresh(page, `/build/${MAIN_BUILD.id}/numbers?tab=log`);
    await page.waitForSelector('.numbers-page', { timeout: 10000 });
    await waitSectionLanded(page, 'numbers-panel-log', 'legacy ?tab=log');
    const legacyLogRoute = await readNumbersRoute();
    assert(legacyLogRoute.params.tab === 'log', `legacy ?tab=log persists in the URL: ${JSON.stringify(legacyLogRoute)}`);
    await gotoRouteFresh(page, `/build/${MAIN_BUILD.id}/numbers?tab=upgrade&target=saved:${UPGRADE_TARGET.id}`);
    await page.waitForSelector('#numbers-panel-upgrade .upgrade-page');
    await waitSectionLanded(page, 'numbers-panel-upgrade', 'legacy ?tab=upgrade&target');
    await page.waitForSelector('[data-testid="upgrade-step-plan"]', { timeout: 8000 });
    assert(norm(await page.locator('[data-testid="upgrade-locked-target"]').innerText()).includes(norm(UPGRADE_TARGET.name)), 'target in URL opens the embedded Upgrade directly on Plan & Apply with the locked target');
    await gotoRouteFresh(page, `/build/${MAIN_BUILD.id}/optimize`);
    await page.waitForSelector('.numbers-page', { timeout: 10000 });
    await page.waitForFunction(() => /(?:^|[?&])tab=optimize(?:&|$)/.test(location.hash), null, { timeout: 6000 });
    await waitSectionLanded(page, 'numbers-panel-optimize', 'legacy /optimize redirect');
    const legacyOptRedirect = await readNumbersRoute();
    assert(legacyOptRedirect.path === `/build/${MAIN_BUILD.id}/numbers` && (await page.locator('#numbers-panel-optimize .optimize-page').isVisible()), `legacy /optimize redirects to Numbers Optimize section: ${JSON.stringify(legacyOptRedirect)}`);
    await gotoRouteFresh(page, `/build/${MAIN_BUILD.id}/upgrade`);
    await page.waitForSelector('.numbers-page', { timeout: 10000 });
    await page.waitForFunction(() => /(?:^|[?&])tab=upgrade(?:&|$)/.test(location.hash), null, { timeout: 6000 });
    await waitSectionLanded(page, 'numbers-panel-upgrade', 'legacy /upgrade redirect');
    const legacyUpRedirect = await readNumbersRoute();
    assert(legacyUpRedirect.path === `/build/${MAIN_BUILD.id}/numbers` && (await page.locator('#numbers-panel-upgrade .upgrade-page').isVisible()), `legacy /upgrade redirects to Numbers Upgrade section: ${JSON.stringify(legacyUpRedirect)}`);

    await assertNoStaleCopy(page, 'Numbers');
    await assertNoNativeTitles(page, 'Numbers');
    await assertFontFloor(page, 'Numbers');
    ok('Numbers Observatory Rail v5.2 cleanup: one continuous page with NO section nav/jump rail/scrollspy/tab strip/tablist/aria-selected/select/presets, 8 sections Overview→Timeline→Breakdown→Advisor→Coverage→Log→Optimize→Upgrade, embedded Optimize+Upgrade lazy chunks mounted immediately; main column + sticky 300px right Observatory rail (identity/Simulated/expected run, verdict hero sprite+turns+Cleared/Not cleared, gold Enemy HP removed / green Team HP / stacked violet Coverage bars, 4 compact stat rows damage/survivability/consistency/range [Best / worst], removed kicker/dial/legend/quick facts, remembered-ticks chip + Reset); real battle replay arena (ReplayStage units) + single ReplayControls + turn chips + HP-lane BattleTimeline marks (no old event strip/turn detail/tl dots), Important default / All events preset (Important hides noise; count text Showing X of Y events · N hidden (R routine) · click to seek; All events shows every beat), compact closed-by-default Options popover (Approx, Enemy turns, Jump event #, Key ‹/›; Esc closes), events preview 10 + Show all visible count/fewer, jump + Key prev/next + row seek, turn-chip/event-row ContextMenus (Seek/Copy), RNG Expected/Best/Worst; Breakdown charts incl enemy-only Damage types labelled Simulated damage dealt + separate damageTaken, enemies/sources previews, Advisor strip, Coverage panels, Log filter + active-turn emphasis; Optimize 8 goal weight tick cells ↔ fine sliders sync + local-only remembered ticks (atlas.numbers.ticks.<id>.v1 restore after reload incl replayPreset + rail Reset ticks restoring Important/damage defaults) + gear/planning-cap tick groups single-choice + per-build config, no global writes; Upgrade 2-step Target → Plan & Apply + target=saved:<id> URL + external popstate/back/forward; legacy ?tab= scroll-once landings (replay→Timeline keeping beat/rng, breakdown, log persists, upgrade+target→Plan & Apply) + legacy /optimize//upgrade redirects; scenario modal 1,003 + Gate controls, Run overrides tick groups local-only + run= persistence, footer Playbook only, 0 native titles');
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
    assert((await page.locator('.build-nav-tab').count()) === 4 && (await page.locator('.build-nav-tab').allInnerTexts()).map(norm).join('|') === 'Sheet|Numbers|Playbook|Acquisition', 'replay route keeps 4-tab Sheet/Numbers/Playbook/Acquisition workspace rail');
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
    await page.waitForSelector('.numbers-page .numbers-obs-rail');
    await page.waitForTimeout(400);
    await page.locator('.numbers-settings-trigger').click();
    await page.waitForSelector('.numbers-drawer');
    await page.locator('.numbers-drawer input[aria-label="Turn horizon"]').fill('15');
    await page.locator('.numbers-drawer input[aria-label="Turn horizon"]').press('Tab');
    await page.locator('.numbers-drawer .sim-gear-tick', { hasText: 'Max gear' }).locator('input').check();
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
    ok('Replay route deep-link: /build/:id/replay?beat=2&rng=best direct load, 4-tab workspace, Best trace/events, FX layer behind unit lanes (z 1 < 2/3), ReplayInsights HP/damage/top-actors charts, persistent mode-aware outcome banner (CLEARED/FAILED/WIPED + turns/deaths/enemy HP + objective + Expected/Best/Worst mode tag), truthful turn labels/no 1-turn clear, RNG/beat URL updates, Numbers link with run context, run= token + session run options (15 turns/Max gear) restored, 0 native titles');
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
    const pbSimDomText = norm(await page.locator('.playbook-page').evaluate((el) => el.textContent || ''));
    assert((await page.locator('.pb-v42-assume-text').count()) === 0 && !/Benchmark gear = max normal Artifact|Max gear includes maximum gear assumptions|Each preset rewrites scoring weights|Fights end when all|unused turns count as zero|floor vs expected|shared with Workbench/i.test(pbSimDomText), 'Playbook drops stat/math prose sentences (labels + numbers only)');
    await page.emulateMedia({ media: 'print' });
    const simPages = await playbookTotalPages(page);
    await page.waitForFunction((n) => document.querySelectorAll('.plan-page-sheet').length === n, simPages, { timeout: 8000 });
    await page.waitForTimeout(350);
    const printSim = await page.evaluate(() => ({
      charts: document.querySelectorAll('.pb-v42-chart svg[role="img"]').length,
      ladderSteps: document.querySelectorAll('.pb-v42-ladder .pb-v42-ladder-step').length,
      presetCount: document.querySelector('.pb-v42-presets')?.getAttribute('data-preset-count') ?? '',
      presetNote: (document.querySelector('.pb-v42-presets .pb-v42-note')?.textContent || '').replace(/\s+/g, ' ').trim(),
      assumeText: document.querySelectorAll('.pb-v42-assume-text').length,
      breakdownRows: document.querySelectorAll('.pb-v42-breakdown .pb-v42-break-row').length,
      refs: document.querySelectorAll('.pb-v42-ref').length,
      prose: (document.querySelector('.playbook-page')?.textContent || '').replace(/\s+/g, ' ').trim(),
    }));
    assert(printSim.charts === 1 && printSim.breakdownRows >= 1 && printSim.ladderSteps === 3 && printSim.presetCount === '10' && printSim.refs === 1 && /^Default: /.test(printSim.presetNote) && printSim.assumeText === 0 && !/Benchmark gear = max normal Artifact|Max gear includes maximum gear assumptions|Each preset rewrites scoring weights|Fights end when all|unused turns count as zero|floor vs expected/i.test(printSim.prose), `Playbook Simulator prints HP chart, source bars, 3-step benchmark ladder, 10 presets + Default note and depth reference without stat/math prose: ${JSON.stringify({ ...printSim, prose: undefined })}`);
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
    for (const label of ['HTML', 'Markdown', 'Playbook bundle', 'Download HTML', 'Download Markdown', 'Download bundle']) {
      assert(exportText.includes(label), `Export sheet offers ${label}: ${exportText.slice(0, 260)}`);
    }
    assert(!/Build JSON/i.test(exportText), `Export sheet has no Build JSON format: ${exportText.slice(0, 260)}`);
    assert((await page.locator('[data-testid="pb-export-sheet"] [data-export-option]').count()) === 3, 'Export sheet lists 3 formats (HTML/Markdown/Playbook bundle)');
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
    ok('Playbook v4: Compact default + Full preset counts, 292px sticky rail (pinned progress, Paper/Detail/Sections/Defaults, Settings link), single-sheet pager, Export sheet 3 formats (HTML/Markdown/Playbook bundle, no Build JSON), per-build override + Clear override (global untouched), section toggles, check-off persistence/reset/Undo, print all pages fit with chrome hidden, 0 native titles');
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
    assert((await page.locator('.submit-page .build-nav').count()) === 1 && (await page.locator('.submit-page .build-nav-tab').count()) === 4 && (await page.locator('.submit-page .build-nav-tab').allInnerTexts()).map(norm).join('|') === 'Sheet|Numbers|Playbook|Acquisition', 'build-context Submit embeds 4-tab Sheet/Numbers/Playbook/Acquisition workspace rail');
    const stepBtns = page.locator('.submit-stepper .submit-step-btn');
    assert((await stepBtns.count()) === 3, 'Submit stepper shows 3 steps');
    const stepTexts = (await stepBtns.allInnerTexts()).map((t) => norm(t));
    for (const label of ['Describe', 'Preview', 'Submit']) assert(stepTexts.some((t) => t.includes(label)), `stepper step ${label} present: ${stepTexts.join(' | ')}`);
    assert((await stepBtns.nth(0).getAttribute('aria-current')) === 'step' && (await page.locator('.submit-step-controls button', { hasText: 'Back' }).isDisabled()), 'first step active + Back disabled');
    assert((await page.locator('#submit-step-describe').count()) === 1 && (await page.locator('#submit-step-preview').count()) === 0, 'Describe step shown alone');
    const submitText = norm(await page.locator('.submit-page').innerText());
    assertNoBannedVisible(submitText, 'Submit page');
    assert(!/\bGitHub\b/i.test(submitText) && !/license|CC BY|declaration/i.test(submitText), 'Submit has no GitHub handoff or licensing copy');
    assert(/Shared builds/i.test(submitText) && /Describe the build/.test(submitText) && /Synced with Build notes/.test(submitText) && !/Five required fields/i.test(submitText) && !/Plain text shown on the public card/i.test(submitText), 'Submit uses lean Describe copy (no helper paragraph)');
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
    assert(/Submit build/.test(finalText) && /Status starts as In review\./.test(finalText) && /Smoke Evoker Submission/.test(finalText) && /Smoke Submitter/.test(finalText) && /RD 430/.test(finalText), `Submit step facts show title/credit/RD: ${finalText.slice(0, 240)}`);
    const finalFlow = norm(await page.locator('.submit-final-flow').innerText());
    assert(/In review/.test(finalFlow) && /Approved/.test(finalFlow) && /Community/.test(finalFlow), 'Submit step explains In review → Approved → Community flow');
    const finalEvidence = page.locator('.submit-final-evidence');
    const finalEvText = norm(await finalEvidence.innerText());
    assert((await finalEvidence.locator('[data-testid="submit-objective-bars"] .submit-obj-row').count()) === 5 && /Simulated evidence/i.test(finalEvText) && /\/ 100/.test(finalEvText) && /Objective score/i.test(finalEvText) && /Reliability/i.test(finalEvText), `Submit step shows Simulated evidence score + 5 objective bars: ${finalEvText.slice(0, 220)}`);
    assert((await page.locator('.submit-final-grid [data-testid="submit-readiness"]').count()) === 1, 'Submit step shows full Readiness meter');
    assert((await page.locator('.submit-turnstile .turnstile-box').count()) === 1 && (await page.locator('.submit-turnstile .fake-turnstile').count()) === 1, 'Submit renders Turnstile widget when site key configured');
    const sites = await page.evaluate(() => window.__turnstileSites || []);
    const submitApps = await page.evaluate(() => window.__turnstileApps || []);
    assert(sites.includes(TURNSTILE_SITE_KEY) && submitApps.includes('interaction-only'), `Turnstile configured with public site key + interaction-only appearance: sites=${JSON.stringify(sites)} apps=${JSON.stringify(submitApps)}`);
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
    const storedReceiptsRaw = await page.evaluate((key) => window.localStorage.getItem(key), RECEIPTS_KEY);
    const storedReceipts = storedReceiptsRaw ? JSON.parse(storedReceiptsRaw) : null;
    assert(Array.isArray(storedReceipts) && storedReceipts.length === 1 && storedReceipts[0].id === 'sub_smokecreated01' && storedReceipts[0].buildId === MAIN_BUILD.id && /^[a-f0-9]{16}$/.test(storedReceipts[0].buildHash || ''), `receipt saved with buildId + buildHash: ${JSON.stringify(storedReceipts?.[0])?.slice(0, 220)}`);
    assert(storedReceipts[0].snapshot === undefined && !/"snapshot"/.test(storedReceiptsRaw), 'receipt metadata in localStorage has no snapshot payload');
    const receiptSnapRaw = await waitForIdbValue(page, 'receipt:sub_smokecreated01');
    const receiptSnap = JSON.parse(receiptSnapRaw);
    assert(receiptSnap && receiptSnap.build && Array.isArray(receiptSnap.build.party) && receiptSnap.meta && receiptSnap.meta.title === 'Smoke Evoker Submission' && receiptSnap.meta.credit === 'Smoke Submitter', `receipt detail snapshot stored in IndexedDB: ${receiptSnapRaw.slice(0, 160)}`);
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
    ok('Submit v4.2/v4.6: home row Submit -> 3-step Describe/Preview/Submit with 4-tab workspace, collapsed More detail, faithful Describe copy, Describe rail Readiness meter + Benchmark preview (scope/Lv 100/20 turns/Benchmark/Instability 0 Off/objective bars/not a guarantee), Preview benchmark context + public card + evidence + Readiness meter 5 checks (>=4 ok, 0 blockers, required 5/5), Submit step 3-step flow + Readiness + Simulated evidence score/5 objective bars, Turnstile widget from config key, POST backend meta+build+token, confirmation In review + receipt metadata buildId/buildHash persisted in localStorage (no snapshot) + receipt detail snapshot in IndexedDB kv, Home In review chip + Submissions panel, 0 native titles');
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

    // Inline Scenarios & base settings panel: auto-picked real set, Instability/Gate controls, Reset, custom picker.
    const setupToggle = page.locator('.compare-scenario-strip button[aria-label="Edit scenarios and base settings"]');
    await setupToggle.click();
    await page.waitForSelector('.compare-setup-panel.is-open #compare-setup-body');
    await page.waitForTimeout(250);
    assert((await page.locator('.compare-setup-toggle').getAttribute('aria-expanded')) === 'true' && /Scenarios & base settings/.test(norm(await page.locator('.compare-setup-toggle').innerText())), 'Scenarios & base settings opens inline below the scenario strip');
    assert(norm(await page.locator('.compare-setup-summary').innerText()).length > 10 && (await page.locator('.compare-setup-head button[aria-label="Reset base simulator settings to Compare defaults"]').count()) === 1, 'inline setup header shows base settings summary + Reset');
    const setSummary = norm(await page.locator('.compare-setup-panel .compare-set-editor-summary').innerText());
    assert(/3\/4 benchmark scenarios/.test(setSummary) && /Auto-picked/.test(setSummary) && /Gate D1/.test(setSummary), `inline setup reports auto-picked 3/4 set: ${setSummary}`);
    const setNames = (await page.locator('.compare-setup-panel .compare-scenario-name').allInnerTexts()).map(norm);
    assert(setNames.length === 3 && !setNames.some((n) => /Dummy/i.test(n)) && setNames.some((n) => /Amalgam Gardens/i.test(n)), `inline setup lists real scenarios: ${setNames.join(' | ')}`);
    const runContext = page.locator('.compare-setup-panel .compare-run-context');
    const instSelect = runContext.locator('select[aria-label="Realm Instability 0 to 5"]');
    const gateSelect = runContext.locator('select[aria-label="Gate difficulty D1 to D10"]');
    assert((await instSelect.count()) === 1 && (await instSelect.locator('option').count()) === 6 && (await instSelect.inputValue()) === '0' && (await gateSelect.count()) === 1 && (await gateSelect.locator('option').count()) === 10 && (await gateSelect.inputValue()) === '1', 'inline setup Run context exposes Realm Instability 0–5 (default 0) + Gate difficulty D1–D10 (default D1)');
    assert((await runContext.locator('button', { hasText: 'Customize scenario / boss' }).count()) === 1, 'inline setup offers Customize scenario / boss');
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
    assert((await page.locator('.compare-setup-panel.is-open #compare-setup-body').count()) === 1, 'closing scenario picker keeps inline setup open');
    await page.locator('.compare-setup-toggle').click();
    await page.waitForTimeout(200);
    assert((await page.locator('#compare-setup-body').count()) === 0 && (await page.locator('.compare-setup-toggle').getAttribute('aria-expanded')) === 'false', 'Scenarios & base settings collapses inline');

    // Collapsible, remembered Details rail (not a drawer).
    const railPane = page.locator('.compare-rail-pane[aria-label="Comparison details"]');
    await railPane.waitFor();
    await page.waitForTimeout(250);
    assert((await page.locator('.compare-details-drawer').count()) === 0 && (await page.locator('.compare-rail-title').innerText()) === 'Comparison details' && (await page.locator('.compare-rail-toggle').getAttribute('aria-label')) === 'Hide comparison details rail', 'Compare details live in the right rail (no drawer/modal)');
    const detailTabs = (await page.locator('.compare-rail-pane .compare-details-tab').allInnerTexts()).map(norm);
    assert(detailTabs.join('|') === 'Why|Fairness & mechanisms|Lineup & coverage|Next upgrades|Build details', `Details rail tabs: ${detailTabs.join(' | ')}`);
    const railTextInit = norm(await page.locator('.compare-rail-pane .compare-rail-body').innerText());
    assert(/Overall verdict/i.test(railTextInit) && /leads in \d+ of/i.test(railTextInit), `Why tab shows overall verdict: ${railTextInit.slice(0, 220)}`);
    await page.locator('.compare-rail-pane .compare-details-tab', { hasText: 'Lineup & coverage' }).click();
    await page.waitForTimeout(250);
    const diffToggle = page.locator('.compare-rail-pane .compare-toggle');
    await diffToggle.click();
    await page.waitForTimeout(200);
    assert((await diffToggle.getAttribute('aria-pressed')) === 'true', 'Differences only toggle works in Lineup & coverage');
    assert((await page.locator('.compare-party-table').count()) === 1 && (await page.locator('.compare-team-table').count()) === 1, 'Lineup & coverage renders party + team tables');
    await page.locator('.compare-rail-pane .compare-details-tab', { hasText: 'Build details' }).click();
    await page.waitForTimeout(250);
    assert((await page.locator('.compare-details-build-btn').count()) === 3 && (await page.locator('.compare-build-drawer-head').count()) === 1, 'Build details tab lists build switch + selected build header');
    await page.locator('.compare-rail-toggle').click();
    await page.waitForTimeout(200);
    assert((await page.locator('.compare-rail-pane.is-collapsed').count()) === 1 && (await page.locator('#compare-rail-detail').count()) === 0 && (await page.locator('.compare-rail-expand').getAttribute('aria-label')) === 'Show comparison details' && (await page.evaluate(() => localStorage.getItem('siralim.atlas.compare.railCollapsed'))) === '1', 'Hide comparison details rail collapses it + persists');
    assert((await page.locator('.compare-header-actions button[aria-label="Open comparison details"]').getAttribute('aria-expanded')) === 'false', 'header Details button reflects collapsed rail');
    await page.locator('.compare-header-actions button[aria-label="Open comparison details"]').click();
    await page.waitForTimeout(200);
    assert((await page.locator('.compare-rail-pane.is-collapsed').count()) === 0 && (await page.locator('.compare-rail-pane .compare-details-tab.is-active').innerText()).trim() === 'Why' && (await page.evaluate(() => localStorage.getItem('siralim.atlas.compare.railCollapsed'))) === '0', 'header Details button reopens the rail on the Why tab + persists');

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
    ok('Compare v4.4 + solo: 3 contender cards + Saved source, real default scenarios (no Training Dummy; Enemy attack + Amalgam Gardens), replay consolidated, verdict banner, arena columns/bars/Raw/vs start, visual breakdown (3 HP curves + Worst→Best ranges, damage per turn, scenario×build heatmap + click-to-switch + lead share, Profile radar disclaimer, benchmark ladder), All metrics table, inline collapsible Scenarios & base settings panel (auto 3/4 set, Instability 0–5 + Gate D1–D10 controls, Reset, Customize scenario/boss picker with context controls + custom encounter builder Boss toggle), collapsible/remembered Details right rail 5 tabs + differences-only + build details (no drawer), Share omit/embed sc=/s=/set=, Export menu, on-demand ReplayModal with outcome banner, 0 native titles; solo 1-build state: Simulated scorecard + Add opponent card → existing picker modal, zero Verdict/ArenaBoard, solo contender Replay restored, 390px scorecard/Add opponent lead before Details rail with no overflow');
    await context.close();

    // Solo Compare: single-build Simulated scorecard + Add opponent instead of a self-compare board.
    {
      const { context: soloCtx, page: sp } = await newPage({ width: 1440, height: 1000 }, { seedBuilds: [MAIN_BUILD] });
      await gotoRoute(sp, '/compare');
      await sp.waitForSelector('.compare-page');
      await sp.waitForSelector('[data-solo-scorecard]', { timeout: 25000 });
      await sp.waitForFunction(() => !!document.querySelector('[data-solo-scorecard] .compare-solo-metric') || !!document.querySelector('[data-solo-scorecard] .compare-solo-pending, [data-solo-scorecard] .compare-solo-empty'), null, { timeout: 25000 });
      await sp.waitForTimeout(700);
      const solo = await sp.evaluate(() => ({
        contenders: document.querySelectorAll('.compare-contender-card').length,
        verdict: document.querySelectorAll('.compare-verdict-banner').length,
        arena: document.querySelectorAll('.compare-arena-section, .compare-arena-col').length,
        solo: document.querySelectorAll('[data-solo-scorecard]').length,
        add: document.querySelectorAll('[data-solo-add-opponent]').length,
        honesty: document.querySelector('[data-solo-scorecard] [data-honesty]')?.getAttribute('data-honesty') || '',
        text: (document.querySelector('[data-solo-scorecard]')?.innerText || '').replace(/\s+/g, ' ').trim(),
        addText: (document.querySelector('[data-solo-add-opponent]')?.innerText || '').replace(/\s+/g, ' ').trim(),
        replayBtns: document.querySelectorAll('.compare-contender-card .compare-replay-btn').length,
        metrics: document.querySelectorAll('[data-solo-scorecard] .compare-solo-metric').length,
      }));
      assert(solo.contenders === 1 && solo.solo === 1 && solo.add === 1 && solo.verdict === 0 && solo.arena === 0 && solo.honesty === 'Simulated' && /Single-build scorecard/i.test(solo.text) && /Add opponent/i.test(solo.addText) && solo.replayBtns === 1 && solo.metrics >= 1, `solo Compare renders one Simulated scorecard + Add opponent with zero verdict/ArenaBoard and restores solo contender Replay: ${JSON.stringify(solo)}`);
      await sp.locator('[data-solo-add-opponent]').click();
      await sp.waitForSelector('.compare-picker-modal');
      await sp.waitForTimeout(250);
      assert((await sp.locator('.compare-picker-modal .compare-picker-row').count()) >= 1, 'Add opponent opens the existing build picker modal');
      await sp.keyboard.press('Escape');
      await sp.waitForSelector('.compare-picker-modal', { state: 'detached' });
      await sp.locator('.compare-contender-card .compare-replay-btn').first().click();
      await sp.waitForSelector('.replay-modal .replay-panel', { timeout: 20000 });
      assert(Number(await sp.locator('.replay-modal .replay-panel').getAttribute('data-beats')) > 0, 'solo Compare contender Replay opens ReplayModal');
      await sp.keyboard.press('Escape');
      await sp.waitForSelector('.replay-modal', { state: 'detached' });
      await assertNoOverflow(sp, 'Compare solo desktop');
      await soloCtx.close();
    }
    // Solo Compare at 390px: scorecard + Add opponent lead, Details rail stays below, no overflow.
    {
      const { context: soloMobileCtx, page: smp } = await newPage({ width: 390, height: 844 }, { seedBuilds: [MAIN_BUILD], apiMock: { enabled: false } });
      await gotoRoute(smp, '/compare');
      await smp.waitForSelector('.compare-page');
      await smp.waitForSelector('[data-solo-scorecard]', { timeout: 25000 });
      await smp.waitForTimeout(900);
      const soloMobile = await smp.evaluate(() => {
        const r = (sel) => { const el = document.querySelector(sel); if (!el) return null; const x = el.getBoundingClientRect(); return { top: Math.round(x.top + window.scrollY), bottom: Math.round(x.bottom + window.scrollY), h: Math.round(x.height) }; };
        return { scorecard: r('[data-solo-scorecard]'), add: r('[data-solo-add-opponent]'), rail: r('.compare-rail-pane'), overflow: document.documentElement.scrollWidth - window.innerWidth };
      });
      assert(soloMobile.scorecard && soloMobile.rail && soloMobile.scorecard.bottom <= soloMobile.rail.top + 2 && soloMobile.add.top >= soloMobile.scorecard.top && soloMobile.overflow <= 0, `390px solo Compare puts the scorecard + Add opponent before the Details rail with no overflow: ${JSON.stringify(soloMobile)}`);
      await soloMobileCtx.close();
    }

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
        const links = Array.from(document.querySelectorAll('.topnav-link')).map((a) => ({
          label: a.getAttribute('aria-label'), text: (a.textContent || '').trim(), href: a.getAttribute('href'), active: a.classList.contains('is-active'),
        }));
        return {
          links,
          actions: Array.from(document.querySelectorAll('.compare-missing-anchor .empty-state a')).map((a) => (a.textContent || '').replace(/\s+/g, ' ').trim()),
          pageCompareLinks: document.querySelectorAll('.compare-missing-anchor a[href="#/compare"], .compare-missing-anchor button').length,
        };
      });
      assert(missingCmp.links.map((l) => l.label).join('|') === 'Builds|Codex' && missingCmp.links.every((l) => l.text === '') && missingCmp.links[0].href === '#/builds' && missingCmp.links[0].active && missingCmp.actions.length === 1 && missingCmp.actions[0] === 'Builds' && missingCmp.pageCompareLinks === 0, `missing build Compare: icon-only Builds/Codex top nav with Builds active (Compare has no top-bar link) and missing state keeps only Builds: ${JSON.stringify(missingCmp)}`);
      await ectx.close();
    }
  }

  // ---------------------------------------------------------------- Settings v4 full-page hub, sections, storage table, backup, deep links
  if (want('settings')) {
    const legacyOptimizerResultGlobal = 'atlas.optimize.result.global.v1';
    const legacyOptimizerResultBuild = `atlas.optimize.result.build.${MAIN_BUILD.id}.v1`;
    const optimizeConfigBuildKey = `atlas.optimize.config.build.${MAIN_BUILD.id}.v1`;
    const pickerMemoryKey = `${PICKER_MEMORY_PREFIX}${MAIN_BUILD.id}.creature`;
    const accountKeys = [
      'siralim-atlas.iru.auth.v1',
      'siralim-atlas.iru.cloudSync.v1',
      'siralim-atlas.iru.ballots.v1:sub_settings_receipt1',
    ];
    const seedStorage = {
      [SIM_OPTIONS_KEY]: { ...DEFAULT_SIM_OPTIONS, horizon: 6, gearMode: 'max' },
      [RECEIPTS_KEY]: [
        { id: 'sub_settings_receipt1', title: 'Settings Receipt', createdAt: '2026-12-10T10:00:00.000Z', buildId: MAIN_BUILD.id },
      ],
      'siralim-atlas.submit-draft.v1': { title: 'Single draft' },
      'siralim-atlas.submit-drafts.v2': { [MAIN_BUILD.id]: { title: 'Per-build draft' } },
      [LAST_EXPORT_KEY]: '2026-12-22T09:30:00.000Z',
      [CORRUPT_BACKUP_KEY]: '[{"broken":',
      'siralim-atlas.owner.token.v1': 'owner-smoke-secret',
      'siralim-atlas.iru.auth.v1': validAuthSeed(),
      'siralim-atlas.iru.cloudSync.v1': { version: 1, accountId: 'user_smoke', autoBackup: 'local_only' },
      'siralim-atlas.iru.ballots.v1:sub_settings_receipt1': { token: 'ballot-keep' },
      [pickerMemoryKey]: { query: 'angel' },
      [optimizeConfigBuildKey]: { version: 1, goals: {}, moves: {}, constraints: {} },
      // Seeded legacy keys: boot cleanup must remove these without touching protected data.
      [legacyOptimizerResultGlobal]: { snapshot: { result: {} }, pins: [] },
      [legacyOptimizerResultBuild]: { snapshot: { result: {} }, pins: [] },
      [OPTIMIZE_JOBS_KEY]: { version: 1, jobs: [] },
      'siralim-atlas.iru.votes.v1:4101': { savedAt: 1, data: {} },
      'siralim-atlas.iru.pending.v1': { savedAt: 1, data: { pending: [] } },
    };
    const { context, page } = await newPage(
      { width: 1440, height: 1000 },
      { seedBuilds: [MAIN_BUILD, ALPHA_BUILD, BETA_BUILD], seedStorage, permissions: ['clipboard-read', 'clipboard-write'], apiMock: { enabled: false } },
    );
    await gotoRoute(page, '/settings');
    await page.waitForSelector('.settings-page');
    await page.waitForTimeout(450);

    // Boot cleanup removed legacy optimizer results/jobs + legacy API cache keys while keeping protected data.
    const bootScan = await page.evaluate(() => ({
      keys: Object.keys(localStorage),
      corrupt: localStorage.getItem('siralim-atlas.builds.v1.corrupt-backup'),
      owner: localStorage.getItem('siralim-atlas.owner.token.v1'),
      auth: localStorage.getItem('siralim-atlas.iru.auth.v1'),
      cloud: localStorage.getItem('siralim-atlas.iru.cloudSync.v1'),
      ballot: localStorage.getItem('siralim-atlas.iru.ballots.v1:sub_settings_receipt1'),
      picker: localStorage.getItem('siralim.atlas.picker.memory.v1.build_smoke_main.creature'),
      optConfig: localStorage.getItem('atlas.optimize.config.build.build_smoke_main.v1'),
    }));
    const bootForbidden = bootScan.keys.filter((k) => k.startsWith('atlas.optimize.result.') || k === 'atlas.optimize.jobs.v1' || k === 'siralim-atlas.iru.votes.v1:4101' || k === 'siralim-atlas.iru.pending.v1');
    assert(bootForbidden.length === 0, `boot cleanup removes legacy optimizer result/jobs + legacy API cache keys: ${bootForbidden.join(', ')}`);
    assert(bootScan.corrupt != null && bootScan.owner === 'owner-smoke-secret' && bootScan.auth != null && bootScan.cloud != null && bootScan.ballot != null && bootScan.picker != null && bootScan.optConfig != null, 'boot cleanup keeps builds/corrupt backup/receipts/drafts/owner token/account/picker memory/optimizer config');

    // v4.7 migration: legacy localStorage builds moved to IndexedDB (per-build records + meta order/marker) and key removed.
    const migratedDb = await waitBuildsDb(page, (db) => db.marker?.state === 'ready' && db.builds.length === 3 && db.snapshots.length >= 1, 'legacy migration + boot auto snapshot');
    const migratedIds = await page.evaluate(() => Object.keys(localStorage));
    assert(migratedDb.marker.source === 'legacy' && migratedDb.marker.count === 3 && migratedDb.order.join(',') === [MAIN_BUILD.id, ALPHA_BUILD.id, BETA_BUILD.id].join(',') && Object.keys(migratedDb.records).length === 3 && !migratedIds.includes(STORE_KEY), `legacy localStorage builds migrated to IndexedDB siralim-atlas-data (order/marker/records) and legacy key removed: ${JSON.stringify({ marker: migratedDb.marker, order: migratedDb.order })}`);
    assert(migratedDb.snapshots.length === 1 && migratedDb.snapshots[0].reason === 'auto' && migratedDb.snapshots[0].label === 'Automatic' && migratedDb.snapshots[0].builds.length === 3, 'boot auto snapshot captures the migrated library once');

    // Seed IndexedDB cache entries (fresh API cache, receipt snapshot, paused job metadata) then reload.
    const nowSeed = Date.now();
    await writeIdbEntries(page, [
      ['siralim-atlas.iru.votes.v1:4101', JSON.stringify({ savedAt: nowSeed, data: { issueNumber: 4101, up: 1, down: 0, heart: 0, laugh: 0, hooray: 0, confused: 0, rocket: 0, eyes: 0, total: 1, net: 1, capturedAt: new Date(nowSeed).toISOString(), stale: false } })],
      ['siralim-atlas.iru.pending.v1', JSON.stringify({ savedAt: nowSeed, data: { pending: [], generatedAt: '', stale: false, repo: 'IrulanSB/siralim-atlas' } })],
      ['receipt:sub_settings_receipt1', JSON.stringify({ build: MAIN_BUILD, meta: { title: 'Settings Receipt', credit: 'Smoke Author', era: 'story', summary: 'Settings receipt snapshot.', strategy: 'Keep it.' } })],
      [OPTIMIZE_JOBS_KEY, JSON.stringify({
        version: 1, savedAt: nowSeed,
        jobs: [{
          id: 'optjob-smoke', buildId: MAIN_BUILD.id, buildName: MAIN_BUILD.name, requestKey: 'smoke-key', request: {},
          presetLabel: 'Balanced', movesSummary: '', poolLabel: 'Current build', status: 'paused', createdAt: nowSeed,
          progress: { phase: 'Paused', pct: 0 },
        }],
      })],
    ]);
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('.settings-page');
    await page.waitForTimeout(500);
    const afterReloadDb = await readBuildsDb(page);
    assert(afterReloadDb.builds.length === 3 && afterReloadDb.snapshots.length === 1 && !(await page.evaluate(() => Object.keys(localStorage))).includes(STORE_KEY), 'reload keeps IndexedDB library + dedupes auto snapshot (no legacy re-seed)');

    // Default landing storage, normalized URL, rail groups.
    assert(/\/settings\?section=storage$/.test(page.url()), `Settings canonicalizes to ?section=storage default: ${page.url()}`);
    const railLabels = (await page.locator('.settings-rail-btn').allInnerTexts()).map(norm);
    assert(railLabels.join('|') === 'Sim & replay|Optimize|Playbook|Advisor|Compare|Storage & backup|Account & sync|Shortcuts|About & updates', `Settings rail lists 9 sections: ${railLabels.join(' | ')}`);
    const groupLabels = (await page.locator('.settings-rail-label').allInnerTexts()).map((t) => norm(t).toLowerCase());
    assert(groupLabels.join('|') === 'play|data|app', `Settings rail groups Play/Data/App: ${groupLabels.join(' | ')}`);
    assert((await page.locator('.settings-rail-btn.is-active').innerText()).trim() === 'Storage & backup', 'Storage & backup active by default');

    // Storage & backup: numbered flow (Storage Health overview -> 1 On this device -> 2 Backup & restore
    // -> 3 Browser storage & cleanup -> 4 Install as an app -> Danger zone), collapsed advanced details,
    // usage meter + 16-row table inside the details, backup export, Free space safely, Clear optimizer data.
    const storageSec = page.locator('#settings-sec-storage');
    await page.waitForSelector('[data-storage-health]');
    const healthOverview = norm(await storageSec.locator('[data-storage-health]').innerText());
    const healthTileIds = await storageSec.locator('[data-health-tile]').evaluateAll((els) => els.map((el) => el.getAttribute('data-health-tile')));
    assert(/Storage Health/i.test(healthOverview) && healthTileIds.join(',') === 'save,protected,persistence,lastSaved,builds,export,cloud' && (await storageSec.locator('.settings-storage-summary, .settings-summary-warn, .settings-storage-summary-warn').count()) === 0, `Storage Health overview replaces the old summary with 7 tiles: ${healthTileIds.join(', ')}`);
    const numberedBlocks = await storageSec.locator('.settings-block, .settings-health').evaluateAll((els) => els.map((el) => ({
      id: el.id, step: el.querySelector('.settings-block-step')?.textContent?.trim() || '', title: el.querySelector('h3')?.textContent?.trim() || el.querySelector('.settings-health-eyebrow')?.textContent?.trim() || '',
      hasDataStep: !!el.querySelector('.settings-block-step'),
    })));
    const numbered = numberedBlocks.filter((b) => b.hasDataStep).map((b) => `${b.step}:${b.title}`);
    assert(numbered.join('|') === '1:On this device|2:Backup & restore|3:Browser storage & cleanup|4:Install as an app' && (await storageSec.locator('[data-local-copies]').count()) === 1 && (await storageSec.locator('[data-offdevice-backup]').count()) === 1 && (await storageSec.locator('#settings-storage-browser').count()) === 1 && (await storageSec.locator('#settings-storage-install').count()) === 1 && (await storageSec.locator('.settings-danger-zone').count()) === 1, `Storage & backup uses the numbered flow: ${numbered.join(' | ')}`);
    const advancedDetails = storageSec.locator('details[data-advanced-storage]');
    assert((await advancedDetails.count()) === 1 && !(await advancedDetails.evaluate((el) => el.open)), 'Advanced storage details start collapsed');
    await advancedDetails.locator('summary').click();
    await page.waitForFunction(() => document.querySelector('details[data-advanced-storage]')?.open === true, null, { timeout: 3000 });
    const lsMeter = advancedDetails.locator('.settings-usage[aria-label="Estimated localStorage usage"]');
    assert((await lsMeter.count()) === 1, 'usage meter lives inside Advanced storage details');
    const usageText = norm(await lsMeter.innerText());
    const usageNow = Number(await lsMeter.locator('[role="progressbar"][aria-label="Estimated localStorage usage"]').getAttribute('aria-valuenow'));
    assert(/estimated localstorage usage/i.test(usageText) && /of ~10\.0 MB \(\d+(\.\d+)?%\)/.test(usageText) && /~5,242,880 chars/.test(usageText) && /~10\.0 MB/.test(usageText) && !/10\.5 MB/.test(usageText) && /Saved builds and snapshots live in IndexedDB/.test(usageText), `usage meter shows estimated localStorage quota/usage (~10.0 MB binary) and IndexedDB note: ${usageText.slice(0, 300)}`);
    const usagePctMatch = usageText.match(/\((\d+(?:\.\d+)?)%\)/);
    assert(usagePctMatch && Number.isFinite(usageNow) && usageNow >= 0 && usageNow <= 100 && Number(usagePctMatch[1]) === usageNow && /\d+(\.\d+)? (B|KB|MB)/.test(usageText), `usage meter progressbar value is a real percent matching the text (builds now in IDB so localStorage share is small): ${usageNow} | ${usageText.slice(0, 180)}`);
    assert((await lsMeter.locator('.info-tip button').count()) === 1, 'usage meter exposes InfoTip trigger');
    // v4.7 Settings storage UI: snapshots list in On this device, Browser storage estimate + honest Protected status (no Protect toggle).
    await page.waitForFunction(() => /1 of 3 kept/.test(document.querySelector('.settings-snapshots-meta')?.textContent || ''), null, { timeout: 5000 });
    const snapshotMetaText = norm(await storageSec.locator('.settings-snapshots-meta').innerText());
    const snapshotRow1 = storageSec.locator('.settings-snapshot-row').first();
    const snapshotRow1Text = norm(await snapshotRow1.innerText());
    assert(snapshotMetaText === '1 of 3 kept' && (await storageSec.locator('.settings-snapshot-row').count()) === 1 && /3 builds · Automatic · /.test(snapshotRow1Text) && (await snapshotRow1.locator('.settings-snapshot-restore').innerText()).trim() === 'Restore' && norm(await snapshotRow1.locator('.settings-snapshot-when').innerText()).length > 0, `snapshot UI lists 1 of 3 kept row with date/builds/label/size/Restore: ${snapshotRow1Text}`);
    const snapBlockText = norm(await storageSec.locator('.settings-snapshots').innerText());
    const snapTipCount = await storageSec.locator('.settings-snapshots .info-tip button').count();
    assert(/build snapshots/i.test(snapBlockText) && snapTipCount === 1, `snapshots block has InfoTip trigger: count=${snapTipCount} | ${snapBlockText.slice(0, 160)}`);
    const browserBlock = storageSec.locator('#settings-storage-browser');
    const browserStorageCard = browserBlock.locator('[data-browser-storage]');
    assert((await browserStorageCard.count()) === 1 && /browser storage/i.test(norm(await browserStorageCard.innerText())), 'Browser storage card renders inside Browser storage & cleanup');
    await page.waitForFunction(() => !/Estimating/.test(document.querySelector('[data-browser-storage]')?.textContent || '') && /Protected: (Yes|No|Unsupported)/.test(document.querySelector('[data-persist-status]')?.textContent || ''), null, { timeout: 5000 });
    const browserStorageText = norm(await browserStorageCard.innerText());
    const persistStatusText = norm(await storageSec.locator('[data-persist-status]').innerText());
    const protectToggleCount = await storageSec.locator('.settings-protect-btn, .settings-persist-toggle, button').filter({ hasText: /Protect storage/i }).count();
    const persistExplain = norm(await browserStorageCard.locator('[data-persist-explain]').innerText());
    const browserTipCount = await browserStorageCard.locator('.info-tip button').count();
    assert(/^Protected: (Yes|No|Unsupported)$/.test(persistStatusText) && protectToggleCount === 0 && persistExplain.length > 20 && /(automatically|does not support)/i.test(persistExplain) && /Browser-reported estimate/.test(browserStorageText) && /(\(\d+(\.\d+)?%\)|Unavailable)/.test(browserStorageText) && browserTipCount === 2, `Browser storage shows estimate/honest Protected status/explanation + InfoTips and no Protect toggle: status="${persistStatusText}" toggles=${protectToggleCount} explain="${persistExplain.slice(0, 90)}" tips=${browserTipCount}`);
    // Export reminder (last export seeded 2026-12-22, recent enough): no warning before/after export.
    assert((await storageSec.locator('.settings-export-warn').count()) === 0 && /Last export/.test(norm(await storageSec.locator('[data-last-export]').innerText())), 'recent export shows no reminder warning');
    await page.waitForFunction(() => {
      const rowText = (id) => document.querySelector(`tr[data-storage-group="${id}"]`)?.textContent || '';
      return /2 entries/.test(rowText('optimizer')) && /2 entries/.test(rowText('apiCache')) && /4 entries/.test(rowText('submissions'));
    }, null, { timeout: 5000 });
    const tableRows = await storageSec.locator('.settings-data-table tbody tr[data-storage-group]').evaluateAll((els) => els.map((el) => ({ id: el.getAttribute('data-storage-group'), text: (el.textContent || '').replace(/\s+/g, ' ').trim() })));
    const rowIds = tableRows.map((r) => r.id);
    assert(rowIds.join(',') === 'builds,sim,optimizer,playbook,advisor,compare,codex,picker,submissions,corruptBackup,account,other,apiCache,session,sprites,appShell', `Storage table 16 groups: ${rowIds.join(', ')}`);
    const rowOf = (id) => tableRows.find((r) => r.id === id)?.text || '';
    assert(/4 entries/.test(rowOf('submissions')), `submissions row counts drafts+receipt metadata (3 local) + IndexedDB receipt snapshot (1): "${rowOf('submissions')}"`);
    assert(/2 entries/.test(rowOf('apiCache')), `API cache row counts 2 IndexedDB cache entries: "${rowOf('apiCache')}"`);
    assert(/2 entries/.test(rowOf('optimizer')), `optimizer row counts per-build config + IndexedDB job metadata: "${rowOf('optimizer')}"`);
    const corruptRowEl = storageSec.locator('tr[data-storage-group="corruptBackup"]');
    assert(/1 entry/.test(rowOf('corruptBackup')) && /never auto-deleted or backed up/i.test(norm(await corruptRowEl.innerText())) && (await corruptRowEl.locator('button', { hasText: 'Clear' }).count()) === 1, `corrupt backup row lists the preserved payload with explicit Clear: "${rowOf('corruptBackup')}"`);
    const accountRowEl = storageSec.locator('tr[data-storage-group="account"]');
    assert(/3 entries/.test(rowOf('account')) && /Kept/.test(norm(await accountRowEl.innerText())) && (await accountRowEl.locator('button').count()) === 0, `account row lists auth/cloudSync/ballot keys as Kept (non-clearable): "${rowOf('account')}"`);
    assert(await page.evaluate((keys) => keys.every((k) => localStorage.getItem(k) != null), accountKeys), 'account keys remain in localStorage after boot cleanup');
    const [backupDownload] = await Promise.all([
      page.waitForEvent('download', { timeout: 10000 }),
      storageSec.locator('[data-last-export] button[aria-label="Export backup now"]').click(),
    ]);
    assert(/^siralim-atlas-backup-\d{4}-\d{2}-\d{2}\.json$/.test(backupDownload.suggestedFilename()), `backup filename: ${backupDownload.suggestedFilename()}`);
    const backupPath = await backupDownload.path();
    const backupJson = JSON.parse(fs.readFileSync(backupPath, 'utf8'));
    assert(backupJson.format === 'siralim-atlas-backup' && backupJson.version === 1 && backupJson.appVersion === '5.2.0', `backup format/version/appVersion 5.2.0: ${JSON.stringify({ format: backupJson.format, version: backupJson.version, appVersion: backupJson.appVersion })}`);
    assert(Array.isArray(backupJson.builds) && backupJson.builds.length === 3, 'backup includes all 3 saved builds');
    const backupPrefKeys = Object.keys(backupJson.prefs || {});
    assert(!Object.keys(backupJson).some((k) => /snapshot/i.test(k)) && !backupPrefKeys.some((k) => /snapshot/i.test(k)), 'slim backup excludes build snapshots (separate from builds/prefs)');
    assert(backupJson.prefs && typeof backupJson.prefs === 'object' && backupPrefKeys.includes(SIM_OPTIONS_KEY) && backupPrefKeys.includes(optimizeConfigBuildKey), `slim backup includes essential preferences (sim options + optimizer config): ${backupPrefKeys.join(', ')}`);
    const excludedBackupKeys = [
      'siralim-atlas.submit-drafts.v2', 'siralim-atlas.submit-draft.v1', 'siralim-atlas.submissions.v1',
      'siralim-atlas.submissions.edits.v1', 'siralim-atlas.owner.token.v1', CORRUPT_BACKUP_KEY,
      legacyOptimizerResultGlobal, legacyOptimizerResultBuild, OPTIMIZE_JOBS_KEY,
    ];
    const leakedBackupPrefs = backupPrefKeys.filter((k) => excludedBackupKeys.includes(k) || k.startsWith('atlas.optimize.result.') || k.startsWith('siralim-atlas.iru.') || k.startsWith(PICKER_MEMORY_PREFIX));
    assert(leakedBackupPrefs.length === 0, `slim backup excludes drafts/receipts/owner token/corrupt backup/optimizer results+jobs/API caches/account/picker memory: ${leakedBackupPrefs.join(', ')}`);
    await page.waitForSelector('#settings-sec-storage .settings-status');
    assert(/Backup exported: 3 builds/.test(norm(await storageSec.locator('.settings-status').first().innerText())), 'backup export status confirms 3 builds');
    assert((await storageSec.locator('.settings-export-warn').count()) === 0, 'exporting a backup keeps the export reminder clear');
    const lastExportRaw = await page.evaluate((key) => localStorage.getItem(key), LAST_EXPORT_KEY);
    assert(!!lastExportRaw && Math.abs(Date.now() - Date.parse(lastExportRaw)) < 120000, `export updates last-export timestamp: ${lastExportRaw}`);

    // Free space safely: removes picker memory/orphan/expired IDB cache only; keeps builds/receipts/etc.
    const orphanPerBuildKey = 'atlas.playbook.progress.orphan-smoke.v1';
    const injectedPickerKey = `${PICKER_MEMORY_PREFIX}${ALPHA_BUILD.id}.spell`;
    await page.evaluate(({ pickerKey, orphanKey }) => {
      window.localStorage.setItem(pickerKey, JSON.stringify({ query: 'fire' }));
      window.localStorage.setItem(orphanKey, JSON.stringify({ steps: [] }));
    }, { pickerKey: injectedPickerKey, orphanKey: orphanPerBuildKey });
    await writeIdbEntries(page, [['siralim-atlas.iru.votes.v1:9999', JSON.stringify({ savedAt: 1, data: {} })]]);
    await storageSec.locator('button', { hasText: 'Free space safely' }).click();
    await storageSec.locator('.settings-status').filter({ hasText: /Freed .* safely; builds and receipts kept\./ }).waitFor({ timeout: 5000 });
    const freeScan = await page.evaluate(({ pickerPrefix, orphanKey }) => ({
      pickerKeys: Object.keys(localStorage).filter((k) => k.startsWith(pickerPrefix)),
      orphan: localStorage.getItem(orphanKey),
      corrupt: localStorage.getItem('siralim-atlas.builds.v1.corrupt-backup'),
      owner: localStorage.getItem('siralim-atlas.owner.token.v1'),
      receipts: localStorage.getItem('siralim-atlas.submissions.v1'),
      drafts: localStorage.getItem('siralim-atlas.submit-drafts.v2'),
      legacyBuildsKey: localStorage.getItem('siralim-atlas.builds.v1'),
      accountCount: ['siralim-atlas.iru.auth.v1', 'siralim-atlas.iru.cloudSync.v1', 'siralim-atlas.iru.ballots.v1:sub_settings_receipt1'].filter((k) => localStorage.getItem(k) != null).length,
      optConfig: localStorage.getItem('atlas.optimize.config.build.build_smoke_main.v1'),
    }), { pickerPrefix: PICKER_MEMORY_PREFIX, orphanKey: orphanPerBuildKey });
    const dbAfterFree = await readBuildsDb(page);
    assert(freeScan.pickerKeys.length === 0 && freeScan.orphan === null, `Free space safely removes picker memory + orphan per-build keys: ${freeScan.pickerKeys.join(', ')}`);
    assert(freeScan.corrupt != null && freeScan.owner === 'owner-smoke-secret' && freeScan.receipts != null && freeScan.drafts != null && freeScan.legacyBuildsKey == null && dbAfterFree.builds.length === 3 && dbAfterFree.snapshots.length === 1 && dbAfterFree.snapshots[0].reason === 'auto' && freeScan.accountCount === 3 && freeScan.optConfig != null, `Free space safely keeps builds+snapshots (IndexedDB) and receipts/drafts/corrupt backup/owner token/account/optimizer config: ${JSON.stringify({ ...freeScan, receipts: !!freeScan.receipts, drafts: !!freeScan.drafts, corrupt: !!freeScan.corrupt, optConfig: !!freeScan.optConfig, builds: dbAfterFree.builds.length, snapshots: dbAfterFree.snapshots.length })}`);
    const idbAfterFree = await readIdbEntries(page);
    assert(!Object.prototype.hasOwnProperty.call(idbAfterFree, 'siralim-atlas.iru.votes.v1:9999'), 'Free space safely prunes expired IndexedDB API cache entries');
    assert(Object.prototype.hasOwnProperty.call(idbAfterFree, 'siralim-atlas.iru.votes.v1:4101') && Object.prototype.hasOwnProperty.call(idbAfterFree, 'siralim-atlas.iru.pending.v1') && Object.prototype.hasOwnProperty.call(idbAfterFree, 'receipt:sub_settings_receipt1') && Object.prototype.hasOwnProperty.call(idbAfterFree, OPTIMIZE_JOBS_KEY), 'Free space safely keeps fresh API cache, receipt snapshot and paused job metadata');
    await page.waitForTimeout(350);

    // Clear optimizer data: clears optimizer configs/jobs/results in localStorage + IndexedDB; keeps other data.
    await storageSec.locator('button', { hasText: 'Clear optimizer data' }).click();
    await storageSec.locator('.settings-status').filter({ hasText: /Optimizer data and results cleared\./ }).waitFor({ timeout: 5000 });
    const optClearScan = await page.evaluate(() => ({
      optimizeKeys: Object.keys(localStorage).filter((k) => k.includes('optimize')),
      optConfig: localStorage.getItem('atlas.optimize.config.build.build_smoke_main.v1'),
      corrupt: localStorage.getItem('siralim-atlas.builds.v1.corrupt-backup'),
      owner: localStorage.getItem('siralim-atlas.owner.token.v1'),
      receipts: localStorage.getItem('siralim-atlas.submissions.v1'),
      auth: localStorage.getItem('siralim-atlas.iru.auth.v1'),
    }));
    const dbAfterOptClear = await readBuildsDb(page);
    assert(optClearScan.optimizeKeys.length === 0 && optClearScan.optConfig === null, `Clear optimizer data removes optimizer localStorage keys: ${optClearScan.optimizeKeys.join(', ')}`);
    assert(optClearScan.corrupt != null && optClearScan.owner === 'owner-smoke-secret' && optClearScan.receipts != null && dbAfterOptClear.builds.length === 3 && dbAfterOptClear.snapshots.length === 1 && dbAfterOptClear.snapshots[0].reason === 'auto' && optClearScan.auth != null, 'Clear optimizer data keeps builds+snapshots/receipts/corrupt backup/owner token/account');
    const idbAfterOptClear = await readIdbEntries(page);
    assert(!Object.prototype.hasOwnProperty.call(idbAfterOptClear, OPTIMIZE_JOBS_KEY), 'Clear optimizer data removes IndexedDB optimizer job metadata');
    assert(Object.prototype.hasOwnProperty.call(idbAfterOptClear, 'receipt:sub_settings_receipt1') && Object.prototype.hasOwnProperty.call(idbAfterOptClear, 'siralim-atlas.iru.votes.v1:4101'), 'Clear optimizer data keeps receipt snapshot + API cache');
    await page.waitForTimeout(300);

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
    assert((await readStoredBuilds(page)).length === 3, 'canceling import keeps builds');
    // Clear submissions group (drafts + receipts) and API cache.
    const clearGroup = async (groupId, confirmLabel = 'Clear') => {
      const row = storageSec.locator(`tr[data-storage-group="${groupId}"]`);
      await row.locator('button', { hasText: 'Clear' }).click();
      await page.waitForSelector('.settings-confirm-row');
      await page.locator('.settings-confirm-row button', { hasText: new RegExp(`^${confirmLabel}$`) }).click();
      await page.waitForTimeout(300);
    };
    await clearGroup('submissions');
    await waitForIdbPrefixCleared(page, 'receipt:');
    assert((await readStorageJson(page, RECEIPTS_KEY)) == null && (await readStorageJson(page, 'siralim-atlas.submit-draft.v1')) == null && (await readStorageJson(page, 'siralim-atlas.submit-drafts.v2')) == null, 'clearing submissions row removes drafts + receipts keys');
    const idbAfterClearSubs = await readIdbEntries(page);
    assert(Object.keys(idbAfterClearSubs).every((k) => !k.startsWith('receipt:')), 'clearing submissions row removes IndexedDB receipt snapshots');
    assert(await page.evaluate(() => localStorage.getItem('siralim-atlas.builds.v1.corrupt-backup') != null && localStorage.getItem('siralim-atlas.owner.token.v1') === 'owner-smoke-secret' && localStorage.getItem('siralim-atlas.iru.auth.v1') != null), 'clearing submissions keeps corrupt backup/owner token/account keys');
    await clearGroup('apiCache');
    await waitForIdbPrefixCleared(page, 'siralim-atlas.iru.');
    const idbAfterClearApi = await readIdbEntries(page);
    assert(Object.keys(idbAfterClearApi).every((k) => !k.startsWith('siralim-atlas.iru.')), `clearing API cache row removes IndexedDB API cache entries: ${Object.keys(idbAfterClearApi).join(', ')}`);
    assert((await readStorageJson(page, 'siralim-atlas.iru.votes.v1:4101')) == null && (await readStorageJson(page, 'siralim-atlas.iru.pending.v1')) == null, 'no legacy API cache keys in localStorage');
    assert(await page.evaluate((keys) => keys.every((k) => localStorage.getItem(k) != null), accountKeys), 'clearing API cache keeps account/auth/ballot keys');
    const dbAfterClearApi = await readBuildsDb(page);
    assert(dbAfterClearApi.builds.length === 3 && dbAfterClearApi.snapshots.length === 1 && dbAfterClearApi.snapshots[0].reason === 'auto', 'clearing API cache row leaves saved builds + snapshots intact');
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
    assert(shortcutGroups.map((g) => g.id).join(',') === 'global,builder,picker,list,codex,replay' && shortcutGroups.every((g) => g.rows >= 4), `shortcut groups: ${JSON.stringify(shortcutGroups)}`);
    await gotoRoute(page, '/settings?section=about');
    await page.waitForSelector('#settings-sec-about');
    const factsText = norm(await page.locator('#settings-sec-about .settings-facts').innerText());
    assert(/Version 5\.2\.0/i.test(factsText) && /Data snapshot/i.test(factsText) && /Ruleset/i.test(factsText) && /Siralim Ultimate 2\.0/i.test(factsText), `About facts show v5.2.0/snapshot/ruleset: ${factsText}`);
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
    assert(/Documentation/.test(aboutText) && /GitHub/.test(aboutText) && !/Tutorial/.test(aboutText) && !/Releases/.test(aboutText), `About links list Changelog/Documentation/GitHub (no Tutorial/Releases): ${aboutLinks.map((l) => l.text).join(', ')}`);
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
    assert((await readStoredBuilds(page)).length === 3, 'Restore defaults keeps saved builds');
    await assertNoStaleCopy(page, 'Settings');
    await assertNoNativeTitles(page, 'Settings');
    await assertFontFloor(page, 'Settings');

    // Danger zone Reset settings keeps builds, snapshots and the corrupt-builds backup.
    await gotoRoute(page, '/settings?section=storage');
    await page.waitForSelector('#settings-sec-storage');
    await page.waitForTimeout(300);
    await page.evaluate((key) => localStorage.setItem(key, 'corrupt-keep-reset'), CORRUPT_BACKUP_KEY);
    const beforeResetDb = await readBuildsDb(page);
    assert(beforeResetDb.builds.length === 3 && beforeResetDb.snapshots.length === 1, 'pre-reset builds + snapshot present');
    const danger2 = page.locator('#settings-sec-storage .settings-danger-zone');
    await danger2.locator('summary').click();
    await danger2.locator('button[aria-label="Reset settings only, keeping saved builds"]').click();
    await page.waitForSelector('.settings-confirm-inline');
    await page.locator('.settings-confirm-inline button', { hasText: /^Reset$/ }).click();
    await page.waitForTimeout(350);
    const afterResetDb = await readBuildsDb(page);
    const resetScan = await page.evaluate(({ key, journalKey, markerKey }) => ({
      corrupt: localStorage.getItem(key),
      legacyBuilds: localStorage.getItem('siralim-atlas.builds.v1'),
      journal: localStorage.getItem(journalKey),
      stateMarker: localStorage.getItem(markerKey),
    }), { key: CORRUPT_BACKUP_KEY, journalKey: JOURNAL_KEY, markerKey: STATE_MARKER_KEY });
    assert(afterResetDb.builds.length === 3 && afterResetDb.snapshots.length === 1 && afterResetDb.snapshots[0].id === beforeResetDb.snapshots[0].id, 'Reset settings keeps saved builds + snapshots');
    assert(resetScan.corrupt === 'corrupt-keep-reset' && resetScan.legacyBuilds == null && resetScan.stateMarker != null, 'Reset settings keeps corrupt-builds backup + state marker and never writes legacy builds key');

    // Older backup import filters excluded keys (never refills caches/results/receipts/drafts/owner token/corrupt backup/account).
    const legacyBackupPrefs = {
      [SIM_OPTIONS_KEY]: JSON.stringify({ ...DEFAULT_SIM_OPTIONS, horizon: 9 }),
      'siralim-atlas.submissions.v1': JSON.stringify([{ id: 'sub_legacy_import', title: 'Legacy Receipt', slugHint: 'legacy', createdAt: '2026-12-01T00:00:00.000Z' }]),
      'siralim-atlas.submit-draft.v1': JSON.stringify({ title: 'legacy draft' }),
      'siralim-atlas.submit-drafts.v2': JSON.stringify({ [MAIN_BUILD.id]: { title: 'legacy per-build draft' } }),
      'siralim-atlas.submissions.edits.v1': JSON.stringify({ sub_legacy_import: { buildId: MAIN_BUILD.id } }),
      'siralim-atlas.owner.token.v1': 'legacy-stolen-token',
      [CORRUPT_BACKUP_KEY]: 'legacy-corrupt',
      [legacyOptimizerResultGlobal]: JSON.stringify({ snapshot: { result: {} }, pins: [] }),
      [`atlas.optimize.result.build.${MAIN_BUILD.id}.v1`]: JSON.stringify({ snapshot: { result: {} }, pins: [] }),
      [OPTIMIZE_JOBS_KEY]: JSON.stringify({ version: 1, jobs: [] }),
      [`${PICKER_MEMORY_PREFIX}${MAIN_BUILD.id}.creature`]: JSON.stringify({ query: 'legacy' }),
      'siralim-atlas.iru.auth.v1': JSON.stringify({ token: 'legacy-auth' }),
      'siralim-atlas.iru.cloudSync.v1': JSON.stringify({ version: 1, accountId: 'user_smoke', autoBackup: 'local_only' }),
      'siralim-atlas.iru.ballots.v1:sub_legacy_import': JSON.stringify({ token: 'legacy-ballot' }),
      'siralim-atlas.iru.votes.v1:4101': JSON.stringify({ savedAt: 1, data: {} }),
    };
    const legacyBackup = {
      format: 'siralim-atlas-backup', version: 1, exportedAt: '2026-12-20T00:00:00.000Z', appVersion: '4.5.0',
      builds: [ALPHA_BUILD],
      prefs: legacyBackupPrefs,
    };
    // Use a fresh context (no re-seeding init script) so old target/imported keys cannot be re-added.
    {
      const { context: impCtx, page: impPage } = await newPage({ width: 1440, height: 1000 }, { apiMock: { enabled: false } });
      await gotoRoute(impPage, '/settings?section=storage');
      await impPage.waitForSelector('#settings-sec-storage');
      await impPage.waitForTimeout(300);
      await impPage.evaluate(({ corruptKey, journalKey, markerKey }) => {
        localStorage.setItem('siralim-atlas.submissions.v1', JSON.stringify([{ id: 'sub_old_target', title: 'Old target receipt', createdAt: '2026-12-01T00:00:00.000Z' }]));
        localStorage.setItem('siralim-atlas.submit-drafts.v2', JSON.stringify({ old_target: { title: 'old target draft' } }));
        localStorage.setItem('siralim-atlas.owner.token.v1', 'old-target-token');
        localStorage.setItem(corruptKey, 'old-target-corrupt');
        localStorage.setItem(journalKey, 'old-target-journal');
        localStorage.setItem(markerKey, JSON.stringify({ version: 1, hadBuilds: true, count: 3, updatedAt: 123 }));
        localStorage.setItem('siralim-atlas.iru.auth.v1', JSON.stringify({ token: 'old-target-auth', expiresAt: '2099-01-01T00:00:00.000Z', user: { id: 'user_smoke', username: 'smoke', displayName: 'Smoke', createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' } }));
        localStorage.setItem('siralim-atlas.iru.cloudSync.v1', JSON.stringify({ version: 1, accountId: 'user_smoke', autoBackup: 'local_only' }));
        localStorage.setItem('siralim-atlas.iru.ballots.v1:sub_old_target', JSON.stringify({ token: 'old-target-ballot' }));
      }, { corruptKey: CORRUPT_BACKUP_KEY, journalKey: JOURNAL_KEY, markerKey: STATE_MARKER_KEY });
      const legacyFileInput = impPage.locator('#settings-sec-storage input[type="file"]');
      await legacyFileInput.setInputFiles({
        name: 'old-backup-v45.json', mimeType: 'application/json',
        buffer: Buffer.from(JSON.stringify(legacyBackup)),
      });
      await impPage.waitForSelector('.settings-preview');
      const legacyPreview = norm(await impPage.locator('.settings-preview').innerText());
      assert(/old-backup-v45\.json/.test(legacyPreview) && /1 build/.test(legacyPreview) && /14 excluded entries from an older backup will be ignored/i.test(legacyPreview), `old-backup preview reports ignored excluded entries: ${legacyPreview.slice(0, 280)}`);
      await impPage.locator('.settings-preview button', { hasText: 'Replace local data' }).click();
      await impPage.waitForSelector('[data-welcome-home]', { timeout: 10000 });
      await impPage.waitForTimeout(400);
      const includedLegacyKeys = Object.keys(legacyBackupPrefs).filter((k) => k !== SIM_OPTIONS_KEY);
      const importedDb = await waitBuildsDb(impPage, (db) => db.marker?.state === 'ready' && db.builds.length === 1 && db.builds[0].id === ALPHA_BUILD.id, 'old backup import writes 1 build to IndexedDB');
      const importScan = await impPage.evaluate(({ keys, corruptKey, journalKey, markerKey }) => ({
        store: localStorage.getItem('siralim-atlas.builds.v1'),
        sim: localStorage.getItem('atlas.sim.options.v3'),
        corrupt: localStorage.getItem(corruptKey),
        journal: localStorage.getItem(journalKey),
        stateMarker: localStorage.getItem(markerKey),
        auth: localStorage.getItem('siralim-atlas.iru.auth.v1'),
        cloud: localStorage.getItem('siralim-atlas.iru.cloudSync.v1'),
        ballot: localStorage.getItem('siralim-atlas.iru.ballots.v1:sub_old_target'),
        legacyBallot: localStorage.getItem('siralim-atlas.iru.ballots.v1:sub_legacy_import'),
        receipts: localStorage.getItem('siralim-atlas.submissions.v1'),
        drafts: localStorage.getItem('siralim-atlas.submit-drafts.v2'),
        owner: localStorage.getItem('siralim-atlas.owner.token.v1'),
        legacyReceipt: localStorage.getItem('siralim-atlas.submissions.v1'),
        legacyVotes: localStorage.getItem('siralim-atlas.iru.votes.v1:4101'),
        loadedExcluded: Object.fromEntries(keys.filter((k) => localStorage.getItem(k) != null).map((k) => [k, String(localStorage.getItem(k)).slice(0, 80)])),
      }), { keys: includedLegacyKeys, corruptKey: CORRUPT_BACKUP_KEY, journalKey: JOURNAL_KEY, markerKey: STATE_MARKER_KEY });
      const importedSim = JSON.parse(importScan.sim || '{}');
      assert(importedDb.builds.length === 1 && importedDb.builds[0].id === ALPHA_BUILD.id && importScan.store == null && importedSim.horizon === 9, `old backup import replaces builds with its 1 build in IndexedDB (no legacy key) and applies allowed prefs: ${JSON.stringify({ builds: importedDb.builds.map((b) => b.id), legacy: importScan.store, horizon: importedSim.horizon })}`);
      assert(importedDb.snapshots.length === 1 && importedDb.snapshots.some((snap) => snap.reason === 'before-import' && snap.builds.length === 0), 'import saves one Before import safety snapshot (empty allowed) and no snapshots come from the backup file');
      const importedMarker = JSON.parse(importScan.stateMarker || '{}');
      assert(importScan.auth && JSON.parse(importScan.auth).token === 'old-target-auth' && importScan.cloud && JSON.parse(importScan.cloud).autoBackup === 'local_only' && importScan.ballot === JSON.stringify({ token: 'old-target-ballot' }) && importScan.corrupt === 'old-target-corrupt' && importScan.journal !== 'old-target-journal' && importedMarker.hadBuilds === true && importedMarker.count === 1, `import preserves auth/cloudSync/ballots/corrupt-backup and refreshes marker/clears superseded journal: ${JSON.stringify({ auth: importScan.auth, cloud: importScan.cloud, ballot: importScan.ballot, corrupt: importScan.corrupt, journal: importScan.journal, stateMarker: importScan.stateMarker })}`);
      assert(Object.keys(importScan.loadedExcluded).sort().join(',') === [CORRUPT_BACKUP_KEY, 'siralim-atlas.iru.auth.v1', 'siralim-atlas.iru.cloudSync.v1'].sort().join(','), `old backup import writes none of the excluded pref keys (only preserved old target corrupt/auth/cloud remain; ballot checked separately): ${JSON.stringify(importScan.loadedExcluded)}`);
      assert(importScan.receipts == null && importScan.drafts == null && importScan.owner == null && importScan.legacyBallot == null && importScan.legacyVotes == null, `import clears replaceable old prefs and filters excluded legacy backup keys: ${JSON.stringify({ receipts: importScan.receipts, drafts: importScan.drafts, owner: importScan.owner, legacyBallot: importScan.legacyBallot, legacyVotes: importScan.legacyVotes })}`);
      const importForbiddenScan = await impPage.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('atlas.optimize.result.') || k.startsWith('siralim.atlas.picker.memory.') || ['siralim-atlas.submissions.v1', 'siralim-atlas.submit-draft.v1', 'siralim-atlas.submit-drafts.v2', 'siralim-atlas.owner.token.v1'].includes(k)));
      assert(importForbiddenScan.length === 0, `imported old backup leaves no replaceable/excluded keys in localStorage: ${importForbiddenScan.join(', ')}`);
      await impCtx.close();
    }

    ok('Settings v4.7/v4.12+ storage (lean copy) full-page hub: rail Play/Data/App (9 sections incl Account & sync), canonical ?section= URLs, Storage & backup numbered flow (Storage Health 7 tiles overview → 1 On this device → 2 Backup & restore → 3 Browser storage & cleanup → 4 Install as an app → Danger zone) with advanced storage details collapsed until opened, 16-row table incl corruptBackup (never auto-deleted) + account (Kept, non-clearable) + submissions 4 (3 local drafts/receipts + IDB snapshot) + IDB optimizer/api cache stats + builds counted from IndexedDB, localStorage usage meter (~10.0 MB / ~5,242,880 chars) + InfoTip, Browser storage estimate + honest Protected status/explanation + no Protect toggle, Build snapshots list (N of 3 kept + rows + Restore) + Export now/reminder + InfoTip, legacy builds migrated to IndexedDB siralim-atlas-data (order/marker/records, legacy key removed) + boot auto snapshot, slim backup export v5.2.0 includes essential prefs and excludes drafts/receipts/owner token/corrupt backup/optimizer results+jobs/API caches/account/picker memory/snapshots, Free space safely frees picker memory/orphan/expired IDB cache while keeping builds+snapshots/receipts/etc, Clear optimizer data clears optimizer localStorage + IDB job metadata while keeping builds+snapshots/receipts/caches, API cache clear keeps builds+snapshots, boot cleanup removes legacy keys, clear groups + Delete everything modal, Reset settings keeps builds+snapshots+corrupt backup, old-backup import filters excluded keys and writes IDB builds + Before import snapshot, Playbook Compact default + deep link, Sim 6->7/Max->Benchmark + auto scenario/Instability 0 + personality-on defaults + replay speed + deep link, Optimizer 10 presets + all moves off + Never die→No-loss/upgrade/require-all/mid config snapshot, Compare/Advisor defaults, Shortcuts 6 groups (Global/Workbench/Pickers/Lists/Codex/Replay), About v5.2.0/update check/links (no Tutorial), Settings search jump, Restore defaults 20 turns keeps builds');
    await context.close();
  }

  // ---------------------------------------------------------------- v4.6 storage recovery (boot cleanup, session-only results, quota auto-free/retry/toast, pending kept)
  if (want('storage-v46')) {
    // 1) IDB primary quota auto-free on edit: IDB write fails once with QuotaExceededError;
    //    frees regenerable picker memory + orphan keys + IDB API cache, retries once, toasts,
    //    and never touches builds/snapshots/receipts/drafts/corrupt-backup/owner token/account keys.
    {
      const protectedReceipts = [{ id: 'sub_quota_keep', title: 'Quota Receipt', createdAt: '2026-12-10T10:00:00.000Z' }];
      const recInitScript = () => {
        const proto = IDBObjectStore.prototype;
        const origPut = proto.put;
        window.__smokeIdbQuotaOnce = 0;
        proto.put = function (value, key) {
          if (this.name === 'builds' && window.__smokeIdbQuotaOnce > 0) {
            window.__smokeIdbQuotaOnce -= 1;
            throw new DOMException('Simulated quota exceeded', 'QuotaExceededError');
          }
          return origPut.apply(this, arguments);
        };
      };
      const { context, page } = await newPage(
        { width: 1440, height: 1000 },
        {
          seedBuilds: [MAIN_BUILD],
          seedStorage: {
            [`${PICKER_MEMORY_PREFIX}${MAIN_BUILD.id}.creature`]: { query: 'angel' },
            [`${PICKER_MEMORY_PREFIX}${MAIN_BUILD.id}.spell`]: { query: 'fire' },
            [RECEIPTS_KEY]: protectedReceipts,
            'siralim-atlas.submit-drafts.v2': { [MAIN_BUILD.id]: { title: 'Keep draft' } },
            [CORRUPT_BACKUP_KEY]: 'corrupt-keep-recovery',
            'siralim-atlas.owner.token.v1': 'owner-keep-recovery',
            'siralim-atlas.iru.auth.v1': validAuthSeed('auth-keep-recovery'),
            'siralim-atlas.iru.cloudSync.v1': { version: 1, accountId: 'user_smoke', autoBackup: 'local_only' },
            'siralim-atlas.iru.ballots.v1:sub_quota_keep': { token: 'ballot-keep-recovery' },
          },
          initScript: recInitScript,
          apiMock: { enabled: false },
        },
      );
      await gotoRoute(page, `/build/${MAIN_BUILD.id}`);
      await page.waitForSelector('.wb-head');
      await page.waitForSelector('[data-save-chip="saved"]', { timeout: 5000 });
      const dbBeforeQuota = await waitBuildsDb(page, (db) => db.builds.length === 1 && db.snapshots.length >= 1, 'IDB primary library + auto snapshot before quota edit');
      await writeIdbEntries(page, [
        ['siralim-atlas.iru.votes.v1:9999', JSON.stringify({ savedAt: Date.now() - 999999999, data: {} })],
        ['receipt:sub_quota_keep', JSON.stringify({ build: MAIN_BUILD, meta: { title: 'Quota Receipt' } })],
      ]);
      const orphanRecoveryKey = 'atlas.playbook.progress.orphan-smoke.v1';
      await page.evaluate((key) => { localStorage.setItem(key, '{"steps":[]}'); window.__smokeIdbQuotaOnce = 1; }, orphanRecoveryKey);
      await page.locator('.wb-name-input').fill('Smoke Recovered Name');
      await page.waitForSelector('.global-toast', { timeout: 5000 });
      const recToastText = norm(await page.locator('.global-toast').innerText());
      assert(/^Storage was full .+ freed .+ and saved\.$/.test(recToastText) && !/\.\./.test(recToastText), `quota recovery GlobalToast copy has single punctuation: ${recToastText}`);
      assert((await page.locator('.global-toast').getAttribute('role')) === 'status' && (await page.locator('.global-toast').getAttribute('aria-live')) === 'polite' && (await page.locator('.global-toast.is-error').count()) === 0 && (await page.locator('.global-toast [title]').count()) === 0, 'recovery GlobalToast is a polite status with no native titles');
      await waitStored(page, MAIN_BUILD.id, `b.name === ${JSON.stringify('Smoke Recovered Name')}`);
      assert((await page.locator('.wb-save-banner').count()) === 0 && await page.locator('[data-save-chip="saved"]').isVisible(), 'quota recovery saves with no error banner');
      const recScan = await page.evaluate(({ pickerPrefix }) => ({
        pickerKeys: Object.keys(localStorage).filter((k) => k.startsWith(pickerPrefix)),
        orphan: localStorage.getItem('atlas.playbook.progress.orphan-smoke.v1'),
        legacyBuildsKey: localStorage.getItem('siralim-atlas.builds.v1'),
        receipts: localStorage.getItem('siralim-atlas.submissions.v1'),
        drafts: localStorage.getItem('siralim-atlas.submit-drafts.v2'),
        corrupt: localStorage.getItem('siralim-atlas.builds.v1.corrupt-backup'),
        owner: localStorage.getItem('siralim-atlas.owner.token.v1'),
        auth: localStorage.getItem('siralim-atlas.iru.auth.v1'),
        cloud: localStorage.getItem('siralim-atlas.iru.cloudSync.v1'),
        ballot: localStorage.getItem('siralim-atlas.iru.ballots.v1:sub_quota_keep'),
      }), { pickerPrefix: PICKER_MEMORY_PREFIX });
      const dbAfterRecovery = await readBuildsDb(page);
      assert(recScan.pickerKeys.length === 0 && recScan.orphan === null, `quota auto-free removes picker memory + orphan per-build keys: ${recScan.pickerKeys.join(', ')}`);
      assert(dbAfterRecovery.builds.length === 1 && dbAfterRecovery.builds[0].name === 'Smoke Recovered Name' && dbAfterRecovery.builds[0].id === MAIN_BUILD.id && recScan.legacyBuildsKey == null, 'quota retry saved the edited build library to IndexedDB');
      const idbRec = await readIdbEntries(page);
      assert(!Object.prototype.hasOwnProperty.call(idbRec, 'siralim-atlas.iru.votes.v1:9999') && Object.prototype.hasOwnProperty.call(idbRec, 'receipt:sub_quota_keep'), 'IDB quota auto-free clears regenerable API cache and keeps receipt snapshots');
      assert(dbAfterRecovery.snapshots.length === dbBeforeQuota.snapshots.length && dbAfterRecovery.snapshots[0].id === dbBeforeQuota.snapshots[0].id, 'IDB quota auto-free keeps build snapshots intact');
      assert(recScan.receipts != null && recScan.drafts != null && recScan.corrupt === 'corrupt-keep-recovery' && recScan.owner === 'owner-keep-recovery' && recScan.auth != null && recScan.cloud != null && recScan.ballot != null && JSON.parse(recScan.ballot).token === 'ballot-keep-recovery', 'quota auto-free protects builds/receipts/drafts/corrupt backup/owner token/account/ballot keys');
      await context.close();
    }

    // 2) IDB primary unrecoverable quota failure: banner + error toast (no double period), pending kept, later flush retries and saves.
    {
      const failInitScript = () => {
        const proto = IDBObjectStore.prototype;
        const origPut = proto.put;
        window.__smokeIdbQuotaBlocked = false;
        proto.put = function (value, key) {
          if (this.name === 'builds' && window.__smokeIdbQuotaBlocked) {
            throw new DOMException('Simulated quota exceeded', 'QuotaExceededError');
          }
          return origPut.apply(this, arguments);
        };
      };
      const { context, page } = await newPage(
        { width: 1440, height: 1000 },
        {
          seedBuilds: [MAIN_BUILD],
          seedStorage: {
            [`${PICKER_MEMORY_PREFIX}${MAIN_BUILD.id}.creature`]: { query: 'angel' },
            [RECEIPTS_KEY]: [{ id: 'sub_quota_fail_keep', title: 'Fail Receipt', createdAt: '2026-12-10T10:00:00.000Z' }],
            [CORRUPT_BACKUP_KEY]: 'corrupt-keep-failure',
          },
          initScript: failInitScript,
          apiMock: { enabled: false },
        },
      );
      await gotoRoute(page, `/build/${MAIN_BUILD.id}`);
      await page.waitForSelector('.wb-head');
      await page.waitForSelector('[data-save-chip="saved"]', { timeout: 5000 });
      await waitBuildsDb(page, (db) => db.builds.length === 1 && db.snapshots.length >= 1, 'IDB library before blocked save');
      await page.evaluate(() => { window.__smokeIdbQuotaBlocked = true; });
      await page.locator('.wb-name-input').fill('Smoke Blocked Name');
      await page.waitForSelector('.wb-save-banner', { timeout: 5000 });
      const bannerText = norm(await page.locator('.wb-save-banner').innerText());
      assert(bannerText === "Save failed. Changes aren't saved (Browser storage is full)." && !/\.\./.test(bannerText), `save-failure banner has single punctuation: ${bannerText}`);
      await page.waitForSelector('.global-toast.is-error', { timeout: 3000 });
      const failToastText = norm(await page.locator('.global-toast').innerText());
      assert(failToastText === "Save failed. Changes aren't saved (Browser storage is full)." && !/\.\./.test(failToastText), `save-failure GlobalToast copy has single punctuation: ${failToastText}`);
      assert((await page.locator('.global-toast').getAttribute('role')) === 'status' && (await page.locator('.global-toast').getAttribute('aria-live')) === 'assertive' && (await page.locator('.global-toast [title]').count()) === 0, 'error GlobalToast is assertive status with no native titles');
      assert((await readStoredBuild(page, MAIN_BUILD.id))?.name === MAIN_BUILD.name, 'failed save leaves the old stored build copy intact in IndexedDB');
      assert(await page.evaluate((prefix) => Object.keys(localStorage).every((k) => !k.startsWith(prefix)), PICKER_MEMORY_PREFIX), 'auto-free still removes regenerable picker memory even when the retry fails');
      // Unblock and trigger the store flush (pagehide): the pending failed edit is retried without a new edit.
      await page.evaluate(() => {
        window.__smokeIdbQuotaBlocked = false;
        window.dispatchEvent(new Event('pagehide'));
      });
      await page.waitForSelector('.wb-save-banner', { state: 'detached', timeout: 5000 });
      await waitStored(page, MAIN_BUILD.id, `b.name === ${JSON.stringify('Smoke Blocked Name')}`);
      const failScan = await page.evaluate(() => ({
        receipts: localStorage.getItem('siralim-atlas.submissions.v1'),
        corrupt: localStorage.getItem('siralim-atlas.builds.v1.corrupt-backup'),
        legacyBuildsKey: localStorage.getItem('siralim-atlas.builds.v1'),
      }));
      const dbAfterRetry = await readBuildsDb(page);
      assert(dbAfterRetry.builds.length === 1 && dbAfterRetry.builds[0].name === 'Smoke Blocked Name' && dbAfterRetry.snapshots.length >= 1, 'pending save is retried and succeeds in IndexedDB on later flush; snapshots intact');
      assert(failScan.receipts != null && failScan.corrupt === 'corrupt-keep-failure' && failScan.legacyBuildsKey == null, 'pending retry keeps receipts/corrupt backup intact and never writes legacy builds key');
      assert(await page.locator('[data-save-chip="saved"]').isVisible() && (await page.locator('.wb-save-banner').count()) === 0, 'saved status returns after pending retry succeeds');
      await context.close();
    }

    // 3) Boot cleanup: legacy optimizer results/jobs + legacy API caches + orphan per-build keys removed;
    //    builds/notes/receipts/drafts/corrupt backup/owner token/account/ballots/picker memory survive.
    {
      const legacyBootGlobalKey = 'atlas.optimize.result.global.v1';
      const bootInit = {
        seedBuilds: [MAIN_BUILD],
        seedStorage: {
          [legacyBootGlobalKey]: { snapshot: { result: {} }, pins: [] },
          [`atlas.optimize.result.build.${MAIN_BUILD.id}.v1`]: { snapshot: { result: {} }, pins: [] },
          [OPTIMIZE_JOBS_KEY]: { version: 1, jobs: [] },
          'siralim-atlas.iru.votes.v1:4101': { savedAt: 1, data: {} },
          'siralim-atlas.iru.pending.v1': { savedAt: 1, data: { pending: [] } },
          'atlas.optimize.config.build.ghost-build-smoke.v1': { version: 1 },
          'atlas.playbook.progress.ghost-build-smoke.v1': { steps: [] },
          [`${PICKER_MEMORY_PREFIX}${MAIN_BUILD.id}.creature`]: { query: 'angel' },
          [`atlas.optimize.config.build.${MAIN_BUILD.id}.v1`]: { version: 1, goals: {}, moves: {}, constraints: {} },
          [RECEIPTS_KEY]: [{ id: 'sub_boot_keep', title: 'Boot Receipt', createdAt: '2026-12-10T10:00:00.000Z' }],
          'siralim-atlas.submit-drafts.v2': { [MAIN_BUILD.id]: { title: 'Keep boot draft' } },
          [CORRUPT_BACKUP_KEY]: 'corrupt-keep-boot',
          'siralim-atlas.owner.token.v1': 'owner-keep-boot',
          'siralim-atlas.iru.auth.v1': validAuthSeed('auth-keep-boot'),
          'siralim-atlas.iru.cloudSync.v1': { version: 1, accountId: 'user_smoke', autoBackup: 'local_only' },
          'siralim-atlas.iru.ballots.v1:sub_boot_keep': { token: 'ballot-keep-boot' },
        },
        apiMock: { enabled: false },
      };
      const { context, page } = await newPage({ width: 1440, height: 1000 }, bootInit);
      await gotoHome(page);
      await page.waitForTimeout(300);
      const bootCleanScan = await page.evaluate(({ pickerKey, mainConfigKey }) => ({
        keys: Object.keys(localStorage),
        picker: localStorage.getItem(pickerKey),
        mainConfig: localStorage.getItem(mainConfigKey),
        receipts: localStorage.getItem('siralim-atlas.submissions.v1'),
        drafts: localStorage.getItem('siralim-atlas.submit-drafts.v2'),
        corrupt: localStorage.getItem('siralim-atlas.builds.v1.corrupt-backup'),
        owner: localStorage.getItem('siralim-atlas.owner.token.v1'),
        auth: localStorage.getItem('siralim-atlas.iru.auth.v1'),
        cloud: localStorage.getItem('siralim-atlas.iru.cloudSync.v1'),
        ballot: localStorage.getItem('siralim-atlas.iru.ballots.v1:sub_boot_keep'),
      }), { pickerKey: `${PICKER_MEMORY_PREFIX}${MAIN_BUILD.id}.creature`, mainConfigKey: `atlas.optimize.config.build.${MAIN_BUILD.id}.v1` });
      const leftover = bootCleanScan.keys.filter((k) => k.startsWith('atlas.optimize.result.') || k === OPTIMIZE_JOBS_KEY || k === 'siralim-atlas.iru.votes.v1:4101' || k === 'siralim-atlas.iru.pending.v1' || k.includes('ghost-build-smoke'));
      assert(leftover.length === 0, `boot cleanup removes legacy optimizer results/jobs/API cache + orphan per-build keys: ${leftover.join(', ')}`);
      assert(bootCleanScan.picker != null && bootCleanScan.mainConfig != null && bootCleanScan.receipts != null && bootCleanScan.drafts != null && bootCleanScan.corrupt === 'corrupt-keep-boot' && bootCleanScan.owner === 'owner-keep-boot' && bootCleanScan.auth != null && bootCleanScan.cloud != null && bootCleanScan.ballot != null && JSON.parse(bootCleanScan.ballot).token === 'ballot-keep-boot', 'boot cleanup keeps picker memory + per-build configs + builds/receipts/drafts/corrupt backup/owner token/account/ballots');
      const bootCleanDb = await waitBuildsDb(page, (db) => db.marker?.state === 'ready' && db.builds.length === 1 && db.builds[0].id === MAIN_BUILD.id, 'boot cleanup keeps migrated IDB build library');
      assert(bootCleanDb.snapshots.length >= 1 && bootCleanDb.snapshots[0].reason === 'auto', 'boot cleanup keeps build snapshots');
      await context.close();
    }

    ok('Storage v4.6 + v4.7 IDB primary quota: boot cleanup removes legacy atlas.optimize.result.*/jobs + legacy localStorage API cache + orphan per-build keys while keeping migrated builds/snapshots/receipts/drafts/corrupt backup/owner token/account/ballots/picker memory; IDB quota failure auto-frees regenerable picker/orphan keys + IDB API cache, retries once, saves builds to IndexedDB (snapshots+receipt snapshots kept) and shows a single-punctuation polite GlobalToast (no native titles, no banner); unrecoverable IDB quota shows single-punctuation Browser storage error banner + assertive GlobalToast, keeps the old stored copy and pending edit, then a later flush retries and saves in IndexedDB; never touches builds/snapshots/receipts/drafts/notes/corrupt backup/owner token/account');
  }

  // ---------------------------------------------------------------- v4.7 storage: IDB builds DB, snapshots, export reminder, browser storage protection, fallback
  if (want('storage-v47')) {
    // A) Fresh boot initializes an empty siralim-atlas-data DB and empty snapshot state.
    {
      const { context, page } = await newPage({ width: 1440, height: 1000 }, { apiMock: { enabled: false } });
      await gotoHome(page);
      const freshDb = await waitBuildsDb(page, (db) => db.marker?.state === 'ready' && db.marker.source === 'fresh' && db.builds.length === 0, 'fresh empty IDB builds DB');
      const freshKeys = await page.evaluate(() => Object.keys(localStorage));
      assert(freshDb.order.length === 0 && freshDb.marker.count === 0 && freshDb.snapshots.length === 0 && !freshKeys.includes(STORE_KEY) && freshDb.stores.join(',') === 'builds,meta' && !freshDb.stores.includes('snapshots'), `fresh boot initializes empty siralim-atlas-data DB (stores builds/meta only; order/marker/records) with no legacy key and no legacy snapshots store: ${freshDb.stores.join(',')}`);
      await gotoRoute(page, '/settings?section=storage');
      await page.waitForSelector('#settings-sec-storage');
      await page.waitForFunction(() => /0 of 3 kept/.test(document.querySelector('.settings-snapshots-meta')?.textContent || '') && /No snapshots yet/.test(document.querySelector('.settings-snapshots-empty')?.textContent || ''), null, { timeout: 5000 });
      assert(/No snapshots yet/.test(norm(await page.locator('.settings-snapshots-empty').innerText())) && (await page.locator('.settings-snapshot-row').count()) === 0, 'empty snapshot state shows 0 of 3 kept + No snapshots yet');
      await context.close();
    }

    // B) Legacy migration -> IDB; auto snapshot dedupe + 1h interval; prune-3; Delete builds + Restore; Reset settings; Delete everything.
    {
      const { context, page } = await newPage({ width: 1440, height: 1000 }, { seedBuilds: [MAIN_BUILD, ALPHA_BUILD, BETA_BUILD], apiMock: { enabled: false } });
      await gotoHome(page);
      await page.waitForSelector('.build-card');
      const dbMigrated = await waitBuildsDb(page, (db) => db.marker?.state === 'ready' && db.builds.length === 3 && db.snapshots.length === 1, 'legacy migration + first auto snapshot');
      const migratedScan = await page.evaluate(() => ({
        legacy: localStorage.getItem('siralim-atlas.builds.v1'),
        marker: localStorage.getItem('__smoke_seed_builds_v1'),
        journal: localStorage.getItem('siralim-atlas.builds.journal.v1'),
        stateMarker: localStorage.getItem('siralim-atlas.builds.state.v1'),
        buildKeys: Object.keys(localStorage).filter((k) => k.startsWith('siralim-atlas.builds.') && k !== 'siralim-atlas.builds.state.v1' && k !== 'siralim-atlas.builds.journal.v1'),
      }));
      assert(dbMigrated.marker.source === 'legacy' && dbMigrated.marker.count === 3 && dbMigrated.order.join(',') === [MAIN_BUILD.id, ALPHA_BUILD.id, BETA_BUILD.id].join(',') && Object.keys(dbMigrated.records).length === 3 && dbMigrated.builds.every((b) => b.id === dbMigrated.records[b.id]?.id), 'legacy seed migrates into IDB per-build records + meta.order/migration marker');
      assert(migratedScan.legacy == null && migratedScan.buildKeys.length === 0 && migratedScan.marker === '1' && migratedScan.journal == null && JSON.parse(migratedScan.stateMarker || '{}').hadBuilds === true && JSON.parse(migratedScan.stateMarker || '{}').count === 3, `legacy localStorage key removed after verified migration; state marker records prior library and journal is trimmed: ${JSON.stringify(migratedScan)}`);
      assert(dbMigrated.stores.join(',') === 'builds,meta' && dbMigrated.legacySnapshots.length === 0 && dbMigrated.snapshotsDbExists && dbMigrated.snapshotStores.includes('snapshots'), `builds DB has only builds/meta; snapshots migrated to separate ${SNAPSHOTS_DB}/snapshots DB: stores=${dbMigrated.stores.join(',')} snapDb=${dbMigrated.snapshotsDbExists}/${dbMigrated.snapshotStores.join(',')}`);
      const firstSnap = dbMigrated.snapshots[0];
      assert(firstSnap.reason === 'auto' && firstSnap.label === 'Automatic' && firstSnap.version === 1 && firstSnap.builds.length === 3 && typeof firstSnap.id === 'string' && typeof firstSnap.createdAt === 'number', 'auto snapshot record has v1 metadata + build copies');
      const firstSnapId = firstSnap.id;
      await page.reload({ waitUntil: 'networkidle' });
      await page.waitForSelector('.build-card');
      await page.waitForTimeout(450);
      const afterDedupe = await readBuildsDb(page);
      assert(afterDedupe.builds.length === 3 && afterDedupe.snapshots.length === 1 && afterDedupe.snapshots[0].id === firstSnapId && (await page.evaluate(() => localStorage.getItem('siralim-atlas.builds.v1'))) == null, 'reload dedupes unchanged auto snapshot and never re-seeds legacy key');

      // Edit build, reload within interval: auto snapshot skipped (1h interval).
      await gotoRoute(page, `/build/${MAIN_BUILD.id}`);
      await page.waitForSelector('.wb-head');
      await page.waitForSelector('[data-save-chip="saved"]');
      await page.locator('.wb-name-input').fill('Smoke Snapshot Renamed');
      await waitStored(page, MAIN_BUILD.id, `b.name === ${JSON.stringify('Smoke Snapshot Renamed')}`);
      await gotoHome(page);
      await page.waitForSelector('.build-card');
      await page.waitForTimeout(550);
      const afterIntervalSkip = await readBuildsDb(page);
      assert(afterIntervalSkip.builds.length === 3 && afterIntervalSkip.snapshots.length === 1 && afterIntervalSkip.snapshots[0].id === firstSnapId, 'changed library within 1h interval does not create another auto snapshot on boot');

      // Age the snapshot past the 1h interval, reload: changed library gets a second auto snapshot.
      await page.evaluate(({ dbName, id, createdAt }) => new Promise((resolve, reject) => {
        const req = indexedDB.open(dbName, 1);
        req.onerror = () => reject(new Error('open failed'));
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction('snapshots', 'readwrite');
          const store = tx.objectStore('snapshots');
          const getReq = store.get(id);
          getReq.onsuccess = () => { const snap = getReq.result; if (!snap) return; snap.createdAt = createdAt; store.put(snap, snap.id); };
          tx.oncomplete = () => { db.close(); resolve(); };
          tx.onerror = tx.onabort = () => { db.close(); reject(new Error('snapshot age update failed')); };
        };
      }), { dbName: SNAPSHOTS_DB, id: firstSnapId, createdAt: Date.now() - (2 * 60 * 60 * 1000) });
      await page.reload({ waitUntil: 'networkidle' });
      await page.waitForSelector('.build-card');
      const dbAged = await waitBuildsDb(page, (db) => db.snapshots.length === 2 && db.snapshots[0].reason === 'auto' && db.snapshots[0].id !== firstSnapId, 'auto snapshot after interval elapsed');
      assert(dbAged.snapshots[0].builds.find((b) => b.id === MAIN_BUILD.id)?.name === 'Smoke Snapshot Renamed' && dbAged.snapshots[1].id === firstSnapId && dbAged.snapshots[1].builds.find((b) => b.id === MAIN_BUILD.id)?.name === MAIN_BUILD.name, 'new auto snapshot captures renamed library; older keeps original name');

      await gotoRoute(page, '/settings?section=storage');
      await page.waitForSelector('#settings-sec-storage');
      await page.waitForFunction(() => /2 of 3 kept/.test(document.querySelector('.settings-snapshots-meta')?.textContent || ''), null, { timeout: 5000 });
      const snapRows2 = page.locator('.settings-snapshot-row');
      const rowMetaFirst = norm(await snapRows2.first().locator('.settings-snapshot-meta').innerText());
      assert((await snapRows2.count()) === 2 && (await snapRows2.first().getAttribute('data-snapshot-reason')) === 'auto' && /3 builds · Automatic · /.test(rowMetaFirst) && /\d+(\.\d+)? (B|KB|MB|GB)/.test(rowMetaFirst) && (await snapRows2.first().locator('.settings-snapshot-when').innerText()).trim().length > 0 && (await snapRows2.first().locator('.settings-snapshot-restore').innerText()).trim() === 'Restore', `Settings lists 2 of 3 snapshots with date/builds/label/size/Restore: ${rowMetaFirst}`);
      assert(/build snapshots/i.test(norm(await page.locator('[data-settings-snapshots]').innerText())) && /2 of 3 kept/.test(norm(await page.locator('.settings-snapshots-meta').innerText())), 'Build snapshots block shows count N of 3 kept');

      // Delete builds saves a Before delete builds snapshot, then removes builds; snapshots stay.
      const danger = page.locator('#settings-sec-storage .settings-danger-zone');
      await danger.locator('summary').click();
      await danger.locator('button[aria-label="Delete saved builds only"]').click();
      await page.waitForSelector('.settings-confirm-inline');
      const deleteQuestion = norm(await page.locator('.settings-confirm-inline').innerText());
      assert(/Delete all 3 saved builds\?/.test(deleteQuestion), `Delete builds confirm shows count: ${deleteQuestion.slice(0, 140)}`);
      await page.locator('.settings-confirm-inline button', { hasText: /^Delete builds$/ }).click();
      const dbAfterDelete = await waitBuildsDb(page, (db) => db.builds.length === 0 && db.snapshots.length === 3 && db.snapshots.some((s) => s.reason === 'before-delete-builds'), 'Delete builds keeps pre-delete snapshot');
      const preDeleteSnap = dbAfterDelete.snapshots.find((s) => s.reason === 'before-delete-builds');
      assert(preDeleteSnap.label === 'Before delete builds' && preDeleteSnap.builds.length === 3 && preDeleteSnap.builds.find((b) => b.id === MAIN_BUILD.id)?.name === 'Smoke Snapshot Renamed', 'Before delete builds snapshot holds all 3 builds (renamed)');
      await page.waitForFunction(() => /3 of 3 kept/.test(document.querySelector('.settings-snapshots-meta')?.textContent || '') && /Before delete builds/.test(document.querySelector('.settings-snapshots')?.textContent || '') && document.querySelector('[data-health-tile="builds"] .settings-health-tile-value')?.textContent?.trim() === '0', null, { timeout: 5000 });
      assert((await page.locator('[data-health-tile="builds"] .settings-health-tile-value').innerText()).trim() === '0' && /3 of 3 kept/.test(norm(await page.locator('.settings-snapshots-meta').innerText())) && (await page.locator('.settings-storage-summary').count()) === 0, 'Delete builds updates Local builds tile to 0 and lists 3 of 3 snapshots');

      // Restore the Before delete builds snapshot: safety Before restore snapshot (empty) is saved; newest 3 kept (oldest auto pruned).
      const restoreRow = page.locator('.settings-snapshot-row', { hasText: 'Before delete builds' });
      await restoreRow.locator('.settings-snapshot-restore').click();
      await page.waitForSelector('.modal-card');
      const restoreModalText = norm(await page.locator('.modal-card').innerText());
      assert(/Restore snapshot\?/.test(norm(await page.locator('.modal-card .modal-title').innerText())) && /3 builds/.test(restoreModalText) && /Current builds are saved as a Before restore snapshot first/.test(restoreModalText), `Restore snapshot modal explains scope: ${restoreModalText.slice(0, 220)}`);
      await page.locator('.modal-card button', { hasText: /^Restore snapshot$/ }).click();
      await page.waitForSelector('.modal-card', { state: 'detached', timeout: 5000 });
      await page.waitForFunction(() => /Snapshot restored \(3 builds\)/.test(document.querySelector('.settings-status')?.textContent || ''), null, { timeout: 5000 });
      const dbAfterRestore = await waitBuildsDb(page, (db) => db.builds.length === 3 && db.marker?.state === 'ready' && db.marker.source === 'restore' && db.snapshots.some((s) => s.reason === 'before-restore'), 'restore replaces builds + saves before-restore snapshot');
      assert(dbAfterRestore.builds.find((b) => b.id === MAIN_BUILD.id)?.name === 'Smoke Snapshot Renamed' && dbAfterRestore.order.join(',') === [MAIN_BUILD.id, ALPHA_BUILD.id, BETA_BUILD.id].join(','), 'restored builds match snapshot content + order');
      assert(dbAfterRestore.snapshots.length === 3 && dbAfterRestore.snapshots.map((s) => s.reason).join(',') === 'before-restore,before-delete-builds,auto', `snapshot restore prunes to newest 3 (before-restore/before-delete-builds/auto): ${dbAfterRestore.snapshots.map((s) => `${s.reason}:${s.id}`).join(', ')}`);
      assert(dbAfterRestore.snapshots[0].label === 'Before restore' && dbAfterRestore.snapshots[0].builds.length === 0, 'Before restore safety snapshot records the pre-restore empty library');
      await page.waitForFunction(() => /3 of 3 kept/.test(document.querySelector('.settings-snapshots-meta')?.textContent || '') && /Before restore/.test(document.querySelector('.settings-snapshots')?.textContent || '') && document.querySelector('[data-health-tile="builds"] .settings-health-tile-value')?.textContent?.trim() === '3', null, { timeout: 5000 });
      assert((await page.locator('[data-health-tile="builds"] .settings-health-tile-value').innerText()).trim() === '3', 'restore updates Local builds tile back to 3');

      // Reset settings keeps builds, snapshots and corrupt backup.
      await page.evaluate((key) => localStorage.setItem(key, 'corrupt-keep-reset'), CORRUPT_BACKUP_KEY);
      const snapIdsBeforeReset = dbAfterRestore.snapshots.map((s) => s.id).join(',');
      const dangerNow = page.locator('#settings-sec-storage .settings-danger-zone');
      if (!(await dangerNow.evaluate((el) => el.open))) await dangerNow.locator('summary').click();
      await dangerNow.locator('button[aria-label="Reset settings only, keeping saved builds"]').click();
      await page.waitForSelector('.settings-confirm-inline');
      await page.locator('.settings-confirm-inline button', { hasText: /^Reset$/ }).click();
      await page.waitForTimeout(350);
      const dbAfterReset = await readBuildsDb(page);
      const resetScan = await page.evaluate((key) => ({ corrupt: localStorage.getItem(key), legacy: localStorage.getItem('siralim-atlas.builds.v1') }), CORRUPT_BACKUP_KEY);
      assert(dbAfterReset.builds.length === 3 && dbAfterReset.snapshots.map((s) => s.id).join(',') === snapIdsBeforeReset && resetScan.corrupt === 'corrupt-keep-reset' && resetScan.legacy == null, 'Reset settings keeps builds, snapshots and corrupt-builds backup (no legacy builds key)');

      // Delete everything clears builds, snapshots and corrupt backup; seed marker prevents stale legacy re-seed.
      if (!(await dangerNow.evaluate((el) => el.open))) await dangerNow.locator('summary').click();
      await dangerNow.locator('button', { hasText: /Delete everything/ }).click();
      await page.waitForSelector('.modal-card');
      const delAllText = norm(await page.locator('.modal-card').innerText());
      assert(/Delete everything\?/.test(norm(await page.locator('.modal-card .modal-title').innerText())) && /build snapshots/.test(delAllText) && /Cannot be undone|cannot be undone/i.test(delAllText), `Delete everything modal explains destructive scope incl snapshots: ${delAllText.slice(0, 200)}`);
      await Promise.all([
        page.waitForSelector('[data-welcome-home]', { timeout: 15000 }),
        page.locator('.modal-card button', { hasText: /Delete everything/ }).click(),
      ]);
      const dbAfterDeleteAll = await waitBuildsDb(page, (db) => db.marker?.state === 'ready' && db.builds.length === 0 && db.snapshots.length === 0, 'Delete everything clears builds + snapshots and re-initializes empty DB');
      const delAllScan = await page.evaluate((key) => ({
        corrupt: localStorage.getItem(key),
        legacy: localStorage.getItem('siralim-atlas.builds.v1'),
        marker: localStorage.getItem('__smoke_seed_builds_v1'),
        journal: localStorage.getItem('siralim-atlas.builds.journal.v1'),
        stateMarker: localStorage.getItem('siralim-atlas.builds.state.v1'),
      }), CORRUPT_BACKUP_KEY);
      const delAllMarker = JSON.parse(delAllScan.stateMarker || '{}');
      assert(dbAfterDeleteAll.order.length === 0 && dbAfterDeleteAll.snapshots.length === 0 && delAllScan.corrupt == null && delAllScan.legacy == null && delAllScan.journal == null && delAllScan.stateMarker != null && delAllMarker.count === 0 && delAllMarker.hadBuilds === false && delAllScan.marker === '1' && (await page.locator('.build-card').count()) === 0, `Delete everything clears builds/snapshots/journal/corrupt backup and resets state marker to empty; seed marker does not restore stale builds: ${JSON.stringify(delAllScan)}`);
      await context.close();
    }

    // C) Export reminder: Never / Overdue (>14 days) -> cleared after Export now.
    {
      const { context, page } = await newPage({ width: 1440, height: 1000 }, { seedBuilds: [MAIN_BUILD], permissions: ['clipboard-read', 'clipboard-write'], apiMock: { enabled: false } });
      await gotoRoute(page, '/settings?section=storage');
      await page.waitForSelector('#settings-sec-storage');
      const storageSec = page.locator('#settings-sec-storage');
      await page.waitForSelector('[data-last-export] .settings-export-warn');
      const neverWarn = norm(await storageSec.locator('[data-last-export] .settings-export-warn').innerText());
      assert(neverWarn === 'Never — export a backup' && /Never/.test(norm(await storageSec.locator('[data-last-export]').innerText())) && (await storageSec.locator('.settings-storage-summary').count()) === 0, `never-exported reminder shows Never warning: ${neverWarn}`);
      await Promise.all([
        page.waitForEvent('download', { timeout: 10000 }),
        storageSec.locator('[data-last-export] button[aria-label="Export backup now"]').click(),
      ]);
      await page.waitForFunction(() => !document.querySelector('[data-last-export] .settings-export-warn'), null, { timeout: 5000 });
      const last1 = await page.evaluate((key) => localStorage.getItem(key), LAST_EXPORT_KEY);
      assert(!!last1 && Math.abs(Date.now() - Date.parse(last1)) < 120000, `export clears Never warning and writes last-export: ${last1}`);
      await page.evaluate((key) => localStorage.setItem(key, '2026-11-01T00:00:00.000Z'), LAST_EXPORT_KEY);
      await page.reload({ waitUntil: 'networkidle' });
      await page.waitForSelector('#settings-sec-storage');
      await page.waitForSelector('[data-last-export] .settings-export-warn');
      const overdueWarn = norm(await page.locator('#settings-sec-storage [data-last-export] .settings-export-warn').innerText());
      assert(overdueWarn === 'Overdue — export a backup', `older-than-14-days export shows Overdue warning: ${overdueWarn}`);
      await Promise.all([
        page.waitForEvent('download', { timeout: 10000 }),
        page.locator('#settings-sec-storage [data-last-export] button[aria-label="Export backup now"]').click(),
      ]);
      await page.waitForFunction(() => !document.querySelector('[data-last-export] .settings-export-warn'), null, { timeout: 5000 });
      const last2 = await page.evaluate((key) => localStorage.getItem(key), LAST_EXPORT_KEY);
      assert(!!last2 && Date.now() - Date.parse(last2) < 120000 && Date.parse(last2) > Date.parse('2026-11-01T00:00:00.000Z'), `export clears Overdue warning and updates last-export: ${last2}`);
      await context.close();
    }

    // D) Browser storage: usage estimate + honest auto-persist Protected status (no Protect button/toggle).
    for (const mode of ['grant', 'deny', 'unsupported']) {
      const { context, page } = await newPage(
        { width: 1440, height: 1000 },
        { apiMock: { enabled: false }, initScript: browserStorageInitScript, initScriptArg: mode },
      );
      await gotoRoute(page, '/settings?section=storage');
      await page.waitForSelector('[data-browser-storage]');
      await page.waitForFunction(() => !/Estimating/.test(document.querySelector('[data-browser-storage]')?.textContent || '') && /Protected: (Yes|No|Unsupported)/.test(document.querySelector('[data-persist-status]')?.textContent || ''), null, { timeout: 5000 });
      const card = page.locator('[data-browser-storage]');
      const statusText = norm(await page.locator('[data-persist-status]').innerText());
      const valueText = norm(await card.locator('.settings-usage-value').innerText());
      const hintText = norm(await card.locator('.settings-hint').first().innerText());
      const explain = norm(await card.locator('[data-persist-explain]').innerText());
      const protectCount = await page.locator('#settings-sec-storage .settings-protect-btn, #settings-sec-storage button').filter({ hasText: /Protect storage/i }).count();
      const persistState = await page.evaluate(() => ({ calls: window.__smokePersist.persistCalls, granted: window.__smokePersist.granted }));
      if (mode === 'unsupported') {
        assert(statusText === 'Protected: Unsupported' && valueText === 'Unavailable' && /does not report a storage estimate/.test(hintText) && (await card.locator('[role="progressbar"]').count()) === 0 && protectCount === 0 && /does not support persistent storage/.test(explain) && persistState.calls === 0 && (await card.locator('.info-tip button').count()) === 2, `unsupported browser storage state handled: ${statusText} | ${valueText} | ${explain.slice(0, 80)}`);
      } else if (mode === 'grant') {
        await page.waitForFunction(() => /Protected: Yes/.test(document.querySelector('[data-persist-status]')?.textContent || ''), null, { timeout: 5000 });
        const state = await page.evaluate(() => ({ calls: window.__smokePersist.persistCalls, granted: window.__smokePersist.granted }));
        assert(statusText === 'Protected: Yes' && valueText === '12.0 MB of 200.0 MB (6%)' && (await card.locator('[role="progressbar"]').getAttribute('aria-valuenow')) === '6' && /Browser-reported estimate/.test(hintText) && /Requested automatically — no action needed/.test(explain) && protectCount === 0 && state.calls === 1 && state.granted === true, `grant: boot auto-persist grants once automatically (no user toggle), Protected: Yes + honest explanation: ${JSON.stringify(state)}`);
      } else {
        assert(statusText === 'Protected: No' && valueText === '12.0 MB of 200.0 MB (6%)' && /asks automatically at launch/.test(explain) && /browser makes the final decision/.test(explain) && protectCount === 0 && persistState.calls === 1 && persistState.granted === false, `deny: boot persist() denied once, status stays Protected: No with honest automatic-retry explanation and no toggle: ${explain.slice(0, 100)}`);
      }
      await assertNoOverflow(page, `settings storage browser-storage ${mode}`);
      await assertNoNativeTitles(page, `Settings storage ${mode}`);
      await context.close();
    }

    // E) IDB unavailable: builds fall back to localStorage (never memory-only) + quota auto-free on the fallback path.
    {
      const fallbackInit = () => {
        Object.defineProperty(window, 'indexedDB', { configurable: true, value: undefined });
        const proto = Object.getPrototypeOf(window.localStorage);
        const origSet = proto.setItem;
        const origRemove = proto.removeItem;
        window.__smokeFallbackQuota = false;
        window.__smokePickerFreed = false;
        proto.removeItem = function (key) {
          const res = origRemove.apply(this, arguments);
          try {
            if (this === window.localStorage && String(key).startsWith('siralim.atlas.picker.memory.v1.')) window.__smokePickerFreed = true;
          } catch { /* ignore */ }
          return res;
        };
        proto.setItem = function (key, value) {
          if (this === window.localStorage && key === 'siralim-atlas.builds.v1' && window.__smokeFallbackQuota && !window.__smokePickerFreed) {
            throw new DOMException('Simulated quota exceeded', 'QuotaExceededError');
          }
          return origSet.apply(this, arguments);
        };
      };
      const { context, page } = await newPage({ width: 1440, height: 1000 }, {
        seedBuilds: [MAIN_BUILD],
        seedStorage: {
          [`${PICKER_MEMORY_PREFIX}${MAIN_BUILD.id}.creature`]: { query: 'angel' },
          [CORRUPT_BACKUP_KEY]: 'corrupt-keep-fallback',
        },
        initScript: fallbackInit,
        apiMock: { enabled: false },
      });
      await gotoRoute(page, `/build/${MAIN_BUILD.id}`);
      await page.waitForSelector('.wb-head');
      await page.waitForSelector('[data-save-chip="saved"]', { timeout: 5000 });
      await page.locator('.wb-name-input').fill('Smoke Fallback Name');
      await waitStored(page, MAIN_BUILD.id, `b.name === ${JSON.stringify('Smoke Fallback Name')}`);
      const fbDb = await readBuildsDb(page);
      const fbStored = await readStorageJson(page, STORE_KEY);
      assert(!fbDb.exists && Array.isArray(fbStored) && fbStored.length === 1 && fbStored[0].name === 'Smoke Fallback Name', 'IDB unavailable falls back to localStorage builds (never memory-only)');
      await page.evaluate(() => { window.__smokePickerFreed = false; window.__smokeFallbackQuota = true; });
      await page.locator('.wb-name-input').fill('Smoke Fallback Quota');
      await page.waitForSelector('.global-toast', { timeout: 5000 });
      const fbToast = norm(await page.locator('.global-toast').innerText());
      assert(/^Storage was full .+ freed .+ and saved\.$/.test(fbToast) && !/\.\./.test(fbToast), `fallback quota recovery toast: ${fbToast}`);
      await waitStored(page, MAIN_BUILD.id, `b.name === ${JSON.stringify('Smoke Fallback Quota')}`);
      const fbQuotaScan = await page.evaluate((pickerPrefix) => ({
        pickerKeys: Object.keys(localStorage).filter((k) => k.startsWith(pickerPrefix)),
        builds: localStorage.getItem('siralim-atlas.builds.v1'),
        corrupt: localStorage.getItem('siralim-atlas.builds.v1.corrupt-backup'),
      }), PICKER_MEMORY_PREFIX);
      assert(fbQuotaScan.pickerKeys.length === 0 && fbQuotaScan.corrupt === 'corrupt-keep-fallback' && JSON.parse(fbQuotaScan.builds || '[]')[0]?.name === 'Smoke Fallback Quota', 'fallback quota auto-free removes picker memory, retries save to localStorage, keeps corrupt backup');
      await page.reload({ waitUntil: 'networkidle' });
      await page.waitForSelector('.wb-head');
      await page.waitForSelector('.wb-name-input');
      assert((await page.locator('.wb-name-input').inputValue()) === 'Smoke Fallback Quota', 'localStorage fallback library survives reload when IDB is blocked');
      await context.close();
    }

    // F) Corrupt legacy payload: preserved in .corrupt-backup; verified migration starts with an empty IDB library.
    {
      const corruptInit = () => {
        window.localStorage.setItem('__smoke_seed_builds_v1', '1');
        window.localStorage.setItem('siralim-atlas.builds.v1', '[{"broken":');
      };
      const { context, page } = await newPage({ width: 1440, height: 1000 }, { initScript: corruptInit, apiMock: { enabled: false } });
      await gotoHome(page);
      await page.waitForSelector('.home');
      const corruptDb = await waitBuildsDb(page, (db) => db.marker?.state === 'ready' && db.builds.length === 0, 'corrupt legacy payload migrates to an empty ready IDB library');
      const corruptScan = await page.evaluate(() => ({
        legacy: localStorage.getItem('siralim-atlas.builds.v1'),
        backup: localStorage.getItem('siralim-atlas.builds.v1.corrupt-backup'),
      }));
      assert(corruptDb.marker.source === 'legacy' && corruptDb.marker.count === 0 && corruptDb.snapshots.length === 0 && corruptScan.legacy == null && corruptScan.backup === '[{"broken":', 'corrupt legacy payload preserved in .corrupt-backup; verified migration initializes empty DB; legacy key removed');
      await gotoRoute(page, '/settings?section=storage');
      await page.waitForSelector('#settings-sec-storage');
      await page.locator('#settings-sec-storage details[data-advanced-storage] > summary').click();
      await page.waitForFunction(() => /1 entry/.test(document.querySelector('tr[data-storage-group="corruptBackup"]')?.textContent || ''), null, { timeout: 5000 });
      const corruptRow = norm(await page.locator('tr[data-storage-group="corruptBackup"]').innerText());
      assert(/1 entry/.test(corruptRow) && /never auto-deleted or backed up/i.test(corruptRow), `corrupt backup row lists preserved payload: ${corruptRow}`);
      await context.close();
    }

    ok('Storage v4.7/v4.8 layout: fresh boot initializes empty IndexedDB siralim-atlas-data (builds/meta only) + separate siralim-atlas-snapshots DB; legacy localStorage migration fills per-build records + order/marker then removes legacy key, writes state marker and never re-seeds; boot auto snapshot dedupes unchanged, respects 1h interval, runs again after interval, prunes to newest 3; Settings Build snapshots N of 3 kept rows (date/builds/label/size/Restore) + Restore snapshot modal/safety snapshot/replace+restore to IDB; Delete builds saves Before delete builds snapshot then clears builds; Reset settings keeps builds/snapshots/corrupt backup; Delete everything clears snapshots/journal/marker/corrupt backup; export reminder Never/Overdue cleared by Export now; Browser storage estimate + honest Protected Yes/No/Unsupported + automatic boot persistence explanation (no Protect toggle); IDB unavailable falls back to localStorage builds (persist across reload) with quota auto-free; corrupt legacy preserved in .corrupt-backup');
  }

  // ---------------------------------------------------------------- v4.8 storage durability: journal, delete Undo, import preservation, snapshot DB recovery
  if (want('storage-v48')) {
    // A) Synchronous journal write before debounce + immediate reload replay + trim after commit + prior-state marker.
    {
      const { context, page } = await newPage({ width: 1440, height: 1000 }, { seedBuilds: [MAIN_BUILD, ALPHA_BUILD], apiMock: { enabled: false } });
      await gotoRoute(page, `/build/${MAIN_BUILD.id}`);
      await page.waitForSelector('.wb-head');
      await waitSaved(page);
      const beforeDb = await waitBuildsDb(page, (db) => db.marker?.state === 'ready' && db.builds.length === 2 && db.snapshots.length === 1, 'journal test library ready');
      assert(beforeDb.stores.join(',') === 'builds,meta' && !beforeDb.stores.includes('snapshots') && beforeDb.snapshotsDbExists && beforeDb.snapshotStores.join(',') === 'snapshots', `builds DB stores builds/meta only; snapshots live in ${SNAPSHOTS_DB}/snapshots: ${beforeDb.stores.join(',')} snap=${beforeDb.snapshotsDbExists}/${beforeDb.snapshotStores.join(',')}`);
      const pre = await page.evaluate(({ journalKey, markerKey }) => ({
        journal: localStorage.getItem(journalKey),
        marker: JSON.parse(localStorage.getItem(markerKey) || 'null'),
      }), { journalKey: JOURNAL_KEY, markerKey: STATE_MARKER_KEY });
      assert(pre.journal == null && pre.marker?.version === 1 && pre.marker?.hadBuilds === true && pre.marker?.count === 2, `journal starts empty and prior-state marker records library: ${JSON.stringify(pre)}`);
      const journalRaw = await page.evaluate(({ name }) => {
        const input = document.querySelector('.wb-name-input');
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
        setter.call(input, name);
        input.dispatchEvent(new Event('input', { bubbles: true }));
        return localStorage.getItem('siralim-atlas.builds.journal.v1');
      }, { name: 'Smoke Journal Instant' });
      const parsedJournal = journalRaw ? JSON.parse(journalRaw) : null;
      const journalOps = parsedJournal && parsedJournal.tabs ? Object.values(parsedJournal.tabs).flatMap((tab) => tab.ops || []) : [];
      assert(parsedJournal && parsedJournal.version === 1 && /^[0-9a-f]{8}$/.test(parsedJournal.checksum || '') && journalOps.some((op) => op.kind === 'upsert' && op.id === MAIN_BUILD.id && op.build?.name === 'Smoke Journal Instant'), `edit writes synchronous CRC-checked journal before the 300ms debounce: ${journalRaw?.slice(0, 180)}`);
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.waitForSelector('.wb-head');
      await page.waitForSelector('.wb-name-input');
      await page.waitForFunction((name) => document.querySelector('.wb-name-input')?.value === name, 'Smoke Journal Instant', { timeout: 5000 });
      await waitStored(page, MAIN_BUILD.id, `b.name === ${JSON.stringify('Smoke Journal Instant')}`);
      await page.waitForFunction((key) => localStorage.getItem(key) == null, JOURNAL_KEY, { timeout: 5000 });
      const postDb = await readBuildsDb(page);
      const postMarker = await page.evaluate((key) => JSON.parse(localStorage.getItem(key) || 'null'), STATE_MARKER_KEY);
      assert(postDb.builds.length === 2 && postDb.builds.find((b) => b.id === MAIN_BUILD.id)?.name === 'Smoke Journal Instant' && postDb.builds.find((b) => b.id === ALPHA_BUILD.id)?.name === ALPHA_BUILD.name && postMarker?.count === 2 && postMarker?.hadBuilds === true, `immediate reload replays journal to IDB, trims journal after verified commit and updates marker: ${JSON.stringify({ names: postDb.builds.map((b) => b.name), marker: postMarker })}`);
      await context.close();
    }

    // B) Home delete shows Undo toast, saves a Before delete snapshot and Undo restores order/IDB.
    {
      const { context, page } = await newPage({ width: 1440, height: 1000 }, { seedBuilds: [MAIN_BUILD, ALPHA_BUILD], apiMock: { enabled: false } });
      await gotoRoute(page, '/builds');
      await page.waitForSelector('.build-card');
      await waitBuildsDb(page, (db) => db.builds.length === 2 && db.snapshots.length >= 1, 'delete undo library ready');
      await page.locator('.hl-saved-row', { hasText: MAIN_BUILD.name }).first().locator('.card-menu-trigger').click();
      await page.locator('.card-menu-pop .card-menu-item', { hasText: /^Delete build/ }).click();
      await page.waitForSelector('.modal-card');
      await page.locator('.modal-card button', { hasText: 'Delete build' }).click();
      await page.waitForSelector('.global-toast');
      const delToast = norm(await page.locator('.global-toast').innerText());
      const undoBtn = page.locator('.global-toast-action');
      assert(/^Deleted .+Smoke Evoker Squad.+\.\s*Undo$/.test(delToast) && delToast.includes(MAIN_BUILD.name) && (await undoBtn.innerText()).trim() === 'Undo' && (await undoBtn.getAttribute('aria-label')) === `Undo deleting ${MAIN_BUILD.name}`, `delete shows Undo toast: ${delToast}`);
      const afterDelete = await waitBuildsDb(page, (db) => db.builds.length === 1 && db.builds[0].id === ALPHA_BUILD.id && db.snapshots.some((s) => s.reason === 'before-delete'), 'delete removes build and writes Before delete snapshot');
      const preDelete = afterDelete.snapshots.find((s) => s.reason === 'before-delete');
      assert(preDelete.label === 'Before delete' && preDelete.builds.length === 2 && preDelete.builds.some((b) => b.id === MAIN_BUILD.id) && preDelete.builds.some((b) => b.id === ALPHA_BUILD.id), `Before delete snapshot holds the full library: ${preDelete.label} / ${preDelete.builds.length}`);
      assert((await page.locator('.build-card').count()) === 1, 'deleted row removed from UI');
      await undoBtn.click();
      const afterUndo = await waitBuildsDb(page, (db) => db.builds.length === 2 && db.builds.some((b) => b.id === MAIN_BUILD.id), 'Undo restores build to IDB');
      assert(afterUndo.order.join(',') === [MAIN_BUILD.id, ALPHA_BUILD.id].join(',') && afterUndo.snapshots.some((s) => s.reason === 'before-delete'), `Undo restores original order and keeps Before delete snapshot: ${afterUndo.order.join(',')}`);
      await page.waitForFunction((name) => !!Array.from(document.querySelectorAll('.build-card')).find((el) => (el.textContent || '').includes(name)), MAIN_BUILD.name, { timeout: 5000 });
      await context.close();
    }

    // C) Backup import preserves auth/cloudSync/ballots/corrupt-backup and writes builds before prefs.
    {
      const backup = {
        format: 'siralim-atlas-backup', version: 1, exportedAt: '2026-12-20T00:00:00.000Z', appVersion: '4.8.0',
        builds: [ALPHA_BUILD], prefs: {},
      };
      const { context, page } = await newPage({ width: 1440, height: 1000 }, {
        seedBuilds: [MAIN_BUILD],
        seedStorage: {
          [AUTH_KEY]: validAuthSeed('import-auth-keep'),
          [CLOUD_SYNC_KEY]: { version: 1, accountId: 'user_smoke', autoBackup: 'local_only' },
          'siralim-atlas.iru.ballots.v1:sub_import_keep': { token: 'ballot-import-keep' },
          [CORRUPT_BACKUP_KEY]: 'corrupt-import-keep',
        },
        apiMock: { enabled: false },
      });
      await gotoRoute(page, '/settings?section=storage');
      await page.waitForSelector('#settings-sec-storage');
      await waitBuildsDb(page, (db) => db.builds.length === 1 && db.marker?.state === 'ready', 'import preservation library ready');
      const input = page.locator('#settings-sec-storage input[type="file"]');
      await input.setInputFiles({ name: 'import-v48.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)) });
      await page.waitForSelector('.settings-preview');
      await page.locator('.settings-preview button', { hasText: 'Replace local data' }).click();
      await page.waitForSelector('[data-welcome-home]', { timeout: 10000 });
      await waitBuildsDb(page, (db) => db.builds.length === 1 && db.builds[0].id === ALPHA_BUILD.id && db.marker?.state === 'ready' && db.marker.count === 1, 'import writes backup build to IDB');
      const scan = await page.evaluate(({ corruptKey, markerKey }) => ({
        auth: JSON.parse(localStorage.getItem('siralim-atlas.iru.auth.v1') || 'null'),
        cloud: JSON.parse(localStorage.getItem('siralim-atlas.iru.cloudSync.v1') || 'null'),
        ballot: JSON.parse(localStorage.getItem('siralim-atlas.iru.ballots.v1:sub_import_keep') || 'null'),
        corrupt: localStorage.getItem(corruptKey),
        marker: JSON.parse(localStorage.getItem(markerKey) || 'null'),
      }), { corruptKey: CORRUPT_BACKUP_KEY, markerKey: STATE_MARKER_KEY });
      assert(scan.auth?.token === 'import-auth-keep' && scan.cloud?.autoBackup === 'local_only' && scan.ballot?.token === 'ballot-import-keep' && scan.corrupt === 'corrupt-import-keep' && scan.marker?.count === 1, `import preserves auth/cloudSync/ballots/corrupt-backup + updates marker: ${JSON.stringify({ auth: scan.auth?.token, cloud: scan.cloud?.autoBackup, ballot: scan.ballot?.token, corrupt: scan.corrupt, marker: scan.marker })}`);
      await context.close();
    }

    // D) Separate snapshots DB survives builds-DB deletion/corruption; boot recovery restores newest snapshot on marker.
    {
      const { context, page } = await newPage({ width: 1440, height: 1000 }, { seedBuilds: [MAIN_BUILD, ALPHA_BUILD], apiMock: { enabled: false } });
      await gotoRoute(page, `/build/${MAIN_BUILD.id}`);
      await page.waitForSelector('.wb-head');
      await waitSaved(page);
      const setup = await waitBuildsDb(page, (db) => db.marker?.state === 'ready' && db.builds.length === 2 && db.snapshots.length === 1, 'snapshot recovery setup ready');
      const snapId = setup.snapshots[0].id;
      assert(setup.stores.join(',') === 'builds,meta' && setup.snapshotsDbExists && setup.snapshotStores.join(',') === 'snapshots' && setup.legacySnapshots.length === 0, `snapshot DB separate from builds DB: ${JSON.stringify({ stores: setup.stores, snapshotsDbExists: setup.snapshotsDbExists, snapshotStores: setup.snapshotStores, legacy: setup.legacySnapshots.length })}`);
      await page.locator('.wb-name-input').fill('Smoke After Snapshot');
      await waitStored(page, MAIN_BUILD.id, `b.name === 'Smoke After Snapshot'`);
      await deleteIdb(page, BUILDS_DB);
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.waitForSelector('.wb-head', { timeout: 10000 });
      const recovered = await waitBuildsDb(page, (db) => db.marker?.state === 'ready' && db.marker.source === 'restore' && db.builds.length === 2, 'deleted builds DB recovers newest snapshot');
      await page.waitForSelector('.global-toast', { timeout: 5000 });
      const recoverToast = norm(await page.locator('.global-toast').innerText());
      assert(recoverToast.includes('Recovered saved builds from the newest snapshot.'), `boot recovery announces snapshot restore: ${recoverToast}`);
      assert(recovered.builds.find((b) => b.id === MAIN_BUILD.id)?.name === MAIN_BUILD.name && recovered.builds.some((b) => b.id === ALPHA_BUILD.id) && recovered.snapshots.some((s) => s.id === snapId), `deleted builds DB recovers snapshot content + keeps snapshot DB: ${recovered.builds.map((b) => b.name).join(', ')}`);
      await page.evaluate((dbName) => new Promise((resolve, reject) => {
        const req = indexedDB.open(dbName);
        req.onerror = () => reject(new Error('open failed'));
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction(['builds'], 'readwrite');
          tx.objectStore('builds').put({ id: 'corrupt_record', party: 'not-an-array', name: 'Corrupt' }, 'corrupt_record');
          tx.oncomplete = () => { db.close(); resolve(); };
          tx.onerror = tx.onabort = () => { db.close(); reject(new Error('corrupt write failed')); };
        };
      }), BUILDS_DB);
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.waitForSelector('.wb-head', { timeout: 10000 });
      const recovered2 = await waitBuildsDb(page, (db) => db.marker?.state === 'ready' && db.marker.source === 'restore' && db.builds.length === 2 && db.builds.find((b) => b.id === MAIN_BUILD.id)?.name === MAIN_BUILD.name, 'corrupt builds DB recovers newest snapshot');
      await page.waitForFunction(() => /Recovered/.test(document.querySelector('.global-toast')?.textContent || ''), null, { timeout: 5000 }).catch(() => {});
      const corruptBackup = await page.evaluate((key) => localStorage.getItem(key), CORRUPT_BACKUP_KEY);
      assert(corruptBackup && corruptBackup.includes('corrupt_record') && recovered2.builds.every((b) => b.id !== 'corrupt_record') && recovered2.snapshots.some((s) => s.id === snapId), `corrupt builds DB is backed up then recovers snapshot; corrupt record excluded: backup=${(corruptBackup || '').slice(0, 80)}`);
      await context.close();
    }

    ok('Storage v4.8 durability: synchronous CRC journal written before debounce + immediate reload replay trims journal after verified commit + prior-state marker; Home delete Undo toast + Before delete snapshot + order/IDB restore; backup import preserves auth/cloudSync/ballots/corrupt-backup (builds written before prefs) + refreshes marker; separate siralim-atlas-snapshots DB and boot recovery from newest snapshot when builds DB is deleted or corrupt with prior marker');
  }

  // ---------------------------------------------------------------- v4.8 Storage Health, Save chip, auto-persist, install hints
  if (want('health-v48')) {
    // A) Storage Health tiles/statuses/export reminder/cloud card + Save chip states (Saved/Saving/Journal/Not saved) + Install app prompt.
    {
      const { context, page } = await newPage(
        { width: 1440, height: 1000 },
        {
          seedBuilds: [MAIN_BUILD],
          seedStorage: {
            [AUTH_KEY]: validAuthSeed(),
            [CLOUD_SYNC_KEY]: { version: 1, accountId: 'user_smoke', autoBackup: 'local_only' },
          },
          initScript: browserStorageInitScript,
          initScriptArg: 'deny',
          permissions: ['clipboard-read', 'clipboard-write'],
          apiMock: { enabled: false },
        },
      );
      await gotoRoute(page, '/settings?section=storage');
      await page.waitForSelector('#settings-sec-storage');
      await page.waitForSelector('[data-storage-health]');
      await page.waitForFunction(() => !/Estimating/.test(document.querySelector('[data-browser-storage]')?.textContent || '') && /Protected: (Yes|No|Unsupported)/.test(document.querySelector('.settings-persist-status')?.textContent || ''), null, { timeout: 5000 });
      const health = await page.evaluate(() => {
        const tile = (id) => {
          const el = document.querySelector(`[data-health-tile="${id}"]`);
          return el ? { label: el.querySelector('.settings-health-tile-label')?.textContent || '', value: el.querySelector('.settings-health-tile-value')?.textContent || '', detail: el.querySelector('.settings-health-tile-detail')?.textContent || '' } : null;
        };
        return {
          tileIds: Array.from(document.querySelectorAll('[data-health-tile]')).map((el) => el.getAttribute('data-health-tile')),
          saveIndicator: document.querySelector('[data-save-indicator]')?.getAttribute('data-save-indicator'),
          saveIndicatorText: document.querySelector('[data-save-indicator]')?.textContent || '',
          steps: Array.from(document.querySelectorAll('[data-save-step]')).map((el) => ({ id: el.getAttribute('data-save-step'), active: el.classList.contains('is-active'), text: el.textContent || '' })),
          saveDetail: document.querySelector('.settings-save-detail')?.textContent || '',
          tiles: Object.fromEntries(['save', 'protected', 'persistence', 'lastSaved', 'builds', 'export', 'cloud'].map((id) => [id, tile(id)])),
          exportWarn: document.querySelector('.settings-export-warn')?.textContent || '',
          oldSummary: document.querySelectorAll('.settings-storage-summary, .settings-summary-warn').length,
          cloudStatus: document.querySelector('[data-cloud-health] .settings-cloud-status')?.getAttribute('data-cloud-status'),
          cloudText: document.querySelector('[data-cloud-health]')?.innerText || '',
          pausedCount: document.querySelectorAll('[data-cloud-paused]').length,
          localCopies: document.querySelector('[data-local-copies]')?.innerText || '',
        };
      });
      assert(health.tileIds.join(',') === 'save,protected,persistence,lastSaved,builds,export,cloud', `Storage Health has 7 tiles: ${health.tileIds.join(',')}`);
      assert(health.saveIndicator === 'saved' && /Saved/.test(health.saveIndicatorText) && /All changes are saved locally/.test(health.saveDetail) && health.steps.some((s) => s.id === 'saved' && s.active) && !health.steps.some((s) => s.id !== 'saved' && s.active), `Storage Health save status starts Saved: ${JSON.stringify({ indicator: health.saveIndicator, steps: health.steps })}`);
      assert(norm(health.tiles.save.label) === 'Local save' && norm(health.tiles.save.value) === 'Saved' && norm(health.tiles.protected.value) === 'Protected: No' && norm(health.tiles.persistence.value) === 'IndexedDB' && norm(health.tiles.builds.value) === '1' && /1 of 3 local snapshots kept/.test(health.tiles.builds.detail) && norm(health.tiles.lastSaved.value) !== 'No saves yet', `Storage Health tiles show save/protected/IndexedDB/1 build/1 snapshot/last commit: ${JSON.stringify(health.tiles)}`);
      assert(norm(health.tiles.export.value) === 'Never exported' && /Never — export a backup/.test(norm(health.tiles.export.detail)) && /Never — export a backup/.test(norm(health.exportWarn)) && health.oldSummary === 0, `Storage Health export tile + Export card warn Never (old summary strip removed): ${JSON.stringify({ value: health.tiles.export.value, detail: health.tiles.export.detail, exportWarn: health.exportWarn, oldSummary: health.oldSummary })}`);
      assert(health.cloudStatus === 'idle' && /Off — local-only/.test(norm(health.cloudText)) && /Turn on automatic backup/.test(health.cloudText) && health.pausedCount === 0 && /1 build · 1 of 3 snapshots/.test(norm(health.localCopies)), `Storage Health cloud card shows local-only and local copies summary: ${JSON.stringify({ status: health.cloudStatus, cloud: health.cloudText.slice(0, 160), localCopies: health.localCopies })}`);
      // Export now clears the Never reminder and updates the Health tile.
      const [dl] = await Promise.all([
        page.waitForEvent('download', { timeout: 10000 }),
        page.locator('.settings-export-card button[aria-label="Export backup now"]').click(),
      ]);
      assert(/^siralim-atlas-backup-\d{4}-\d{2}-\d{2}\.json$/.test(dl.suggestedFilename()), `Export now downloads backup: ${dl.suggestedFilename()}`);
      await page.waitForFunction(() => !document.querySelector('[data-last-export] .settings-export-warn') && /Backup export is current/.test(document.querySelector('[data-health-tile="export"]')?.textContent || ''), null, { timeout: 5000 });
      const lastExport = await page.evaluate((key) => localStorage.getItem(key), LAST_EXPORT_KEY);
      assert(!!lastExport && Math.abs(Date.now() - Date.parse(lastExport)) < 120000, `Export now writes last export timestamp: ${lastExport}`);
      await page.evaluate((key) => localStorage.setItem(key, '2026-11-01T00:00:00.000Z'), LAST_EXPORT_KEY);
      await page.reload({ waitUntil: 'networkidle' });
      await page.waitForSelector('[data-storage-health]');
      await page.waitForFunction(() => /Overdue — export a backup/.test(document.querySelector('[data-health-tile="export"]')?.textContent || ''), null, { timeout: 5000 });
      assert(/Overdue — export a backup/.test(norm(await page.locator('.settings-export-warn').innerText())), 'Storage Health export tile shows Overdue after 14 days');
      // Install app: beforeinstallprompt capture -> Ready to install -> prompt -> Installed note.
      const installBefore = norm(await page.locator('[data-install-app]').innerText());
      assert(/Install app/.test(installBefore) && /Use browser menu|Ready to install/.test(installBefore), `Install app card renders before prompt: ${installBefore.slice(0, 180)}`);
      await page.evaluate(() => {
        window.__installPromptCalls = 0;
        const ev = new Event('beforeinstallprompt', { cancelable: true });
        ev.prompt = async () => { window.__installPromptCalls += 1; };
        ev.userChoice = Promise.resolve({ outcome: 'accepted', platform: 'web' });
        window.dispatchEvent(ev);
      });
      await page.waitForFunction(() => /Ready to install/.test(document.querySelector('[data-install-app]')?.textContent || ''), null, { timeout: 5000 });
      const installBtn = page.locator('.settings-install-btn');
      assert((await installBtn.innerText()).includes('Install app') && (await installBtn.isEnabled()), 'beforeinstallprompt makes Install app available');
      await installBtn.click();
      await page.waitForFunction(() => /Installed/.test(document.querySelector('[data-install-app]')?.textContent || ''), null, { timeout: 5000 });
      const installAfter = await page.evaluate(() => ({ calls: window.__installPromptCalls, text: document.querySelector('[data-install-app]')?.innerText || '', note: document.querySelector('.settings-install-note')?.textContent || '' }));
      assert(installAfter.calls === 1 && /Back up or sync builds/.test(installAfter.note) && /installed and running as an app/.test(installAfter.text), `Install app triggers captured prompt once and reports Installed: ${JSON.stringify(installAfter)}`);
      // Save chip states: Saved -> click opens the save-status popover dialog (never navigates);
      // tool counts stay 2 left / 3 right (no Jobs).
      await gotoRoute(page, '/builds');
      await page.waitForSelector('.build-card');
      assert((await page.locator('.topbar-tools-left .topbar-tool').count()) === 2 && (await page.locator('.topbar-tools-right .topbar-tool').count()) === 3 && (await page.locator('.topbar-save-chip').count()) === 1, 'single save chip does not change icon-only topbar tool counts (2 left / 3 right, no Jobs)');
      const chip = page.locator('.topbar-save-chip');
      const chipSavedInfo = await chip.evaluate((el) => {
        const r = el.getBoundingClientRect();
        const dot = el.querySelector('.topbar-save-chip-dot');
        const dr = dot?.getBoundingClientRect();
        return {
          w: Math.round(r.width), h: Math.round(r.height),
          text: (el.innerText || '').trim(),
          dot: dot ? { w: Math.round(dr.width), h: Math.round(dr.height), bg: getComputedStyle(dot).backgroundColor } : null,
          color: getComputedStyle(el).color,
          labelEls: document.querySelectorAll('.topbar-save-chip-label').length,
          icon: el.querySelectorAll('svg').length,
          haspopup: el.getAttribute('aria-haspopup'),
          expanded: el.getAttribute('aria-expanded'),
          controls: el.getAttribute('aria-controls'),
        };
      });
      assert((await chip.count()) === 1 && (await chip.getAttribute('data-save-chip')) === 'saved' && chipSavedInfo.text === '' && (await chip.getAttribute('aria-label')) === 'Save status: Saved. Open save status details.' && !(await chip.getAttribute('class')).includes('topbar-tool') && chipSavedInfo.w === 28 && chipSavedInfo.h === 28 && chipSavedInfo.labelEls === 0 && chipSavedInfo.icon === 1 && chipSavedInfo.dot && chipSavedInfo.dot.w === 6 && chipSavedInfo.dot.h === 6 && chipSavedInfo.dot.bg === chipSavedInfo.color && chipSavedInfo.haspopup === 'dialog' && chipSavedInfo.expanded === 'false' && chipSavedInfo.controls === null, `Save chip default Saved is 28px icon-only with a 6px state-colored dot, empty text, aria opens the save-status dialog, not .topbar-tool: ${JSON.stringify(chipSavedInfo)}`);
      // Chip click opens the anchored save-status dialog without navigating.
      const buildsUrlBeforePopover = page.url();
      await chip.click();
      await page.waitForSelector('[data-save-status-popover="true"]');
      await page.waitForFunction(() => /1 build .* snapshots/.test(document.querySelector('[data-save-status-row="localBuilds"]')?.textContent || ''), null, { timeout: 4000 });
      await page.waitForFunction(() => document.activeElement?.matches?.('[data-save-status-popover="true"]'), null, { timeout: 2000 }).catch(() => {});
      const popoverInfo = await page.evaluate(() => {
        const pop = document.querySelector('[data-save-status-popover="true"]');
        const chipEl = document.querySelector('.topbar-save-chip');
        const pr = pop?.getBoundingClientRect();
        return {
          url: location.href,
          role: pop?.getAttribute('role'),
          modal: pop?.getAttribute('aria-modal'),
          label: pop?.getAttribute('aria-label'),
          id: pop?.id || '',
          state: pop?.querySelector('[data-save-status-state]')?.getAttribute('data-save-status-state') || '',
          head: (pop?.querySelector('.save-status-head')?.innerText || '').replace(/\s+/g, ' ').trim(),
          rows: Array.from(pop?.querySelectorAll('[data-save-status-row]') ?? []).map((row) => {
            const r = row.getBoundingClientRect();
            return { id: row.getAttribute('data-save-status-row'), text: (row.innerText || '').replace(/\s+/g, ' ').trim(), visible: r.width > 0 && r.height > 0 };
          }),
          linkText: (pop?.querySelector('[data-save-status-open-storage="true"]')?.textContent || '').trim(),
          linkTag: pop?.querySelector('[data-save-status-open-storage="true"]')?.tagName || '',
          chipExpanded: chipEl?.getAttribute('aria-expanded'),
          chipControls: chipEl?.getAttribute('aria-controls') || '',
          focused: document.activeElement === pop,
          rect: pr ? { w: Math.round(pr.width), h: Math.round(pr.height) } : null,
        };
      });
      assert(popoverInfo.url === buildsUrlBeforePopover && /#\/builds$/.test(popoverInfo.url) && popoverInfo.role === 'dialog' && popoverInfo.modal === 'true' && popoverInfo.label === 'Save status' && popoverInfo.id && popoverInfo.chipExpanded === 'true' && popoverInfo.chipControls === popoverInfo.id && popoverInfo.state === 'saved' && /^Saved\b/.test(popoverInfo.head) && /All changes are saved locally/.test(popoverInfo.head) && popoverInfo.rect && popoverInfo.rect.w <= 320 && popoverInfo.rect.h > 100, `Save chip click opens the save-status dialog without navigating, chip aria-expanded/controls wired: ${JSON.stringify({ ...popoverInfo, rows: undefined })}`);
      assert(popoverInfo.rows.map((r) => r.id).join(',') === 'lastCommit,journalOps,localBuilds,export,cloud' && popoverInfo.rows.every((r) => r.visible && r.text.length > 0) && /^Last local commit \d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(popoverInfo.rows[0].text) && popoverInfo.rows[1].text === 'Pending journal ops 0' && /^Local builds 1 build · \d\/3 snapshots$/.test(popoverInfo.rows[2].text) && /^Export reminder (?:Overdue|Never) — export a backup$/.test(popoverInfo.rows[3].text) && popoverInfo.rows[4].text === 'Cloud backup Off — local-only' && popoverInfo.linkTag === 'BUTTON' && popoverInfo.linkText === 'Open Storage Health →' && popoverInfo.focused, `Save-status popover shows 5 live rows (last commit/journal/local builds/export/cloud) + Storage Health link and moves focus into the dialog: ${JSON.stringify(popoverInfo)}`);
      // Esc closes without navigating and returns focus to the chip.
      await page.keyboard.press('Escape');
      await page.waitForSelector('[data-save-status-popover="true"]', { state: 'detached', timeout: 3000 });
      const afterPopoverEsc = await page.evaluate(() => ({
        url: location.href,
        expanded: document.querySelector('.topbar-save-chip')?.getAttribute('aria-expanded'),
        controls: document.querySelector('.topbar-save-chip')?.getAttribute('aria-controls'),
        focusChip: document.activeElement === document.querySelector('.topbar-save-chip'),
      }));
      assert(afterPopoverEsc.url === buildsUrlBeforePopover && afterPopoverEsc.expanded === 'false' && afterPopoverEsc.controls === null && afterPopoverEsc.focusChip, `Escape closes the save-status popover without navigation and returns focus to the chip: ${JSON.stringify(afterPopoverEsc)}`);
      // Outside click closes without navigating.
      await chip.click();
      await page.waitForSelector('[data-save-status-popover="true"]');
      await page.waitForFunction(() => document.activeElement?.matches?.('[data-save-status-popover="true"]'), null, { timeout: 2000 }).catch(() => {});
      await page.mouse.click(720, 18);
      await page.waitForSelector('[data-save-status-popover="true"]', { state: 'detached', timeout: 3000 });
      assert(page.url() === buildsUrlBeforePopover && (await chip.getAttribute('aria-expanded')) === 'false', 'Outside click closes the save-status popover without navigating');
      // Footer link closes the popover and navigates to Settings → Storage Health.
      await chip.click();
      await page.waitForSelector('[data-save-status-popover="true"]');
      await page.waitForFunction(() => document.activeElement?.matches?.('[data-save-status-popover="true"]'), null, { timeout: 2000 }).catch(() => {});
      await page.locator('[data-save-status-open-storage="true"]').click();
      await page.waitForSelector('#settings-sec-storage', { timeout: 5000 });
      await page.waitForSelector('[data-save-status-popover="true"]', { state: 'detached', timeout: 3000 });
      assert(/\/settings\?section=storage$/.test(page.url()) && (await page.locator('#settings-sec-storage [data-storage-health]').count()) === 1 && (await chip.getAttribute('aria-expanded')) === 'false' && (await page.locator('[data-save-status-popover="true"]').count()) === 0, `Open Storage Health → closes the popover and navigates to Settings Storage Health: ${page.url()}`);
      await gotoRoute(page, `/build/${MAIN_BUILD.id}`);
      await page.waitForSelector('.wb-head');
      await waitSaved(page);
      await page.locator('.wb-name-input').fill('Smoke Chip Saving');
      const sawSaving = await page.waitForFunction(() => {
        const el = document.querySelector('[data-save-chip]');
        return el?.getAttribute('data-save-chip') === 'saving' && /^Save status: Saving/.test(el?.getAttribute('aria-label') || '') && (el.innerText || '').trim() === '' && !!el.querySelector('svg.is-spinning');
      }, null, { timeout: 250 }).then(() => true).catch(() => false);
      await page.waitForFunction(() => document.querySelector('[data-save-chip]')?.getAttribute('data-save-chip') === 'saved', null, { timeout: 3000 });
      assert(sawSaving, 'Save chip shows Saving (state + aria + spinning icon, no visible text) while the 300ms journal-backed write is in flight');
      const chipJournalRaw = await page.evaluate(() => {
        const input = document.querySelector('.wb-name-input');
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
        setter.call(input, 'Smoke Chip Journal');
        input.dispatchEvent(new Event('input', { bubbles: true }));
        return localStorage.getItem('siralim-atlas.builds.journal.v1');
      });
      assert(!!chipJournalRaw, 'journal captured for chip state check');
      await page.waitForFunction(() => document.querySelector('[data-save-chip]')?.getAttribute('data-save-chip') === 'saved' && localStorage.getItem('siralim-atlas.builds.journal.v1') == null, null, { timeout: 3000 });
      await page.evaluate(({ key, raw }) => localStorage.setItem(key, raw), { key: JOURNAL_KEY, raw: chipJournalRaw });
      await page.waitForFunction(() => {
        const el = document.querySelector('[data-save-chip]');
        return el?.getAttribute('data-save-chip') === 'journal' && /^Save status: Journal 1/.test(el?.getAttribute('aria-label') || '') && (el.innerText || '').trim() === '';
      }, null, { timeout: 3500 });
      await page.evaluate((key) => localStorage.removeItem(key), JOURNAL_KEY);
      await page.waitForFunction(() => document.querySelector('[data-save-chip]')?.getAttribute('data-save-chip') === 'saved', null, { timeout: 3500 });
      await context.close();
    }

    // B) Not saved chip state (persistent storage failure).
    {
      const blockInit = () => {
        const proto = IDBObjectStore.prototype;
        const origPut = proto.put;
        window.__smokeBlockBuildsPut = false;
        proto.put = function (value, key) {
          if (this.name === 'builds' && window.__smokeBlockBuildsPut) {
            throw new DOMException('Simulated quota exceeded', 'QuotaExceededError');
          }
          return origPut.apply(this, arguments);
        };
      };
      const { context, page } = await newPage({ width: 1440, height: 1000 }, { seedBuilds: [MAIN_BUILD], initScript: blockInit, apiMock: { enabled: false } });
      await gotoRoute(page, `/build/${MAIN_BUILD.id}`);
      await page.waitForSelector('.wb-head');
      await waitSaved(page);
      await page.evaluate(() => { window.__smokeBlockBuildsPut = true; });
      await page.locator('.wb-name-input').fill('Smoke Chip Error');
      await page.waitForSelector('.wb-save-banner', { timeout: 5000 });
      await page.waitForFunction(() => document.querySelector('[data-save-chip]')?.getAttribute('data-save-chip') === 'error', null, { timeout: 5000 });
      const chipError = await page.locator('[data-save-chip]').evaluate((el) => ({ text: (el.innerText || '').trim(), aria: el.getAttribute('aria-label'), labelEls: document.querySelectorAll('.topbar-save-chip-label').length }));
      assert(chipError.text === '' && chipError.labelEls === 0 && /^Save status: Not saved\./.test(chipError.aria || ''), `Save chip stays icon-only and reports Not saved via aria after failed write: ${JSON.stringify(chipError)}`);
      await context.close();
    }

    // C) Auto-persist: boot requests persistence automatically once per app load (not on-save-only),
    // with limited retries after first interaction + first saved build (max 3), honest statuses, no Protect toggle.
    {
      const autoPersistInit = () => {
        const state = {
          granted: sessionStorage.getItem('__smokePersistGranted') === '1',
          persistCalls: Number(sessionStorage.getItem('__smokePersistCalls') || '0'),
        };
        window.__smokePersist = state;
        const storage = {
          estimate: async () => ({ usage: 12 * 1024 * 1024, quota: 200 * 1024 * 1024 }),
          persisted: async () => state.granted,
          persist: async () => {
            state.persistCalls += 1;
            state.granted = true;
            sessionStorage.setItem('__smokePersistCalls', String(state.persistCalls));
            sessionStorage.setItem('__smokePersistGranted', '1');
            return true;
          },
        };
        Object.defineProperty(window.navigator, 'storage', { configurable: true, value: storage });
      };
      const { context, page } = await newPage({ width: 1440, height: 1000 }, { seedBuilds: [MAIN_BUILD], initScript: autoPersistInit, apiMock: { enabled: false } });
      await gotoRoute(page, '/builds');
      await page.waitForSelector('.build-card');
      await page.waitForFunction(() => window.__smokePersist.persistCalls === 1, null, { timeout: 5000 });
      const atLoad = await page.evaluate((key) => ({ calls: window.__smokePersist.persistCalls, granted: window.__smokePersist.granted, asked: JSON.parse(localStorage.getItem(key) || 'null') }), PERSIST_ASKED_KEY);
      assert(atLoad.calls === 1 && atLoad.granted === true && typeof atLoad.asked?.askedAt === 'number' && atLoad.asked?.result === 'granted', `auto-persist runs automatically at app boot and records the legacy diagnostic marker: ${JSON.stringify(atLoad)}`);
      await gotoRoute(page, `/build/${MAIN_BUILD.id}`);
      await page.waitForSelector('.wb-head');
      await waitSaved(page);
      await page.locator('.wb-name-input').fill('Smoke Auto Persist');
      await waitStored(page, MAIN_BUILD.id, `b.name === 'Smoke Auto Persist'`);
      await page.waitForTimeout(400);
      const afterFirst = await page.evaluate(() => ({ calls: window.__smokePersist.persistCalls, granted: window.__smokePersist.granted }));
      assert(afterFirst.calls === 1 && afterFirst.granted === true, `granted boot attempt is not repeated on first save: ${JSON.stringify(afterFirst)}`);
      await page.reload({ waitUntil: 'networkidle' });
      await page.waitForSelector('.wb-head');
      await waitSaved(page);
      await page.locator('.wb-name-input').fill('Smoke Auto Persist Reload');
      await waitStored(page, MAIN_BUILD.id, `b.name === 'Smoke Auto Persist Reload'`);
      await page.waitForTimeout(500);
      const afterReload = await page.evaluate(() => ({ calls: window.__smokePersist.persistCalls, granted: window.__smokePersist.granted }));
      assert(afterReload.calls === 1, `granted reload adds no persist call (persisted() already true): ${JSON.stringify(afterReload)}`);
      await gotoRoute(page, '/settings?section=storage');
      await page.waitForSelector('[data-storage-health]');
      await page.waitForFunction(() => /Protected: Yes/.test(document.querySelector('[data-health-tile="protected"]')?.textContent || ''), null, { timeout: 5000 });
      assert(/Protected: Yes/.test(norm(await page.locator('[data-health-tile="protected"]').innerText())) && (await page.locator('#settings-sec-storage .settings-protect-btn, #settings-sec-storage button').filter({ hasText: /Protect storage/i }).count()) === 0, 'Storage Health tile shows Protected: Yes after granted auto-persist with no Protect button');
      await context.close();
    }
    {
      // Deny path: boot attempt + one interaction retry + one save retry, capped at 3 per load.
      const autoPersistDenyInit = () => {
        const state = { granted: false, persistCalls: 0 };
        window.__smokePersist = state;
        const storage = {
          estimate: async () => ({ usage: 12 * 1024 * 1024, quota: 200 * 1024 * 1024 }),
          persisted: async () => false,
          persist: async () => { state.persistCalls += 1; return false; },
        };
        Object.defineProperty(window.navigator, 'storage', { configurable: true, value: storage });
      };
      const { context, page } = await newPage({ width: 1440, height: 1000 }, { seedBuilds: [MAIN_BUILD], initScript: autoPersistDenyInit, apiMock: { enabled: false } });
      await gotoRoute(page, '/builds');
      await page.waitForSelector('.build-card');
      await page.waitForFunction(() => window.__smokePersist.persistCalls === 1, null, { timeout: 5000 });
      await page.mouse.click(12, 420);
      await page.waitForFunction(() => window.__smokePersist.persistCalls === 2, null, { timeout: 5000 });
      await page.mouse.click(24, 430);
      await page.waitForTimeout(300);
      const afterOps = await page.evaluate(() => window.__smokePersist.persistCalls);
      assert(afterOps === 2, `deny: boot attempt + single interaction retry (second interaction does not add a call): ${afterOps}`);
      await gotoRoute(page, `/build/${MAIN_BUILD.id}`);
      await page.waitForSelector('.wb-head');
      await waitSaved(page);
      await page.locator('.wb-name-input').fill('Smoke Persist Deny');
      await waitStored(page, MAIN_BUILD.id, `b.name === 'Smoke Persist Deny'`);
      await page.waitForFunction(() => window.__smokePersist.persistCalls === 3, null, { timeout: 5000 });
      await page.locator('.wb-name-input').fill('Smoke Persist Deny Again');
      await waitStored(page, MAIN_BUILD.id, `b.name === 'Smoke Persist Deny Again'`);
      await page.waitForTimeout(400);
      const capped = await page.evaluate(() => window.__smokePersist.persistCalls);
      assert(capped === 3, `deny: save retry runs once and attempts cap at 3 per load: ${capped}`);
      await gotoRoute(page, '/settings?section=storage');
      await page.waitForSelector('[data-browser-storage]');
      await page.waitForFunction(() => /Protected: No/.test(document.querySelector('[data-persist-status]')?.textContent || ''), null, { timeout: 5000 });
      const card = page.locator('[data-browser-storage]');
      assert(/asks automatically at launch/.test(norm(await card.locator('[data-persist-explain]').innerText())) && (await page.locator('#settings-sec-storage .settings-protect-btn, #settings-sec-storage button').filter({ hasText: /Protect storage/i }).count()) === 0 && /Protected: No/.test(norm(await page.locator('[data-health-tile="protected"]').innerText())), 'deny: honest Protected: No status + automatic explanation with no Protect toggle');
      await context.close();
    }

    // D) Safari/iOS install hint banner (backup-first warning) dismiss/remember + Chrome/Edge install card already covered.
    {
      const IOS_SAFARI_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';
      const { context, page } = await newPage({ width: 390, height: 844 }, { seedBuilds: [MAIN_BUILD], userAgent: IOS_SAFARI_UA, isMobile: true, hasTouch: true, apiMock: { enabled: false } });
      await gotoRoute(page, `/build/${MAIN_BUILD.id}`);
      await page.waitForSelector('.wb-head');
      await waitSaved(page);
      await page.locator('.wb-name-input').fill('Smoke Safari Hint');
      await waitStored(page, MAIN_BUILD.id, `b.name === 'Smoke Safari Hint'`);
      await page.waitForFunction(() => document.querySelector('[data-save-chip]')?.getAttribute('data-save-chip') === 'saved', null, { timeout: 5000 });
      await gotoRoute(page, '/builds');
      await page.waitForSelector('.build-card');
      await page.waitForSelector('[data-install-hint-banner]', { timeout: 5000 });
      const bannerText = norm(await page.locator('[data-install-hint-banner]').innerText());
      assert(/Install on iPhone \/ iPad \(Safari\)/.test(bannerText) && /Tap the Share button in Safari/.test(bannerText) && /Add to Home Screen/.test(bannerText) && /Back up or sync your builds FIRST/.test(bannerText) && /newly installed Safari app starts with separate, empty storage/.test(bannerText), `iOS Safari install hint banner shows steps + backup-first warning: ${bannerText}`);
      await assertNoOverflow(page, 'iOS Safari install hint banner');
      await page.locator('[data-install-hint-banner] button[aria-label="Dismiss install hint"]').click();
      await page.waitForSelector('[data-install-hint-banner]', { state: 'detached' });
      const dismissed = await page.evaluate((key) => JSON.parse(localStorage.getItem(key) || 'null'), INSTALL_HINT_DISMISSED_KEY);
      assert(typeof dismissed?.dismissedAt === 'number', `dismiss stores install hint preference: ${JSON.stringify(dismissed)}`);
      await page.reload({ waitUntil: 'networkidle' });
      await gotoRoute(page, `/build/${MAIN_BUILD.id}`);
      await page.waitForSelector('.wb-head');
      await waitSaved(page);
      await page.locator('.wb-name-input').fill('Smoke Safari Hint Again');
      await waitStored(page, MAIN_BUILD.id, `b.name === 'Smoke Safari Hint Again'`);
      await page.waitForFunction(() => document.querySelector('[data-save-chip]')?.getAttribute('data-save-chip') === 'saved', null, { timeout: 5000 });
      await gotoRoute(page, '/builds');
      await page.waitForSelector('.build-card');
      await page.waitForTimeout(500);
      assert((await page.locator('[data-install-hint-banner]').count()) === 0, 'dismissed Safari install hint stays hidden after reload');
      await gotoRoute(page, '/settings?section=storage');
      await page.waitForSelector('[data-storage-health]');
      await page.waitForSelector('[data-install-app]');
      const installCard = page.locator('[data-install-app]');
      const chip390 = await page.evaluate(() => {
        const chip = document.querySelector('.topbar-save-chip');
        const dot = chip?.querySelector('.topbar-save-chip-dot');
        const rect = chip?.getBoundingClientRect();
        const dr = dot?.getBoundingClientRect();
        return {
          width: Math.round(rect?.width || 0), height: Math.round(rect?.height || 0),
          text: (chip?.innerText || '').trim(),
          labelCount: document.querySelectorAll('.topbar-save-chip-label').length,
          iconW: Math.round(chip?.querySelector('svg')?.getBoundingClientRect().width || 0),
          dotW: Math.round(dr?.width || 0), dotH: Math.round(dr?.height || 0),
          aria: chip?.getAttribute('aria-label') || '',
          overflow: document.documentElement.scrollWidth - window.innerWidth,
          tiles: document.querySelectorAll('[data-health-tile]').length,
          leftTools: document.querySelectorAll('.topbar-tools-left .topbar-tool').length,
          rightTools: document.querySelectorAll('.topbar-tools-right .topbar-tool').length,
        };
      });
      assert(chip390.width === 40 && chip390.height === 40 && chip390.iconW === 18 && chip390.dotW === 6 && chip390.dotH === 6 && chip390.text === '' && chip390.labelCount === 0 && chip390.aria === 'Save status: Saved. Open save status details.' && chip390.overflow <= 1 && chip390.tiles === 7 && chip390.leftTools === 2 && chip390.rightTools === 3, `390px topbar Save chip is a 40px icon-only button (18px icon + 6px dot, no visible label, aria opens save-status dialog) with no overflow + tools 2/3 (no Jobs) + Storage Health tiles: ${JSON.stringify(chip390)}`);
      assert((await installCard.getAttribute('data-install-platform')) === 'ios-safari' && /Install steps hidden on this device/.test(norm(await installCard.innerText())) && (await installCard.locator('.settings-install-show').count()) === 1, `dismissed Safari hint can be shown again from Storage Health: ${norm(await installCard.innerText()).slice(0, 200)}`);
      await installCard.locator('.settings-install-show').click();
      await page.waitForSelector('[data-install-app] .settings-install-steps');
      assert(/Back up or sync your builds FIRST/.test(norm(await installCard.locator('.settings-install-warning').innerText())), 'Storage Health manual Safari steps keep backup-first warning');
      await assertNoOverflow(page, 'iOS Safari settings 390');
      await assertNoNativeTitles(page, 'iOS Safari settings');
      await context.close();
    }

    ok('Storage Health v4.8+: 7 tiles (Local save Saved, Storage protection, IndexedDB persistence, Last local commit, Local builds 1/1-of-3 snapshots, export Never->Overdue/Export now clears, cloud local-only) + save pipeline, old summary strip removed; topbar .topbar-save-chip is icon-only at all widths (28px desktop / 40px 390px, 6px state-colored dot, no visible label, status text in aria-label/InfoTip, empty innerText) with Saved/Saving (spinning icon)/Journal 1/Not saved states, not .topbar-tool, click opens the save-status popover dialog without navigating (role=dialog aria-modal, chip aria-expanded/controls, 5 live rows lastCommit/journalOps/localBuilds/export/cloud, Open Storage Health → navigates to Settings Storage Health + closes, Esc/outside close without navigation with Esc returning focus to chip), no overflow, tool counts 2/3 (no Jobs); auto-persist boots automatically once per app load (granted -> Protected: Yes, reload adds no call, legacy marker diagnostic only), deny -> Protected: No + honest explanation + interaction/save retries capped at 3 with no Protect toggle/button; Chrome beforeinstallprompt capture -> Ready to install -> Install app -> Installed; Safari/iOS one-time dismissible install hint banner with backup-first warning + dismissed memory + Storage Health manual steps + overflow/no-title guards');
  }

  // ---------------------------------------------------------------- v4.8 cloud backup: opt-in, batched outbox, 429/503 paused local-first, Account versions/trash
  if (want('cloud-v48')) {
    // A) Profile one-time opt-in card (default Turn on automatic backup / Local-only) is remembered.
    {
      const backup = createBackupMock();
      const { context, page } = await newPage({ width: 1440, height: 1000 }, {
        seedBuilds: [MAIN_BUILD],
        seedStorage: { [AUTH_KEY]: validAuthSeed() },
        apiMock: { enabled: true, backup },
      });
      await gotoRoute(page, '/profile');
      await page.waitForSelector('.account-page');
      await page.waitForSelector('[data-auto-backup-optin]', { timeout: 8000 });
      const optin = page.locator('[data-auto-backup-optin]');
      const optinText = norm(await optin.innerText());
      assert(/Turn on automatic backup\?/.test(optinText) && /One-time choice for this account on this device/.test(optinText) && /back up to the cloud after 5 minutes without edits \(or within 30 minutes of continuous editing\)/.test(optinText) && /150 builds, 4 MB active, 16 MB total/.test(optinText) && (await optin.locator('button', { hasText: /^Turn on automatic backup$/ }).count()) === 1 && (await optin.locator('button', { hasText: /^Local-only$/ }).count()) === 1, `profile opt-in card defaults to Turn on automatic backup + Local-only + 5-min/30-min cadence copy: ${optinText.slice(0, 320)}`);
      assert((await page.locator('.modal-card').count()) === 0, 'opt-in modal suppressed on /profile (inline card handles choice)');
      assert(backup.syncCalls.length === 1 && !backup.syncCalls[0].mutations && backup.builds.size === 0, `nothing uploads before opt-in choice: ${JSON.stringify(backup.syncCalls)}`);
      await optin.locator('button', { hasText: /^Local-only$/ }).click();
      await page.waitForSelector('[data-auto-backup-local]', { timeout: 5000 });
      const local = await readCloudSyncState(page);
      assert(local?.autoBackup === 'local_only', `Local-only choice persists: ${local?.autoBackup}`);
      await page.reload({ waitUntil: 'networkidle' });
      await page.waitForSelector('[data-auto-backup-local]', { timeout: 8000 });
      assert((await page.locator('[data-auto-backup-optin]').count()) === 0 && backup.builds.size === 0, 'opt-in choice is remembered after reload and uploads nothing');
      await context.close();
    }

    // B) Opt-in modal default (closing = local-only), remembered; enable uploads all builds in one batched outbox, then 429 pauses sync local-first.
    {
      const backup = createBackupMock();
      let releaseGate;
      const gate = new Promise((resolve) => { releaseGate = resolve; });
      let firstMutationCall = true;
      let mutationSyncBody = null;
      let syncStarted = false;
      backup.onSync = async (body) => {
        if (!Array.isArray(body.mutations) || body.mutations.length === 0) return null;
        if (firstMutationCall) {
          firstMutationCall = false;
          mutationSyncBody = body;
          syncStarted = true;
          await gate;
          return null;
        }
        return {
          status: 429,
          body: {
            ok: false, error: 'sync_budget_exceeded',
            message: 'Daily sync budget reached. Try again after the UTC day resets.',
            retryAfter: 3600, resetsAt: smokeIso(3600 * 1000),
            daily: smokeDaily({ creditsRemaining: 0, creditsUsed: 200, syncCallsRemaining: 1999, syncCallsUsed: 1 }),
            limits: SMOKE_LIMITS,
          },
        };
      };
      const { context, page } = await newPage({ width: 1440, height: 1000 }, {
        seedBuilds: [MAIN_BUILD, ALPHA_BUILD],
        seedStorage: { [AUTH_KEY]: validAuthSeed() },
        apiMock: { enabled: true, backup },
        ignoreConsole: (m) => /Failed to load resource.*status of 429/i.test(m.text()),
      });
      await gotoHome(page);
      await page.waitForSelector('.build-card');
      await page.waitForSelector('.modal-card .modal-title', { timeout: 8000 });
      const modalTitle = norm(await page.locator('.modal-card .modal-title').innerText());
      const modalText = norm(await page.locator('.modal-card').innerText());
      assert(modalTitle === 'Turn on automatic backup?' && /One-time choice for this account on this device/.test(modalText) && /all 2 local builds/.test(modalText) && /back up to the cloud automatically after 5 minutes without edits \(or within 30 minutes of continuous editing\)/.test(modalText) && !/use Sync now/i.test(modalText) && /150 builds, 4 MB active, 16 MB total/.test(modalText) && (await page.locator('.modal-card .modal-foot button', { hasText: /^Local-only$/ }).count()) === 1 && (await page.locator('.modal-card .modal-foot button', { hasText: /^Turn on automatic backup$/ }).count()) === 1, `one-time auto-backup opt-in modal defaults to Turn on automatic backup + Local-only + automatic 5-min/30-min cadence copy (no manual Sync now instruction): ${modalText.slice(0, 380)}`);
      assert(backup.syncCalls.length === 1 && !backup.syncCalls[0].mutations && backup.builds.size === 0, `initial pull is read-only before opt-in: ${JSON.stringify(backup.syncCalls.map((c) => c.mutations || []))}`);
      const unsetState = await readCloudSyncState(page);
      assert(unsetState?.autoBackup === 'unset', 'autoBackup stays unset until choice');
      // Closing the modal chooses Local-only (safe default; nothing uploads).
      await page.keyboard.press('Escape');
      await page.waitForSelector('.modal-card', { state: 'detached', timeout: 5000 });
      await page.waitForFunction((key) => JSON.parse(localStorage.getItem(key) || 'null')?.autoBackup === 'local_only', CLOUD_SYNC_KEY, { timeout: 5000 });
      assert(backup.syncCalls.length === 1 && backup.builds.size === 0, 'closing opt-in modal = local-only with no uploads');
      await page.reload({ waitUntil: 'networkidle' });
      await page.waitForSelector('.build-card');
      await page.waitForTimeout(450);
      assert((await page.locator('.modal-card').count()) === 0 && backup.syncCalls.length === 1, 'closed opt-in is remembered on reload (no modal, no sync)');
      // Enable from Profile: ALL local builds upload in one batch; persisted outbox exists before the response.
      await gotoRoute(page, '/profile');
      await page.waitForSelector('[data-auto-backup-local]', { timeout: 8000 });
      await page.locator('[data-auto-backup-local] button', { hasText: 'Turn on automatic backup (2 builds)' }).click();
      const deadline = Date.now() + 6000;
      while (!syncStarted && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 50));
      assert(syncStarted && mutationSyncBody && mutationSyncBody.mutations.length === 2 && mutationSyncBody.mutations.every((m) => m.op === 'put' && m.buildId && typeof m.clientMutationId === 'string' && m.clientMutationId.length > 0), `enabling auto-backup sends both builds in one batch with clientMutationIds: ${JSON.stringify(mutationSyncBody?.mutations?.map((m) => ({ op: m.op, id: m.buildId, cmid: m.clientMutationId })))}`);
      await page.waitForFunction((key) => {
        const s = JSON.parse(localStorage.getItem(key) || 'null');
        return s && Array.isArray(s.outbox) && s.outbox.length === 2;
      }, CLOUD_SYNC_KEY, { timeout: 5000 });
      const pendingOutbox = await readCloudSyncState(page);
      assert(pendingOutbox.autoBackup === 'enabled' && pendingOutbox.outbox.length === 2 && pendingOutbox.outbox.every((e) => e.op === 'put' && /^[A-Za-z0-9_.:-]{1,128}$/.test(e.clientMutationId)) && pendingOutbox.outbox.map((e) => e.buildId).sort().join(',') === [MAIN_BUILD.id, ALPHA_BUILD.id].sort().join(','), `persisted outbox holds both pending puts with ids before send completes: ${JSON.stringify(pendingOutbox.outbox.map((e) => ({ id: e.buildId, op: e.op, cmid: e.clientMutationId })))}`);
      releaseGate();
      await page.waitForFunction((key) => {
        const s = JSON.parse(localStorage.getItem(key) || 'null');
        return s && s.outbox.length === 0 && s.builds && s.builds[Object.keys(s.builds)[0]];
      }, CLOUD_SYNC_KEY, { timeout: 8000 });
      const syncedState = await readCloudSyncState(page);
      assert(syncedState.builds[MAIN_BUILD.id]?.version === 1 && syncedState.builds[ALPHA_BUILD.id]?.version === 1 && backup.builds.size === 2 && backup.ops.length === 2 && syncedState.outbox.length === 0, `batched sync completes, uploads both builds and drains outbox: ${JSON.stringify({ versions: Object.values(syncedState.builds).map((e) => e.version), server: backup.builds.size, ops: backup.ops.length })}`);
      await page.waitForSelector('.account-page button', { hasText: 'Switch to local-only' });
      await page.waitForFunction(() => /Cloud backup is up to date\./.test(document.querySelector('.account-actions .account-hint')?.textContent || '') && /Synced/.test(document.querySelector('.account-status-chip')?.textContent || ''), null, { timeout: 8000 });
      const enabledProfileText = norm(await page.locator('.account-page').innerText());
      assert(/Automatic backup on/i.test(enabledProfileText) && /Pending changes\s+0/i.test(enabledProfileText) && /Outbox\s+Empty/i.test(enabledProfileText) && /Cloud backup is up to date\./i.test(enabledProfileText), `Account shows Automatic backup on, Pending changes 0, Outbox Empty and up-to-date status: ${enabledProfileText.slice(0, 900)}`);
      const timingTip = page.locator('[aria-label="Cloud backup timing"]');
      assert((await timingTip.count()) === 1, 'Account Cloud build sync header exposes the Cloud backup timing InfoTip');
      await timingTip.hover();
      await page.waitForSelector('.info-tip-pop', { timeout: 4000 });
      const timingTipText = norm(await page.locator('.info-tip-pop').last().innerText());
      assert(/after 5 minutes without edits, or within 30 minutes while you keep editing/.test(timingTipText) && /no action needed/.test(timingTipText) && /Manual sync is optional for an immediate upload/.test(timingTipText) && !/use Sync now/i.test(timingTipText) && /at most every 5 minutes/.test(timingTipText), `Account Cloud backup timing InfoTip explains 5-min idle / 30-min max / optional manual sync / pull cap: ${timingTipText}`);
      await page.keyboard.press('Escape');
      await page.mouse.move(700, 500);
      await page.waitForTimeout(150);
      // Edits wait for the delayed idle/max auto-push (no immediate sync); manual Sync now flushes -> 429 budget pause.
      await gotoRoute(page, `/build/${MAIN_BUILD.id}`);
      await page.waitForSelector('.wb-head');
      await waitSaved(page);
      const syncCallsBeforeEdit = backup.syncCalls.length;
      await page.locator('.wb-name-input').fill('Smoke Paused Edit');
      await waitStored(page, MAIN_BUILD.id, `b.name === 'Smoke Paused Edit'`);
      await page.waitForFunction((key) => {
        const s = JSON.parse(localStorage.getItem(key) || 'null');
        return !!s?.dirtySince && !!s?.lastEditAt && Array.isArray(s.outbox) && s.outbox.length === 0;
      }, CLOUD_SYNC_KEY, { timeout: 5000 });
      await page.waitForTimeout(900);
      const pendingEditState = await readCloudSyncState(page);
      assert(backup.syncCalls.length === syncCallsBeforeEdit && pendingEditState.dirtySince && pendingEditState.lastEditAt && pendingEditState.outbox.length === 0, `edit waits for the 5-min idle/30-min max auto-push (no immediate sync call; dirty markers set, outbox empty): ${JSON.stringify({ calls: backup.syncCalls.length, dirtySince: pendingEditState.dirtySince, lastEditAt: pendingEditState.lastEditAt, outbox: pendingEditState.outbox.length })}`);
      await gotoRoute(page, '/profile');
      await page.waitForSelector('.account-page');
      await page.waitForFunction(() => /1 change pending/.test(document.querySelector('.account-status-chip')?.textContent || ''), null, { timeout: 5000 });
      const pendingProfile = await page.evaluate(() => ({
        chip: (document.querySelector('.account-status-chip')?.textContent || '').trim(),
        facts: Array.from(document.querySelectorAll('.account-facts > div')).map((d) => ({ k: (d.querySelector('dt')?.textContent || '').trim(), v: (d.querySelector('dd')?.textContent || '').trim() })),
        hint: (document.querySelector('.account-actions .account-hint')?.textContent || '').replace(/\s+/g, ' ').trim(),
      }));
      assert(pendingProfile.chip === '1 change pending' && pendingProfile.facts.some((f) => f.k === 'Pending changes' && f.v === '1') && pendingProfile.facts.some((f) => f.k === 'Outbox' && f.v === 'Empty') && /^Backs up automatically in [1-5] min\. Local saving is instant; no action needed\.$/.test(pendingProfile.hint) && !/Sync now/i.test(pendingProfile.hint), `Account shows 1 change pending + automatic timing copy (no manual Sync now hint): ${JSON.stringify(pendingProfile)}`);
      // Save popover shows the same scheduled pending copy + row ContextMenu; Storage Health matches Account.
      await page.locator('.topbar-save-chip').click();
      await page.waitForSelector('[data-save-status-popover="true"]');
      const pendingPopoverCloud = norm(await page.locator('[data-save-status-row="cloud"]').innerText());
      assert(/^Cloud backup 1 pending — Backs up automatically in [1-5] min$/.test(pendingPopoverCloud) && !/Sync now/i.test(pendingPopoverCloud), `Save status popover cloud row shows scheduled pending timing: ${pendingPopoverCloud}`);
      await page.locator('[data-save-status-row="cloud"]').click({ button: 'right' });
      await page.waitForSelector('.ctx-menu[role="menu"]', { timeout: 4000 });
      const popoverMenu = norm(await page.locator('.ctx-menu[role="menu"]').first().innerText());
      assert(/Copy status/.test(popoverMenu) && /Copy row/.test(popoverMenu), `Save status row ContextMenu offers Copy status/Copy row: ${popoverMenu}`);
      await page.keyboard.press('Escape');
      await page.waitForSelector('.ctx-menu', { state: 'detached', timeout: 3000 });
      await page.keyboard.press('Escape');
      await page.waitForSelector('[data-save-status-popover="true"]', { state: 'detached', timeout: 3000 });
      await gotoRoute(page, '/settings?section=storage');
      await page.waitForSelector('[data-cloud-health]');
      await page.waitForFunction(() => /Backs up automatically in [1-5] min/.test(document.querySelector('[data-cloud-health]')?.textContent || ''), null, { timeout: 5000 });
      const pendingHealthText = norm(await page.locator('[data-cloud-health]').innerText());
      assert(/1 change pending/.test(pendingHealthText) && /Backs up automatically in [1-5] min\. Local saving is instant; no action needed\./.test(pendingHealthText), `Storage Health cloud card matches Account pending timing copy: ${pendingHealthText.slice(0, 260)}`);
      await gotoRoute(page, '/profile');
      await page.waitForSelector('.account-page');
      await page.waitForSelector('.account-actions .account-hint');
      const syncCallsBeforeFlush = backup.syncCalls.length;
      await page.locator('.account-actions button', { hasText: 'Sync now' }).click();
      await page.waitForFunction((key) => {
        const s = JSON.parse(localStorage.getItem(key) || 'null');
        return s?.pause?.kind === 'budget' && s?.pause?.error === 'sync_budget_exceeded';
      }, CLOUD_SYNC_KEY, { timeout: 8000 });
      const pausedState = await readCloudSyncState(page);
      const lastSyncBody = backup.syncCalls[backup.syncCalls.length - 1];
      assert(backup.syncCalls.length === syncCallsBeforeFlush + 1 && Array.isArray(lastSyncBody?.mutations) && lastSyncBody.mutations.some((m) => m.op === 'put' && m.buildId === MAIN_BUILD.id && m.build?.name === 'Smoke Paused Edit'), `manual Sync now sends the pending build put immediately: ${JSON.stringify(lastSyncBody?.mutations?.map((m) => ({ op: m.op, id: m.buildId, name: m.build?.name })))}`);
      assert(pausedState.outbox.some((e) => e.buildId === MAIN_BUILD.id) && pausedState.pause.until > Date.now(), `429 sets budget pause with reset time and keeps the pending put in outbox: ${JSON.stringify(pausedState.pause)}`);
      await page.waitForSelector('.account-alert[data-cloud-paused]', { timeout: 4000 });
      assert(/auto-retry stops until the pause clears or you press Sync now/i.test(norm(await page.locator('.account-alert[data-cloud-paused]').innerText())), 'Account paused alert explains auto-retry stops until pause clears or Sync now is pressed');
      const syncCallsAtPause = backup.syncCalls.length;
      await gotoRoute(page, `/build/${MAIN_BUILD.id}`);
      await page.waitForSelector('.wb-head');
      await waitSaved(page);
      await page.locator('.wb-name-input').fill('Smoke Paused Edit Local');
      await waitStored(page, MAIN_BUILD.id, `b.name === 'Smoke Paused Edit Local'`);
      await page.waitForTimeout(1200);
      assert(backup.syncCalls.length === syncCallsAtPause && (await readStoredBuild(page, MAIN_BUILD.id))?.name === 'Smoke Paused Edit Local', 'local saving works while sync is paused and auto-retry stops until reset');
      await gotoRoute(page, '/settings?section=storage');
      await page.waitForSelector('[data-storage-health]');
      await page.waitForSelector('[data-cloud-paused]', { timeout: 5000 });
      const pausedText = norm(await page.locator('[data-cloud-health]').innerText());
      const cloudStatusAttr = await page.locator('[data-cloud-health] .settings-cloud-status').getAttribute('data-cloud-status');
      assert(cloudStatusAttr === 'warn' && /Paused/.test(pausedText) && /Cloud backup paused until .+Auto-retry stops until then; local saving keeps working\./.test(pausedText) && /queued change/i.test(pausedText) && /0 \/ 150 builds/.test(pausedText) && /Daily credits: 0 \/ 200 left/i.test(pausedText), `Storage Health shows paused state, queued outbox, usage rows/limits and daily credits: ${pausedText.slice(0, 700)}`);
      assert((await page.locator('.settings-cloud-usage-row').count()) === 5 && /Saved/.test(norm(await page.locator('[data-health-tile="save"]').innerText())), 'Storage Health keeps 5 cloud usage rows and Saved local status while paused');
      await context.close();
    }

    // C) 503 cloud_backup_paused global pause keeps outbox + local saves working.
    {
      const future = smokeIso(900 * 1000);
      const backup = createBackupMock({ global: { paused: true, resetsAt: future } });
      backup.onSync = async () => ({
        status: 503,
        body: {
          ok: false, error: 'cloud_backup_paused',
          message: 'Cloud backup is temporarily paused; existing builds remain readable. Try again after the pause clears or the UTC day resets.',
          retryAfter: 900, resetsAt: future,
          global: { ok: false, paused: true, resetsAt: future, reason: 'global_bytes' },
          limits: SMOKE_LIMITS,
        },
      });
      const { context, page } = await newPage({ width: 1440, height: 1000 }, {
        seedBuilds: [MAIN_BUILD],
        seedStorage: {
          [AUTH_KEY]: validAuthSeed(),
          [CLOUD_SYNC_KEY]: {
            version: 1, accountId: 'user_smoke', initialized: true, cursor: null, builds: {}, conflicts: {}, dismissed: {},
            failed: {}, uploadPromptPending: false, autoBackup: 'enabled', autoBackupDecidedAt: smokeIso(),
            outbox: [{
              clientMutationId: 'smoke-503-seed-put-1', op: 'put', buildId: MAIN_BUILD.id,
              hash: '', title: MAIN_BUILD.name, createdAt: smokeIso(), source: 'manual',
            }],
            pause: null, usage: null, limits: null, global: null, daily: null, usageUpdatedAt: null, lastSyncedAt: null,
          },
        },
        apiMock: { enabled: true, backup },
        ignoreConsole: (m) => /Failed to load resource.*status of 503/i.test(m.text()),
      });
      await gotoRoute(page, '/settings?section=storage');
      await page.waitForSelector('[data-storage-health]');
      await page.waitForSelector('[data-cloud-paused]', { timeout: 8000 });
      await page.waitForFunction((key) => {
        const s = JSON.parse(localStorage.getItem(key) || 'null');
        return s?.pause?.kind === 'paused' && s?.pause?.error === 'cloud_backup_paused' && s.outbox.length >= 1;
      }, CLOUD_SYNC_KEY, { timeout: 8000 });
      const state503 = await readCloudSyncState(page);
      const pausedText503 = norm(await page.locator('[data-cloud-health]').innerText());
      assert(state503.pause.kind === 'paused' && state503.pause.until > Date.now() && state503.outbox.length === 1 && state503.outbox[0].buildId === MAIN_BUILD.id && /Cloud backup paused until .+Auto-retry stops until then; local saving keeps working\./.test(pausedText503) && /queued change/i.test(pausedText503) && /1 \/ 150 builds|0 \/ 150 builds/.test(pausedText503), `503 global pause shows paused warning + preserved persisted outbox on pull-only mount: ${pausedText503.slice(0, 400)}`);
      // Manual Sync now clears the pause and retries immediately; 503 keeps the outbox intact.
      const syncCalls503 = backup.syncCalls.length;
      await page.locator('.settings-cloud-sync').click();
      const retryDeadline = Date.now() + 5000;
      while (backup.syncCalls.length <= syncCalls503 && Date.now() < retryDeadline) {
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      await page.waitForFunction((key) => {
        const s = JSON.parse(localStorage.getItem(key) || 'null');
        return s?.pause?.kind === 'paused' && s?.pause?.error === 'cloud_backup_paused' && s.outbox.length === 1 && document.querySelector('.settings-cloud-sync')?.disabled === false;
      }, CLOUD_SYNC_KEY, { timeout: 5000 });
      await page.waitForTimeout(150);
      const state503Retry = await readCloudSyncState(page);
      const syncCallsAfterRetry = backup.syncCalls.length;
      assert(syncCallsAfterRetry === syncCalls503 + 1 && state503Retry.pause?.kind === 'paused' && state503Retry.outbox.length === 1, `manual Sync now retries despite 503 pause, re-pauses and keeps the persisted put: ${JSON.stringify({ callsBefore: syncCalls503, callsAfter: syncCallsAfterRetry, outbox: state503Retry.outbox.length })}`);
      await gotoRoute(page, `/build/${MAIN_BUILD.id}`);
      await page.waitForSelector('.wb-head');
      await waitSaved(page);
      await page.locator('.wb-name-input').fill('Smoke Paused 503 Local');
      await waitStored(page, MAIN_BUILD.id, `b.name === 'Smoke Paused 503 Local'`);
      await page.waitForTimeout(1100);
      assert(backup.syncCalls.length === syncCallsAfterRetry && (await readStoredBuild(page, MAIN_BUILD.id))?.name === 'Smoke Paused 503 Local', '503 pause stops auto-retry while local edits keep saving');
      const state503After = await readCloudSyncState(page);
      assert(state503After.pause?.kind === 'paused' && state503After.outbox.length === 1 && state503After.outbox[0].buildId === MAIN_BUILD.id, '503 pause/outbox persists in local state');
      // Reload while paused: pause active skips background pull, pause/outbox/local save persist.
      await page.reload({ waitUntil: 'networkidle' });
      await page.waitForSelector('.wb-head');
      await waitSaved(page);
      await page.waitForTimeout(500);
      const state503Reload = await readCloudSyncState(page);
      assert(backup.syncCalls.length === syncCallsAfterRetry && state503Reload.pause?.kind === 'paused' && state503Reload.pause?.error === 'cloud_backup_paused' && state503Reload.outbox.length === 1 && (await readStoredBuild(page, MAIN_BUILD.id))?.name === 'Smoke Paused 503 Local', `reload keeps the 503 pause + outbox, skips background pull and keeps the local edit: ${JSON.stringify({ calls: backup.syncCalls.length, pause: state503Reload.pause?.kind, outbox: state503Reload.outbox.length })}`);
      await gotoRoute(page, '/settings?section=storage');
      await page.waitForSelector('[data-cloud-health]');
      await page.waitForSelector('[data-cloud-paused]', { timeout: 4000 });
      const pausedReloadText = norm(await page.locator('[data-cloud-health]').innerText());
      assert(/Paused/.test(pausedReloadText) && /queued change/i.test(pausedReloadText) && /sends automatically and replays idempotently|replay idempotently/.test(pausedReloadText), `Storage Health still shows 503 pause + queued outbox auto-send copy after reload: ${pausedReloadText.slice(0, 260)}`);
      await context.close();
    }

    // D) Account version history (preview/restore + 409 conflict resend) and trash (countdown/restore/purge) against mocked Worker API.
    {
      const oldBuild = { ...MAIN_BUILD, name: 'Smoke Evoker Old Version', updatedAt: '2026-06-01T00:00:00.000Z' };
      const TRASH_BUILD = makeBuild({
        id: 'build_smoke_trash1', name: 'Smoke Trashed Build', specId: 'spec:cleric',
        creatureIds: SET_B, gear: 'light', updatedAt: '2026-06-02T12:00:00.000Z',
      });
      const TRASH2_BUILD = makeBuild({
        id: 'build_smoke_trash2', name: 'Smoke Purged Build', specId: 'spec:animator',
        creatureIds: SET_C, gear: 'none', updatedAt: '2026-06-03T12:00:00.000Z',
      });
      const mainItem = makeCloudItem(MAIN_BUILD, { version: 2, title: MAIN_BUILD.name });
      const trash1Item = makeCloudItem(TRASH_BUILD, {
        version: 2, title: TRASH_BUILD.name, deletedAt: smokeIso(-24 * 60 * 60 * 1000), updatedAt: smokeIso(-24 * 60 * 60 * 1000),
      });
      const trash2Item = makeCloudItem(TRASH2_BUILD, {
        version: 2, title: TRASH2_BUILD.name, deletedAt: smokeIso(-2 * 24 * 60 * 60 * 1000), updatedAt: smokeIso(-2 * 24 * 60 * 60 * 1000),
      });
      const usage = smokeUsage({
        buildsCount: 1, bytesUsed: 12000, versionsCount: 2, versionsBytes: 11000, trashCount: 2, trashBytes: 24000,
        totalBuilds: 3, totalBytes: 47000, rows: 5,
      });
      const backup = createBackupMock({ builds: new Map([[MAIN_BUILD.id, mainItem], [trash1Item.id, trash1Item], [trash2Item.id, trash2Item]]), usage });
      backup.versionItems[MAIN_BUILD.id] = [
        { buildId: MAIN_BUILD.id, version: 2, title: MAIN_BUILD.name, sizeBytes: 12000, buildBytes: 11000, metaBytes: 1000, createdAt: smokeIso(-86400000 * 2), updatedAt: smokeIso(-86400000), current: true },
        { buildId: MAIN_BUILD.id, version: 1, title: 'Smoke Evoker Old', sizeBytes: 11000, buildBytes: 10000, metaBytes: 1000, createdAt: smokeIso(-86400000 * 4), updatedAt: smokeIso(-86400000 * 3), current: false },
      ];
      backup.versionDetails[MAIN_BUILD.id] = [
        { version: 2, title: MAIN_BUILD.name, build: MAIN_BUILD, meta: {}, createdAt: smokeIso(-86400000 * 2), updatedAt: smokeIso(-86400000) },
        { version: 1, title: 'Smoke Evoker Old', build: oldBuild, meta: {}, createdAt: smokeIso(-86400000 * 4), updatedAt: smokeIso(-86400000 * 3) },
      ];
      let conflictSent = false;
      backup.onSync = async (body, mock) => {
        const m = (body.mutations || []).find((x) => x.op === 'restore' && x.version === 1 && !x.fromTrash);
        if (m && !conflictSent) {
          conflictSent = true;
          const server = { ...mock.builds.get(MAIN_BUILD.id), version: 3, updatedAt: smokeIso() };
          mock.builds.set(MAIN_BUILD.id, server);
          return {
            status: 200,
            body: {
              ok: true, results: [{ clientMutationId: m.clientMutationId, status: 409, ok: false, error: 'version_conflict', message: 'Build changed in the cloud.', server }],
              items: [], latestUpdatedAt: smokeIso(), hasMore: false, nextSince: null,
              usage: mock.usage, limits: mock.limits, global: mock.global, daily: mock.daily,
            },
          };
        }
        return null;
      };
      const seedCloudState = {
        version: 1, accountId: 'user_smoke', initialized: true, cursor: null,
        builds: { [MAIN_BUILD.id]: { version: 2, hash: smokeHashBuild(MAIN_BUILD), serverUpdatedAt: smokeIso(), deleted: false, title: MAIN_BUILD.name } },
        conflicts: {}, dismissed: {}, failed: {}, uploadPromptPending: false, autoBackup: 'enabled', autoBackupDecidedAt: smokeIso(),
        outbox: [], pause: null, usage, limits: SMOKE_LIMITS, global: smokeGlobal(), daily: smokeDaily(), usageUpdatedAt: smokeIso(), lastSyncedAt: smokeIso(),
      };
      const { context, page } = await newPage({ width: 1440, height: 1000 }, {
        seedBuilds: [MAIN_BUILD],
        seedStorage: { [AUTH_KEY]: validAuthSeed(), [CLOUD_SYNC_KEY]: seedCloudState },
        apiMock: { enabled: true, backup },
      });
      await gotoRoute(page, '/profile');
      await page.waitForSelector('.account-page');
      await page.waitForSelector('[data-account-versions]', { timeout: 8000 });
      await page.waitForSelector('[data-account-trash]', { timeout: 8000 });
      assert((await page.locator('[data-auto-backup-optin]').count()) === 0 && /Cloud version history/.test(norm(await page.locator('[data-account-versions]').innerText())) && /Each build keeps its last 5 cloud versions/.test(norm(await page.locator('[data-account-versions]').innerText())), 'Account page shows version history (last 5) with auto-backup already decided');
      const versionBuild = page.locator('[data-account-versions] .account-version-build').first();
      assert(/Smoke Evoker Squad/.test(norm(await versionBuild.innerText())) && /v2/.test(norm(await versionBuild.innerText())), `version history lists active cloud build: ${norm(await versionBuild.innerText()).slice(0, 160)}`);
      await page.locator(`[data-account-versions] button[aria-label="Show cloud versions for ${MAIN_BUILD.name}"]`).click();
      await page.waitForSelector('.account-version-row', { timeout: 5000 });
      const versionRows = await page.locator('.account-version-row').evaluateAll((els) => els.map((el) => ({ version: el.getAttribute('data-version-number'), text: (el.textContent || '').replace(/\s+/g, ' ').trim() })));
      assert(versionRows.length === 2 && versionRows[0].version === '2' && versionRows[1].version === '1' && /current/.test(versionRows[0].text) && /Smoke Evoker Old/.test(versionRows[1].text) && /Keeps last 5 versions/.test(norm(await page.locator('[data-account-versions]').innerText())), `version rows list v2 current + v1 old with coalesce/limit note: ${JSON.stringify(versionRows)}`);
      // Preview v1.
      await page.locator(`button[aria-label="Preview ${MAIN_BUILD.name} version 1"]`).click();
      await page.waitForSelector('.modal-card .modal-title');
      await page.waitForFunction(() => /Smoke Evoker Old Version/.test(document.querySelector('.modal-card')?.textContent || ''), null, { timeout: 5000 });
      const previewTitle = norm(await page.locator('.modal-card .modal-title').innerText());
      const previewText = norm(await page.locator('.modal-card').innerText());
      assert(previewTitle === 'Preview v1' && /Smoke Evoker Old/.test(previewText) && /Smoke Evoker Old Version/.test(previewText) && /6 party slots/.test(previewText), `version preview shows metadata + build payload summary: ${previewText.slice(0, 260)}`);
      await page.locator('.modal-card .modal-foot button', { hasText: 'Close' }).click();
      await page.waitForSelector('.modal-card', { state: 'detached', timeout: 5000 });
      // Restore v1 -> 409 conflict -> resend on top of v3 -> v4 applied locally.
      await page.locator(`button[aria-label="Restore ${MAIN_BUILD.name} version 1"]`).click();
      await page.waitForSelector('.modal-card');
      assert(/Restore cloud version\?/.test(norm(await page.locator('.modal-card .modal-title').innerText())) && /kept in version history \(last 5 kept\)/.test(norm(await page.locator('.modal-card').innerText())), 'restore version confirmation explains history retention');
      await page.locator('.modal-card .modal-foot button', { hasText: 'Restore version' }).click();
      await page.waitForFunction(() => /Cloud copy changed/.test(document.querySelector('.modal-card .modal-title')?.textContent || ''), null, { timeout: 8000 });
      const conflictText = norm(await page.locator('.modal-card').innerText());
      assert(/cloud copy is v3/.test(conflictText) && (await page.locator('.modal-card .modal-foot button', { hasText: 'Use cloud copy v3' }).count()) === 1 && (await page.locator('.modal-card .modal-foot button', { hasText: 'Restore v1 on top of v3' }).count()) === 1, `restore 409 conflict offers use cloud copy or resend on top of server version: ${conflictText.slice(0, 260)}`);
      await page.locator('.modal-card .modal-foot button', { hasText: 'Restore v1 on top of v3' }).click();
      await page.waitForSelector('.modal-card', { state: 'detached', timeout: 8000 });
      await waitStored(page, MAIN_BUILD.id, `b.name === 'Smoke Evoker Old Version'`);
      await page.waitForFunction(({ key, id }) => {
        const s = JSON.parse(localStorage.getItem(key) || 'null');
        return s && s.builds && s.builds[id] && s.builds[id].version === 4 && s.outbox.length === 0;
      }, { key: CLOUD_SYNC_KEY, id: MAIN_BUILD.id }, { timeout: 8000 }).catch(() => {});
      const restoredState = await readCloudSyncState(page);
      const restoredMain = backup.builds.get(MAIN_BUILD.id);
      const noticeText = norm(await page.locator('.account-page').innerText());
      assert(restoredState.builds[MAIN_BUILD.id]?.version === 4 && restoredState.outbox.length === 0 && restoredMain.version === 4 && restoredMain.title === 'Smoke Evoker Old' && restoredMain.build?.name === 'Smoke Evoker Old Version' && /Restored version v1 to your cloud copy and this device\./.test(noticeText), `conflict resend restores v1 as cloud v4 + updates local copy: ${JSON.stringify({ stateVersion: restoredState.builds[MAIN_BUILD.id]?.version, server: { v: restoredMain.version, title: restoredMain.title, name: restoredMain.build?.name }, notice: noticeText.includes('Restored version v1') })}`);
      // Trash: countdown rows, restore one, purge the other forever.
      await page.waitForSelector('[data-account-trash] .account-trash-row', { timeout: 5000 });
      const trashRows = await page.locator('[data-account-trash] .account-trash-row').evaluateAll((els) => els.map((el) => ({ id: el.getAttribute('data-trash-id'), text: (el.textContent || '').replace(/\s+/g, ' ').trim(), countdown: (el.querySelector('.account-trash-countdown')?.textContent || '').replace(/\s+/g, ' ').trim() })));
      assert(trashRows.length === 2 && trashRows.some((r) => r.id === TRASH_BUILD.id && /Smoke Trashed Build/.test(r.text) && /\d+ days? left/.test(r.countdown)) && trashRows.some((r) => r.id === TRASH2_BUILD.id && /Smoke Purged Build/.test(r.text)) && /30 days/.test(norm(await page.locator('[data-account-trash]').innerText())), `trash lists both items with 30-day countdown: ${JSON.stringify(trashRows)}`);
      await page.locator(`button[aria-label="Restore ${TRASH_BUILD.name} from trash"]`).click();
      await waitStored(page, TRASH_BUILD.id, `b.name === 'Smoke Trashed Build'`);
      await page.waitForFunction((id) => !document.querySelector(`[data-trash-id="${id}"]`), TRASH_BUILD.id, { timeout: 5000 });
      const restoredTrashItem = backup.builds.get(TRASH_BUILD.id);
      assert(restoredTrashItem && restoredTrashItem.deletedAt === null && restoredTrashItem.version === 3 && (await page.locator('[data-account-trash] .account-trash-row').count()) === 1, `trash restore returns item to cloud + local library: ${JSON.stringify({ version: restoredTrashItem?.version, deletedAt: restoredTrashItem?.deletedAt })}`);
      await page.locator(`button[aria-label="Delete ${TRASH2_BUILD.name} forever"]`).click();
      await page.waitForSelector('.modal-card');
      const purgeText = norm(await page.locator('.modal-card').innerText());
      assert(/Delete forever\?/.test(norm(await page.locator('.modal-card .modal-title').innerText())) && /Permanently delete .+Smoke Purged Build.+ cloud version history/.test(purgeText) && /cannot be undone/.test(purgeText), `Delete forever confirms permanent purge: ${purgeText.slice(0, 220)}`);
      await page.locator('.modal-card .modal-foot button', { hasText: 'Delete forever' }).click();
      await page.waitForSelector('.modal-card', { state: 'detached', timeout: 5000 });
      await page.waitForFunction((id) => !document.querySelector(`[data-trash-id="${id}"]`), TRASH2_BUILD.id, { timeout: 5000 });
      assert(!backup.builds.has(TRASH2_BUILD.id) && (await page.locator('[data-account-trash] .account-trash-row').count()) === 0 && (await page.locator('[data-account-trash]').innerText()).includes('Trash is empty'), 'purge removes trash item forever and empties trash panel');
      // Usage & limits panel shows free-tier values + limits.
      const usageText = norm(await page.locator('[data-account-usage]').innerText());
      assert(/Active cloud builds/.test(usageText) && /1 \/ 150/.test(usageText) && /256/.test(usageText) && /5 \/ build/.test(usageText) && /30 days/.test(usageText) && /Daily credits\s+200 \/ 200 left/.test(usageText) && /Daily sync calls\s+2,000 \/ 2,000 left/.test(usageText) && /Free-tier cloud backup is limited/.test(usageText), `Account Usage & limits shows free-tier caps/budgets/versions/trash: ${usageText.slice(0, 500)}`);
      await gotoRoute(page, '/settings?section=storage');
      await page.waitForSelector('[data-cloud-health]');
      await page.waitForSelector('.settings-cloud-usage-row', { timeout: 5000 });
      const cloudHealthText = norm(await page.locator('[data-cloud-health]').innerText());
      assert((await page.locator('.settings-cloud-usage-row').count()) === 5 && /1 \/ 150 builds/.test(cloudHealthText) && /Daily credits: 200 \/ 200 left/.test(cloudHealthText) && /sync calls 2000 \/ 2000/.test(cloudHealthText), `Storage Health cloud card mirrors usage/limits/daily credits: ${cloudHealthText.slice(0, 320)}`);
      await context.close();
    }

    ok('Cloud backup v4.8/v5.2 cadence & copy: Profile auto-backup opt-in card default Turn on automatic backup / Local-only + one-time remembered (automatic 5-min idle / 30-min max copy; no manual Sync now instruction); opt-in modal on non-profile (closing = Local-only, remembered, no uploads before choice); enabling uploads all builds in one batch with persisted clientMutationId outbox drained on success; Account shows Automatic backup on / Pending changes / Outbox Empty + Cloud backup timing InfoTip (5 min idle, 30 min max, Sync now, 5 min pull cap); edit sets dirty markers and waits for delayed auto-push (no immediate sync call, outbox empty) and Account shows 1 change pending + 5-min/30-min hint; manual Sync now flushes the pending put immediately -> 429 sync_budget_exceeded pauses sync (until reset, auto-retry stops) while local edits keep saving and Storage Health shows paused + queued outbox + 5 usage rows + daily credits; 503 cloud_backup_paused global pause seeds a persisted put outbox, pull-only mount pauses without losing it, manual Sync now retries/re-pauses, local saves keep working, reload keeps pause+outbox+local edit and skips background pull; Account version history last 5/15-min coalesce/preview/restore + 409 conflict resend as v4 updates device; trash countdown/restore/purge forever; Usage & limits free-tier caps');
  }

  // ---------------------------------------------------------------- Videos hub/watch/home/mobile (curated fallback + live mock + click-to-play + flag)
  if (want('videos')) {
    const SHOTS_DIR = process.env.SMOKE_V5_SHOTS || 'C:\\Windows\\Temp\\opencode\\v5-smoke-shots';
    fs.mkdirSync(SHOTS_DIR, { recursive: true });
    const CATEGORY_ORDER = ['guides', 'builds', 'runs', 'news', 'community'];
    const CATEGORY_LABELS = {
      guides: 'Guides',
      builds: 'Builds & Combos',
      runs: 'Runs & Boss Fights',
      news: 'News & Trailers',
      community: 'Community',
    };
    const categoryCounts = Object.fromEntries(CATEGORY_ORDER.map((cat) => [cat, VIDEOS.filter((v) => v.category === cat).length]));
    const featuredHub = smokeFeaturedVideo(VIDEOS);
    const expectedHubShelfCounts = Object.fromEntries(CATEGORY_ORDER.map((cat) => [cat, Math.min(4, VIDEOS.filter((v) => v.category === cat && v.id !== featuredHub.id).length)]));
    const expectedHubCards = 1 + CATEGORY_ORDER.reduce((sum, cat) => sum + expectedHubShelfCounts[cat], 0);
    const expectedSeries = [...VIDEO_SERIES].sort((a, b) => (Date.parse(b.updatedAt || b.createdAt || '') - Date.parse(a.updatedAt || a.createdAt || '')) || String(a.title).localeCompare(String(b.title)))[0];
    const waitHubReady = async (p) => {
      await p.waitForSelector('[data-videos-hub][data-videos-status="ready"]', { timeout: 15000 });
    };
    const waitThumbs = async (p) => {
      await p.waitForFunction(() => {
        const imgs = Array.from(document.querySelectorAll('[data-video-thumb]'));
        return imgs.length === 0 || imgs.every((img) => img.complete);
      }, null, { timeout: 6000 }).catch(() => {});
      await p.waitForTimeout(150);
    };

    const { context, page } = await newPage({ width: 1440, height: 1000 });
    // Homepage Videos section (desktop screenshot) + All videos link → hub.
    await gotoWelcome(page);
    await page.waitForSelector('[data-home-videos][data-videos-state="ready"]', { timeout: 15000 });
    await waitThumbs(page);
    await page.locator('[data-home-videos]').scrollIntoViewIfNeeded();
    await page.waitForTimeout(250);
    await page.locator('[data-home-videos]').screenshot({ path: path.join(SHOTS_DIR, 'home-videos-desktop.png') });
    await page.locator('[data-home-videos] .w-sec-link', { hasText: 'All videos' }).click();
    await waitHubReady(page);
    assert(new URL(page.url()).hash === '#/videos' && (await page.locator('[data-videos-hub]').count()) === 1, `homepage All videos link opens the #/videos hub: ${page.url()}`);
    const hubNav = await page.locator('.topnav-link').evaluateAll((els) => els.map((a) => ({
      label: a.getAttribute('aria-label'), href: a.getAttribute('href'), active: a.classList.contains('is-active'), current: a.getAttribute('aria-current'),
    })));
    assert(hubNav.length === 2 && hubNav.map((l) => l.label).join('|') === 'Builds|Codex' && hubNav.every((l) => !l.active && l.current == null && l.href !== '#/videos'), `Videos hub keeps the 2-link icon top nav with no primary active link: ${JSON.stringify(hubNav)}`);

    const hubInfo = await page.evaluate(() => {
      const hub = document.querySelector('[data-videos-hub]');
      if (!hub) return null;
      const txt = (sel) => (hub.querySelector(sel)?.textContent || '').replace(/\s+/g, ' ').trim();
      const chips = Array.from(hub.querySelectorAll('[data-video-filter]')).map((a) => ({
        id: a.getAttribute('data-video-filter'), text: (a.textContent || '').replace(/\s+/g, ' ').trim(),
        href: a.getAttribute('href'), current: a.getAttribute('aria-current'),
      }));
      const shelves = Array.from(hub.querySelectorAll('[data-video-shelf]')).map((s) => ({
        id: s.getAttribute('data-video-shelf'),
        cards: s.querySelectorAll('[data-video-card]').length,
        cardIds: Array.from(s.querySelectorAll('[data-video-card]')).map((c) => c.getAttribute('data-video-card')),
        desc: s.querySelectorAll('.videos-shelf-desc').length,
        allHref: s.querySelector(`[data-video-shelf-all="${s.getAttribute('data-video-shelf')}"]`)?.getAttribute('href') ?? null,
      }));
      const featuredCard = hub.querySelector('[data-videos-featured] [data-video-card]');
      const seriesShelf = hub.querySelector('[data-video-series-shelf]');
      const seriesCard = seriesShelf?.querySelector('[data-series-card]');
      const firstShelf = hub.querySelector('[data-video-shelf]');
      return {
        source: hub.getAttribute('data-videos-source'),
        filter: hub.getAttribute('data-videos-filter'),
        h1: txt('.videos-hero-title'),
        kicker: txt('.videos-hero .obs-kicker'),
        curator: txt('[data-videos-curator-note]'),
        heroDesc: hub.querySelectorAll('.videos-hero-desc').length,
        heroNote: hub.querySelectorAll('[data-videos-curator-note]').length,
        shelfDesc: hub.querySelectorAll('.videos-shelf-desc').length,
        obsKickers: hub.querySelectorAll('.obs-kicker').length,
        fallbackBadge: txt('[data-videos-fallback-badge]'),
        fallbackNote: txt('[data-videos-fallback-note]'),
        chips,
        featuredTitle: txt('[data-videos-featured] .videos-block-title'),
        featuredCard: featuredCard?.getAttribute('data-video-card') ?? null,
        featuredLink: featuredCard?.querySelector('[data-video-title-link]')?.getAttribute('href') ?? null,
        featuredChip: txt('[data-videos-featured] [data-video-featured-chip]'),
        featuredCardCount: hub.querySelectorAll('[data-video-featured-chip]').length,
        seriesShelf: seriesShelf ? {
          title: (seriesShelf.querySelector('.videos-shelf-title')?.textContent || '').trim(),
          cards: seriesShelf.querySelectorAll('[data-series-card]').length,
          cardId: seriesCard?.getAttribute('data-series-card') ?? null,
          cardTitle: (seriesCard?.querySelector('[data-series-title-link]')?.textContent || '').trim(),
          cardHref: seriesCard?.querySelector('[data-series-title-link]')?.getAttribute('href') ?? null,
          creator: (seriesCard?.querySelector('[data-series-creator]')?.textContent || '').trim(),
          chips: Array.from(seriesCard?.querySelectorAll('[data-series-playlist-chip], [data-series-count-chip], [data-series-category-chip]') ?? []).map((el) => (el.textContent || '').trim()),
          afterFeatured: !!(hub.querySelector('[data-videos-featured]') && (hub.querySelector('[data-videos-featured]').compareDocumentPosition(seriesShelf) & Node.DOCUMENT_POSITION_FOLLOWING)),
          beforeShelves: !!(seriesShelf && firstShelf && (seriesShelf.compareDocumentPosition(firstShelf) & Node.DOCUMENT_POSITION_FOLLOWING)),
        } : null,
        shelves,
        cards: hub.querySelectorAll('[data-video-card]').length,
        cardIds: Array.from(hub.querySelectorAll('[data-video-card]')).map((c) => c.getAttribute('data-video-card')),
        details: hub.querySelectorAll('[data-video-details], [data-video-desc]').length,
        watchPageText: /Watch page/i.test(hub.textContent || ''),
        text: (hub.textContent || '').replace(/\s+/g, ' ').trim(),
        idlePlayers: hub.querySelectorAll('[data-video-player][data-playing="false"]').length,
        iframes: hub.querySelectorAll('[data-video-iframe]').length,
        official: Array.from(hub.querySelectorAll('[data-video-official]')).map((el) => ({
          id: el.closest('[data-video-card]')?.getAttribute('data-video-card') ?? null,
          text: (el.textContent || '').trim(),
        })),
        scrollW: hub.scrollWidth,
        clientW: hub.clientWidth,
      };
    });
    const expectedChipTotal = VIDEOS.length;
    assert(hubInfo && hubInfo.source === 'fallback' && hubInfo.filter === 'all' && hubInfo.h1 === 'Videos' && hubInfo.kicker === '' && hubInfo.curator === '' && hubInfo.heroDesc === 0 && hubInfo.heroNote === 0 && hubInfo.shelfDesc === 0 && hubInfo.obsKickers === 0 && !/Community videos|Curated from the Siralim/.test(hubInfo.text), `Videos hub fallback renders quiet hero (no kicker/description/curator note) and description-free shelves: ${JSON.stringify(hubInfo && { source: hubInfo.source, h1: hubInfo.h1, kicker: hubInfo.kicker, curator: hubInfo.curator, desc: hubInfo.shelfDesc })}`);
    assert(hubInfo.fallbackBadge === 'Curated fallback' && /Curated fallback/.test(hubInfo.fallbackNote) && /live video feed unavailable/.test(hubInfo.fallbackNote) && /bundled with Atlas/.test(hubInfo.fallbackNote), `Videos hub shows honest Curated fallback badge/note when live feed 404s: ${JSON.stringify({ badge: hubInfo.fallbackBadge, note: hubInfo.fallbackNote })}`);
    assert(expectedChipTotal === 18 && hubInfo.chips.length === 6 && hubInfo.chips[0].id === 'all' && hubInfo.chips[0].text === `All ${expectedChipTotal}` && hubInfo.chips[0].href === '#/videos' && hubInfo.chips[0].current === 'true' && hubInfo.chips.slice(1).every((c, i) => c.id === CATEGORY_ORDER[i] && c.text === `${CATEGORY_LABELS[CATEGORY_ORDER[i]]} ${categoryCounts[CATEGORY_ORDER[i]]}` && c.href === `#/videos?category=${CATEGORY_ORDER[i]}` && c.current == null), `Videos hub renders All + 5 category chips with ?category= deep links and real counts: ${JSON.stringify(hubInfo.chips)}`);
    assert(hubInfo.featuredTitle === 'Featured' && hubInfo.featuredChip === 'Featured' && hubInfo.featuredCard === featuredHub.id && hubInfo.featuredLink === `#/videos/watch/${featuredHub.id}` && hubInfo.featuredCardCount === 1, `Videos hub featured card is the deterministic daily pick ${featuredHub.id} (UTC ${smokeUtcDateKey()}) with subtle Featured chip only on it: ${JSON.stringify({ id: hubInfo.featuredCard, link: hubInfo.featuredLink, title: hubInfo.featuredTitle, chip: hubInfo.featuredChip, chips: hubInfo.featuredCardCount })}`);
    assert(expectedSeries && hubInfo.seriesShelf && hubInfo.seriesShelf.title === 'Series' && hubInfo.seriesShelf.cards === 1 && hubInfo.seriesShelf.cardId === expectedSeries.id && hubInfo.seriesShelf.cardId === 'PL08liXPDp6Hmrt5gCIc0C16uXVkdVf8NJ' && hubInfo.seriesShelf.cardTitle === 'Siralim Ultimate (from Realm Depth 415 onwards)' && hubInfo.seriesShelf.cardHref === `#/videos/series/${expectedSeries.id}` && hubInfo.seriesShelf.creator === 'Sisyphus Reborn' && hubInfo.seriesShelf.chips.join('|') === 'Playlist|663 videos|Runs & Boss Fights' && hubInfo.seriesShelf.afterFeatured && hubInfo.seriesShelf.beforeShelves, `Videos hub renders the Series shelf directly after Featured above category shelves with the Sisyphus playlist card (counts exclude series): ${JSON.stringify(hubInfo.seriesShelf)}`);
    assert(hubInfo.shelves.length === 5 && hubInfo.shelves.map((s) => s.id).join('|') === CATEGORY_ORDER.join('|') && hubInfo.shelves.every((s) => s.cards === expectedHubShelfCounts[s.id] && s.desc === 0 && s.allHref === `#/videos?category=${s.id}`) && hubInfo.shelves.every((s) => !s.cardIds.includes(hubInfo.featuredCard)) && hubInfo.cards === expectedHubCards && new Set(hubInfo.cardIds).size === expectedHubCards, `Videos hub renders 5 description-free shelves (≤4 cards each, featured excluded/no duplicate) with All shelf links + ${expectedHubCards} cards: ${JSON.stringify(hubInfo.shelves)}`);
    for (const phrase of ['Walkthroughs, mechanics explainers', 'Build showcases, team compositions', 'Challenge runs, boss fights', 'Patch news, updates', 'Community events, spotlights']) {
      assert(!hubInfo.text.includes(phrase), `Videos hub has no category description text: ${phrase}`);
    }
    assert(hubInfo.details === 0 && hubInfo.watchPageText === false, 'Videos hub cards remove repeated "Watch page →" links and descriptions');
    assert(hubInfo.official.length === 1 && hubInfo.official[0].id === '-z_JTU3t0Ws' && hubInfo.official[0].text === 'Official', `Official trailer card carries the Official badge: ${JSON.stringify(hubInfo.official)}`);
    assert(hubInfo.iframes === 0 && hubInfo.idlePlayers === hubInfo.cards && hubInfo.scrollW <= hubInfo.clientW + 1, `Videos hub starts with click-to-play posters (no iframes) and no horizontal overflow: ${JSON.stringify({ iframes: hubInfo.iframes, idle: hubInfo.idlePlayers, cards: hubInfo.cards })}`);
    await assertNoOverflow(page, 'Videos hub desktop');
    await assertFontFloor(page, 'Videos hub desktop');
    await assertNoNativeTitles(page, 'Videos hub desktop');
    await assertNoStaleCopy(page, 'Videos hub desktop');
    assertNoBannedVisible(await visibleTextExcluding(page, ['[data-videos-hub] [data-video-card]']), 'Videos hub');
    await waitThumbs(page);
    await page.screenshot({ path: path.join(SHOTS_DIR, 'videos-hub-desktop.png'), fullPage: true });
    // Context menus on hub video card + series card (right-click; Esc closes & restores focus).
    {
      const hubVideoCard = page.locator('[data-videos-hub] [data-video-card]').first();
      await hubVideoCard.click({ button: 'right' });
      await page.waitForSelector('.ctx-menu[role="menu"]', { timeout: 4000 });
      const videoMenuText = norm(await page.locator('.ctx-menu[role="menu"]').first().innerText());
      assert(/Open watch page/.test(videoMenuText) && /Copy link/.test(videoMenuText) && /Open on YouTube/.test(videoMenuText) && /Copy title/.test(videoMenuText) && /Copy creator/.test(videoMenuText), `Video card ContextMenu offers Open watch page/Copy link/Open on YouTube/Copy title/Copy creator: ${videoMenuText}`);
      await page.keyboard.press('Escape');
      await page.waitForSelector('.ctx-menu', { state: 'detached', timeout: 3000 });
      const seriesCardEl = page.locator('[data-video-series-shelf] [data-series-card]').first();
      await seriesCardEl.click({ button: 'right' });
      await page.waitForSelector('.ctx-menu[role="menu"]', { timeout: 4000 });
      const seriesMenuText = norm(await page.locator('.ctx-menu[role="menu"]').first().innerText());
      assert(/Open series page/.test(seriesMenuText) && /Copy link/.test(seriesMenuText) && /Open on YouTube/.test(seriesMenuText) && /Copy title/.test(seriesMenuText) && /Copy creator/.test(seriesMenuText), `Series card ContextMenu offers Open series page/Copy link/Open on YouTube/Copy title/Copy creator: ${seriesMenuText}`);
      await page.keyboard.press('Escape');
      await page.waitForSelector('.ctx-menu', { state: 'detached', timeout: 3000 });
      await page.locator('[data-video-series-shelf] [data-series-title-link]').focus();
      await page.keyboard.press('Shift+F10');
      await page.waitForSelector('.ctx-menu[role="menu"]', { timeout: 4000 });
      await page.keyboard.press('Escape');
      await page.waitForSelector('.ctx-menu', { state: 'detached', timeout: 3000 });
      assert(await page.evaluate(() => !!document.activeElement?.closest('[data-video-series-shelf]')), 'series card Shift+F10 opens ContextMenu and Esc restores focus to the series card');
      // Series page: lazy route #/videos/series/:playlistId with click-to-play playlist iframe, external link, related, fallback badge.
      await page.locator('[data-video-series-shelf] [data-series-title-link]').click();
      await page.waitForSelector('[data-video-series][data-video-series-state="ready"]', { timeout: 10000 });
      await waitThumbs(page);
      const seriesInfo = await page.evaluate(() => {
        const root = document.querySelector('[data-video-series]');
        const txt = (sel) => (root?.querySelector(sel)?.textContent || '').replace(/\s+/g, ' ').trim();
        const attr = (sel, name) => root?.querySelector(sel)?.getAttribute(name) ?? null;
        return {
          hash: new URL(location.href).hash,
          id: root?.getAttribute('data-video-series-id'),
          source: root?.getAttribute('data-videos-source'),
          fallbackBadge: txt('[data-videos-fallback-badge]'),
          playlistChip: txt('[data-series-playlist-chip]'),
          category: txt('[data-series-category]'),
          categoryHref: attr('[data-series-category]', 'href'),
          title: txt('[data-series-title]'),
          creator: txt('[data-series-creator]'),
          creatorHref: attr('[data-series-creator]', 'href'),
          count: txt('[data-series-count]'),
          ytHref: attr('[data-series-youtube-link]', 'href'),
          playerPlaying: attr('[data-series-player]', 'data-playing'),
          iframes: root?.querySelectorAll('[data-series-iframe], iframe').length || 0,
          related: Array.from(root?.querySelectorAll('[data-series-related] [data-video-card]') ?? []).map((c) => ({ id: c.getAttribute('data-video-card'), cat: c.getAttribute('data-video-category') })),
          relatedAllHref: attr('[data-series-related-all]', 'href'),
          backHref: attr('[data-video-back]', 'href'),
        };
      });
      assert(seriesInfo.hash === `#/videos/series/${expectedSeries.id}` && seriesInfo.id === expectedSeries.id && seriesInfo.source === 'fallback' && seriesInfo.fallbackBadge === 'Curated fallback' && seriesInfo.playlistChip === 'Playlist' && seriesInfo.category === 'Runs & Boss Fights' && seriesInfo.categoryHref === '#/videos?category=runs' && seriesInfo.title === 'Siralim Ultimate (from Realm Depth 415 onwards)' && seriesInfo.creator === 'Sisyphus Reborn' && seriesInfo.creatorHref === 'https://www.youtube.com/@aiqtidar' && seriesInfo.count === '663 videos' && seriesInfo.ytHref === `https://www.youtube.com/playlist?list=${expectedSeries.id}`, `Series page renders playlist metadata, creator link, count, category link, Open on YouTube + fallback badge: ${JSON.stringify(seriesInfo)}`);
      assert(seriesInfo.playerPlaying === 'false' && seriesInfo.iframes === 0 && seriesInfo.related.length === categoryCounts.runs && seriesInfo.related.every((v) => v.cat === 'runs' && v.id !== expectedSeries.id) && seriesInfo.relatedAllHref === '#/videos?category=runs' && seriesInfo.backHref === '#/videos', `Series page renders click-to-play poster (no iframe on load) + related same-category videos + Back link: ${JSON.stringify({ related: seriesInfo.related, iframes: seriesInfo.iframes })}`);
      await page.locator('[data-video-series] [data-series-play]').click();
      await page.waitForSelector('[data-video-series] [data-series-iframe]', { timeout: 4000 });
      const seriesPlay = await page.evaluate(() => ({
        playing: document.querySelector('[data-video-series] [data-series-player]')?.getAttribute('data-playing'),
        src: document.querySelector('[data-video-series] [data-series-iframe]')?.getAttribute('src') || '',
        count: document.querySelectorAll('[data-video-series] [data-series-iframe]').length,
      }));
      assert(seriesPlay.playing === 'true' && seriesPlay.src.startsWith(`https://www.youtube-nocookie.com/embed/videoseries?list=${expectedSeries.id}`) && seriesPlay.count === 1, `Series page play swaps in a single youtube-nocookie playlist iframe: ${JSON.stringify(seriesPlay)}`);
      await page.locator('.video-watch-head').click({ button: 'right' });
      await page.waitForSelector('.ctx-menu[role="menu"]', { timeout: 4000 });
      const seriesPageMenu = norm(await page.locator('.ctx-menu[role="menu"]').first().innerText());
      assert(/Open series page/.test(seriesPageMenu) && /Copy link/.test(seriesPageMenu) && /Open on YouTube/.test(seriesPageMenu), `Series page ContextMenu exposes playlist actions: ${seriesPageMenu}`);
      await page.keyboard.press('Escape');
      await page.waitForSelector('.ctx-menu', { state: 'detached', timeout: 3000 });
      await assertNoOverflow(page, 'Video series desktop');
      await assertFontFloor(page, 'Video series desktop');
      await assertNoNativeTitles(page, 'Video series desktop');
      await page.locator('[data-video-back]').click();
      await waitHubReady(page);
      assert(new URL(page.url()).hash === '#/videos', 'Series Back / All videos link returns to the videos hub');
    }
    // Next-click play check on the hub while in all view (results list, no navigation).
    const firstHubCard = page.locator('[data-videos-hub] [data-video-card]').first();
    const firstHubId = await firstHubCard.getAttribute('data-video-card');
    await firstHubCard.locator('[data-video-play]').click();
    await firstHubCard.locator('[data-video-iframe]').waitFor({ timeout: 4000 });
    const hubIframeInfo = await firstHubCard.evaluate((card) => ({
      playing: card.getAttribute('data-video-playing'),
      src: card.querySelector('[data-video-iframe]')?.getAttribute('src') || '',
    }));
    assert(hubIframeInfo.playing === 'true' && new RegExp(`^https://www\\.youtube-nocookie\\.com/embed/${firstHubId}`).test(hubIframeInfo.src) && (await page.locator('[data-videos-hub] [data-video-iframe]').count()) === 1, `Hub card play swaps in a single inline youtube-nocookie iframe: ${JSON.stringify({ firstHubId, ...hubIframeInfo })}`);

    // Category chip guides → filtered shelf + deep link news.
    await page.locator('[data-video-filter="guides"]').click();
    await page.waitForSelector('[data-videos-hub][data-videos-filter="guides"]');
    const guidesFilter = await page.evaluate(() => {
      const hub = document.querySelector('[data-videos-hub]');
      return {
        hash: new URL(location.href).hash,
        featured: hub.querySelectorAll('[data-videos-featured]').length,
        shelves: Array.from(hub.querySelectorAll('[data-video-shelf]')).map((s) => s.getAttribute('data-video-shelf')),
        cards: Array.from(hub.querySelectorAll('[data-videos-results] [data-video-card]')).map((c) => c.getAttribute('data-video-card')),
        allCurrent: hub.querySelector('[data-video-filter="all"]')?.getAttribute('aria-current'),
        guidesCurrent: hub.querySelector('[data-video-filter="guides"]')?.getAttribute('aria-current'),
        showAll: hub.querySelector('[data-videos-show-all]')?.getAttribute('href'),
      };
    });
    assert(guidesFilter.hash === '#/videos?category=guides' && guidesFilter.featured === 0 && guidesFilter.shelves.join('|') === 'guides' && guidesFilter.cards.length === categoryCounts.guides && guidesFilter.allCurrent == null && guidesFilter.guidesCurrent === 'true' && guidesFilter.showAll === '#/videos', `Videos category chip filters to one shelf (no featured) with ?category=guides deep link: ${JSON.stringify(guidesFilter)}`);
    await gotoRouteFresh(page, '/videos?category=news');
    await waitHubReady(page);
    await page.waitForSelector('[data-videos-hub][data-videos-filter="news"] [data-video-card="-z_JTU3t0Ws"]');
    const newsFilter = await page.evaluate(() => {
      const hub = document.querySelector('[data-videos-hub]');
      const trailer = hub.querySelector('[data-video-card="-z_JTU3t0Ws"]');
      return {
        shelves: Array.from(hub.querySelectorAll('[data-video-shelf]')).map((s) => s.getAttribute('data-video-shelf')),
        cards: Array.from(hub.querySelectorAll('[data-videos-results] [data-video-card]')).map((c) => c.getAttribute('data-video-card')),
        official: (trailer?.querySelector('[data-video-official]')?.textContent || '').trim(),
        newsCurrent: hub.querySelector('[data-video-filter="news"]')?.getAttribute('aria-current'),
        featured: hub.querySelectorAll('[data-videos-featured]').length,
        iframes: hub.querySelectorAll('[data-video-iframe]').length,
      };
    });
    assert(newsFilter.shelves.join('|') === 'news' && newsFilter.cards.length === categoryCounts.news && newsFilter.official === 'Official' && newsFilter.newsCurrent === 'true' && newsFilter.featured === 0 && newsFilter.iframes === 0, `Videos ?category=news deep link renders news shelf with Official trailer badge and no iframes: ${JSON.stringify(newsFilter)}`);
    // Click play on trailer card, then title link → watch route.
    const trailerCard = page.locator('[data-video-card="-z_JTU3t0Ws"]');
    await trailerCard.locator('[data-video-play]').click();
    await trailerCard.locator('[data-video-iframe]').waitFor({ timeout: 4000 });
    const trailerCardSrc = await trailerCard.locator('[data-video-iframe]').getAttribute('src');
    assert(/^https:\/\/www\.youtube-nocookie\.com\/embed\/-z_JTU3t0Ws/.test(trailerCardSrc || '') && (await trailerCard.getAttribute('data-video-playing')) === 'true', `Trailer card inline player uses youtube-nocookie embed: ${trailerCardSrc}`);
    await trailerCard.locator('[data-video-title-link]').click();
    await page.waitForSelector('[data-video-watch][data-video-watch-state="ready"][data-video-watch-id="-z_JTU3t0Ws"]', { timeout: 10000 });

    // Watch page: metadata, Official badge, related, signed-out flag InfoTip, click-to-play.
    await waitThumbs(page);
    const watchInfo = await page.evaluate(() => {
      const root = document.querySelector('[data-video-watch]');
      if (!root) return null;
      const txt = (sel) => (root.querySelector(sel)?.textContent || '').replace(/\s+/g, ' ').trim();
      const attr = (sel, name) => root.querySelector(sel)?.getAttribute(name) ?? null;
      const catLink = root.querySelector('[data-video-category]');
      const creator = root.querySelector('[data-video-creator]');
      const yt = root.querySelector('[data-video-youtube-link]');
      const flagBtn = root.querySelector('[data-video-flag-btn]');
      return {
        source: root.getAttribute('data-videos-source'),
        fallbackBadge: txt('[data-videos-fallback-badge]'),
        title: txt('.video-watch-title'),
        categoryText: (catLink?.textContent || '').trim(),
        categoryHref: catLink?.getAttribute('href') ?? null,
        official: txt('[data-video-official]'),
        creator: (creator?.textContent || '').trim(),
        creatorHref: creator?.getAttribute('href') ?? null,
        date: txt('[data-video-date]'),
        duration: txt('.video-watch-meta [data-video-duration]'),
        desc: txt('[data-video-description]'),
        tags: Array.from(root.querySelectorAll('[data-video-tag]')).map((li) => (li.textContent || '').trim()),
        ytHref: yt?.getAttribute('href') ?? null,
        ytTarget: yt?.getAttribute('target') ?? null,
        ytRel: yt?.getAttribute('rel') ?? null,
        flagState: root.querySelector('[data-video-flag]')?.getAttribute('data-video-flag') ?? null,
        flagBtnText: (flagBtn?.textContent || '').replace(/\s+/g, ' ').trim(),
        flagDisabled: flagBtn ? flagBtn.disabled === true : null,
        flagForm: root.querySelectorAll('[data-video-flag-form]').length,
        flagTip: attr('.video-flag .info-tip-trigger', 'aria-label'),
        relatedCards: Array.from(root.querySelectorAll('[data-video-related] [data-video-card]')).map((c) => ({ id: c.getAttribute('data-video-card'), cat: c.getAttribute('data-video-category') })),
        relatedAllHref: attr('[data-video-related-all]', 'href'),
        playerPlaying: attr('[data-video-player]', 'data-playing'),
        iframes: root.querySelectorAll('[data-video-iframe]').length,
        backHref: attr('[data-video-back]', 'href'),
      };
    });
    assert(watchInfo && watchInfo.title === 'Siralim Ultimate Trailer' && watchInfo.categoryText === 'News & Trailers' && watchInfo.categoryHref === '#/videos?category=news' && watchInfo.official === 'Official' && watchInfo.creator === 'Thylacine Studios' && watchInfo.creatorHref === 'https://www.youtube.com/@ThylacineStudios', `Watch page renders trailer title, category link, Official badge and creator link: ${JSON.stringify(watchInfo && { title: watchInfo.title, cat: watchInfo.categoryText, official: watchInfo.official, creator: watchInfo.creator })}`);
    assert(watchInfo.date === 'Mar 4, 2021' && watchInfo.duration === '3:26' && /Official Siralim Ultimate trailer/.test(watchInfo.desc) && watchInfo.tags.length === 4 && ['Official', 'Trailer', 'Thylacine Studios', 'Release'].every((tag) => watchInfo.tags.includes(tag)) && watchInfo.ytHref === 'https://www.youtube.com/watch?v=-z_JTU3t0Ws' && watchInfo.ytTarget === '_blank' && /noopener/.test(watchInfo.ytRel || ''), `Watch page metadata/date/duration/tags + Open on YouTube link: ${JSON.stringify({ date: watchInfo.date, duration: watchInfo.duration, tags: watchInfo.tags, yt: watchInfo.ytHref })}`);
    assert(watchInfo.source === 'fallback' && watchInfo.fallbackBadge === 'Curated fallback' && watchInfo.backHref === '#/videos' && watchInfo.relatedCards.length === categoryCounts.news - 1 && watchInfo.relatedCards.every((v) => v.id !== '-z_JTU3t0Ws' && v.cat === 'news') && watchInfo.relatedAllHref === '#/videos?category=news', `Watch page fallback badge, Back link and related same-category videos: ${JSON.stringify({ badge: watchInfo.fallbackBadge, related: watchInfo.relatedCards, back: watchInfo.backHref })}`);
    assert(watchInfo.flagState === 'signed-out' && watchInfo.flagDisabled === true && watchInfo.flagBtnText === 'Flag this video' && watchInfo.flagForm === 0 && watchInfo.flagTip === 'Why can\'t I flag this video?', `Signed-out watch page disables Flag this video + exposes InfoTip trigger, no form: ${JSON.stringify({ state: watchInfo.flagState, disabled: watchInfo.flagDisabled, text: watchInfo.flagBtnText, tip: watchInfo.flagTip })}`);
    await page.locator('[aria-label="Why can\'t I flag this video?"]').hover();
    await page.waitForSelector('.info-tip-pop', { timeout: 4000 });
    const flagTipText = norm(await page.locator('.info-tip-pop').last().innerText());
    assert(/Sign in to flag a video for review\./.test(flagTipText), `Flag InfoTip explains sign-in requirement: ${flagTipText}`);
    await page.keyboard.press('Escape');
    await page.mouse.move(700, 500);
    await page.waitForTimeout(200);
    assert(watchInfo.playerPlaying === 'false' && watchInfo.iframes === 0, `Watch page renders click-to-play poster with NO iframe on load: ${JSON.stringify({ playing: watchInfo.playerPlaying, iframes: watchInfo.iframes })}`);
    await assertNoOverflow(page, 'Video watch desktop');
    await assertFontFloor(page, 'Video watch desktop');
    await assertNoNativeTitles(page, 'Video watch desktop');
    await assertNoStaleCopy(page, 'Video watch desktop');
    assertNoBannedVisible(await visibleTextExcluding(page, ['.video-watch-head', '.video-watch-desc', '.video-tags', '[data-video-related] [data-video-card]']), 'Video watch');
    await waitThumbs(page);
    await page.screenshot({ path: path.join(SHOTS_DIR, 'videos-watch-desktop.png'), fullPage: true });
    await page.locator('.video-watch-player [data-video-play]').click();
    await page.waitForSelector('[data-video-watch] [data-video-iframe]', { timeout: 4000 });
    const watchIframe = await page.evaluate(() => {
      const root = document.querySelector('[data-video-watch]');
      return {
        playing: root.querySelector('[data-video-player]')?.getAttribute('data-playing'),
        src: root.querySelector('[data-video-iframe]')?.getAttribute('src') || '',
        count: root.querySelectorAll('[data-video-iframe]').length,
      };
    });
    assert(watchIframe.playing === 'true' && /^https:\/\/www\.youtube-nocookie\.com\/embed\/-z_JTU3t0Ws/.test(watchIframe.src) && watchIframe.count === 1, `Watch page play swaps in inline youtube-nocookie iframe: ${JSON.stringify(watchIframe)}`);
    await page.locator('.video-watch-head').click({ button: 'right' });
    await page.waitForSelector('.ctx-menu[role="menu"]', { timeout: 4000 });
    const watchMenuText = norm(await page.locator('.ctx-menu[role="menu"]').first().innerText());
    assert(/Open watch page/.test(watchMenuText) && /Copy link/.test(watchMenuText) && /Open on YouTube/.test(watchMenuText) && /Copy title/.test(watchMenuText) && /Copy creator/.test(watchMenuText), `Watch page ContextMenu exposes video actions: ${watchMenuText}`);
    await page.keyboard.press('Escape');
    await page.waitForSelector('.ctx-menu', { state: 'detached', timeout: 3000 });
    // Back link + not-found + series-not-found + unknown subroute redirect.
    await page.locator('[data-video-back]').click();
    await waitHubReady(page);
    assert(new URL(page.url()).hash === '#/videos', 'Watch Back / All videos link returns to the videos hub');
    await gotoRouteFresh(page, '/videos/watch/zzzzzzzzzzz');
    await page.waitForSelector('[data-video-watch][data-video-watch-state="not-found"]', { timeout: 10000 });
    const notFound = await page.evaluate(() => ({
      title: (document.querySelector('[data-video-watch] .videos-state-title')?.textContent || '').trim(),
      text: (document.querySelector('[data-video-watch]')?.textContent || '').replace(/\s+/g, ' ').trim(),
      backHref: document.querySelector('[data-video-notfound-back]')?.getAttribute('href') ?? null,
    }));
    assert(notFound.title === 'Video not found' && notFound.backHref === '#/videos' && /isn't in the curated Atlas collection/.test(notFound.text), `Unknown video id shows not-found state with Back to all videos: ${JSON.stringify(notFound).slice(0, 220)}`);
    await page.locator('[data-video-notfound-back]').click();
    await waitHubReady(page);
    assert(new URL(page.url()).hash === '#/videos', '/videos not-found Back returns to all videos');
    await gotoRouteFresh(page, '/videos/series/PLbad');
    await page.waitForSelector('[data-video-series][data-video-series-state="not-found"]', { timeout: 10000 });
    const seriesNotFound = await page.evaluate(() => ({
      title: (document.querySelector('[data-video-series] .videos-state-title')?.textContent || '').trim(),
      text: (document.querySelector('[data-video-series]')?.textContent || '').replace(/\s+/g, ' ').trim(),
      backHref: document.querySelector('[data-series-notfound-back]')?.getAttribute('href') ?? null,
    }));
    assert(seriesNotFound.title === 'Series not found' && seriesNotFound.backHref === '#/videos' && /isn't in the curated Atlas collection/.test(seriesNotFound.text), `Unknown series id shows not-found state with Back to all videos: ${JSON.stringify(seriesNotFound).slice(0, 220)}`);
    await page.locator('[data-series-notfound-back]').click();
    await waitHubReady(page);
    assert(new URL(page.url()).hash === '#/videos', '/videos series not-found Back returns to all videos');
    await gotoRouteFresh(page, '/videos/not-a-route');
    await page.waitForSelector('[data-welcome-home]', { timeout: 10000 });
    assert(new URL(page.url()).hash === '#/', `unknown /videos/* subroute redirects to the welcome home: ${page.url()}`);
    await context.close();

    // Mobile 390 hub: no overflow, wrapped chips, cards fit, fallback badge, screenshot.
    {
      const { context: mctx, page: mp } = await newPage({ width: 390, height: 844 }, { isMobile: true, hasTouch: true });
      await gotoRoute(mp, '/videos');
      await waitHubReady(mp);
      await waitThumbs(mp);
      await mp.waitForTimeout(300);
      const mobileHub = await mp.evaluate(() => {
        const hub = document.querySelector('[data-videos-hub]');
        const filters = hub?.querySelector('.videos-filters');
        const cards = Array.from(hub?.querySelectorAll('[data-video-card]') || []).map((c) => {
          const r = c.getBoundingClientRect();
          return { left: Math.round(r.left), right: Math.round(r.right), w: Math.round(r.width) };
        });
        return {
          title: (hub?.querySelector('.videos-hero-title')?.textContent || '').trim(),
          chips: hub?.querySelectorAll('[data-video-filter]').length || 0,
          filtersW: filters ? Math.round(filters.getBoundingClientRect().width) : 0,
          filtersScrollW: filters?.scrollWidth || 0,
          filtersClientW: filters?.clientWidth || 0,
          cards: cards.length,
          minLeft: cards.length ? Math.min(...cards.map((c) => c.left)) : 0,
          maxRight: cards.length ? Math.max(...cards.map((c) => c.right)) : 0,
          vw: window.innerWidth,
          fallback: (hub?.querySelector('[data-videos-fallback-badge]')?.textContent || '').trim(),
          iframes: hub?.querySelectorAll('[data-video-iframe]').length || 0,
          overflow: document.documentElement.scrollWidth - window.innerWidth,
        };
      });
      assert(mobileHub.title === 'Videos' && mobileHub.chips === 6 && mobileHub.fallback === 'Curated fallback' && mobileHub.cards === expectedHubCards && mobileHub.filtersScrollW <= mobileHub.filtersClientW + 1 && mobileHub.minLeft >= 0 && mobileHub.maxRight <= mobileHub.vw && mobileHub.overflow <= 0 && mobileHub.iframes === 0, `390px Videos hub wraps chips, fits all cards, shows fallback badge and no iframes/overflow: ${JSON.stringify(mobileHub)}`);
      await assertNoOverflow(mp, 'Videos hub mobile');
      await assertFontFloor(mp, 'Videos hub mobile');
      await assertNoNativeTitles(mp, 'Videos hub mobile');
      await assertNoStaleCopy(mp, 'Videos hub mobile');
      assertNoBannedVisible(await visibleTextExcluding(mp, ['[data-videos-hub] [data-video-card]']), 'Videos hub mobile');
      await mp.screenshot({ path: path.join(SHOTS_DIR, 'videos-hub-mobile-390.png'), fullPage: true });
      await mctx.close();
    }

    // Live catalog mock: GET /v1/videos populates hub with source=live + series shelf and no fallback badge.
    {
      const liveVideo = VIDEOS[0];
      const olderVideo = VIDEOS[1];
      const liveFeatured = smokeFeaturedVideo([liveVideo, olderVideo]);
      const liveShelfVideo = liveFeatured.id === liveVideo.id ? olderVideo : liveVideo;
      const liveApi = { videos: [liveVideo, olderVideo], series: VIDEO_SERIES };
      const { context: lctx, page: lp } = await newPage({ width: 1440, height: 1000 }, { apiMock: liveApi });
      await gotoRoute(lp, '/videos');
      await lp.waitForSelector('[data-videos-hub][data-videos-status="ready"]', { timeout: 10000 });
      const liveHub = await lp.evaluate(() => {
        const hub = document.querySelector('[data-videos-hub]');
        return {
          source: hub?.getAttribute('data-videos-source'),
          fallback: hub?.querySelectorAll('[data-videos-fallback-badge], [data-videos-fallback-note]').length || 0,
          cards: hub?.querySelectorAll('[data-video-card]').length || 0,
          featured: hub?.querySelector('[data-videos-featured] [data-video-card]')?.getAttribute('data-video-card') ?? null,
          shelves: Array.from(hub?.querySelectorAll('[data-video-shelf]') ?? []).map((s) => ({
            id: s.getAttribute('data-video-shelf'),
            cards: Array.from(s.querySelectorAll('[data-video-card]')).map((c) => c.getAttribute('data-video-card')),
          })),
          seriesShelf: !!hub?.querySelector('[data-video-series-shelf]'),
          seriesCards: Array.from(hub?.querySelectorAll('[data-video-series-shelf] [data-series-card]') ?? []).map((c) => c.getAttribute('data-series-card')),
          chipsTotal: (hub?.querySelector('[data-video-filter="all"]')?.textContent || '').replace(/\s+/g, ' ').trim(),
        };
      });
      assert(liveHub.source === 'live' && liveHub.fallback === 0 && liveHub.cards === 2 && liveHub.featured === liveFeatured.id && liveHub.shelves.length === 1 && liveHub.shelves[0].id === 'guides' && liveHub.shelves[0].cards.join('|') === liveShelfVideo.id && liveHub.seriesShelf && liveHub.seriesCards.join('|') === expectedSeries.id && liveHub.chipsTotal === 'All 2' && liveApi.calls.includes('GET /v1/videos'), `Mock /v1/videos live catalog renders source=live without fallback badges (rotating featured + other shelf card, series shelf/not counted in video chips): ${JSON.stringify({ ...liveHub, calls: liveApi.calls })}`);
      await lctx.close();
    }

    // Live empty catalog mock: 200 { ok: true, videos: [], series: [] } stays live-empty (no fallback resurrection/badge/series).
    {
      const emptyApi = { videos: [], series: [] };
      const { context: ectx, page: ep } = await newPage({ width: 1440, height: 1000 }, { apiMock: emptyApi });
      await gotoRoute(ep, '/videos');
      await ep.waitForSelector('[data-videos-hub][data-videos-status="ready"]', { timeout: 10000 });
      const emptyHub = await ep.evaluate(() => {
        const hub = document.querySelector('[data-videos-hub]');
        return {
          source: hub?.getAttribute('data-videos-source'),
          empty: !!hub?.querySelector('[data-videos-empty]'),
          emptyText: (hub?.querySelector('[data-videos-empty]')?.textContent || '').replace(/\s+/g, ' ').trim(),
          fallback: hub?.querySelectorAll('[data-videos-fallback-badge], [data-videos-fallback-note], [data-video-card], [data-series-card], [data-video-series-shelf]').length || 0,
          chips: hub?.querySelectorAll('[data-video-filter]').length || 0,
        };
      });
      assert(emptyHub.source === 'live' && emptyHub.empty && /No videos yet/.test(emptyHub.emptyText) && emptyHub.fallback === 0 && emptyHub.chips === 6, `Mock /v1/videos empty 200 stays live-empty ("No videos yet", no fallback badge/cards/series, chips kept): ${JSON.stringify({ ...emptyHub, calls: emptyApi.calls })}`);
      await ectx.close();
    }

    ok(`Videos v5.2 series + rotating Featured: homepage Videos section between Community and Codex (quiet Videos / All videos -> #/videos, no kicker/curator foot, honest Curated fallback badge+note on fallback mock, deterministic daily Featured pick via FNV-1a UTC date + Featured chip only on featured card, Series shelf under Featured above 5 category shelves with Sisyphus playlist card, all 5 shelves guides/builds/runs/news/community with <=4 cards, featured excluded + no duplicates, no shelf descriptions, no Watch page text, click-to-play youtube-nocookie iframe only after play), #/videos hub (quiet hero, All + 5 category chips with counts excluding series + ?category= deep links, rotating Featured, Series shelf after Featured before 5 description-free shelves / 18 unique video cards, Official trailer badge, series/video card ContextMenus, category filter guides + deep link news, no iframes on load, fallback source), series page #/videos/series/:playlistId (lazy route, playlist metadata/creator/count/category, click-to-play videoseries youtube-nocookie iframe only after click, Open on YouTube, related same-category, Back link, ContextMenu, not-found state), watch page #/videos/watch/:id (player click-to-play youtube-nocookie, metadata/date/duration/tags, Official badge, creator + Open on YouTube links, related same-category, Back link, signed-out disabled Flag + InfoTip, ContextMenu, not-found state, unknown subroute redirect), 390px hub no overflow/wrapped chips/fits cards, live /v1/videos mock source=live (rotating featured + other shelf card + series shelf), live empty catalog mock stays live-empty; screenshots in ${SHOTS_DIR}`);
  }

  // ---------------------------------------------------------------- Shell: palette tabs/counts/settings jumps, redirects, workspace bar, footer pinned
  if (want('shell')) {
    const { context, page } = await newPage({ width: 1440, height: 1000 }, { seedBuilds: [MAIN_BUILD, ALPHA_BUILD] });
    await gotoHome(page);
    await page.waitForSelector('.build-card');
    const initialResources = await page.evaluate(() => performance.getEntriesByType('resource').map((r) => r.name));
    assert(!initialResources.some((u) => /\/assets\/(CodexPage|TutorialPage|PlaybookPage|OptimizePage|ComparePage|UpgradePage|NumbersPage|WorkbenchPage|SubmitPage|ReplayPage)-/.test(u)), 'Home does not eagerly load lazy route chunks');
    const topnavInfo = await page.locator('.topnav-link').evaluateAll((els) => els.map((a) => ({
      label: a.getAttribute('aria-label'),
      text: (a.textContent || '').replace(/\s+/g, ' ').trim(),
      href: a.getAttribute('href'),
      active: a.classList.contains('is-active'),
    })));
    assert(topnavInfo.length === 2 && topnavInfo.map((l) => l.label).join('|') === 'Builds|Codex' && topnavInfo.every((l) => l.text === ''), `desktop top nav has 2 icon-only links Builds/Codex: ${JSON.stringify(topnavInfo)}`);
    assert(topnavInfo[0].href === '#/builds' && topnavInfo[1].href === '#/codex' && topnavInfo[0].active && !topnavInfo[1].active, `top nav Builds active on the Builds landing (no Home link): ${JSON.stringify(topnavInfo)}`);
    const topbarH = Math.round((await page.locator('.topbar').boundingBox()).height);
    assert(topbarH === 36 && await page.locator('.topbar').evaluate((el) => getComputedStyle(el).position) === 'sticky', `topbar is 36px sticky (${topbarH}px)`);
    const footerInfo = await page.locator('.footer-link').evaluateAll((els) => els.map((a) => ({
      text: (a.textContent || '').replace(/\s+/g, ' ').trim(),
      href: a.getAttribute('href'),
    })));
    const footerLinks = footerInfo.map((l) => l.text);
    assert(footerLinks.join('|') === 'GitHub|Owner', `footer has 2 links GitHub/Owner only: ${footerLinks.join(' | ')}`);
    assert(footerInfo[0].href === 'https://github.com/IrulanSB/siralim-atlas' && footerInfo[1].href === '#/owner' && footerInfo.every((l) => !/\/releases\b|\/blob\/main\/CHANGELOG|wiki\.gg|#\/tutorial/.test(l.href || '')), `footer GitHub + Owner only (no Changelog/Wiki/Releases/Tutorial): ${JSON.stringify(footerInfo)}`);
    const paletteTool = page.locator('.topbar-tool.cmdk-trigger');
    assert((await paletteTool.getAttribute('aria-label')) === 'Search and jump (Ctrl+K)' && (await paletteTool.innerText()).trim() === '' && (await paletteTool.locator('.kbd, .cmdk-trigger-hint').count()) === 0, 'palette tool is a pure Search icon (aria keeps Ctrl+K, no keycap hint)');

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
    assert(rows.some((t) => /^Builds /.test(t)) && rows.some((t) => /^Compare /.test(t)) && rows.some((t) => /^Codex /.test(t)) && rows.some((t) => /^Data /.test(t)) && rows.some((t) => /^Settings /.test(t)) && !rows.some((t) => /^Tutorial /.test(t)), 'palette places include Builds/Compare/Codex/Data/Settings (no Tutorial)');
    assert(rows.some((t) => /^New build /.test(t)) && rows.some((t) => /^Import build /.test(t)) && rows.some((t) => /^Submit build /.test(t)), 'palette actions include New/Import/Submit build');
    assert(!rows.some((t) => /keyword/i.test(t)) && !groupLabels.some((g) => /keyword/i.test(g)), 'standalone keyword lookup browse entry is removed from the command palette');
    await page.keyboard.press('Escape');
    await page.waitForSelector('.cmdk-layer', { state: 'detached' });
    await page.keyboard.press('Control+k');
    await page.waitForSelector('.cmdk-panel');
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
    await page.keyboard.press('Control+k');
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
    await page.keyboard.press('Control+k');
    await page.waitForSelector('.cmdk-panel');
    await page.locator('.cmdk-input').fill('hell knight');
    await page.waitForFunction(() => (document.querySelectorAll('.cmdk-group-label').length >= 1 && document.querySelector('.cmdk-row.is-active')?.textContent?.includes('Hell Knight')), null, { timeout: 5000 });
    await page.waitForTimeout(200);
    const hellGroups = (await page.locator('.cmdk-group-label').allInnerTexts()).map((t) => norm(t).toLowerCase());
    assert(hellGroups.includes('specs') && hellGroups.includes('perks') && !hellGroups.some((t) => /guide/i.test(t)), `hell knight results include Specs + Perks (no guides): ${hellGroups.join(' | ')}`);
    await page.keyboard.press('Enter');
    await page.waitForSelector('.codex-page', { timeout: 10000 });
    await page.waitForSelector('.codex-rail-pane .codex-drawer.codex-rail', { timeout: 10000 });
    await page.waitForTimeout(300);
    const hellUrl = page.url();
    const hellDrawerText = norm(await page.locator('.codex-rail-pane .codex-drawer').innerText().catch(() => ''));
    assert(/#\/codex\?.*tab=specs/.test(hellUrl) && /entry=spec%3Ahell-knight/.test(hellUrl) && /Hell Knight/i.test(hellDrawerText), `Enter opens Hell Knight detail in the Codex rail: ${hellUrl.split('#')[1]} | ${hellDrawerText.slice(0, 120)}`);
    await page.waitForSelector('.cmdk-layer', { state: 'detached' });
    await page.locator('.codex-rail-pane button[aria-label="Close entry"]').click();
    await page.waitForSelector('.codex-rail-pane .codex-rail.is-empty');
    assert(!/entry=/.test(page.url()), 'closing the Codex rail detail clears the entry deep link');

    // Keyboard shortcuts (main): `?` overlay from one shared source, Ctrl+K from a typing field,
    // and open-menu guard (single-key shortcuts ignored while a menu owns the keyboard).
    await gotoHome(page);
    await page.waitForSelector('.build-card');
    await page.mouse.move(700, 500);
    await page.keyboard.press('Shift+Slash');
    await page.waitForSelector('.shortcuts-overlay');
    const overlayGroupIds = await page.locator('.shortcuts-overlay-group').evaluateAll((els) => els.map((el) => el.getAttribute('data-shortcut-group')));
    const overlayText = norm(await page.locator('.shortcuts-overlay-modal').innerText());
    assert(overlayGroupIds.join(',') === 'global,builder,picker,list' && /Ctrl\/⌘\+K/.test(overlayText) && /Ctrl\/⌘\+Y/.test(overlayText) && /Shift\+F10/.test(overlayText) && /Alt\+↑/.test(overlayText), `? opens the shortcuts overlay built from the shared hotkey/picker sources (Global/Workbench/Pickers/Lists, Ctrl/⌘+Y, Shift+F10, Alt+↑): ${overlayText.slice(0, 160)}`);
    await page.keyboard.press('Escape');
    await page.waitForSelector('.shortcuts-overlay', { state: 'detached' });
    const shellSearch = page.locator('input[aria-label="Search builds"]');
    await shellSearch.click();
    await shellSearch.fill('Cleric');
    await page.keyboard.press('Control+k');
    await page.waitForSelector('.cmdk-panel');
    await page.waitForFunction(() => {
      const el = document.querySelector('.cmdk-input');
      return !!el && document.activeElement === el;
    }, null, { timeout: 3000 });
    assert(await page.locator('.cmdk-input').evaluate((el) => document.activeElement === el), 'Ctrl+K stays global from a typing field and focuses the palette input');
    await page.keyboard.press('Escape');
    await page.waitForSelector('.cmdk-layer', { state: 'detached' });
    assert((await shellSearch.inputValue()) === 'Cleric', 'closing the palette returns to the typing field with its text intact');
    await shellSearch.fill('');
    await page.locator('.hl-saved-row').first().click({ button: 'right' });
    await page.waitForSelector('.ctx-menu');
    await page.mouse.move(700, 500);
    await page.keyboard.press('Shift+Slash');
    await page.waitForTimeout(250);
    assert((await page.locator('.shortcuts-overlay').count()) === 0, '? is ignored while a context menu owns the keyboard');
    await page.keyboard.press('Escape');
    await page.waitForSelector('.ctx-menu', { state: 'detached' });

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

    // Redirects and legacy routes: guides/tutorial/submit -> Builds (/builds); /shared -> Builds Shared tab;
    // legacy root query deep links move from the welcome home to /builds; unknown routes -> welcome home.
    for (const route of ['/guides', '/guides/hell-knight-infernal-vanguard/endgame', '/submit', '/tutorial']) {
      await gotoRoute(page, route);
      await page.waitForSelector('.home', { timeout: 10000 });
      assert(new URL(page.url()).hash === '#/builds' && (await page.locator('.tutorial-page').count()) === 0, `${route} redirects to Builds /builds (no Tutorial page): ${page.url()}`);
    }
    await gotoRoute(page, '/shared');
    await page.waitForSelector('.home .shared-toolbar', { timeout: 10000 });
    assert(new URL(page.url()).hash === '#/builds?tab=shared', `/shared redirects to Builds Shared tab: ${page.url()}`);
    await gotoRoute(page, '/?tab=saved');
    await page.waitForSelector('.home', { timeout: 10000 });
    assert(new URL(page.url()).hash === '#/builds' && (await page.locator('.home-tab.is-active').innerText()).includes('Builds'), `legacy root /?tab=saved redirects to /builds: ${page.url()}`);
    await gotoRoute(page, '/?tab=shared');
    await page.waitForSelector('.home .shared-toolbar', { timeout: 10000 });
    assert(new URL(page.url()).hash === '#/builds?tab=shared', `legacy root /?tab=shared redirects to /builds?tab=shared: ${page.url()}`);
    await gotoRoute(page, '/?import=1');
    await page.waitForSelector('.home', { timeout: 10000 });
    await page.waitForSelector('.modal-card', { timeout: 6000 });
    const importModalText = norm(await page.locator('.modal-card').innerText());
    assert(new URL(page.url()).hash === '#/builds' && /Import/i.test(importModalText), `legacy root /?import=1 redirects to /builds and opens the Import modal (param consumed): ${page.url()} | ${importModalText.slice(0, 80)}`);
    await page.locator('.modal-card button[aria-label="Close dialog"]').click();
    await page.waitForSelector('.modal-card', { state: 'detached' });
    await gotoRoute(page, '/data');
    await page.waitForSelector('.codex-data', { timeout: 10000 });
    assert(/#\/codex\?tab=data/.test(page.url()), `/data redirects to Codex Data category: ${page.url()}`);
    const dataCatLabels = (await page.locator('.codex-cats .codex-cat').allInnerTexts()).map(norm);
    assert(dataCatLabels.join('|') === 'Creatures|Equipment|World|Formulas|Data 7,612' && /^Data/.test(norm(await page.locator('.codex-cats .codex-cat.is-active').innerText())) && (await page.locator('.codex-tabs').count()) === 0, `Codex keeps 5 categories with Data folded last + active after legacy /data redirect: ${dataCatLabels.join(' | ')}`);
    await gotoRoute(page, '/no-such-legacy-route');
    await page.waitForSelector('[data-welcome-home]', { timeout: 10000 });
    assert(new URL(page.url()).hash === '#/', `unknown route redirects to the welcome home: ${page.url()}`);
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

    // Build workspace shell: static topbar, 34px sticky 4-tab bar, no footer/mobile nav.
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
    assert(shellBuildTabs.join('|') === 'Sheet|Numbers|Playbook|Acquisition' && (await page.locator('.build-nav-tab').count()) === 4, `workspace rail 4 tabs Sheet/Numbers/Playbook/Acquisition (Optimize + Upgrade in Numbers; no Team/Submit/Compare): ${shellBuildTabs.join(' | ')}`);
    assert((await page.locator('.topbar-jobs-trigger').count()) === 0 && (await page.locator('.topbar-tools-right .topbar-save-chip').count()) === 1 && (await page.locator('.topbar-tools-right .topbar-tool').count()) === 3, 'topbar Jobs chip is removed; build routes keep the single Saved chip + 3 right tools (Shortcuts/Account/Settings)');
    const rightOrderShell = await page.locator('.topbar-tools-right > *').evaluateAll((els) => els.map((el) => {
      const control = el.matches('button') ? el : el.querySelector('button') || el;
      return control.className || el.className || '';
    }));
    assert(rightOrderShell.length === 4 && rightOrderShell[0].includes('topbar-save-chip') && rightOrderShell[1].includes('topbar-shortcuts') && rightOrderShell[2].includes('topbar-account') && rightOrderShell[3].includes('topbar-settings'), `topbar right order is Saved chip → Shortcuts → Account → Settings: ${JSON.stringify(rightOrderShell)}`);
    const readTopNav = () => page.evaluate(() => {
      const links = Array.from(document.querySelectorAll('.topnav-link')).map((a) => ({
        label: a.getAttribute('aria-label'),
        text: (a.textContent || '').trim(),
        href: a.getAttribute('href'),
        active: a.classList.contains('is-active'),
      }));
      return {
        links,
        buildsActive: !!links.find((l) => l.label === 'Builds')?.active,
        codexActive: !!links.find((l) => l.label === 'Codex')?.active,
        tabs: Array.from(document.querySelectorAll('.build-nav-tab')).map((a) => (a.textContent || '').trim()),
        mobileItems: Array.from(document.querySelectorAll('.build-nav-mobile-item')).map((a) => (a.textContent || '').trim()),
        footerCount: document.querySelectorAll('.site-footer').length,
      };
    });
    const editTopNav = await readTopNav();
    assert(editTopNav.links.map((l) => l.label).join('|') === 'Builds|Codex' && editTopNav.links.every((l) => l.text === '') && editTopNav.buildsActive && !editTopNav.codexActive && editTopNav.mobileItems.length === 4 && editTopNav.mobileItems.includes('Acquisition') && !editTopNav.mobileItems.includes('Upgrade') && !editTopNav.mobileItems.includes('Optimize') && !editTopNav.mobileItems.includes('Compare'), `build Sheet: icon-only Builds/Codex top nav with Builds active, 4-tab workspace dropdown without Upgrade/Optimize/Compare: ${JSON.stringify(editTopNav)}`);
    await gotoRoute(page, `/build/${MAIN_BUILD.id}/compare`);
    await page.waitForSelector('.compare-page .compare-header-title h1');
    await page.waitForSelector('.compare-contender-card', { timeout: 25000 });
    await page.waitForTimeout(900);
    const buildCompareNav = await page.evaluate(() => {
      const links = Array.from(document.querySelectorAll('.topnav-link')).map((a) => ({
        label: a.getAttribute('aria-label'),
        text: (a.textContent || '').trim(),
        href: a.getAttribute('href'),
        active: a.classList.contains('is-active'),
      }));
      const builds = links.find((l) => l.label === 'Builds');
      return {
        links,
        buildsActive: !!builds?.active,
        tabs: Array.from(document.querySelectorAll('.build-nav-tab')).map((a) => (a.textContent || '').trim()),
        mobileItems: Array.from(document.querySelectorAll('.build-nav-mobile-item')).map((a) => (a.textContent || '').trim()),
        heading: (document.querySelector('.compare-header-title h1')?.textContent || '').trim(),
        duplicateCompareNav: document.querySelectorAll('.compare-page a[href="#/compare"], .compare-page .compare-topbar, .compare-page .compare-recovery a[href="#/compare"]').length,
        footerCount: document.querySelectorAll('.site-footer').length,
        mobileNavCount: document.querySelectorAll('.mobile-nav').length,
      };
    });
    assert(buildCompareNav.links.map((l) => l.label).join('|') === 'Builds|Codex' && buildCompareNav.links.every((l) => l.text === '') && buildCompareNav.buildsActive, `build Compare: icon-only Builds/Codex top nav with Builds active (Compare has no top-bar link): ${JSON.stringify(buildCompareNav)}`);
    assert(buildCompareNav.tabs.join('|') === 'Sheet|Numbers|Playbook|Acquisition' && buildCompareNav.mobileItems.join('|') === 'Sheet|Numbers|Playbook|Acquisition' && buildCompareNav.heading === `Compare ${MAIN_BUILD.name}`, `build Compare keeps the 4-tab Sheet/Numbers/Playbook/Acquisition workspace rail (no Compare tab) + build-scoped heading: ${JSON.stringify(buildCompareNav)}`);
    assert(buildCompareNav.duplicateCompareNav === 0 && buildCompareNav.footerCount === 0 && buildCompareNav.mobileNavCount === 0, `build Compare page has no duplicate Compare/topbar/footer/mobile nav: ${JSON.stringify(buildCompareNav)}`);
    await assertNoStaleCopy(page, 'Shell');
    ok('Shell v4.5/v4.9/main: 36px sticky topbar icon-only Builds/Codex (aria labels, pure Search icon/aria keeps Ctrl+K, brand→/ welcome, right order Saved chip → Shortcuts → Account → Settings, no Jobs, no Home link/snapshot pill) + hidden footer on build, minimal 2-link footer GitHub/Owner, /owner trimmed token dialog (empty password input, Enter admin token placeholder, remember unchecked default, no path/bundle hints), 4-tab Sheet/Numbers/Playbook/Acquisition workspace rail without Upgrade/Optimize/Team/Submit/Compare (desktop + mobile dropdown), palette 4 scopes + type tabs/groups counts + settings jump + burning sprites/icons + Hell Knight Enter rail detail (no Tutorial place), legacy redirects /guides /guides/:slug /submit /tutorial → /builds, /shared → /builds?tab=shared, legacy root ?tab=saved/?tab=shared/?import=1 → /builds, unknown routes → welcome home, /data /plan /guide /fusion, 34px sticky workspace rail');
    await context.close();

    // Lazy route fallback while holding Codex chunk.
    {
      const { context: fctx, page: fp } = await newPage({ width: 1440, height: 1000 });
      let releaseCodex;
      const gate = new Promise((resolve) => { releaseCodex = resolve; });
      let markIntercepted;
      const interceptedPromise = new Promise((resolve) => { markIntercepted = resolve; });
      let intercepted = false;
      await fctx.route(/\/assets\/CodexPage-.*\.js$/, async (route) => { intercepted = true; markIntercepted(); await gate; await route.continue(); });
      await fp.goto(`${BASE}#/codex?tab=data`, { waitUntil: 'domcontentloaded' });
      await fp.waitForSelector('.route-fallback:visible', { timeout: 8000 });
      await Promise.race([
        interceptedPromise,
        new Promise((_, reject) => setTimeout(() => reject(new Error('Codex route chunk was not requested')), 8000)),
      ]);
      const visibleFallback = fp.locator('.route-fallback:visible').first();
      assert(intercepted && await visibleFallback.isVisible(), 'RouteFallback visible while Codex chunk loads');
      assert((await visibleFallback.getAttribute('role')) === 'status' && /Loading view/i.test(await visibleFallback.getAttribute('aria-label') || ''), 'RouteFallback exposes role=status + Loading view');
      releaseCodex();
      await fp.waitForSelector('.codex-data', { timeout: 10000 });
      assert((await fp.locator('.route-fallback').count()) === 0, 'RouteFallback clears after chunk resolves');
      await fctx.close();
    }
  }

  // ---------------------------------------------------------------- Import flows (share link, planner, macro, in-game export; no build JSON)
  if (want('imports')) {
    const { context, page } = await newPage({ width: 1440, height: 1000 }, { seedBuilds: [MAIN_BUILD], apiMock: { enabled: false } });
    await gotoHome(page);
    await page.waitForSelector('.build-card');

    // Share link from the Share modal -> #/import/<SA1...> auto-imports a copy.
    await page.locator('[aria-label="More actions for ' + MAIN_BUILD.name + '"]').click();
    await page.locator('.card-menu-pop .card-menu-item', { hasText: /^Share/ }).click();
    await page.waitForSelector('.modal-card .share-modal');
    const shareLink = await page.locator('.modal-card .share-textarea').inputValue();
    assert(shareLink.startsWith(BASE + '#/import/SA1') && shareLink.length > 220, 'Share modal exposes an #/import/SA1 share link');
    assert((await page.locator('.modal-card textarea').count()) === 1 && !/Share code|Export JSON/i.test(norm(await page.locator('.modal-card').innerText())), 'Share modal has one link field and no share code/JSON options');
    await page.locator('.modal-card button[aria-label="Close dialog"]').click();
    await page.waitForSelector('.modal-card', { state: 'detached' });
    await page.goto(shareLink, { waitUntil: 'networkidle' });
    await page.waitForSelector('.wb-head');
    await waitSaved(page);
    const afterShare = await waitStoredList(page, (list) => list.length === 2 && list.some((b) => b.id !== MAIN_BUILD.id), 'share link imports a second build');
    const sharedImported = Array.isArray(afterShare) ? afterShare.find((b) => b.id !== MAIN_BUILD.id) : null;
    assert(Array.isArray(afterShare) && afterShare.length === 2 && sharedImported && sharedImported.name === MAIN_BUILD.name && sharedImported.party.filter((s) => s.creatureId).length === 6, 'following the share link auto-imports a 6-creature copy into Builds');
    assert(page.url().includes('/build/' + sharedImported.id), 'share-link import opens the imported build in the workbench');

    // Import modal: build JSON is rejected; planner link previews + imports; SAM1 macro adds to a build; game export previews + imports.
    await gotoHome(page);
    await page.waitForSelector('.build-card');
    await page.locator('.home-import-btn').click();
    await page.waitForSelector('#home-import-text');
    const importModal = page.locator('.modal-card');
    assert(/Share link, planner link, macro or game export\./.test(norm(await importModal.innerText())), 'Import modal describes link/planner/macro/game export sources');
    await page.locator('#home-import-text').fill('{"version":1,"builds":[]}');
    await importModal.locator('button.btn-primary', { hasText: 'Import build' }).click();
    await importModal.locator('.form-error[role="alert"]').waitFor();
    assert(/Unrecognised paste/.test(norm(await importModal.locator('.form-error').innerText())), 'raw build JSON paste is rejected with an honest error');
    assert((await readStoredBuilds(page)).length === 2, 'rejected build JSON adds nothing to Builds');

    const PLANNER_SAMPLE = 'https://berated-bert.github.io/siralim-planner/?b=2788f563ce507b8ec7_______________&s=DE&a=DEA&r=el______';
    await page.locator('#home-import-text').fill(PLANNER_SAMPLE);
    await page.waitForSelector('[data-planner-preview]');
    await page.waitForTimeout(250);
    const plannerText = norm(await page.locator('[data-planner-preview]').innerText());
    assert(/Planner link decoded locally/.test(plannerText) && /Defiler/.test(plannerText) && /Abomination Brute/.test(plannerText) && /Abomination Volatile/.test(plannerText), 'Planner link preview decodes spec + party members locally');
    assert(/Planner import/.test(norm(await importModal.innerText())), 'Import modal names the new planner build');
    await importModal.locator('button.btn-primary', { hasText: 'Import as new build' }).click();
    await page.waitForSelector('.wb-head');
    await waitSaved(page);
    const afterPlanner = await waitStoredList(page, (list) => list.length === 3, 'planner import adds a third build');
    const plannerBuild = afterPlanner.find((b) => b.specializationId === 'spec:defiler');
    assert(afterPlanner.length === 3 && plannerBuild && /Planner import/.test(plannerBuild.name) && plannerBuild.party[0].creatureId === 'creature:abomination-brute' && plannerBuild.party[0].fusionId === 'creature:abomination-volatile' && plannerBuild.party[0].artifactTraitId === 'trait:wintermaul', 'Planner import creates a new Defiler build with the decoded member/fusion/artifact trait');

    // SAM1 macro share code -> preview -> Add to build (updates the first local build).
    const macroCode = 'SAM1' + LZString.compressToEncodedURIComponent(JSON.stringify({
      v: 1,
      macros: [{
        id: 'macro_a', name: 'Opening Turn',
        lines: [{ testGroupId: 'this-creature', conditionId: 'health-gt', conditionParam: '20', actionId: 'attack', actionParam: 'random-enemy' }],
      }],
    }));
    await gotoHome(page);
    await page.waitForSelector('.build-card');
    await page.locator('.home-import-btn').click();
    await page.waitForSelector('#home-import-text');
    await page.locator('#home-import-text').fill(macroCode);
    await page.waitForSelector('.import-macro-preview [data-macro-import-preview]');
    await page.waitForTimeout(250);
    const macroPreviewText = norm(await page.locator('.import-macro-preview [data-macro-import-preview]').innerText());
    assert(/1 macro/.test(macroPreviewText) && /1 of 1 line ready/.test(macroPreviewText) && (await page.locator('.wbm-import-name').inputValue()) === 'Opening Turn', 'SAM1 macro preview decodes 1 macro / 1 ready line with editable name');
    assert((await page.locator('#home-macro-target option').count()) >= 2, 'macro import lets you pick the target local build');
    await page.locator('#home-macro-target').selectOption(MAIN_BUILD.id);
    await page.locator('.modal-card button.btn-primary', { hasText: 'Add to build' }).click();
    await page.waitForSelector('.wb-head');
    await waitStored(page, MAIN_BUILD.id, 'Array.isArray(b.macros) && b.macros.length === 1 && b.macros[0].name === "Opening Turn" && b.macros[0].lines.length === 1');
    assert((await readStoredBuilds(page)).length === 3, 'macro import adds to an existing build instead of creating one');

    // Siralim in-game export paste -> local preview -> Import as new build.
    const EXPORT_SAMPLE = '========== CHARACTER ========== Iru, Animator Achievement Points: 514 / 5285 (9%) Time Played: 46:14:22 Game Version: 2.0.38    ========== CREATURES ========== Level 611 Animatus Personality: Clever  Animatus / Death  Health: 7360 Attack: 4600 Intelligence (9) : 16626 Defense: 3075 Speed: 4600  Innate Trait: Brilliant Creation This creature has 15% more {STAT_attack} and {STAT_intelligence} for each dead creature on your side, and 15% more {STAT_defense} and {STAT_speed} for each living creature on your side.  Artifact: Staff   59% Intelligence  59% Intelligence  59% Intelligence  59% Intelligence  83% Spell Potency  19% Arcane On Damage  (Empty Trait Slot)  Death Blossom  (Empty Nether Slot)  Spell Gems: Rapture Death Blossom Murder of Crows Putrescent Odor Finger of Death Wormrot Euthanasia  Relic: Triumvir (Rank 10) ------------------------';
    await gotoHome(page);
    await page.waitForSelector('.build-card');
    await page.locator('.home-import-btn').click();
    await page.waitForSelector('#home-import-text');
    await page.locator('#home-import-text').fill(EXPORT_SAMPLE);
    await page.waitForSelector('[data-siralim-export-preview]');
    await page.waitForTimeout(300);
    const exportPreview = norm(await page.locator('[data-siralim-export-preview]').innerText());
    assert(/In-game export read locally/.test(exportPreview) && /Animator/.test(exportPreview) && /Animatus/.test(exportPreview) && /Iru's Animator build/.test(exportPreview) && /not printed/i.test(exportPreview), `in-game export preview reads locally and lists mapped/unprinted fields: ${exportPreview.slice(0, 280)}`);
    await importModal.locator('button.btn-primary', { hasText: 'Import as new build' }).click();
    await page.waitForSelector('.wb-head');
    await waitSaved(page);
    const afterExport = await waitStoredList(page, (list) => list.length === 4, 'in-game export import adds a fourth build');
    const exportBuild = afterExport.find((b) => b.name === "Iru's Animator build");
    assert(afterExport.length === 4 && exportBuild && exportBuild.specializationId === 'spec:animator' && exportBuild.party[0].creatureId === 'creature:animatus', 'in-game export import creates Iru\'s Animator build with Animatus in slot 1');
    await assertNoStaleCopy(page, 'Import flows');
    await assertNoNativeTitles(page, 'Import flows');
    await assertFontFloor(page, 'Import flows');
    ok('Import flows v4.4: Share modal link (#/import/SA1) auto-imports a copy; Import modal rejects raw build JSON; Planner link local preview (Defiler + members) -> Import as new build; SAM1 macro preview (editable name) -> Add to build updates existing build; in-game export preview -> new Animator build with Animatus');
    await context.close();
  }

  // ---------------------------------------------------------------- Upgrade main (2-step Target -> Plan & Apply, Paste tab, no presets, group All/None, unified count, next-best ticks, target reached proof, diff, apply/undo/save copy)
  if (want('upgrade')) {
    const { context, page } = await newPage({ width: 1440, height: 1000 }, { seedBuilds: [MAIN_BUILD, UPGRADE_TARGET, REACHED_TARGET, SAME_TARGET] });
    const readUpgradeRoute = async () => page.evaluate(() => {
      const raw = new URL(location.href).hash.slice(1);
      const hIdx = raw.indexOf('#');
      const innerHash = hIdx >= 0 ? raw.slice(hIdx) : '';
      const main = hIdx >= 0 ? raw.slice(0, hIdx) : raw;
      const qIdx = main.indexOf('?');
      return {
        path: qIdx >= 0 ? main.slice(0, qIdx) : main,
        params: Object.fromEntries(new URLSearchParams(qIdx >= 0 ? main.slice(qIdx + 1) : '')),
        hash: innerHash,
      };
    });
    const waitUpgradeSectionLanded = async (label) => {
      await page.waitForFunction(() => {
        const el = document.getElementById('numbers-panel-upgrade');
        if (!el) return false;
        const ws = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--workspace-h')) || 34;
        const top = el.getBoundingClientRect().top;
        const maxScroll = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
        const nearBottom = maxScroll > 0 && window.scrollY >= maxScroll - 150;
        return (top >= ws - 2 && top <= ws + 34) || (nearBottom && top >= ws - 2 && top < window.innerHeight * 0.75);
      }, null, { timeout: 12000 });
      assert(true, `${label}: Upgrade section lands via legacy ?tab= scroll-once`);
    };
    // Legacy /build/:id/upgrade redirects to Numbers ?tab=upgrade preserving search (target), hash and state.
    await gotoRoute(page, `/build/${MAIN_BUILD.id}/upgrade?target=saved:${UPGRADE_TARGET.id}#smoke-hash`);
    await page.waitForSelector('#numbers-panel-upgrade .upgrade-page');
    await page.waitForTimeout(700);
    const legacyUpgrade = await readUpgradeRoute();
    assert(legacyUpgrade.path === `/build/${MAIN_BUILD.id}/numbers` && legacyUpgrade.params.tab === 'upgrade' && legacyUpgrade.params.target === `saved:${UPGRADE_TARGET.id}` && legacyUpgrade.hash === '#smoke-hash' && (await page.locator('.build-nav-tab.is-active').innerText()).trim() === 'Numbers' && (await page.locator('.numbers-sticky-bar').count()) === 0, `legacy /upgrade redirects to /numbers?tab=upgrade preserving search/target/hash (no jump rail): ${JSON.stringify(legacyUpgrade)}`);
    await waitUpgradeSectionLanded('legacy /upgrade redirect');
    assert((await page.locator('[data-testid="upgrade-step-plan"]').count()) === 1 && norm(await page.locator('[data-testid="upgrade-locked-target"]').innerText()).includes(UPGRADE_TARGET.name), 'target in URL opens directly on Plan & Apply with locked target');
    // Route state survives the legacy redirect (Numbers shows the one-shot route notice from state).
    const stateNotice = 'Upgrade redirect state preserved';
    await page.evaluate(([id, targetId, notice]) => {
      const cur = window.history.state || {};
      window.history.replaceState(
        { ...cur, usr: { notice }, key: 'smoke-upgrade-state', idx: 1 },
        '',
        `#/build/${id}/upgrade?target=saved:${targetId}#state-hash`,
      );
      window.dispatchEvent(new PopStateEvent('popstate'));
    }, [MAIN_BUILD.id, UPGRADE_TARGET.id, stateNotice]);
    await page.waitForFunction(() => /state-hash/.test(location.hash), null, { timeout: 6000 });
    await page.waitForTimeout(600);
    const stateUpgrade = await readUpgradeRoute();
    const stateToast = norm(await page.locator('.numbers-page .toast').innerText().catch(() => ''));
    assert(stateUpgrade.path === `/build/${MAIN_BUILD.id}/numbers` && stateUpgrade.params.tab === 'upgrade' && stateUpgrade.params.target === `saved:${UPGRADE_TARGET.id}` && stateUpgrade.hash === '#state-hash' && stateToast.includes(stateNotice), `legacy /upgrade redirect preserves search/target/hash/state notice: ${JSON.stringify(stateUpgrade)} / ${stateToast}`);
    // Reload restores Upgrade tab + target and stays on Plan & Apply.
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('#numbers-panel-upgrade .upgrade-page');
    await page.waitForTimeout(600);
    const reloadUpgrade = await readUpgradeRoute();
    assert(reloadUpgrade.params.tab === 'upgrade' && reloadUpgrade.params.target === `saved:${UPGRADE_TARGET.id}` && reloadUpgrade.hash === '#state-hash' && (await page.locator('[data-testid="upgrade-step-plan"]').count()) === 1 && (await page.locator('.build-nav-tab.is-active').innerText()).trim() === 'Numbers', `reload restores Upgrade section + target on Plan & Apply: ${JSON.stringify(reloadUpgrade)}`);
    // Target persists through external URL scroll navigation; Upgrade stays mounted inline with state.
    await page.evaluate(([id, targetId]) => {
      window.history.pushState({}, '', `#/build/${id}/numbers?tab=log&target=saved:${targetId}`);
      window.dispatchEvent(new PopStateEvent('popstate'));
    }, [MAIN_BUILD.id, UPGRADE_TARGET.id]);
    await page.waitForFunction(() => /(?:^|[?&])tab=log(?:&|$)/.test(location.hash), null, { timeout: 6000 });
    await page.waitForTimeout(900);
    const switchAway = await readUpgradeRoute();
    assert(switchAway.params.tab === 'log' && switchAway.params.target === `saved:${UPGRADE_TARGET.id}` && (await page.locator('#numbers-panel-upgrade').isVisible()) && (await page.locator('#numbers-panel-upgrade').getAttribute('hidden')) === null && (await page.locator('#numbers-panel-upgrade .upgrade-page').count()) === 1 && (await page.locator('[data-testid="upgrade-step-plan"]').count()) === 1, `changing URL to ?tab=log&target keeps target in URL and leaves Upgrade mounted inline on Plan & Apply: ${JSON.stringify(switchAway)}`);
    await page.evaluate(([id, targetId]) => {
      window.history.pushState({}, '', `#/build/${id}/numbers?tab=upgrade&target=saved:${targetId}`);
      window.dispatchEvent(new PopStateEvent('popstate'));
    }, [MAIN_BUILD.id, UPGRADE_TARGET.id]);
    await page.waitForFunction(() => /(?:^|[?&])tab=upgrade(?:&|$)/.test(location.hash), null, { timeout: 6000 });
    await page.waitForTimeout(700);
    const switchBack = await readUpgradeRoute();
    assert(switchBack.params.tab === 'upgrade' && switchBack.params.target === `saved:${UPGRADE_TARGET.id}` && (await page.locator('[data-testid="upgrade-step-plan"]').count()) === 1 && norm(await page.locator('[data-testid="upgrade-locked-target"]').innerText()).includes(UPGRADE_TARGET.name), `URL back to ?tab=upgrade&target keeps Plan & Apply + target: ${JSON.stringify(switchBack)}`);
    // Back/forward to a previously written Numbers URL restores target; bare /numbers clears target safely to Target step.
    await page.evaluate((id) => {
      window.history.pushState({}, '', `#/build/${id}/numbers`);
      window.dispatchEvent(new PopStateEvent('popstate'));
    }, MAIN_BUILD.id);
    await page.waitForTimeout(800);
    const pushedPlain = await readUpgradeRoute();
    assert(pushedPlain.params.tab === undefined && !pushedPlain.params.target && (await page.locator('[data-testid="upgrade-step-target"]').count()) === 1, `pushed bare /numbers clears target and falls back to the Target step: ${JSON.stringify(pushedPlain)}`);
    await page.evaluate(() => window.history.back());
    await page.waitForFunction(() => /(?:^|[?&])tab=upgrade(?:&|$)/.test(location.hash), null, { timeout: 6000 });
    await page.waitForTimeout(700);
    const backUpgrade = await readUpgradeRoute();
    assert(backUpgrade.params.tab === 'upgrade' && backUpgrade.params.target === `saved:${UPGRADE_TARGET.id}` && (await page.locator('[data-testid="upgrade-step-plan"]').count()) === 1, `browser Back restores previously written Upgrade URL + target on Plan & Apply: ${JSON.stringify(backUpgrade)}`);
    await page.evaluate(() => window.history.forward());
    await page.waitForTimeout(700);
    const forwardPlain = await readUpgradeRoute();
    assert(forwardPlain.params.tab === undefined && !forwardPlain.params.target && (await page.locator('[data-testid="upgrade-step-target"]').count()) === 1, `browser Forward restores bare /numbers on Target step: ${JSON.stringify(forwardPlain)}`);

    // Fresh Upgrade: 2-step Target -> Plan & Apply, no presets/selects, Choose a target empty state.
    await gotoRoute(page, `/build/${MAIN_BUILD.id}/numbers?tab=upgrade`);
    await page.waitForSelector('#numbers-panel-upgrade .upgrade-page');
    await page.waitForTimeout(500);
    const wizardSteps = await page.locator('[data-testid="upgrade-wizard-steps"] .up-wiz-step').evaluateAll((els) => els.map((el) => ({ step: el.getAttribute('data-step'), label: (el.querySelector('span')?.textContent || '').trim(), current: el.getAttribute('aria-current'), disabled: el.disabled })));
    assert(wizardSteps.length === 2 && wizardSteps.map((s) => s.step).join('|') === 'target|plan' && wizardSteps.map((s) => s.label).join('|') === 'Target|Plan & Apply' && wizardSteps[0].current === 'step' && wizardSteps[1].disabled, `Upgrade shows 2 steps Target/Plan & Apply with Target active and Plan disabled: ${JSON.stringify(wizardSteps)}`);
    assert(/Choose a target/.test(norm(await page.locator('.upgrade-page').innerText())) && (await page.locator('#numbers-panel-upgrade select, .upgrade-page .up-preset, .upgrade-page .up-target-tabs').count()) === 0, 'Upgrade starts with Choose a target empty state and no presets/selects/target-tabs until opened');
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
    assert(/Load target/.test(pasteText) && /choose a \.playbook\.json/.test(pasteText) && (await page.locator('[data-testid="upgrade-paste-input"]').getAttribute('aria-label')) === 'Paste share code, import link, or Playbook bundle' && !/Accepts share code|\.atlas\.json|Build JSON/i.test(pasteText), `Paste pane copy/input present (no build JSON, removed helper hint): ${pasteText}`);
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
      const savedTab = page.locator('.up-target-tab', { hasText: /^Saved/ });
      if ((await savedTab.getAttribute('aria-selected')) !== 'true') await savedTab.click();
      await page.waitForSelector('.up-target-option');
      const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const opt = page.locator('.up-target-option').filter({ has: page.locator('strong', { hasText: new RegExp(`^${escaped}$`) }) });
      assert((await opt.count()) === 1, `unique upgrade target option ${name} (${await opt.count()})`);
      await opt.click();
    };
    const goTargetStep = async () => {
      await page.locator('.up-wiz-step[data-step="target"]').click();
      await page.waitForSelector('[data-testid="upgrade-step-target"]');
      await page.waitForTimeout(250);
    };
    const goPlanStep = async () => {
      await page.locator('[data-testid="upgrade-next-plan"]').click();
      await page.waitForSelector('[data-testid="upgrade-step-plan"]');
      // Plan & Apply paints before async evidence: wait for next-best settled (rows or honest empty), impact metrics, no computing placeholders.
      await page.waitForFunction(() => {
        const nb = document.querySelector('[data-testid="upgrade-next-best"]');
        if (!nb || nb.querySelector('.up-wiz-nextbest-computing')) return false;
        const hasRows = !!nb.querySelector('.up-nb-row input[data-proxy-action]');
        const emptyMsg = /No positive simulated score gain|Simulated score gain unavailable/.test(nb.textContent || '');
        return hasRows || emptyMsg;
      }, null, { timeout: 20000 });
      await page.waitForSelector('[data-testid="upgrade-impact"] [data-testid="impact-metrics"]', { timeout: 20000 });
      await page.waitForFunction(() => !document.querySelector('[data-testid="upgrade-step-plan"] [data-computing="true"]') && !document.querySelector('[data-testid="upgrade-impact-computing"], [data-testid="upgrade-next-best-computing"], [data-testid="upgrade-gain-computing"]'), null, { timeout: 20000 });
    };
    // Pick Saved target by exact option name -> Target step summary + Next: Plan & Apply.
    await page.locator('.up-target-tab', { hasText: /^Saved/ }).click();
    await page.waitForSelector('.up-target-option');
    {
      const opt = page.locator('.up-target-option[data-target-key]:not([disabled]):not([aria-disabled="true"])').first();
      await opt.click({ button: 'right' });
      await page.waitForSelector('.ctx-menu[role="menu"]', { timeout: 4000 });
      const targetMenu = norm(await page.locator('.ctx-menu[role="menu"]').first().innerText());
      assert(/Use as target|Target selected/.test(targetMenu) && /Copy target name/.test(targetMenu) && /Copy target spec/.test(targetMenu), `Upgrade target option ContextMenu offers Use as target/Copy target name/Copy target spec: ${targetMenu}`);
      await page.keyboard.press('Escape');
      await page.waitForSelector('.ctx-menu', { state: 'detached', timeout: 3000 });
    }
    await pickTarget(UPGRADE_TARGET.name);
    await page.waitForTimeout(700);
    const pickedRoute = await readUpgradeRoute();
    assert(pickedRoute.params.tab === 'upgrade' && pickedRoute.params.target === `saved:${UPGRADE_TARGET.id}` && (await page.locator('[data-testid="upgrade-step-target"]').count()) === 1, `picking a target stores target=saved:<id> in the URL and stays on Target: ${JSON.stringify(pickedRoute)}`);
    const summary = norm(await page.locator('.up-target-summary').innerText());
    assert(/Saved/i.test(summary) && summary.includes(norm(UPGRADE_TARGET.name)) && /Legal/i.test(summary), `selected target summary shows saved target + legal: ${summary.slice(0, 200)}`);
    assert((await page.locator('.up-preset, .upgrade-page select').count()) === 0 && (await page.locator('[data-testid="upgrade-apply-bar"]').count()) === 0 && (await page.locator('[data-testid="upgrade-next-plan"]').count()) === 1, 'Target step shows Next: Plan & Apply, no Apply bar, no presets/selects');
    assert(/actions? to plan/.test(norm(await page.locator('.up-wiz-target-next').innerText())), 'Target step shows action/field counts and next-step hint');

    // Step 2 Plan & Apply: locked target, unified count, Next best ticks above Changes, impact/diff, group All/None, apply bar.
    await goPlanStep();
    const planStepState = await page.evaluate(() => {
      const nb = document.querySelector('[data-testid="upgrade-next-best"]');
      const ch = document.querySelector('[data-testid="upgrade-changes"]');
      const im = document.querySelector('[data-testid="upgrade-impact"]');
      const df = document.querySelector('[data-testid="upgrade-diff"]');
      const follows = (a, b) => !!(a && b && (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING));
      const vis = (el) => !!el && el.getBoundingClientRect().width > 0 && el.getBoundingClientRect().height > 0;
      const head = document.querySelector('.up-wiz-plan-head');
      const countText = (head?.querySelector('.up-selected-count')?.textContent || '').replace(/\s+/g, ' ').trim();
      const applyText = (document.querySelector('[data-testid="upgrade-apply-primary"]')?.textContent || '').replace(/\s+/g, ' ').trim();
      return {
        nbBeforeChanges: follows(nb, ch),
        changesBeforeImpact: follows(ch, im),
        impactBeforeDiff: follows(im, df),
        nbVisible: vis(nb), changesVisible: vis(ch), impactVisible: vis(im), diffVisible: vis(df),
        countText, applyText,
        headText: (head?.innerText || '').replace(/\s+/g, ' ').trim(),
      };
    });
    assert(planStepState.nbBeforeChanges && planStepState.changesBeforeImpact && planStepState.impactBeforeDiff && planStepState.nbVisible && planStepState.changesVisible && planStepState.impactVisible && planStepState.diffVisible, `Plan & Apply orders Next best ticks above Changes, Projected impact + Before→After open/visible: ${JSON.stringify(planStepState)}`);
    const planStepIndicator = await page.locator('[data-testid="upgrade-wizard-steps"] .up-wiz-step').evaluateAll((els) => els.map((el) => ({ step: el.getAttribute('data-step'), current: el.getAttribute('aria-current'), done: el.classList.contains('is-done'), disabled: el.disabled })));
    assert(planStepIndicator[1].step === 'plan' && planStepIndicator[1].current === 'step' && planStepIndicator[0].done === true && planStepIndicator[0].current === null && planStepIndicator[1].disabled === false, `Plan & Apply step indicator: ${JSON.stringify(planStepIndicator)}`);
    const lockedTargetText = norm(await page.locator('[data-testid="upgrade-locked-target"]').innerText());
    assert(/Saved/i.test(lockedTargetText) && lockedTargetText.includes(UPGRADE_TARGET.name) && /Legal/i.test(lockedTargetText) && /Change target/i.test(lockedTargetText), `Plan step shows locked target strip: ${lockedTargetText.slice(0, 200)}`);
    const planHeadText = planStepState.headText;
    assert(/Plan & Apply/i.test(planHeadText) && /actions selected/i.test(planHeadText) && /Simulated/i.test(planHeadText), `Plan & Apply header shows selected count + Simulated gain: ${planHeadText}`);
    const unifiedMatch = `${planStepState.countText} | ${planStepState.applyText}`.match(/(\d+)\s+of\s+(\d+)\s+actions selected \| Apply\s+(\d+)\s+of\s+(\d+)\s+actions/);
    assert(unifiedMatch && unifiedMatch[1] === unifiedMatch[3] && unifiedMatch[2] === unifiedMatch[4] && Number(unifiedMatch[2]) >= 1, `one unified "X of Y actions" count in header + Apply button: ${planStepState.countText} | ${planStepState.applyText}`);
    const nextBest = page.locator('[data-testid="upgrade-next-best"]');
    const nextBestInfo = await nextBest.evaluate((el) => ({
      text: (el.innerText || '').replace(/\s+/g, ' ').trim(),
      scope: (el.querySelector('[data-testid="upgrade-next-best-scope"]')?.textContent || '').replace(/\s+/g, ' ').trim(),
      scopeInline: (el.querySelector('[data-testid="upgrade-next-best-scope-inline"]')?.textContent || '').replace(/\s+/g, ' ').trim(),
      rows: Array.from(el.querySelectorAll('.up-nb-row')).map((row) => ({
        actionId: row.getAttribute('data-action-id'),
        rank: (row.querySelector('.up-nb-rank')?.textContent || '').trim(),
        name: (row.querySelector('.up-nb-name')?.textContent || '').trim(),
        gainText: (row.querySelector('.up-gain-chip')?.textContent || '').trim(),
        gainAria: row.querySelector('.up-gain-chip')?.getAttribute('aria-label') ?? '',
        simAttr: row.querySelector('.up-gain-chip')?.getAttribute('data-sim') ?? null,
        gainUp: !!row.querySelector('.up-gain-chip.is-up'),
        costs: row.querySelectorAll('.up-nb-cost').length,
        unpriced: row.querySelectorAll('.upgrade-badge-unpriced').length,
        tick: row.querySelectorAll('input[data-proxy-action]').length,
      })),
    }));
    assert(/Next best upgrades/i.test(nextBestInfo.text) && /Simulated/i.test(nextBestInfo.text) && nextBestInfo.rows.length >= 1 && nextBestInfo.rows.length <= 3 && nextBestInfo.rows.every((r, i) => r.rank === String(i + 1) && r.gainText.length > 0 && /^Simulated score gain/.test(r.gainAria) && r.simAttr === 'true' && r.tick === 1) && nextBestInfo.rows.some((r) => r.gainUp) && nextBestInfo.rows.some((r) => r.costs >= 1 || r.unpriced >= 1), `Next best upgrades ranks top 3 as ticks with Simulated cost/gain chips: ${JSON.stringify(nextBestInfo.rows)} | ${nextBestInfo.text.slice(0, 200)}`);
    const scopeMatch = nextBestInfo.scope.match(/^Bounded scan · top (\d+) of (\d+) eligible actions scored \(plan has (\d+) actions\)\.$/);
    assert(scopeMatch && Number(scopeMatch[1]) <= 24 && Number(scopeMatch[1]) === 24 && Number(scopeMatch[2]) > 24 && Number(scopeMatch[3]) >= Number(scopeMatch[2]) && new RegExp(`^(?:· \\s*)?24 of ${scopeMatch[2]} eligible scored$`).test(nextBestInfo.scopeInline), `Next best scan is honestly bounded with scope note: ${nextBestInfo.scope} / inline=${nextBestInfo.scopeInline}`);
    // Next-best rows expose ContextMenu (Check/Uncheck action, Reveal in Changes, Copy action name).
    await nextBest.locator('.up-nb-row[data-action-id]').first().click({ button: 'right' });
    await page.waitForSelector('.ctx-menu[role="menu"]', { timeout: 4000 });
    const nbMenu = norm(await page.locator('.ctx-menu[role="menu"]').first().innerText());
    assert(/(Check|Uncheck) action/.test(nbMenu) && /Reveal in Changes/.test(nbMenu) && /Copy action name/.test(nbMenu), `Next-best row ContextMenu offers Check/Uncheck, Reveal in Changes, Copy action name: ${nbMenu}`);
    await page.keyboard.press('Escape');
    await page.waitForSelector('.ctx-menu', { state: 'detached', timeout: 3000 });
    // Next-best tick toggles action selection + persists to remembered ticks store.
    const nbTick = nextBest.locator('input[data-proxy-action]').first();
    const nbTickId = await nbTick.getAttribute('data-proxy-action');
    const nbWasChecked = await nbTick.isChecked();
    await nbTick.click();
    await page.waitForTimeout(250);
    const nbTicksStore = await readStorageJson(page, `atlas.numbers.ticks.${MAIN_BUILD.id}.v1`);
    assert(nbTicksStore && nbTicksStore.upgradeTargetKey === `saved:${UPGRADE_TARGET.id}` && Array.isArray(nbTicksStore.upgradeSelected) && nbTicksStore.upgradeSelected.includes(nbTickId) === !nbWasChecked, `Next-best tick toggles selection and saves it scoped to the target in atlas.numbers.ticks.<id>.v1: ${JSON.stringify({ id: nbTickId, was: nbWasChecked, stored: nbTicksStore && { target: nbTicksStore.upgradeTargetKey, has: nbTicksStore.upgradeSelected?.includes(nbTickId) } })}`);
    await nbTick.click();
    await page.waitForTimeout(250);
    const changesSection = page.locator('[data-testid="upgrade-changes"]');
    const changesInfo = await changesSection.evaluate((el) => ({
      text: (el.innerText || '').replace(/\s+/g, ' ').trim(),
      rows: Array.from(el.querySelectorAll('.upgrade-action')).map((row) => ({
        id: row.getAttribute('data-action-id'),
        gain: row.querySelectorAll('.up-gain-chip').length,
        gainAria: (row.querySelector('.up-gain-chip')?.getAttribute('aria-label') || ''),
        gainSim: row.querySelector('.up-gain-chip')?.getAttribute('data-sim') ?? null,
        cost: row.querySelectorAll('.upgrade-action-chip').length,
        unpriced: row.querySelectorAll('.upgrade-badge-unpriced').length,
      })),
      slotFilters: Array.from(el.querySelectorAll('[data-action-slot-filter]')).map((b) => b.getAttribute('data-action-slot-filter')),
      groupAlls: Array.from(el.querySelectorAll('[data-testid^="group-all-"]')).map((b) => b.getAttribute('data-testid')),
      groupNones: Array.from(el.querySelectorAll('[data-testid^="group-none-"]')).map((b) => b.getAttribute('data-testid')),
    }));
    assert(/Changes/i.test(changesInfo.text) && /Simulated/i.test(changesInfo.text) && changesInfo.rows.length >= 1 && changesInfo.rows.every((r) => r.gain <= 1) && changesInfo.rows.filter((r) => r.gain === 1).every((r) => /^Simulated score gain/.test(r.gainAria) && r.gainSim === 'true') && changesInfo.rows.some((r) => r.gain === 1), `Changes rows show Simulated gain chips only on scored bounded candidates: ${JSON.stringify(changesInfo.rows.slice(0, 6))}`);
    // Changes action row ContextMenu (Check/Uncheck action, group expand/collapse, Copy action name).
    await changesSection.locator('.upgrade-action[data-action-id]').first().click({ button: 'right' });
    await page.waitForSelector('.ctx-menu[role="menu"]', { timeout: 4000 });
    const actionMenu = norm(await page.locator('.ctx-menu[role="menu"]').first().innerText());
    assert(/(Check|Uncheck) action/.test(actionMenu) && /(Expand|Collapse) /.test(actionMenu) && /Copy action name/.test(actionMenu), `Changes action row ContextMenu offers Check/Uncheck, group expand/collapse, Copy action name: ${actionMenu}`);
    await page.keyboard.press('Escape');
    await page.waitForSelector('.ctx-menu', { state: 'detached', timeout: 3000 });
    assert((await changesSection.locator('input[aria-label="Search upgrade actions"]').count()) === 1 && changesInfo.slotFilters.length >= 2 && changesInfo.slotFilters[0] === 'all' && (await changesSection.locator('select').count()) === 0, `Changes toolbar exposes action search + section filter ticks (no select): ${changesInfo.slotFilters.join(', ')}`);
    assert(changesInfo.groupAlls.length >= 1 && changesInfo.groupNones.length === changesInfo.groupAlls.length, `per-group All/None controls replace plan presets (${changesInfo.groupAlls.length} groups)`);
    const changesRowCount = changesInfo.rows.length;
    await changesSection.locator('input[aria-label="Search upgrade actions"]').fill('zzz-no-such-action-zzz');
    await page.waitForTimeout(200);
    assert((await changesSection.locator('.up-empty-filter').count()) === 1 && (await changesSection.locator('.upgrade-action').count()) === 0, 'Changes action search filters rows with empty state');
    await changesSection.locator('.up-action-search-clear').click();
    await page.waitForTimeout(200);
    assert((await changesSection.locator('.upgrade-action').count()) === changesRowCount, 'clearing action search restores Changes rows');
    // Section filter tick narrows the visible changes.
    const firstSlotFilter = changesInfo.slotFilters[1];
    await changesSection.locator(`[data-action-slot-filter="${firstSlotFilter}"]`).click();
    await page.waitForTimeout(200);
    const filteredChanges = await changesSection.locator('.upgrade-action').count();
    assert(filteredChanges <= changesRowCount && norm(await changesSection.locator('.up-section-count').innerText()).includes('of'), `section filter tick narrows Changes rows (${filteredChanges} of ${changesRowCount})`);
    await changesSection.locator('[data-action-slot-filter="all"]').click();
    await page.waitForTimeout(200);
    assert((await changesSection.locator('.upgrade-action').count()) === changesRowCount, 'All sections filter restores every Change row');

    const sticky = page.locator('[data-testid="upgrade-apply-bar"]');
    const applyBtnText = norm(await page.locator('[data-testid="upgrade-apply-primary"]').innerText());
    assert((await sticky.count()) === 1 && /^Apply \d+ of \d+ actions$/.test(applyBtnText), `Apply bar shows unified Apply X of Y actions: ${applyBtnText}`);
    assert((await page.locator('.up-sticky-destructive').count()) === 0, 'default selection includes zero destructive actions');
    const diff = page.locator('[data-testid="upgrade-diff"]');
    assert((await diff.count()) === 1 && /Before\s*→\s*After/i.test(norm(await diff.locator('.up-section-title').innerText())) && (await page.locator('[data-testid="diff-summary"]').innerText()).length > 0, `Before→After diff renders summary: ${norm(await diff.locator('.up-section-title').innerText())}`);
    assert((await page.locator('.up-changes .upgrade-action').count()) >= 1, 'Changes list shows upgrade actions');
    const impact = page.locator('[data-testid="upgrade-impact"]');
    const impactText = norm(await impact.innerText());
    assert((await impact.count()) === 1 && /Projected impact/i.test(impactText) && /Benchmark gear/i.test(impactText) && /Lv 100/.test(impactText) && /20 turns/.test(impactText) && /Benchmark score/i.test(impactText) && /Target vs current/i.test(impactText) && /Training Dummy benchmark/i.test(impactText) && /Enemy attack benchmark/i.test(impactText), `Upgrade Projected impact renders benchmark score/metrics/diff + proof cards: ${impactText.slice(0, 200)}`);
    const upgradeProse = `${norm(await page.locator('.upgrade-page').innerText())} ${await page.locator('.up-impact-score-track').getAttribute('aria-label') || ''}`;
    assert(!/coverage not scored|Normalized 0–100 benchmark using optimizer weights|Accepts share code, share link/i.test(upgradeProse), 'Upgrade drops removed stat/math prose and paste hint');
    assert((await impact.locator('[data-testid="impact-metrics"] .up-impact-row').count()) >= 3 && (await impact.locator('.up-impact-delta').count()) >= 1 && (await impact.locator('.up-impact-kind-row').count()) >= 1, 'Projected impact shows before/after metric bars, deltas and target-vs-current kind rows');
    // Changes action groups: single Collapse all/Expand all control; diff groups start collapsed and expand per group.
    const collapseAll = page.locator('[data-testid="action-groups-toggle"]');
    assert((await collapseAll.count()) === 1 && (await page.locator('.up-changes .up-group[data-open="true"]').count()) >= 1 && norm(await collapseAll.innerText()) === 'Collapse all', 'Changes shows single Collapse all control with default first group expanded');
    await collapseAll.click();
    await page.waitForTimeout(150);
    assert(norm(await collapseAll.innerText()) === 'Expand all' && (await page.locator('.up-changes .up-group[data-open="true"]').count()) === 0, 'single control collapses all Changes action groups');
    await collapseAll.click();
    await page.waitForTimeout(150);
    assert(norm(await collapseAll.innerText()) === 'Collapse all' && (await page.locator('.up-changes .up-group[data-open="true"]').count()) >= 1, 'single control expands all Changes action groups');
    const allChangesChips = await page.locator('.up-changes .upgrade-action').evaluateAll((rows) => rows.map((row) => ({
      gain: row.querySelectorAll('.up-gain-chip').length,
      gainAria: (row.querySelector('.up-gain-chip')?.getAttribute('aria-label') || ''),
      gainSim: row.querySelector('.up-gain-chip')?.getAttribute('data-sim') ?? null,
      cost: row.querySelectorAll('.upgrade-action-chip').length,
      unpriced: row.querySelectorAll('.upgrade-badge-unpriced').length,
    })));
    const gainRows = allChangesChips.filter((r) => r.gain === 1);
    assert(allChangesChips.length >= changesRowCount && allChangesChips.every((r) => r.gain <= 1) && gainRows.length >= 1 && gainRows.length <= 24 && gainRows.length < allChangesChips.length && gainRows.every((r) => /^Simulated score gain(?: unavailable| )/.test(r.gainAria)) && gainRows.some((r) => r.gainSim === 'true') && allChangesChips.some((r) => r.cost >= 1 || r.unpriced >= 1), `all expanded Changes rows show gain chips only for the bounded ≤24 candidates (no fabricated gains elsewhere) + cost/unpriced chips exist: gains=${gainRows.length}/${allChangesChips.length} ${JSON.stringify(allChangesChips.slice(0, 4))}`);
    assert((await page.locator('.up-diff-groups .up-diff-group').count()) >= 1 && (await page.locator('.up-diff-group .up-diff-fields').count()) === 0, 'diff groups start collapsed by default');
    const firstDiffHead = page.locator('.up-diff-groups .up-diff-group .up-diff-group-head').first();
    const firstDiffGroup = page.locator('.up-diff-groups .up-diff-group').first();
    await firstDiffHead.click();
    await page.waitForTimeout(150);
    assert((await firstDiffHead.getAttribute('aria-expanded')) === 'true' && (await firstDiffGroup.locator('.up-diff-fields .up-diff-field').count()) >= 1, 'expanding a diff group reveals its inline fields');
    await firstDiffHead.click();
    await page.waitForTimeout(150);
    assert((await firstDiffHead.getAttribute('aria-expanded')) === 'false' && (await firstDiffGroup.locator('.up-diff-fields').count()) === 0, 'diff group collapses again');
    // Per-group All/None ticks update the unified count; group None keeps prerequisites legal (auto ticks may remain).
    const firstGroupAll = changesSection.locator('[data-testid^="group-all-"]').first();
    const groupId = (await firstGroupAll.getAttribute('data-testid') || '').replace(/^group-all-/, '');
    const groupNone = changesSection.locator(`[data-testid="group-none-${groupId}"]`);
    const groupCountBefore = norm(await changesSection.locator(`[data-testid="group-count-${groupId}"]`).innerText());
    await groupNone.click();
    await page.waitForTimeout(250);
    const afterNone = await page.evaluate((gid) => ({
      sel: (document.querySelector('.up-wiz-plan-head .up-selected-count')?.textContent || '').replace(/\s+/g, ' ').trim(),
      apply: (document.querySelector('[data-testid="upgrade-apply-primary"]')?.textContent || '').replace(/\s+/g, ' ').trim(),
      disabled: !!document.querySelector('[data-testid="upgrade-apply-primary"]')?.disabled,
      group: (document.querySelector(`[data-testid="group-count-${gid}"]`)?.textContent || '').trim(),
    }), groupId);
    await firstGroupAll.click();
    await page.waitForTimeout(250);
    const afterAll = await page.evaluate((gid) => ({
      sel: (document.querySelector('.up-wiz-plan-head .up-selected-count')?.textContent || '').replace(/\s+/g, ' ').trim(),
      apply: (document.querySelector('[data-testid="upgrade-apply-primary"]')?.textContent || '').replace(/\s+/g, ' ').trim(),
      group: (document.querySelector(`[data-testid="group-count-${gid}"]`)?.textContent || '').trim(),
    }), groupId);
    const parseUnified = (selText, applyText) => {
      const a = selText.match(/(\d+)\s+of\s+(\d+)\s+actions selected/);
      const b = applyText.match(/^Apply\s+(\d+)\s+of\s+(\d+)\s+actions$/);
      return a && b && a[1] === b[1] && a[2] === b[2] ? { x: Number(a[1]), y: Number(a[2]) } : null;
    };
    const noneUnified = parseUnified(afterNone.sel, afterNone.apply);
    const allUnified = parseUnified(afterAll.sel, afterAll.apply);
    assert(groupCountBefore.includes('/') && noneUnified && allUnified && noneUnified.x <= allUnified.x && allUnified.x <= allUnified.y && afterAll.group.includes('/'), `group None/All ticks drive the unified X of Y count + Apply label (group ${groupId} ${groupCountBefore} → ${afterNone.group} → ${afterAll.group}): ${JSON.stringify({ none: afterNone, all: afterAll })}`);
    // Save as new build shortcut should create a new copy without mutating original.
    const beforeBuilds = (await readStoredBuilds(page)).length;
    await page.locator('.upgrade-save-new').click();
    await page.waitForSelector('.wb-head', { timeout: 8000 });
    await page.waitForTimeout(500);
    const afterBuilds = await readStoredBuilds(page);
    assert(afterBuilds.length === beforeBuilds + 1, 'Save as new build adds a copy');
    assert(afterBuilds.find((b) => b.id === MAIN_BUILD.id)?.name === MAIN_BUILD.name, 'original build untouched by Save as new build');
    // Apply safe selection: return to Plan & Apply and apply + undo.
    await gotoRoute(page, `/build/${MAIN_BUILD.id}/numbers?tab=upgrade`);
    await page.waitForSelector('#numbers-panel-upgrade .upgrade-page');
    await page.waitForTimeout(450);
    await pickTarget(UPGRADE_TARGET.name);
    await page.waitForTimeout(650);
    await goPlanStep();
    const applyBtn = page.locator('[data-testid="upgrade-apply-bar"] [data-testid="upgrade-apply-primary"]');
    await applyBtn.click();
    await page.waitForSelector('[data-testid="applied-banner"]', { timeout: 6000 });
    const banner = norm(await page.locator('[data-testid="applied-banner"]').innerText());
    assert(/Applied \d+ action/i.test(banner), `apply shows applied banner: ${banner.slice(0, 180)}`);
    assert((await page.locator('.upgrade-notice-undo').count()) === 1, 'applied banner offers single Undo');
    await page.locator('.upgrade-notice-undo').click();
    await page.waitForTimeout(350);
    assert(/Last upgrade undone/.test(norm(await page.locator('[data-testid="applied-banner"]').innerText())), 'Undo restores previous build');

    // Reached target: tick every group All, apply, land on the target proof panel.
    await goTargetStep();
    await pickTarget(REACHED_TARGET.name);
    await page.waitForTimeout(650);
    await goPlanStep();
    const groupAllButtons = page.locator('[data-testid="upgrade-changes"] [data-testid^="group-all-"]');
    const groupAllCount = await groupAllButtons.count();
    for (let i = 0; i < groupAllCount; i += 1) {
      const groupBtn = page.locator('[data-testid="upgrade-changes"] [data-testid^="group-all-"]').nth(i);
      if (await groupBtn.count()) await groupBtn.click();
      await page.waitForTimeout(80);
    }
    await page.waitForTimeout(300);
    const allSelectedText = await page.evaluate(() => ({
      sel: (document.querySelector('.up-wiz-plan-head .up-selected-count')?.textContent || '').replace(/\s+/g, ' ').trim(),
      apply: (document.querySelector('[data-testid="upgrade-apply-primary"]')?.textContent || '').replace(/\s+/g, ' ').trim(),
    }));
    const allParsed = parseUnified(allSelectedText.sel, allSelectedText.apply);
    assert(allParsed && allParsed.x === allParsed.y && allParsed.y >= 1, `All groups selects every upgrade action (X of Y unified): ${JSON.stringify(allSelectedText)}`);
    await page.locator('[data-testid="upgrade-apply-primary"]').click();
    await page.waitForTimeout(400);
    if (await page.locator('.upgrade-confirm-apply').count()) {
      await page.locator('.upgrade-confirm-apply').click();
    }
    await page.waitForSelector('[data-testid="on-target-panel"]', { timeout: 6000 });
    await page.waitForSelector('[data-testid="reached-benchmark-snapshot"]', { timeout: 15000 });
    const reached = page.locator('[data-testid="on-target-panel"]');
    const reachedText = norm(await reached.innerText());
    assert(norm(await page.locator('[data-testid="target-reached-headline"]').innerText()) === `Target reached — matches ${REACHED_TARGET.name}`, `target-reached headline: ${norm(await page.locator('[data-testid="target-reached-headline"]').innerText())}`);
    assert(/0 differences across 7 sections · snapshot Jun 5, 2026/.test(norm(await page.locator('[data-testid="target-reached-proof"]').innerText())), `target-reached proof line: ${norm(await page.locator('[data-testid="target-reached-proof"]').innerText())}`);
    assert((await reached.locator('.up-reached-action').count()) === 4 && /Run Optimize on this build/.test(reachedText) && /Compare with target/.test(reachedText) && /Choose another target/.test(reachedText) && /Save as new build/.test(reachedText), `target-reached actions: ${reachedText.slice(0, 260)}`);
    assert((await page.locator('[data-testid="target-reached-optimize"]').getAttribute('href')) === `#/build/${MAIN_BUILD.id}/numbers?tab=optimize` && (await page.locator('[data-testid="target-reached-compare"]').getAttribute('href')) === `#/build/${MAIN_BUILD.id}/compare`, 'target-reached Optimize/Compare links point to build routes (Optimize = Numbers section)');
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
    await goTargetStep();
    await pickTarget(SAME_TARGET.name);
    await page.waitForTimeout(650);
    await page.waitForSelector('[data-testid="on-target-panel"]');
    await page.waitForSelector('[data-testid="reached-benchmark-snapshot"]', { timeout: 15000 });
    assert(norm(await page.locator('[data-testid="target-reached-headline"]').innerText()) === `Already matches ${SAME_TARGET.name}`, `already-matches headline: ${norm(await page.locator('[data-testid="target-reached-headline"]').innerText())}`);
    assert(/0 differences across 7 sections · snapshot Jun 6, 2026/.test(norm(await page.locator('[data-testid="target-reached-proof"]').innerText())), `already-matches proof line: ${norm(await page.locator('[data-testid="target-reached-proof"]').innerText())}`);
    assert((await page.locator('.up-reached-action').count()) === 4 && (await page.locator('[data-testid="applied-banner"]').count()) === 0 && (await page.locator('[data-testid="reached-view-changes"]').count()) === 0 && (await page.locator('[data-testid="applied-view-changes"]').count()) === 0, 'Already matches shows next-step actions only (no applied banner/View what changed)');
    await assertNoStaleCopy(page, 'Upgrade');
    await assertNoNativeTitles(page, 'Upgrade');
    await assertFontFloor(page, 'Upgrade');
    await shot(page, '16-upgrade-desktop', false);

    // Invalid / self / pasted / bogus URL target keys fall back to Target step and clear target=.
    for (const badTarget of [`saved:missing-build-id`, `saved:${MAIN_BUILD.id}`, 'pasted:build_smoke_upgrade_target', 'bogus']) {
      await gotoRoute(page, `/build/${MAIN_BUILD.id}/numbers?tab=upgrade&target=${encodeURIComponent(badTarget)}`);
      await page.waitForSelector('#numbers-panel-upgrade .upgrade-page');
      await page.waitForFunction(() => !/[?&]target=/.test(location.hash), null, { timeout: 6000 });
      await page.waitForTimeout(350);
      const badRoute = await readUpgradeRoute();
      const badText = norm(await page.locator('#numbers-panel-upgrade').innerText());
      assert(badRoute.params.tab === 'upgrade' && !badRoute.params.target && (await page.locator('[data-testid="upgrade-step-target"]').count()) === 1 && /Choose a target/.test(badText) && (await page.locator('[data-testid="upgrade-locked-target"]').count()) === 0, `invalid target "${badTarget}" falls back safely to Target step + clears URL: ${JSON.stringify(badRoute)}`);
    }
    ok('Upgrade main v5.2 async: embedded inline in one-page Numbers (no jump rail; Upgrade section visible), legacy /upgrade redirect to /numbers?tab=upgrade preserving search/target/hash/state + scroll-once landing, target=saved:<id> URL + memory + reload + external URL/back-forward persistence, 2-step Target → Plan & Apply wizard (no presets/selects), Plan & Apply paints and waits for async evidence (impact-metrics + next-best tick, no data-computing placeholders), Next best upgrades top-3 as ticks (Simulated score gain + cost/unpriced chips; tick saves scoped selection in atlas.numbers.ticks.<id>.v1) with bounded scope note "Bounded scan · top 24 of N eligible actions scored (plan has M actions)", Next-best/target/action row ContextMenus, Changes search + section filter ticks + candidate-aware Simulated gain chips only for ≤24 scored candidates + cost/unpriced chips + single Collapse/Expand all + per-group All/None ticks updating one unified "X of Y actions" count + Apply label, Projected impact + Before→After open (collapsed diff groups expand inline), default selection 0 destructive, empty target state, target combobox Saved/Shared/Paste, self target "This build — current" disabled, Paste pane + invalid error, Save as new build adds copy leaving original untouched, Apply banner + single Undo, All-groups reached target proof ("Target reached — matches …" + 0 differences + 4 next-step actions + collapsed View what changed) waiting on reached-benchmark-snapshot (no fixed delay), Already matches proof, invalid/self/pasted URL targets fall back safely, no old On target copy, 0 native titles, 11px floor');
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
    await gotoRoute(page, `/build/${MAIN_BUILD.id}/numbers?tab=optimize`);
    await page.waitForSelector('.numbers-page #numbers-panel-optimize .optimize-page', { timeout: 15000 });
    await page.waitForTimeout(600);
    assert((await page.locator('.build-nav-tab').allInnerTexts()).map(norm).join('|') === 'Sheet|Numbers|Playbook|Acquisition' && (await page.locator('.build-nav-tab.is-active').innerText()).trim() === 'Numbers' && (await page.locator('#numbers-panel-optimize').isVisible()) && (await page.locator('.numbers-sticky-bar, .numbers-jump-rail, .numbers-page [role="tablist"], .numbers-page select, .opt-preset-card').count()) === 0, 'Optimize direct load renders inline in the one-page Numbers Observatory (Numbers workspace nav active, no jump rail/tablist/selects/presets)');
    const runbar = norm(await page.locator('.opt-runbar').innerText());
    assert(/Optimize/i.test(runbar) && /8 goal weights/.test(runbar) && /All creatures/.test(runbar) && /Run optimizer/.test(runbar), `runbar shows goal weights/pool/Run: ${runbar.slice(0, 180)}`);
    const poolCard = norm(await page.locator('.opt-pool-card').innerText());
    assert(/All creatures/.test(poolCard) && /1,362 eligible/.test(poolCard) && /Artifact, Nether & gems · Optimize freely/.test(poolCard), `pool card reflects default pool + loadout policy: ${poolCard}`);
    const configText = norm(await page.locator('.opt-config').innerText());
    assert(/Goal weights/i.test(configText) && /Candidate pool/i.test(configText) && /What may change/i.test(configText) && /Scoring policies/i.test(configText), 'config exposes Goal weights/Pool/What may change/Scoring sections');
    const goalRows = await page.locator('.opt-goal-section [data-goal-weight]').evaluateAll((els) => els.map((el) => ({ id: el.getAttribute('data-goal-weight'), cells: el.querySelectorAll('[data-weight-cell]').length, slider: el.querySelectorAll('[data-weight-slider]').length })));
    assert(goalRows.length === 8 && goalRows.every((r) => r.cells === 11 && r.slider === 1) && (await page.locator('.opt-preset-card').count()) === 0, `Goal weights use 8 rows of 0–10 tick cells + fine sliders (no goal presets): ${JSON.stringify(goalRows)}`);
    // Tick cell <-> fine slider sync + remembered ticks local store.
    const optTicksKey = `atlas.numbers.ticks.${MAIN_BUILD.id}.v1`;
    await page.locator('.opt-goal-section [data-weight-cell="damage:10"]').click();
    await page.waitForTimeout(200);
    assert((await page.locator('.opt-goal-section [data-weight-slider="damage"]').inputValue()) === '10' && (await page.locator('.opt-goal-section [data-weight-value="damage"]').innerText()).trim() === '10', 'clicking a goal weight tick cell syncs the fine slider + value');
    await page.locator('.opt-goal-section [data-weight-slider="damage"]').fill('4');
    await page.waitForTimeout(200);
    assert((await page.locator('.opt-goal-section [data-weight-cell="damage:4"]').getAttribute('aria-pressed')) === 'true' && (await page.locator('.opt-goal-section [data-weight-value="damage"]').innerText()).trim() === '4', 'dragging the fine slider updates the synced tick cell');
    const optTicksInitial = await readStorageJson(page, optTicksKey);
    assert(optTicksInitial && optTicksInitial.goals?.damage === 4 && /Remembered for this build · saved locally/.test(norm(await page.locator('.opt-runbar [data-numbers-remember]').innerText())), 'goal weight ticks persist to atlas.numbers.ticks.<buildId>.v1 + runbar remembered chip');
    assert((await page.locator('.opt-moves input').count()) === 9 && (await page.locator('.opt-moves input:checked').count()) === 0 && norm(await page.locator('.opt-moves-section .opt-sec-badge').innerText()) === '0/9', 'all 9 move groups start off (0/9) by default');

    // Advanced setup: opens/closes, Simulation snapshot, gear policy ticks, Planning caps single-choice ticks, Config reset.
    const advanced = page.locator('details.opt-advanced');
    assert(!(await advanced.evaluate((el) => el.open)), 'Advanced setup starts collapsed');
    await page.locator('details.opt-advanced > summary').click();
    await page.waitForTimeout(250);
    assert(await advanced.evaluate((el) => el.open), 'Advanced setup opens from its summary');
    const advText = norm(await advanced.innerText());
    assert(/Simulation snapshot/i.test(advText) && /Artifact, Nether & gems policy/i.test(advText) && /Planning caps · stage envelope/i.test(advText) && /Config & session results/i.test(advText), 'Advanced setup exposes snapshot/loadout/planning-caps/config sections');
    assert(!/saved results/i.test(advText) && /Clear results & pins/.test(advText) && /results last for this tab session only/i.test(advText), `Advanced setup describes session-only results + Clear results & pins: ${advText.slice(-220)}`);
    assert((await advanced.locator('input[aria-label="Turn horizon"]').inputValue()) === '20', 'Optimize local snapshot starts at default 20 turns');
    const stageCaps = advanced.locator('[data-stage-caps] [data-stage-cap]');
    const stageCapIds = await stageCaps.evaluateAll((els) => els.map((el) => el.getAttribute('data-stage-cap')));
    assert(stageCapIds.join('|') === 'none|early|mid|late|gate|endgame' && (await advanced.locator('[data-stage-cap="none"]').isChecked()) && (await advanced.locator('[data-stage-caps] input:checked').count()) === 1, `planning caps are 6 single-choice ticks with None default: ${stageCapIds.join(', ')}`);
    assert(/None — uncapped planning/.test(norm(await page.locator('.opt-caps-line').innerText())), 'caps line reports None — uncapped planning by default');
    const gearTicks = await advanced.locator('[aria-label="Artifact, Nether & gems policy"] .opt-tk-main strong').allInnerTexts();
    assert(gearTicks.map(norm).join('|') === 'Optimize freely|Upgrade existing|Keep existing' && (await advanced.locator('[data-opt-tick="gear:free"]').isChecked()), `gear policy tick group labels + free default: ${gearTicks.map(norm).join(' | ')}`);
    await advanced.locator('[data-opt-tick="gear:upgrade"]').check();
    await advanced.locator('[data-stage-cap="early"]').check();
    await page.waitForTimeout(300);
    assert((await advanced.locator('[data-stage-caps] input:checked').count()) === 1 && (await advanced.locator('[data-stage-cap="early"]').isChecked()) && !(await advanced.locator('[data-stage-cap="none"]').isChecked()), 'planning caps stay single-choice (early replaces none)');
    assert(/Active planning cap:/i.test(norm(await page.locator('.opt-caps-line').innerText())) && /Early/.test(norm(await page.locator('.opt-caps-line').innerText())), 'selecting a planning cap shows the active cap line');
    const perBuildConfig = await readStorageJson(page, `atlas.optimize.config.build.${MAIN_BUILD.id}.v1`);
    const optTicksAfter = await readStorageJson(page, optTicksKey);
    assert(perBuildConfig && perBuildConfig.gearPolicy === 'upgrade' && perBuildConfig.stageId === 'early' && optTicksAfter && optTicksAfter.stageId === 'early', 'Optimize saves per-build config override + planning cap in remembered ticks');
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
        jobsTrigger: (() => { const b = document.querySelector('.topbar-jobs-trigger'); return b ? { text: (b.innerText || '').replace(/\s+/g, ' ').trim(), aria: b.getAttribute('aria-label') || '' } : null; })(),
        rightTools: document.querySelectorAll('.topbar-tools-right .topbar-tool').length,
        saveChip: document.querySelectorAll('.topbar-save-chip').length,
      };
    });
    assert(optLayout.children.join('|') === 'opt-config|opt-main' && optLayout.cfg.w >= 240 && optLayout.cfg.w <= 340 && optLayout.main.w > optLayout.cfg.w + 300 && optLayout.main.x > optLayout.cfg.x + optLayout.cfg.w - 5, `Optimize layout uses left config rail + main showcase/results column: ${JSON.stringify(optLayout)}`);
    assert(optLayout.strip === 0 && !optLayout.legacyPad && optLayout.playback === 0, `Optimize has no bottom job strip, body padding or playback controls: ${JSON.stringify({ strip: optLayout.strip, legacyPad: optLayout.legacyPad, playback: optLayout.playback })}`);
    assert(optLayout.jobsTrigger === null && (await page.locator('.topbar-jobs-trigger').count()) === 0 && optLayout.rightTools === 3 && optLayout.saveChip === 1, `topbar Jobs chip is removed on Optimize; single Saved chip + 3 right tools remain: ${JSON.stringify({ jobs: optLayout.jobsTrigger, rightTools: optLayout.rightTools, saveChip: optLayout.saveChip })}`);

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
        toastSlot: !!document.querySelector('#opt-job-toast-slot'),
        fixedToast: document.querySelectorAll('.opt-job-toast.is-fixed').length,
      };
    });
    assert(live.ariaHidden === 'true' && live.mode === 'live' && live.tiles === 6 && live.bays === 1 && live.lanes === 4 && live.controls === 0 && live.progressBtns.join('|') === 'Cancel search' && live.bar && Number(live.bar.now) >= 0 && Number(live.bar.now) <= 100, `live-only Optimize stage shows real progress: single 3x2 party bay, 4 lanes, only Cancel search, no playback controls: ${JSON.stringify(live)}`);
    assert(live.slot.x >= live.main.x - 2 && live.slot.w >= live.main.w - 80 && live.slot.y >= live.main.y - 2 && live.overflow <= 0 && live.toastSlot && live.fixedToast === 0, `live showcase fills main column beside left rail + reserved toast slot (no fixed toast while on Optimize): ${JSON.stringify({ slot: live.slot, main: live.main, overflow: live.overflow })}`);
    // Cancel the active optimizer job from the Optimize progress UI (no topbar Jobs popover).
    await page.locator('.opt-progress-actions button', { hasText: 'Cancel search' }).click();
    await page.waitForSelector('.opt-progress', { state: 'detached', timeout: 8000 });
    await page.waitForTimeout(400);
    assert(/Optimization cancelled\./.test(norm(await page.locator('.optimize-page .toast').innerText().catch(() => ''))) && (await page.locator('.opt-error').count()) === 0, 'Cancel search stops the active job and shows the inline cancelled notice without an error');
    assert(/Run optimizer/i.test(norm(await page.locator('.opt-run-btn').innerText())) && !(await page.locator('.opt-run-btn').isDisabled()), 'Run optimizer returns enabled after cancel');

    // Second build defaults All creatures + cancel from the Optimize progress UI.
    await gotoRoute(page, `/build/${ALPHA_BUILD.id}/numbers?tab=optimize`);
    await page.waitForSelector('#numbers-panel-optimize .optimize-page', { timeout: 15000 });
    await page.waitForTimeout(500);
    assert((await page.locator('.opt-pool-card').innerText()).includes('All creatures'), 'ALPHA optimize defaults to All creatures pool');
    await page.locator('.opt-moves-section .opt-mini-actions button', { hasText: /^All$/ }).click();
    await page.waitForTimeout(150);
    await page.locator('.opt-run-btn').click();
    await page.waitForSelector('.opt-progress', { timeout: 8000 });
    await page.waitForTimeout(300);
    const activeCancel = page.locator('.opt-progress-actions button', { hasText: 'Cancel search' });
    assert((await activeCancel.count()) === 1, 'Optimize progress UI exposes Cancel search for the active job');
    await activeCancel.click();
    await page.waitForSelector('.opt-progress', { state: 'detached', timeout: 8000 });
    await page.waitForTimeout(250);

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
    assert(resultActions.length === 3 && /^Save copy(?: anyway)?$/.test(resultActions[0]) && resultActions[1] === 'Save & Compare' && resultActions[2] === 'Pin candidate', `result header actions trimmed to Save copy / Save & Compare / Pin candidate (no Export/build JSON): ${resultActions.join(' | ')}`);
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
    assert((await doneToast.count()) === 1 && /Optimization complete/i.test(norm(await doneToast.innerText())) && /Open results/.test(norm(await doneToast.innerText())) && (await page.locator('.opt-job-toast.is-fixed').count()) === 0, 'done toast renders inline in reserved Optimize slot and the fixed toast is suppressed on the Optimize sub-tab');
    assert((await doneToast.locator('.opt-job-toast-open').getAttribute('href')) === `#/build/${ALPHA_BUILD.id}/numbers?tab=optimize`, `inline done toast Open results links to Numbers Optimize tab: ${await doneToast.locator('.opt-job-toast-open').getAttribute('href')}`);
    assert((await page.locator('.topbar-jobs-trigger, #topbar-jobs-pop').count()) === 0 && (await page.locator('.opt-job-toast.is-fixed').count()) === 0, 'no topbar Jobs trigger/popover or fixed toast on Optimize');
    await assertNoStaleCopy(page, 'Optimize');
    await assertNoNativeTitles(page, 'Optimize');
    await assertFontFloor(page, 'Optimize');
    await shot(page, '15-optimize-desktop', false);

    // v4.6 session-only results: no atlas.optimize.result.* keys in localStorage/IndexedDB,
    // jobs metadata (slim, no result payload) lives in IndexedDB, SPA navigation keeps the result,
    // and a full reload never restores it.
    const optLocalResultKeys = await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('atlas.optimize.result.') || k === 'atlas.optimize.jobs.v1'));
    assert(optLocalResultKeys.length === 0, `Optimize writes no result/jobs keys to localStorage: ${optLocalResultKeys.join(', ')}`);
    const jobsMetaRaw = await waitForIdbValue(page, OPTIMIZE_JOBS_KEY);
    const jobsMetaParsed = JSON.parse(jobsMetaRaw);
    const jobsMetaList = Array.isArray(jobsMetaParsed) ? jobsMetaParsed : jobsMetaParsed.jobs;
    assert(Array.isArray(jobsMetaList) && jobsMetaList.some((j) => j && j.buildId === ALPHA_BUILD.id && j.status === 'done'), `IndexedDB optimizer jobs metadata records finished job: ${jobsMetaRaw.slice(0, 200)}`);
    assert(jobsMetaList.every((j) => j && !('result' in j)), 'IndexedDB optimizer job records are slim metadata only (no result payload)');
    const optIdbResultKeys = Object.keys(await readIdbEntries(page)).filter((k) => k.startsWith('atlas.optimize.result.'));
    assert(optIdbResultKeys.length === 0, `IndexedDB has no optimizer result keys: ${optIdbResultKeys.join(', ')}`);

    await page.evaluate((id) => { window.location.hash = `#/build/${id}`; }, ALPHA_BUILD.id);
    await page.waitForSelector('.wb-head');
    await page.waitForTimeout(250);
    await page.evaluate((id) => { window.location.hash = `#/build/${id}/numbers?tab=optimize`; }, ALPHA_BUILD.id);
    await page.waitForSelector('#numbers-panel-optimize .optimize-page', { timeout: 15000 });
    await page.waitForSelector('.opt-result-head', { timeout: 5000 });
    assert((await page.locator('.opt-result-head').count()) === 1 && /[?&]tab=optimize/.test(page.url()) && (await page.locator('#numbers-panel-optimize').isVisible()) && (await page.locator('.numbers-sticky-bar').count()) === 0, 'Optimize result stays visible across in-SPA navigation to numbers?tab=optimize (session-only)');

    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('#numbers-panel-optimize .optimize-page', { timeout: 15000 });
    await page.waitForTimeout(700);
    assert((await page.locator('.opt-result-head').count()) === 0, 'full reload on numbers?tab=optimize does not restore Optimize results (session-only)');
    const optReloadScan = await page.evaluate(() => ({
      keys: Object.keys(localStorage).filter((k) => k.startsWith('atlas.optimize.result.') || k === 'atlas.optimize.jobs.v1'),
    }));
    assert(optReloadScan.keys.length === 0, `no legacy optimizer result/jobs localStorage keys after reload: ${optReloadScan.keys.join(', ')}`);

    // Animator/Animatus: live source party shows Animatus once and the accepted result stays legal (no duplicate frames).
    await gotoRoute(page, `/build/${ANIM_BUILD.id}/numbers?tab=optimize`);
    await page.waitForSelector('#numbers-panel-optimize .optimize-page', { timeout: 15000 });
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
    const animResult = await page.evaluate(() => {
      const heading = document.querySelector('.opt-outcome-block h2')?.textContent || '';
      const rankMatch = heading.match(/optimized #(\d+)/i);
      const names = Array.from(document.querySelectorAll('.opt-party-slot'))
        .map((el) => (el.querySelector('.opt-party-info strong')?.textContent || '').trim())
        .filter(Boolean);
      const scoreText = (document.querySelector('.opt-fact-value')?.textContent || '').trim();
      return {
        heading,
        rank: rankMatch ? Number(rankMatch[1]) : null,
        scoreText,
        names,
        animatusCount: names.filter((n) => /Animatus/i.test(n)).length,
      };
    });
    assert(animResult.rank === 1 && /^\d+(\.\d+)?$/.test(animResult.scoreText) && animResult.names.length === 6 && animResult.animatusCount <= 1, `Animator accepted result from session UI is legal (#1, numeric score, at most one Animatus): ${JSON.stringify(animResult)}`);
    const animAdvanced = page.locator('details.opt-advanced');
    await animAdvanced.locator('summary').click();
    await page.waitForTimeout(200);
    await animAdvanced.locator('button', { hasText: 'Clear results & pins' }).click();
    await page.waitForTimeout(350);
    assert((await page.locator('.opt-result-head').count()) === 0, 'Clear results & pins removes the session result from the page');
    const animStored = await page.evaluate((id) => ({
      localResult: localStorage.getItem(`atlas.optimize.result.build.${id}.v1`),
      localGlobal: localStorage.getItem('atlas.optimize.result.global.v1'),
    }), ANIM_BUILD.id);
    assert(animStored.localResult === null && animStored.localGlobal === null, `Animator clear leaves no legacy result keys: ${JSON.stringify(animStored)}`);
    await assertNoNativeTitles(page, 'Optimize Animator');
    await assertFontFloor(page, 'Optimize Animator');

    // Phone optimize: stacked live-only stage, no playback controls, no replay strip; results after Done.
    {
      const { context: mctx, page: mp } = await newPage(
        { width: 390, height: 844 },
        { seedBuilds: [MAIN_BUILD], reducedMotion: 'reduce' },
      );
      await gotoRoute(mp, `/build/${MAIN_BUILD.id}/numbers?tab=optimize`);
      await mp.waitForSelector('#numbers-panel-optimize .optimize-page', { timeout: 15000 });
      await mp.waitForTimeout(1900);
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
    ok('Optimize v4.12/main (left-rail layout inside the one-page Numbers Observatory Optimize section): direct /numbers?tab=optimize load with Numbers workspace nav active + section landed, no jump rail/tablist/selects/presets and no topbar Jobs chip, left config rail + main showcase/results, 8 goal weight rows (11 tick cells + fine slider each, cell↔slider sync, remembered ticks in atlas.numbers.ticks.<id>.v1 + runbar chip), 0/9 moves -> All, Advanced setup details (20-turn snapshot, gear policy tick group, 6 single-choice planning-cap ticks, per-build config override, Config & session results, Clear results & pins copy/action), live-only stage (real 6-tile source party, 4 lanes, no playback controls, Cancel search only) cancelled from the Optimize progress UI (inline cancelled notice, Run re-enabled), fixed toast suppressed on Optimize, fast current-pool run settles on results (3 actions Save copy/Save & Compare/Pin candidate, no Export, anatomy, outcome chart, inline done toast with Open results link, no replay strip), session-only result visible across SPA navigation to ?tab=optimize + no atlas.optimize.result.* keys in localStorage/IDB + slim IndexedDB job metadata (no result payload) + reload shows no restored result, Animator source/results show Animatus once and stay legal, phone stacked live-only stage -> results, 0 native titles, 11px floor');
    await context.close();
  }

  // ---------------------------------------------------------------- v4.9/main routes: legacy /optimize redirect (search/hash/state), empty-build Optimize/Upgrade
  if (want('v49')) {
    const V49_EMPTY = makeBuild({
      id: 'build_smoke_v49_empty', name: 'Smoke V49 Empty Build', specId: null,
      creatureIds: [], gear: 'none', updatedAt: '2026-06-09T12:00:00.000Z', notes: '',
    });
    const { context, page } = await newPage({ width: 1440, height: 1000 }, { seedBuilds: [MAIN_BUILD, V49_EMPTY] });
    const waitLanded = async (id) => page.waitForFunction((sectionId) => {
      const el = document.getElementById(sectionId);
      if (!el) return false;
      const ws = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--workspace-h')) || 34;
      const top = el.getBoundingClientRect().top;
      const maxScroll = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
      const nearBottom = maxScroll > 0 && window.scrollY >= maxScroll - 150;
      return (top >= ws - 2 && top <= ws + 34) || (nearBottom && top >= ws - 2 && top < window.innerHeight * 0.75);
    }, id, { timeout: 12000 });

    // Legacy /build/:id/optimize redirects to /numbers?tab=optimize, keeping search (run=), hash and handoff state.
    await gotoRoute(page, `/build/${MAIN_BUILD.id}/numbers`);
    await page.waitForSelector('.numbers-page .numbers-obs-rail');
    await page.waitForTimeout(450);
    await page.locator('.numbers-settings-trigger').click();
    await page.waitForSelector('.numbers-drawer');
    await page.locator('.numbers-drawer input[aria-label="Turn horizon"]').fill('15');
    await page.locator('.numbers-drawer input[aria-label="Turn horizon"]').press('Tab');
    await page.locator('.numbers-drawer .sim-gear-tick', { hasText: 'Max gear' }).locator('input').check();
    await page.waitForTimeout(400);
    await page.locator('.numbers-drawer-close').click();
    await page.waitForSelector('.numbers-drawer', { state: 'detached' });
    await page.waitForFunction(() => /[?&]run=/.test(location.hash), null, { timeout: 5000 });
    const v49RunToken = await page.evaluate(() => new URLSearchParams(location.hash.split('?')[1] || '').get('run'));
    assert(!!v49RunToken && v49RunToken.length > 20, 'captured valid Numbers run= token for legacy optimize search preservation');
    await gotoRoute(page, `/build/${MAIN_BUILD.id}/optimize?run=${encodeURIComponent(v49RunToken)}#smoke-hash`);
    await page.waitForSelector('#numbers-panel-optimize .optimize-page', { timeout: 15000 });
    await page.waitForTimeout(500);
    await waitLanded('numbers-panel-optimize');
    const legacyHash = new URL(page.url()).hash;
    assert(/^#\/build\/build_smoke_main\/numbers\?/.test(legacyHash) && /(?:^|[?&])tab=optimize(?:&|$)/.test(legacyHash) && legacyHash.includes(`run=${encodeURIComponent(v49RunToken)}`) && legacyHash.endsWith('#smoke-hash') && (await page.locator('.build-nav-tab.is-active').innerText()).trim() === 'Numbers' && (await page.locator('.numbers-sticky-bar, .numbers-jump-bar, .numbers-jump-rail').count()) === 0, `legacy /optimize redirects to /numbers?tab=optimize preserving search (run=) + hash and scrolls once to the Optimize section (no jump rail): ${legacyHash.slice(0, 160)}`);
    const v49MetaText = norm(await page.locator('.numbers-context-meta').evaluate((el) => el.textContent || ''));
    assert(/15 turns/.test(v49MetaText) && /Max/.test(v49MetaText), `legacy optimize search handoff still applies run overrides (15 turns/Max): ${v49MetaText}`);

    // Compare handoff route state ({ preselectGearPolicy: 'upgrade', from: 'compare' }) survives the legacy redirect.
    await gotoRoute(page, `/build/${MAIN_BUILD.id}/numbers`);
    await page.waitForSelector('.numbers-page .numbers-obs-rail');
    await page.waitForTimeout(400);
    await page.evaluate((id) => {
      const cur = window.history.state || {};
      window.history.replaceState(
        { ...cur, usr: { preselectGearPolicy: 'upgrade', gearPolicy: 'upgrade', from: 'compare' }, key: 'smoke-v49-legacy', idx: 1 },
        '',
        `#/build/${id}/optimize`,
      );
      window.dispatchEvent(new PopStateEvent('popstate'));
    }, MAIN_BUILD.id);
    await page.waitForSelector('#numbers-panel-optimize .optimize-page', { timeout: 15000 });
    await page.waitForTimeout(450);
    const stateRedirectHash = new URL(page.url()).hash;
    const stateToast = norm(await page.locator('.optimize-page .toast').innerText());
    const stateGear = await page.locator('#numbers-panel-optimize [data-opt-tick="gear:upgrade"]').isChecked();
    assert(/^#\/build\/build_smoke_main\/numbers\?/.test(stateRedirectHash) && /tab=optimize/.test(stateRedirectHash) && /Starting with Artifact, Nether & gems policy from Compare: Upgrade existing\./.test(stateToast) && stateGear, `legacy /optimize redirect preserves Compare handoff state (gear policy upgrade tick + notice): ${stateToast} / ${stateGear}`);

    // Empty builds show all 8 one-page sections with inline Optimize + Upgrade reachable, no nav/rail/tabs/selects.
    await gotoRoute(page, `/build/${V49_EMPTY.id}/numbers`);
    await page.waitForSelector('.numbers-page .sim-empty');
    await page.waitForSelector('#numbers-panel-optimize .optimize-page', { timeout: 15000 });
    await page.waitForSelector('#numbers-panel-upgrade .upgrade-page', { timeout: 15000 });
    await page.waitForTimeout(450);
    const emptyBase = {
      hash: new URL(page.url()).hash,
      jumpRail: await page.locator('.numbers-jump-rail, .numbers-jump-static, .numbers-jump-bar, .numbers-jump-static [data-numbers-jump]').count(),
      stickyBar: await page.locator('.numbers-sticky-bar, .numbers-sticky-sentinel').count(),
      sections: await page.locator('.numbers-page [data-numbers-section]').count(),
      tabs: await page.locator('.numbers-tabsbar, .numbers-page [role="tablist"], .numbers-page .obs-tab, .numbers-page [aria-selected], .numbers-page select').count(),
      obsRail: await page.locator('.numbers-page .numbers-obs-rail[data-numbers-rail]').count(),
      optVisible: await page.locator('#numbers-panel-optimize .optimize-page').isVisible(),
      upgradeVisible: await page.locator('#numbers-panel-upgrade .upgrade-page').isVisible(),
      targetStep: await page.locator('[data-testid="upgrade-step-target"]').count(),
      upgradeText: norm(await page.locator('#numbers-panel-upgrade').innerText()),
      navActive: (await page.locator('.build-nav-tab.is-active').allInnerTexts()).map(norm),
    };
    assert(new RegExp(`^#/build/${V49_EMPTY.id}/numbers(\\?|$)`).test(emptyBase.hash) && !new URLSearchParams(emptyBase.hash.split('?')[1] || '').has('tab') && emptyBase.jumpRail === 0 && emptyBase.stickyBar === 0 && emptyBase.sections === 8 && emptyBase.tabs === 0 && emptyBase.obsRail === 1 && emptyBase.optVisible && emptyBase.upgradeVisible && emptyBase.targetStep === 1 && /Choose a target/.test(emptyBase.upgradeText) && emptyBase.navActive.join('|') === 'Numbers', `empty build renders all 8 sections + Observatory rail with inline Optimize + Upgrade always visible (no jump rail/tabs/selects): ${JSON.stringify({ ...emptyBase, hash: emptyBase.hash.slice(0, 60), upgradeText: emptyBase.upgradeText.slice(0, 80) })}`);
    // Legacy ?tab=optimize scrolls once on the empty build and keeps both embedded sections visible.
    await gotoRouteFresh(page, `/build/${V49_EMPTY.id}/numbers?tab=optimize`);
    await page.waitForSelector('#numbers-panel-optimize .optimize-page', { timeout: 15000 });
    await waitLanded('numbers-panel-optimize');
    const emptyOptState = await page.evaluate(() => ({
      hash: location.hash,
      optVisible: !!document.querySelector('#numbers-panel-optimize .optimize-page')?.getBoundingClientRect().height,
      upVisible: !!document.querySelector('#numbers-panel-upgrade .upgrade-page')?.getBoundingClientRect().height,
      optHidden: document.querySelector('#numbers-panel-optimize')?.hasAttribute('hidden'),
      tabs: document.querySelectorAll('.numbers-tabsbar, .numbers-page [role="tablist"], .numbers-jump-rail, .numbers-sticky-bar').length,
      selects: document.querySelectorAll('.numbers-page select').length,
    }));
    assert(/^#\/build\/build_smoke_v49_empty\/numbers\?/.test(emptyOptState.hash) && /tab=optimize/.test(emptyOptState.hash) && emptyOptState.optVisible && emptyOptState.upVisible && !emptyOptState.optHidden && emptyOptState.tabs === 0 && emptyOptState.selects === 0, `empty build legacy ?tab=optimize scrolls to Optimize and keeps both embedded sections visible with no nav/tabs/selects: ${JSON.stringify(emptyOptState)}`);
    // Legacy ?tab=upgrade lands on Upgrade (Target step) with both sections still mounted/visible.
    await gotoRouteFresh(page, `/build/${V49_EMPTY.id}/numbers?tab=upgrade`);
    await page.waitForSelector('#numbers-panel-upgrade .upgrade-page', { timeout: 15000 });
    await waitLanded('numbers-panel-upgrade');
    await page.waitForTimeout(250);
    const emptyUpgradeState = await page.evaluate(() => ({
      hash: location.hash,
      upVisible: !!document.querySelector('#numbers-panel-upgrade .upgrade-page')?.getBoundingClientRect().height,
      optVisible: !!document.querySelector('#numbers-panel-optimize .optimize-page')?.getBoundingClientRect().height,
      targetStep: document.querySelectorAll('[data-testid="upgrade-step-target"]').length,
      text: (document.querySelector('#numbers-panel-upgrade')?.innerText || '').replace(/\s+/g, ' ').trim(),
      tabs: document.querySelectorAll('.numbers-tabsbar, .numbers-page [role="tablist"], .numbers-jump-rail, .numbers-sticky-bar').length,
      optHidden: document.querySelector('#numbers-panel-optimize')?.hasAttribute('hidden'),
      upHidden: document.querySelector('#numbers-panel-upgrade')?.hasAttribute('hidden'),
    }));
    assert(/^#\/build\/build_smoke_v49_empty\/numbers\?/.test(emptyUpgradeState.hash) && /tab=upgrade/.test(emptyUpgradeState.hash) && emptyUpgradeState.upVisible && emptyUpgradeState.optVisible && emptyUpgradeState.targetStep === 1 && /Choose a target/.test(emptyUpgradeState.text) && emptyUpgradeState.tabs === 0 && !emptyUpgradeState.optHidden && !emptyUpgradeState.upHidden, `empty build legacy ?tab=upgrade lands on Upgrade (Target step) keeping both embedded sections visible (no hidden panel/tabs/nav): ${JSON.stringify({ ...emptyUpgradeState, text: emptyUpgradeState.text.slice(0, 80) })}`);
    await assertNoOverflow(page, 'empty build upgrade');
    await assertNoNativeTitles(page, 'Empty build upgrade');
    await assertNoOverflow(page, 'empty build optimize');
    await assertNoNativeTitles(page, 'Empty build optimize');
    ok('v4.9/main routes: legacy /build/:id/optimize redirects to /numbers?tab=optimize preserving search (run= with 15 turns/Max handoff) + inner hash and scrolls once to Optimize + Compare handoff state (gear policy upgrade tick + notice), empty builds render all 8 sections + Observatory rail (inline Optimize + Upgrade both mounted/visible, no jump rail/sticky bar/tabs/selects), legacy ?tab=optimize/?tab=upgrade scroll once and keep both sections visible, no overflow, 0 native titles');
    await context.close();
  }

  // ---------------------------------------------------------------- Mobile 390 responsive (Home, Codex, Workbench, Numbers, Replay, Playbook, Compare, Settings)
  if (want('mobile')) {
    const { context, page } = await newPage({ width: 390, height: 844 }, { seedBuilds: [MAIN_BUILD, ALPHA_BUILD, BETA_BUILD], apiMock: { enabled: false } });
    await gotoWelcome(page);
    await page.waitForSelector('[data-welcome-hero]');
    await page.waitForSelector('[data-home-videos][data-videos-state="ready"]', { timeout: 15000 });
    await page.waitForTimeout(450);
    await assertNoOverflow(page, 'mobile welcome home');
    assert((await page.locator('[data-welcome-home]').count()) === 1 && (await page.locator('[data-welcome-hero]').getAttribute('data-active-source')) === 'brand' && (await page.locator('[data-hero-dot]').count()) === 0 && (await page.locator('.mobile-nav-link').evaluateAll((els) => els.map((a) => a.getAttribute('aria-label')))).join('|') === 'Builds|Codex' && (await page.locator('[data-quick-action]').count()) === 4, '390px welcome home renders brand hero (no dots at 0 approved), Your Atlas quick actions and Builds/Codex mobile nav (no Home)');
    await gotoHome(page);
    await page.waitForTimeout(350);
    await shot(page, '04-home-mobile');
    await assertNoOverflow(page, 'mobile home');
    const mobileNav = await page.locator('.mobile-nav-link').evaluateAll((els) => els.map((a) => ({
      label: a.getAttribute('aria-label'), text: (a.textContent || '').trim(),
    })));
    assert(mobileNav.length === 2 && mobileNav.map((l) => l.label).join('|') === 'Builds|Codex' && mobileNav.every((l) => l.text === ''), `mobile nav shows 2 icon-only links Builds/Codex: ${JSON.stringify(mobileNav)}`);
    assert(await page.locator('.mobile-nav').isVisible() && !(await page.locator('.topnav').isVisible()), 'mobile nav visible while desktop topnav hidden');
    assert((await page.locator('.topbar-compare').count()) === 0, 'mobile: no compact topbar Compare (Compare lives on the Builds page tab)');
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
    const codexMobile = await page.evaluate(() => {
      const tabs = Array.from(document.querySelectorAll('.codex-tabs .codex-tab'));
      const rects = tabs.map((t) => { const r = t.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height), top: Math.round(r.top) }; });
      const grid = document.querySelector('.codex-tabs');
      const moreBtn = document.querySelector('.codex-more-btn');
      const moreRect = moreBtn?.getBoundingClientRect();
      const cards = Array.from(document.querySelectorAll('.codex-creature-grid .codex-creature-row')).slice(0, 8).map((row) => {
        const total = row.querySelector('.codex-cg-stat.is-total');
        const others = Array.from(row.querySelectorAll('.codex-cg-stat:not(.is-total)'));
        const fam = row.querySelector('.codex-cg-family');
        const name = row.querySelector('.codex-row-title');
        const trait = row.querySelector('.codex-creature-trait');
        const tr = total?.getBoundingClientRect();
        return {
          totalVisible: !!total && !!tr && tr.width > 0 && tr.height > 0,
          totalAria: total?.getAttribute('aria-label') || '',
          otherVisible: others.filter((o) => getComputedStyle(o).display !== 'none').length,
          familyVisible: !!fam && getComputedStyle(fam).display !== 'none',
          nameWhiteSpace: name ? getComputedStyle(name).whiteSpace : '',
          sprite: !!row.querySelector('.codex-creature-sprite'),
          traitVisible: !!trait && trait.getBoundingClientRect().height > 0,
        };
      });
      return {
        labels: tabs.map((t) => (t.querySelector('.codex-tab-label')?.textContent || '').trim()),
        rects,
        rows: new Set(rects.map((r) => r.top)).size,
        display: grid ? getComputedStyle(grid).display : '',
        gridScrollW: grid?.scrollWidth || 0,
        gridClientW: grid?.clientWidth || 0,
        more: moreBtn && moreRect ? { w: Math.round(moreRect.width), h: Math.round(moreRect.height), text: (moreBtn.innerText || '').replace(/\s+/g, ' ').trim() } : null,
        catsDisplay: document.querySelector('.codex-cats') ? getComputedStyle(document.querySelector('.codex-cats')).display : '',
        compactFamily: document.querySelector('.codex-page')?.getAttribute('data-compact-family') || null,
        cards,
        docOverflow: document.documentElement.scrollWidth - window.innerWidth,
      };
    });
    assert(codexMobile.labels.join('|') === 'Creatures|Traits|Spells|Relics|Specializations|Perks' && codexMobile.display === 'grid' && codexMobile.rows === 2 && codexMobile.rects.every((r) => r.w > 0 && r.h >= 40) && codexMobile.gridScrollW <= codexMobile.gridClientW + 1 && codexMobile.docOverflow <= 0, `Codex ≤720px shows all 6 tabs in a 3×2 grid (40px targets, no x-scroll): ${JSON.stringify({ labels: codexMobile.labels, rows: codexMobile.rows, rects: codexMobile.rects, scrollW: codexMobile.gridScrollW, clientW: codexMobile.gridClientW })}`);
    assert(codexMobile.more && codexMobile.more.w > 0 && codexMobile.more.h >= 40 && /More/i.test(codexMobile.more.text) && /Creatures/.test(codexMobile.more.text) && codexMobile.catsDisplay === 'none', `mobile Codex swaps the category row for the More button (40px): ${JSON.stringify(codexMobile.more)} / cats=${codexMobile.catsDisplay}`);
    assert(codexMobile.cards.length >= 1 && codexMobile.cards.every((c) => c.totalVisible && /^Total /.test(c.totalAria) && c.otherVisible === 0 && c.traitVisible && c.sprite) && codexMobile.cards.some((c) => c.nameWhiteSpace === 'normal') && codexMobile.compactFamily === 'true' && codexMobile.cards.every((c) => !c.familyVisible), `mobile Codex compact cards show sprite/wrapped name/class/RD/Total key stat/trait row and hide non-total stats + repeated family in grouped rows: ${JSON.stringify({ familyMode: codexMobile.compactFamily, sample: codexMobile.cards[0] })}`);
    await page.locator('.codex-more-btn').click();
    await page.waitForSelector('#codex-cat-sheet');
    await page.waitForTimeout(200);
    const catSheet = await page.evaluate(() => ({
      items: Array.from(document.querySelectorAll('#codex-cat-sheet .codex-cat-sheet-item')).map((b) => (b.querySelector('.codex-cat-sheet-name')?.textContent || '').trim()),
      active: (document.querySelector('#codex-cat-sheet .codex-cat-sheet-item.is-active .codex-cat-sheet-name')?.textContent || '').trim(),
      modal: !!document.querySelector('.codex-cat-sheet'),
    }));
    assert(catSheet.modal && catSheet.items.length === 5 && catSheet.items.join('|') === 'Creatures|Equipment|World|Formulas|Data' && catSheet.active === 'Creatures', `mobile Codex More opens the #codex-cat-sheet category sheet with 5 categories: ${JSON.stringify(catSheet)}`);
    await page.locator('#codex-cat-sheet .codex-cat-sheet-item', { hasText: 'Equipment' }).click();
    await page.waitForSelector('#codex-cat-sheet', { state: 'detached' });
    await page.waitForTimeout(350);
    assert((await page.locator('.codex-more-current').innerText()).trim() === 'Equipment' && (await page.locator('.codex-tabs .codex-tab').count()) >= 2, 'codex category sheet selection switches to Equipment with its visible tab grid');
    await gotoRoute(page, '/codex');
    await page.waitForSelector('.codex-page');
    await page.waitForTimeout(300);
    await assertFontFloor(page, 'Mobile Codex');

    await openSavedBuildFromHome(page, MAIN_BUILD.name);
    await assertNoOverflow(page, 'mobile workbench');
    assert((await page.locator('.build-nav-tab').count()) === 4, 'mobile workspace rail tabs count 4');
    const mobileEditCompare = await page.evaluate(() => {
      const topLinks = Array.from(document.querySelectorAll('.topnav-link')).map((a) => ({
        label: a.getAttribute('aria-label'), text: (a.textContent || '').trim(),
      }));
      const visibleNavCompare = Array.from(document.querySelectorAll('.topnav-link, .topbar-compare, .mobile-nav-link')).filter((a) => {
        const r = a.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && ((a.getAttribute('aria-label') || '').trim() === 'Compare' || (a.textContent || '').trim() === 'Compare');
      }).length;
      return {
        links: topLinks.map((l) => l.label),
        linkTexts: topLinks.map((l) => l.text),
        compactCount: document.querySelectorAll('.topbar-compare').length,
        tabs: Array.from(document.querySelectorAll('.build-nav-tab')).map((a) => (a.textContent || '').trim()),
        items: Array.from(document.querySelectorAll('.build-nav-mobile-item')).map((a) => (a.textContent || '').trim()),
        visibleNavCompare,
      };
    });
    assert(mobileEditCompare.links.join('|') === 'Builds|Codex' && mobileEditCompare.linkTexts.every((t) => t === '') && mobileEditCompare.compactCount === 0 && mobileEditCompare.tabs.join('|') === 'Sheet|Numbers|Playbook|Acquisition' && mobileEditCompare.items.join('|') === 'Sheet|Numbers|Playbook|Acquisition' && mobileEditCompare.visibleNavCompare === 0, `mobile Sheet: icon-only Builds/Codex top nav, 4-tab workspace dropdown incl Acquisition, no Compare nav entry: ${JSON.stringify(mobileEditCompare)}`);
    assert((await page.locator('.wb-row').count()) === 6 && await page.locator('.wb-roster').isVisible(), 'mobile Workbench renders six roster rows');
    assert((await page.locator('.wb-dock').getAttribute('aria-label')) === 'Inspector', 'mobile Workbench docks Inspector');
    const mobileInspBtn = page.locator('.wb-insp-open');
    assert(await mobileInspBtn.isVisible() && (await mobileInspBtn.getAttribute('aria-label')) === 'Open inspector' && (await mobileInspBtn.innerText()).trim() === '', `mobile header exposes icon-only Open inspector button: ${await mobileInspBtn.getAttribute('aria-label')}`);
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
        teamwScroll: q('.teamw-scroll'), tslot: q('.wb-tslot'), scrollH: document.documentElement.scrollHeight, vh: window.innerHeight,
      };
    });
    assert(mobileScroll.row && mobileScroll.row.overscroll !== 'contain' && mobileScroll.roster && mobileScroll.roster.overscroll !== 'contain' && mobileScroll.teamwScroll && !['auto', 'scroll'].includes(mobileScroll.teamwScroll.overflowY) && mobileScroll.tslot && mobileScroll.tslot.overscroll !== 'contain' && mobileScroll.scrollH > mobileScroll.vh, `mobile Workbench box grid flows with the page (no nested scroll trap) + page scrolls naturally: ${JSON.stringify(mobileScroll)}`);
    const touchCdp = await context.newCDPSession(page);
    await touchCdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 195, y: 520 }] });
    for (let step = 1; step <= 6; step += 1) {
      await touchCdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 195, y: 520 - step * 30 }] });
    }
    await touchCdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForTimeout(350);
    assert(await page.evaluate(() => window.scrollY > 10), 'mobile touch drag scrolls the page over roster/categories panels');
    await gotoRoute(page, `/build/${MAIN_BUILD.id}/numbers`);
    await page.waitForSelector('.numbers-page .numbers-obs-rail');
    await page.waitForSelector('#numbers-panel-optimize .optimize-page', { timeout: 15000 });
    await page.waitForSelector('#numbers-panel-upgrade .upgrade-page', { timeout: 15000 });
    await page.waitForTimeout(600);
    await assertNoOverflow(page, 'mobile numbers');
    const mobileNums = await page.evaluate(() => {
      const rail = document.querySelector('.numbers-obs-rail[data-numbers-rail]');
      const layout = document.querySelector('.numbers-obs-layout');
      return {
        rail: !!rail && rail.getBoundingClientRect().width > 0,
        railPos: rail ? getComputedStyle(rail).position : '',
        gauges: document.querySelectorAll('[data-observatory-metric]').length,
        chip: (document.querySelector('.numbers-scenario-chip')?.innerText || '').replace(/\s+/g, ' ').trim(),
        navRails: document.querySelectorAll('.numbers-sticky-bar, .numbers-jump-rail, .numbers-jump-static, .numbers-jump-bar, .numbers-sticky-sentinel').length,
        tabs: document.querySelectorAll('.numbers-tabsbar, .numbers-page [role="tablist"], .numbers-page [aria-selected], .numbers-page .obs-tab').length,
        selects: document.querySelectorAll('.numbers-page select').length,
        sections: document.querySelectorAll('.numbers-page [data-numbers-section]').length,
        optMounted: document.querySelectorAll('#numbers-panel-optimize .optimize-page').length,
        upMounted: document.querySelectorAll('#numbers-panel-upgrade .upgrade-page').length,
        overflow: document.documentElement.scrollWidth - window.innerWidth,
        layoutDisplay: layout ? getComputedStyle(layout).display : '',
      };
    });
    assert(mobileNums.rail && mobileNums.railPos === 'static' && mobileNums.gauges === 4 && /Auto-picked/.test(mobileNums.chip) && mobileNums.navRails === 0 && mobileNums.tabs === 0 && mobileNums.selects === 0 && mobileNums.sections === 8 && mobileNums.optMounted === 1 && mobileNums.upMounted === 1 && mobileNums.overflow <= 0, `390px Numbers Observatory stacks the rail above the main column: 4 gauges + scenario chip, 8 sections, inline Optimize+Upgrade, no jump rail/tabs/selects/overflow: ${JSON.stringify(mobileNums)}`);
    // Optimize section inline: tick cells + sliders fit with no overflow.
    await page.locator('#numbers-panel-optimize .opt-goal-section').scrollIntoViewIfNeeded();
    await page.waitForTimeout(350);
    await assertNoOverflow(page, 'mobile numbers optimize');
    assert((await page.locator('#numbers-panel-optimize [data-weight-cell]').count()) === 88 && (await page.locator('#numbers-panel-optimize [data-weight-slider]').count()) === 8 && (await page.locator('#numbers-panel-optimize .opt-run-btn').isVisible()) && (await page.locator('.build-nav-tab.is-active').innerText()).trim() === 'Numbers', '390px Optimize section keeps tick cells, sliders and Run optimizer reachable inline with no overflow');
    // Upgrade section inline: 2-step wizard fits with no overflow; both embedded sections stay mounted.
    await page.locator('#numbers-panel-upgrade .upgrade-page').scrollIntoViewIfNeeded();
    await page.waitForTimeout(350);
    await assertNoOverflow(page, 'mobile numbers upgrade');
    assert((await page.locator('#numbers-panel-upgrade [data-testid="upgrade-step-target"]').count()) === 1 && (await page.locator('#numbers-panel-upgrade [data-testid="upgrade-wizard-steps"] .up-wiz-step').count()) === 2 && (await page.locator('#numbers-panel-optimize .optimize-page').count()) === 1, '390px Upgrade section shows the 2-step Target → Plan & Apply inline with Optimize still mounted');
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
      const topLinks = Array.from(document.querySelectorAll('.topnav-link')).map((a) => ({
        label: a.getAttribute('aria-label'), text: (a.textContent || '').trim(),
      }));
      const visibleNavCompare = Array.from(document.querySelectorAll('.topnav-link, .topbar-compare, .mobile-nav-link')).filter((a) => {
        const r = a.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && ((a.getAttribute('aria-label') || '').trim() === 'Compare' || (a.textContent || '').trim() === 'Compare');
      }).length;
      return {
        links: topLinks.map((l) => l.label),
        linkTexts: topLinks.map((l) => l.text),
        compactCount: document.querySelectorAll('.topbar-compare').length,
        tabs: Array.from(document.querySelectorAll('.build-nav-tab')).map((a) => (a.textContent || '').trim()),
        items: Array.from(document.querySelectorAll('.build-nav-mobile-item')).map((a) => (a.textContent || '').trim()),
        summary: (document.querySelector('.build-nav-mobile-btn')?.textContent || '').trim(),
        activeTabs: Array.from(document.querySelectorAll('.build-nav-tab.is-active')).map((a) => (a.textContent || '').trim()),
        duplicateCompareNav: document.querySelectorAll('.compare-page a[href="#/compare"], .compare-page .compare-topbar').length,
        visibleNavCompare,
      };
    });
    assert(mobileCompareNav.links.join('|') === 'Builds|Codex' && mobileCompareNav.linkTexts.every((t) => t === '') && mobileCompareNav.compactCount === 0 && mobileCompareNav.tabs.join('|') === 'Sheet|Numbers|Playbook|Acquisition' && mobileCompareNav.items.join('|') === 'Sheet|Numbers|Playbook|Acquisition' && mobileCompareNav.summary === 'Tabs' && mobileCompareNav.activeTabs.length === 0 && mobileCompareNav.duplicateCompareNav === 0 && mobileCompareNav.visibleNavCompare === 0, `mobile build Compare: icon-only Builds/Codex top nav, 4-tab workspace/dropdown with no active tab, summary Tabs, no Compare nav entry or duplicate: ${JSON.stringify(mobileCompareNav)}`);
    await gotoRoute(page, '/settings?section=storage');
    await page.waitForSelector('.settings-page');
    await page.waitForTimeout(500);
    await assertNoOverflow(page, 'mobile settings');
    await assertFontFloor(page, 'Mobile Settings');
    const mobileStorageBlocks = await page.evaluate(() => ({
      browser: !!document.querySelector('[data-browser-storage]')?.getBoundingClientRect().width,
      snapshots: !!document.querySelector('[data-settings-snapshots]')?.getBoundingClientRect().width,
      browserText: (document.querySelector('[data-browser-storage]')?.innerText || '').replace(/\s+/g, ' ').trim(),
      snapshotsText: (document.querySelector('[data-settings-snapshots]')?.innerText || '').replace(/\s+/g, ' ').trim(),
      overflow: document.documentElement.scrollWidth - window.innerWidth,
    }));
    assert(mobileStorageBlocks.browser && mobileStorageBlocks.snapshots && /browser storage/i.test(mobileStorageBlocks.browserText) && /Protected: (Yes|No|Unsupported)|PROTECTED: (YES|NO|UNSUPPORTED)/.test(mobileStorageBlocks.browserText) && /build snapshots/i.test(mobileStorageBlocks.snapshotsText) && /of 3 kept/.test(mobileStorageBlocks.snapshotsText) && mobileStorageBlocks.overflow <= 1, `mobile 390px Settings storage shows Browser storage + Build snapshots labels without overflow: ${JSON.stringify(mobileStorageBlocks)}`);
    await assertNoNativeTitles(page, 'Mobile Settings storage');

    // Every build subroute on phones keeps the 4-tab workspace dropdown (Sheet / Numbers /
    // Playbook / Acquisition; Upgrade is a Numbers sub-tab) and no Compare entry in primary nav.
    for (const [sub, selector] of [
      ['', '.wb-head'],
      ['/numbers', '.numbers-page .numbers-obs-rail'],
      ['/numbers?tab=optimize', '#numbers-panel-optimize .optimize-page'],
      ['/numbers?tab=upgrade', '#numbers-panel-upgrade .upgrade-page'],
      ['/playbook', '.plan-page-sheet'],
      ['/submit', '.submit-page'],
      ['/compare', '.compare-page .compare-header-title h1'],
      ['/replay', '.replay-page .replay-panel'],
    ]) {
      await gotoRoute(page, `/build/${MAIN_BUILD.id}${sub}`);
      await page.waitForSelector(selector, { timeout: 20000 });
      await page.waitForTimeout(sub === '/compare' ? 600 : (sub === '/numbers?tab=optimize' || sub === '/numbers?tab=upgrade') ? 450 : 250);
      const info = await page.evaluate(() => {
        const visibleNavCompare = Array.from(document.querySelectorAll('.topnav-link, .topbar-compare, .mobile-nav-link')).filter((a) => {
          const b = a.getBoundingClientRect();
          return b.width > 0 && b.height > 0 && ((a.getAttribute('aria-label') || '').trim() === 'Compare' || (a.textContent || '').trim() === 'Compare');
        }).length;
        return {
          compactCount: document.querySelectorAll('.topbar-compare').length,
          visibleNavCompare,
          workspaceTabs: Array.from(document.querySelectorAll('.build-nav-tab')).map((a) => (a.textContent || '').trim()),
          mobileItems: Array.from(document.querySelectorAll('.build-nav-mobile-item')).map((a) => (a.textContent || '').trim()),
          mobileBtnVisible: !!document.querySelector('.build-nav-mobile-btn')?.getBoundingClientRect().width,
          overflow: document.documentElement.scrollWidth - window.innerWidth,
        };
      });
      assert(info.compactCount === 0 && info.visibleNavCompare === 0 && info.mobileBtnVisible && info.workspaceTabs.join('|') === 'Sheet|Numbers|Playbook|Acquisition' && info.mobileItems.join('|') === 'Sheet|Numbers|Playbook|Acquisition' && info.overflow <= 0, `mobile build subroute ${sub || '/'}: 4-tab Sheet/Numbers/Playbook/Acquisition workspace/dropdown, no topbar Compare, no overflow: ${JSON.stringify(info)}`);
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
      await p360.addInitScript(([k, marker, v]) => {
        if (window.localStorage.getItem(marker) == null) {
          window.localStorage.setItem(marker, '1');
          if (window.localStorage.getItem(k) == null) window.localStorage.setItem(k, JSON.stringify(v));
        }
      }, [STORE_KEY, SEED_MARKER_KEY, [MAIN_BUILD]]);
      const mobileErrors360 = [];
      p360.on('console', (m) => { if (m.type() === 'error') mobileErrors360.push(m.text()); });
      p360.on('pageerror', (e) => mobileErrors360.push('PAGEERROR ' + e.message));
      for (const [hash, selector] of [
        ['/', '[data-welcome-home]'], ['/builds', '.home'], ['/codex', '.codex-page'], [`/build/${MAIN_BUILD.id}`, '.wb-head'],
        [`/build/${MAIN_BUILD.id}/playbook`, '.plan-page-sheet'], ['/tutorial', '.home'], ['/settings', '.settings-page'],
      ]) {
        await p360.goto(`${BASE}#${hash}`, { waitUntil: 'domcontentloaded' });
        await p360.waitForSelector(selector, { timeout: 20000 });
        await p360.waitForTimeout(500);
        if (hash === '/tutorial') assert((await p360.locator('.tutorial-page').count()) === 0, '/tutorial redirects to Builds on mobile (Tutorial removed)');
        const o = await p360.evaluate(() => ({ over: document.documentElement.scrollWidth - window.innerWidth, nav: [...document.querySelectorAll('.mobile-nav-link')].map((a) => a.getAttribute('aria-label')) }));
        assert(o.over <= 0, `mobile 360px ${hash}: no horizontal overflow (${o.over}px)`);
      }
      assert(mobileErrors360.length === 0, `mobile 360px: zero console/page errors: ${mobileErrors360.slice(0, 2).join(' | ')}`);
      await ctx360.close();
    }
    ok('Mobile 390px + 360px: welcome home hero/quick actions no overflow, icon-only 2-link mobile nav Builds/Codex (no Home/Compare), 4-tab Sheet/Numbers/Playbook/Acquisition workspace/dropdown across all 8 build subroutes (including /numbers?tab=optimize + /numbers?tab=upgrade), dense Builds + Shared empty, Codex ≤720px all 6 tabs in 3×2 grid (40px, no x-scroll) + More button → #codex-cat-sheet 5-category sheet + compact cards (sprite/wrapped name/Total key stat/trait, non-total stats + repeated family hidden) 30/page, 6 roster rows + compact Inspector button opens/closes mobile sheet, native per-panel scroll (no overscroll traps, page panning works), Numbers Observatory stacked rail (4 gauges + scenario chip, no jump rail/tabs/selects) with inline Optimize tick cells/sliders/Run + inline 2-step Upgrade Target step both mounted + no overflow + Run overrides drawer, Replay route + outcome banner, Playbook toolbar Options/Print PDF/More + pager Prev/Page/Next + single Sheet options heading + presets/Jump + overview collapse/expand + More menu + sticky ~91px stack (nav scrolls away) + 0 native titles, Compare contenders, Settings, 360px key routes (welcome home, Builds, Codex, Workbench, Playbook, Tutorial redirect, Settings); no horizontal overflow');
    await context.close();
  }

  // ---------------------------------------------------------------- Tablet 820 responsive
  if (want('tablet')) {
    const { context, page } = await newPage({ width: 820, height: 1000 }, { seedBuilds: [MAIN_BUILD] });
    await gotoHome(page);
    await page.waitForSelector('.build-card');
    const navNamed = await page.evaluate(() => Array.from(document.querySelectorAll('.topnav-link')).every((a) => (a.getAttribute('aria-label') || '').trim().length > 0 && (a.textContent || '').trim() === '' && getComputedStyle(a).display !== 'none'));
    assert(navNamed && await page.locator('.topnav').isVisible() && !(await page.locator('.mobile-nav').isVisible().catch(() => false)), 'tablet top nav keeps visible icon links with aria labels and mobile nav hidden');
    await assertNoOverflow(page, 'tablet home');
    await openSavedBuildFromHome(page, MAIN_BUILD.name);
    assert((await page.locator('.build-nav-tab').count()) === 4 && (await page.locator('.wb-row').count()) === 6, 'tablet workspace 4 tabs + 6 roster rows');
    await assertNoOverflow(page, 'tablet workbench');
    await gotoRoute(page, `/build/${MAIN_BUILD.id}/numbers?tab=optimize`);
    await page.waitForSelector('#numbers-panel-optimize .optimize-page', { timeout: 15000 });
    await page.waitForSelector('.numbers-page .numbers-obs-rail');
    await page.waitForTimeout(500);
    assert((await page.locator('.numbers-obs-rail[data-numbers-rail]').count()) === 1 && /(?:^|[?&])tab=optimize(?:&|$)/.test(new URL(page.url()).hash) && (await page.locator('.numbers-sticky-bar, .numbers-jump-rail, .numbers-tabsbar, .numbers-page [role="tablist"], .numbers-page select').count()) === 0 && (await page.locator('.build-nav-tab.is-active').innerText()).trim() === 'Numbers', 'tablet Numbers renders the Observatory rail + inline Optimize with ?tab=optimize and no jump rail/tablist/selects');
    await assertNoOverflow(page, 'tablet optimize');
    const tabletRun = page.locator('.opt-runbar .opt-run-btn');
    assert(await tabletRun.isVisible() && /Run optimizer/i.test(norm(await tabletRun.innerText())), 'tablet Optimize inline Run optimizer visible');
    await gotoRoute(page, `/build/${MAIN_BUILD.id}/playbook`);
    await page.waitForSelector('.playbook-page .plan-page-sheet');
    await assertNoOverflow(page, 'tablet playbook');
    ok('Tablet 820px: icon-only aria-labelled top nav (no mobile nav), 4-tab Sheet/Numbers/Playbook/Acquisition workspace, 6 roster rows, Numbers Observatory rail (no jump rail/tabs/selects) + inline Optimize run, Playbook sheet, no horizontal overflow');
    await context.close();
  }

  // ---------------------------------------------------------------- PWA offline (precache excludes sprites/anim media; offline shell + routes)
  if (want('pwa')) {
    const offlineResourceConsole = (m) => {
      const url = m.location().url || '';
      if (/\/sprites\//.test(url) || /\/anim\//.test(url)) return true;
      if (/\.(png|jpe?g|gif|webp|svg|mp4|webm|vtt|srt)(\?.*)?$/i.test(url)) return true;
      const text = m.text();
      if (/Failed to load resource/i.test(text) && /(sprites|anim|\.(png|jpe?g|gif|webp|svg|mp4|vtt|srt))/i.test(text)) return true;
      return false;
    };
    const { context, page } = await newPage(
      { width: 1280, height: 900 },
      { serviceWorkers: 'allow', ignoreConsole: offlineResourceConsole, apiMock: { enabled: false }, seedBuilds: [MAIN_BUILD] },
    );
    await gotoHome(page);
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
      await new Promise((resolve) => setTimeout(resolve, 900));
    });
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForTimeout(650);
    assert(await page.evaluate(() => !!navigator.serviceWorker.controller), 'service worker controls the page after reload');
    // Update prompt: first install never prompts; an older controller + waiting worker prompts; Dismiss persists per session; mobile sits below topbar.
    const fakeSwInit = (opts) => {
      const worker = { state: 'installed', postMessage() {}, addEventListener() {}, removeEventListener() {} };
      const reg = { waiting: opts.waiting ? worker : null, installing: null, addEventListener() {}, removeEventListener() {} };
      const container = {
        controller: opts.hasController ? { state: 'activated', postMessage() {}, addEventListener() {}, removeEventListener() {} } : null,
        register: async () => reg,
        addEventListener() {},
        removeEventListener() {},
      };
      Object.defineProperty(navigator, 'serviceWorker', { configurable: true, get: () => container });
    };
    {
      const { context: firstCtx, page: fp } = await newPage({ width: 1440, height: 900 }, { initScript: fakeSwInit, initScriptArg: { hasController: false, waiting: true }, apiMock: { enabled: false } });
      await gotoWelcome(fp);
      await fp.waitForTimeout(800);
      assert((await fp.locator('.update-toast').count()) === 0, 'first install (no existing controller, waiting worker) never shows the update toast');
      await firstCtx.close();
    }
    {
      const { context: updCtx, page: up } = await newPage({ width: 1440, height: 900 }, { initScript: fakeSwInit, initScriptArg: { hasController: true, waiting: true }, apiMock: { enabled: false } });
      await gotoWelcome(up);
      await up.waitForSelector('.update-toast', { timeout: 6000 });
      const updInfo = await up.evaluate(() => ({
        text: (document.querySelector('.update-toast-text')?.textContent || '').trim(),
        reload: !!document.querySelector('.update-toast-btn'),
        dismissLabel: document.querySelector('.update-toast-dismiss')?.getAttribute('aria-label') || '',
        dismissH: Math.round(document.querySelector('.update-toast-dismiss')?.getBoundingClientRect().height || 0),
      }));
      assert(updInfo.text === 'Update available' && updInfo.reload && updInfo.dismissLabel === 'Dismiss update notification' && updInfo.dismissH >= 24, `update toast appears only with an older controller + waiting worker and offers Reload + Dismiss: ${JSON.stringify(updInfo)}`);
      await up.locator('.update-toast-dismiss').click();
      await up.waitForSelector('.update-toast', { state: 'detached' });
      const dismissState = await up.evaluate(() => Object.keys(sessionStorage)
        .filter((k) => k.startsWith('siralim.atlas.pwa.updateDismissed.v1:'))
        .map((k) => ({ key: k, value: sessionStorage.getItem(k) })));
      assert(dismissState.length === 1 && dismissState[0].key.endsWith('/sw.js') && dismissState[0].value === '1', `Dismiss stores the update prompt dismissal in sessionStorage per swUrl: ${JSON.stringify(dismissState)}`);
      await up.reload({ waitUntil: 'networkidle' });
      await up.waitForSelector('[data-welcome-home]');
      await up.waitForTimeout(800);
      assert((await up.locator('.update-toast').count()) === 0, 'dismissed update prompt stays hidden for the rest of the browser session after reload');
      await updCtx.close();
    }
    {
      const { context: updMobileCtx, page: ump } = await newPage({ width: 390, height: 844 }, { initScript: fakeSwInit, initScriptArg: { hasController: true, waiting: true }, apiMock: { enabled: false } });
      await gotoWelcome(ump);
      await ump.waitForSelector('.update-toast', { timeout: 6000 });
      const mobileToast = await ump.evaluate(() => {
        const toast = document.querySelector('.update-toast');
        const bar = document.querySelector('.topbar');
        const r = toast.getBoundingClientRect();
        const b = bar.getBoundingClientRect();
        return {
          top: Math.round(r.top), bottom: Math.round(r.bottom), barBottom: Math.round(b.bottom), vh: window.innerHeight,
          dismissH: Math.round(document.querySelector('.update-toast-dismiss').getBoundingClientRect().height || 0),
          overflow: document.documentElement.scrollWidth - window.innerWidth,
        };
      });
      assert(mobileToast.top >= mobileToast.barBottom + 4 && mobileToast.bottom < mobileToast.vh * 0.5 && mobileToast.dismissH >= 36 && mobileToast.overflow <= 0, `390px update toast sits below the topbar (not over bottom CTAs/footer) with 36px dismiss + no overflow: ${JSON.stringify(mobileToast)}`);
      await updMobileCtx.close();
    }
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
    for (const chunk of ['WelcomeHomePage', 'ShowcaseBuildPage', 'CodexPage', 'UpgradePage', 'PlaybookPage', 'OptimizePage', 'ComparePage', 'NumbersPage', 'WorkbenchPage', 'SubmitPage', 'replay', 'optimizer.worker']) {
      assert(precacheUrls.some((u) => u.startsWith(`assets/${chunk}-`)), `precache includes lazy chunk ${chunk}`);
    }
    assert(!precacheUrls.some((u) => /media\/tutorial\//.test(u) || /^sprites\//.test(u) || /^anim\//.test(u)), 'precache excludes sprites and anim atlases (tutorial media removed)');
    assert(!precacheUrls.some((u) => /assets\/(DataPage|GuidePage|FusionPage|TutorialPage)-/.test(u)), 'precache has no removed DataPage/GuidePage/FusionPage/TutorialPage chunks');

    // Warm routes online, then go offline (seedBuilds migrated into the IndexedDB library).
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('.build-card');
    for (const [route, selector] of [
      ['/builds', '.home'],
      ['/compare', '.compare-page'],
      ['/codex', '.codex-page'],
      ['/codex?tab=scenarios', '.codex-scenario-row'],
      ['/codex?tab=data', '.codex-data'],
      [`/build/${MAIN_BUILD.id}`, '.wb-head'],
      [`/build/${MAIN_BUILD.id}/numbers`, '.numbers-obs-rail'],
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
    await page.waitForSelector('[data-welcome-home]', { timeout: 15000 });
    await page.waitForSelector('[data-welcome-hero]', { timeout: 15000 });
    assert((await page.locator('[data-welcome-home]').getAttribute('data-saved-count')) === '1' && (await page.locator('.w-recent-card').count()) === 1, 'offline welcome home renders with the saved build in Your Atlas');
    await page.evaluate(() => { location.hash = '#/builds'; });
    await page.waitForSelector('.home', { timeout: 15000 });
    await page.waitForSelector('.build-card', { timeout: 15000 });
    assert((await page.locator('.build-card').count()) === 1, 'offline Builds renders saved build');
    await page.evaluate((id) => { location.hash = `#/build/${id}/numbers`; }, MAIN_BUILD.id);
    await page.waitForSelector('.numbers-page .numbers-obs-rail', { timeout: 15000 });
    assert((await page.locator('[data-numbers-rail] [data-observatory-metric]').count()) === 4, 'offline Numbers Observatory renders 4 rail gauges');
    await page.evaluate((id) => { location.hash = `#/build/${id}/replay`; }, MAIN_BUILD.id);
    await page.waitForSelector('.replay-page .replay-panel', { timeout: 15000 });
    await page.evaluate((id) => { location.hash = `#/build/${id}/playbook`; }, MAIN_BUILD.id);
    await page.waitForSelector('.playbook-page .plan-page-sheet', { timeout: 15000 });
    await page.evaluate(() => { location.hash = '#/codex?tab=data&dataView=overview'; });
    await page.waitForSelector('.codex-data', { timeout: 15000 });
    await page.waitForTimeout(350);
    assert((await page.locator('.data-md-nav .data-md-item').count()) === 13 && (await page.locator('.data-trust-tile').count()) === 0 && norm(await page.locator('.codex-data-toolbar').innerText()) === 'Data explorer · All indexed records', 'offline Codex Data renders explorer-only (13 entries, no Overview trust tiles; legacy dataView=overview aliases to explorer:all)');
    await page.evaluate(() => { location.hash = '#/tutorial'; });
    await page.waitForSelector('.home', { timeout: 15000 });
    assert((await page.locator('.tutorial-page').count()) === 0, 'offline /tutorial redirects to Builds (Tutorial removed)');
    await page.evaluate(() => { location.hash = '#/settings?section=about'; });
    await page.waitForSelector('.settings-page', { timeout: 15000 });
    assert(/Version/.test(norm(await page.locator('#settings-sec-about').innerText())), 'offline Settings renders');
    await context.setOffline(false);
    ok(`PWA offline + update prompt: ${expectedPrecache}-entry precache includes data shards + api-config + lazy chunks (incl Welcome/Showcase/Replay/Compare/Codex route chunks), excludes sprites/anim (no Tutorial chunk/media); offline Welcome home (brand hero)/Builds/Numbers Observatory/Replay/Playbook/Codex Data explorer (13 entries, no Overview trust tiles; legacy dataView=overview aliases)/Settings all render and /tutorial redirects to Builds; update prompt never shows on first install (no controller), prompts only with older controller + waiting worker with Reload + Dismiss, Dismiss persists per sessionStorage swUrl key across reload, 390px toast sits below topbar with 36px dismiss and no overflow`);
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
      ['/', 'Welcome', 500],
      ['/builds', 'Builds', 300],
      ['/codex', 'Codex', 450],
      ['/codex?tab=data', 'Data', 450],
      ['/compare', 'Compare', 1200],
      [`/build/${MAIN_BUILD.id}`, 'Workbench', 450],
      [`/build/${MAIN_BUILD.id}/numbers`, 'Numbers', 450],
      [`/build/${MAIN_BUILD.id}/replay?beat=2`, 'Replay', 450],
      [`/build/${MAIN_BUILD.id}/playbook`, 'Playbook', 450],
      [`/build/${MAIN_BUILD.id}/numbers?tab=optimize`, 'Optimize', 900],
      [`/build/${MAIN_BUILD.id}/upgrade`, 'Upgrade', 450],
      [`/build/${MAIN_BUILD.id}/submit`, 'Submit', 450],
      ['/settings?section=storage', 'Settings', 400],
      ['/profile', 'Profile', 400],
      ['/videos', 'Videos', 600],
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

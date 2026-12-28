/**
 * Deterministic demo fixtures for Shared/Submit visuals (screenshots + tutorial video).
 * Built from the real seeded demo builds in seed.mjs. Used only via Playwright route
 * interception while capturing; nothing here is written to the live backend or data shards.
 */
import { seedBuilds } from './seed.mjs';

function clone(v) { return JSON.parse(JSON.stringify(v)); }

const SPEC_NAMES = {
  'spec:hell-knight': 'Hell Knight',
  'spec:animator': 'Animator',
  'spec:pyromancer': 'Pyromancer',
};

function extrasOf(build) {
  const party = build.party.filter((s) => !!s.creatureId);
  return {
    fusionCount: party.filter((s) => !!s.fusionId).length,
    anointmentCount: (build.anointments ?? []).length,
    relicCount: (build.relics ?? []).length,
    netherTraitCount: party.reduce((n, s) => n + (s.nether?.traitIds ?? []).filter(Boolean).length, 0),
    artifactTraitCount: party.filter((s) => !!s.artifactTraitId).length,
    creatureCount: party.length,
    missing: [],
  };
}

function voteEntry(id, counts) {
  const base = { up: 0, down: 0, heart: 0, laugh: 0, hooray: 0, confused: 0, rocket: 0, eyes: 0, ...counts };
  const total = Object.values(base).reduce((a, b) => a + b, 0);
  return { id, ...base, total, net: base.up - base.down, capturedAt: '2026-12-22T18:00:00.000Z', stale: false };
}

export const FIXTURE_IDS = {
  approved: ['sub_fixture_vanguard', 'sub_fixture_corpse'],
  pending: ['sub_fixture_efreet', 'sub_fixture_mid'],
};

export function approvedSharedShard() {
  const [hk, anim] = seedBuilds();
  const make = (build, def) => {
    const b = clone(build);
    b.id = def.buildId;
    b.name = def.name;
    b.originSharedId = def.sharedId;
    return {
      id: def.sharedId,
      slug: def.slug,
      submissionId: def.submissionId,
      name: def.name,
      buildName: def.name,
      specId: b.specializationId,
      specName: SPEC_NAMES[b.specializationId] ?? null,
      anySpec: false,
      stage: 'guilds',
      stageLabel: 'Guilds · RD 415+',
      rd: 415,
      experimental: false,
      tags: def.tags,
      author: def.author,
      credit: def.author,
      description: def.description,
      setup: def.setup,
      turnOrder: def.setup,
      reviewer: 'IrulanSB',
      reviewedAt: '2026-12-21T10:00:00.000Z',
      approvedAt: '2026-12-21T12:00:00.000Z',
      publishedRevision: 1,
      provenanceNote: 'Fixture record for layout capture (not a live submission).',
      build: b,
      extras: extrasOf(b),
    };
  };
  const records = [
    make(hk, {
      sharedId: 'shared:fixture-infernal-vanguard',
      slug: 'fixture-infernal-vanguard',
      submissionId: FIXTURE_IDS.approved[0],
      buildId: 'shared_hk_vanguard',
      name: 'Infernal Vanguard — Guilds Endgame',
      author: 'Kaelen',
      tags: ['endgame', 'boss-killer', 'glass-cannon'],
      description: 'Six Asura fusions stack Pyre and Sword Dance for fast Guilds-era clears.',
      setup: 'Open with Asura Bonebreaker to spread Pyre, then chain fused Sword Dance procs into Flame Lash spell gems.',
    }),
    make(anim, {
      sharedId: 'shared:fixture-corpse-bloom',
      slug: 'fixture-corpse-bloom',
      submissionId: FIXTURE_IDS.approved[1],
      buildId: 'shared_anim_corpse',
      name: 'Corpse Bloom — Summoner Endgame',
      author: 'Mira',
      tags: ['combo', 'realm-push'],
      description: 'Animator death triggers feed a wide wall of corpses and spell-gem burst turns.',
      setup: 'Keep the Wight line alive while Thrive on Death stacks, then detonate corpses into the boss wave.',
    }),
  ];
  return {
    meta: {
      schemaVersion: 1,
      generatedAt: '2026-12-22T18:00:00.000Z',
      count: records.length,
      reviewPolicy: 'owner-approved-shared-builds',
      note: 'Fixture shared records for local screenshot/video capture only.',
    },
    builds: records,
  };
}

export function pendingFeedFixture() {
  const [, , pyro, mid] = seedBuilds();
  const make = (build, def) => {
    const b = clone(build);
    const party = b.party.map((s) => ({ creatureId: s.creatureId, fusionId: s.fusionId }));
    return {
      id: def.id,
      submissionId: def.id,
      title: def.title,
      name: def.title,
      url: `https://iru-api.iru-api.workers.dev/v1/atlas/submissions/${def.id}`,
      htmlUrl: `https://iru-api.iru-api.workers.dev/v1/atlas/submissions/${def.id}`,
      author: def.author,
      createdAt: def.createdAt,
      updatedAt: def.createdAt,
      labels: [],
      status: 'pending',
      votes: voteEntry(def.id, def.votes),
      preview: {
        formatVersion: 2,
        submissionId: def.id,
        title: def.title,
        credit: def.author,
        stage: def.stage,
        specializationId: b.specializationId,
        specName: SPEC_NAMES[b.specializationId] ?? null,
        rd: def.rd,
        tags: def.tags,
        experimental: false,
        summary: def.summary,
        strategy: def.strategy,
        party,
        partyCount: party.filter((s) => s.creatureId).length,
      },
      build: b,
      revision: 1,
    };
  };
  return {
    ok: true,
    generatedAt: '2026-12-22T18:00:00.000Z',
    cached: false,
    stale: false,
    repo: 'IrulanSB/siralim-atlas',
    pending: [
      make(pyro, {
        id: FIXTURE_IDS.pending[0],
        title: 'Efreet Living Flame — Guilds Push',
        author: 'Sable',
        stage: 'guilds',
        rd: 415,
        tags: ['endgame', 'combo', 'thematic'],
        votes: { up: 14, down: 2, heart: 6, rocket: 3 },
        createdAt: '2026-12-22T15:20:00.000Z',
        summary: 'Efreet spell-gem burn party tuned for Guilds-era realm pushes.',
        strategy: 'Stack spell potency on the Efreet line, open with Kindle, and convert burn stacks with Inferno before the enemy acts.',
      }),
      make(mid, {
        id: FIXTURE_IDS.pending[1],
        title: 'Infernal Vanguard — Mid-game 4/6',
        author: 'Tovan',
        stage: 'story',
        rd: 60,
        tags: ['budget', 'beginner-friendly'],
        votes: { up: 9, down: 1, heart: 4 },
        createdAt: '2026-12-21T19:05:00.000Z',
        summary: 'Four-slot Hell Knight core that upgrades cleanly into the endgame Vanguard.',
        strategy: 'Uses tier-15 swords and tier-10 spell gems, so it is cheap to assemble while leveling through the story realms.',
      }),
    ],
  };
}

export function votesFixture() {
  return {
    ok: true,
    votes: {
      [FIXTURE_IDS.approved[0]]: voteEntry(FIXTURE_IDS.approved[0], { up: 38, down: 3, heart: 11, rocket: 7, eyes: 4 }),
      [FIXTURE_IDS.approved[1]]: voteEntry(FIXTURE_IDS.approved[1], { up: 27, down: 2, heart: 8, hooray: 3, rocket: 5 }),
      'shared:fixture-infernal-vanguard': voteEntry(FIXTURE_IDS.approved[0], { up: 38, down: 3, heart: 11, rocket: 7, eyes: 4 }),
      'shared:fixture-corpse-bloom': voteEntry(FIXTURE_IDS.approved[1], { up: 27, down: 2, heart: 8, hooray: 3, rocket: 5 }),
    },
  };
}

/** Blocks live backend reads with honest empty responses (never writes anything). */
export async function installEmptyBackend(page) {
  const json = (body) => ({ status: 200, contentType: 'application/json; charset=utf-8', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });
  await page.route('**/v1/atlas/pending*', (route) => route.fulfill(json({ ok: true, pending: [], generatedAt: '2026-12-22T00:00:00.000Z', cached: false, stale: false, repo: 'IrulanSB/siralim-atlas' })));
  await page.route('**/v1/atlas/submissions*', (route) => route.fulfill(json({ ok: true, submissions: [] })));
  await page.route('**/v1/atlas/votes?*', (route) => route.fulfill(json({ ok: true, votes: {} })));
  await page.route('**/v1/atlas/votes', (route) => route.fulfill(json({ ok: true, votes: {} })));
}

/** Removes the Shared fixture route interceptors again. */
export async function removeSharedFixtures(page) {
  await page.unroute('**/data/sharedBuilds.json').catch(() => {});
  await page.unroute('**/v1/atlas/pending*').catch(() => {});
  await page.unroute('**/v1/atlas/submissions*').catch(() => {});
  await page.unroute('**/v1/atlas/votes?ids=*').catch(() => {});
  await page.unroute('**/v1/atlas/votes?*').catch(() => {});
  await page.unroute('**/v1/atlas/votes').catch(() => {});
}

/** Installs Playwright route interceptors for Shared fixtures. Call before page.goto. */
export async function installSharedFixtures(page, { shard = true, pending = true } = {}) {
  const json = (body) => ({ status: 200, contentType: 'application/json; charset=utf-8', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });
  if (shard) {
    await page.route('**/data/sharedBuilds.json', (route) => route.fulfill(json(approvedSharedShard())));
  }
  // Keep fixture contexts fully offline/deterministic: the live approved-list endpoint would
  // otherwise add real community rows on top of the two fixture records.
  await page.route('**/v1/atlas/submissions*', (route) => route.fulfill(json({ ok: true, submissions: [] })));
  if (pending) {
    await page.route('**/v1/atlas/pending*', (route) => route.fulfill(json(pendingFeedFixture())));
    await page.route('**/v1/atlas/votes?ids=*', (route) => route.fulfill(json(votesFixture())));
    await page.route('**/v1/atlas/votes?*', (route) => route.fulfill(json(votesFixture())));
    await page.route('**/v1/atlas/votes', (route) => route.fulfill(json(votesFixture())));
  }
}

if (process.argv[1] && process.argv[1].endsWith('fixtures.mjs')) {
  const shard = approvedSharedShard();
  const pending = pendingFeedFixture();
  console.log('approved fixture:', shard.builds.map((b) => `${b.id} (${b.party ?? ''}${b.extras.creatureCount}/6) ${b.name}`).join(' | '));
  console.log('pending fixture:', pending.pending.map((p) => `${p.id} ${p.title}`).join(' | '));
}

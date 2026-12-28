// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { AppData, Build, SharedBuildRecord } from './types';
import { buildIndexes } from './sim/dataCore';
import { createEmptyBuild, validateBuild } from './build';
import {
  SHARED_STAGE_FILTERS,
  sharedBuildById,
  sharedBuildEntry,
  sharedBuildsOf,
  sharedOriginOf,
  sharedSpecLabel,
  stageFilterFor,
} from './sharedBuilds';
import {
  migrateLegacyBuild,
  migrateStoredBuilds,
  normalizeOriginSharedId,
  stripLegacyCommunityNotes,
} from './buildMigration';
import { computeSimulatedEvidence, evidenceBarPct, hasUsableEvidence } from './communityEvidence';
import { makeTestBuild, testData, testIndex } from '../features/playbook/playbookTestFixtures';

function readShard<T>(name: string): T {
  const url = new URL(`../../public/data/${name}.json`, import.meta.url);
  return JSON.parse(fs.readFileSync(url, 'utf8')) as T;
}

const data: AppData = {
  meta: readShard<AppData['meta']>('meta'),
  creatures: readShard<AppData['creatures']>('creatures'),
  traits: readShard<AppData['traits']>('traits'),
  materials: readShard<AppData['materials']>('materials'),
  spells: readShard<AppData['spells']>('spells'),
  specs: readShard<AppData['specs']>('specs'),
  perks: readShard<AppData['perks']>('perks'),
  relics: readShard<AppData['relics']>('relics'),
  cards: readShard<AppData['cards']>('cards'),
  artifactMods: readShard<AppData['artifactMods']>('artifactMods'),
  gemProps: readShard<AppData['gemProps']>('gemProps'),
  reference: readShard<AppData['reference']>('reference'),
  rules: readShard<AppData['rules']>('rules'),
  sharedBuilds: readShard<AppData['sharedBuilds']>('sharedBuilds'),
  scenarios: readShard<AppData['scenarios']>('scenarios'),
};
const index = buildIndexes(data);

function fixtureBuild(name = 'Evoker Fixture'): Build {
  const b = createEmptyBuild(data.meta.snapshot, name);
  b.specializationId = 'spec:evoker';
  b.party[0].creatureId = 'creature:aegis-angel';
  b.party[0].fusionId = 'creature:diamond-paragon';
  b.party[1].creatureId = 'creature:asura-blooddrinker';
  b.relics = [{ id: 'relic_plan_0', relicId: data.relics[0].id, bearer: 0, rank: 1 }];
  return b;
}

const record: SharedBuildRecord = {
  id: 'shared:synthetic-evoker',
  slug: 'synthetic-evoker',
  submissionId: null,
  name: 'Synthetic Evoker',
  buildName: 'Evoker — Synthetic Evoker',
  specId: 'spec:evoker',
  specName: 'Evoker',
  anySpec: false,
  stage: 'guilds',
  stageLabel: 'Guilds · RD 415+',
  rd: 420,
  experimental: false,
  tags: ['endgame'],
  author: 'Submitter',
  credit: 'Submitter Credit',
  description: 'Synthetic shared build fixture.',
  reviewer: 'Reviewer',
  reviewedAt: '2026-12-01T00:00:00.000Z',
  approvedAt: '2026-12-02T00:00:00.000Z',
  publishedRevision: 1,
  provenanceNote: 'Synthetic provenance',
  build: fixtureBuild('Evoker — Synthetic Evoker'),
  extras: {
    fusionCount: 1, anointmentCount: 0, relicCount: 1, netherTraitCount: 0,
    artifactTraitCount: 0, creatureCount: 2, missing: ['Cards'],
  },
};

function dataWithShared(builds: SharedBuildRecord[]): AppData {
  return {
    ...data,
    sharedBuilds: {
      ...data.sharedBuilds,
      meta: { ...data.sharedBuilds.meta, count: builds.length },
      builds,
    },
  };
}

const LEGACY_NOTE = [
  'This older planner link lists more Anointments than the 2.0 base cap of 5; only the first five are kept — swap them in the workbench.',
  'Community build by Westrah (Gamer of Passion - Siralim Ultimate Community Build Directory).',
  'Gate of the Gods · RD 240+ · tested at Realm Depth 245 · 2.0 era · high confidence.',
  'Mandatory: Keep an Occultist in the first slot and keep the Clawing Cockatrice trait in the team.',
  'Source: the Siralim Planner link encodes the specialization, creatures + fusions + traits, Nether traits, Anointments and Relics only. Artifact types/tiers/materials, Spell Gems, cards, scrolls and specialization perks are not in the link — fill them in the workbench and read the author\'s guide for those details.',
  'Planner link: https://berated-bert.github.io/siralim-planner/?b=abc&s=EV',
].join(' ');

describe('sharedBuilds helpers', () => {
  it('reads sharedBuilds from AppData safely', () => {
    expect(sharedBuildsOf(data)).toEqual([]);
    const shared = dataWithShared([record]);
    expect(sharedBuildsOf(shared)).toEqual([record]);
    expect(sharedBuildsOf(null)).toEqual([]);
    expect(sharedBuildsOf(undefined)).toEqual([]);
    expect(sharedBuildsOf({ ...data, sharedBuilds: { ...data.sharedBuilds, builds: 'bad' } } as unknown as AppData)).toEqual([]);
    expect(sharedBuildsOf({} as AppData)).toEqual([]);
  });

  it('resolves shared records by record id, build id or slug', () => {
    const shared = dataWithShared([record]);
    expect(sharedBuildById(shared, record.id)).toBe(record);
    expect(sharedBuildById(shared, record.build.id)).toBe(record);
    expect(sharedBuildById(shared, record.slug)).toBe(record);
    expect(sharedBuildById(shared, 'shared:missing')).toBeNull();
    expect(sharedBuildById(shared, null)).toBeNull();
    expect(sharedBuildById(shared, undefined)).toBeNull();
    expect(sharedBuildById(data, record.id)).toBeNull();
  });

  it('resolves originSharedId only (legacy originCommunityId is ignored)', () => {
    const shared = dataWithShared([record]);
    expect(sharedOriginOf(shared, { ...fixtureBuild(), originSharedId: record.id })).toBe(record);
    expect(sharedOriginOf(shared, { ...fixtureBuild(), originSharedId: record.build.id })).toBe(record);
    expect(sharedOriginOf(shared, { ...fixtureBuild(), originSharedId: 'shared:missing' })).toBeNull();
    expect(sharedOriginOf(shared, fixtureBuild())).toBeNull();
    expect(sharedOriginOf(shared, null)).toBeNull();
    const legacy = { ...fixtureBuild(), originCommunityId: record.id } as unknown as Build;
    expect(sharedOriginOf(shared, legacy)).toBeNull();
  });

  it('builds CompareEntry-shaped shared entries without mutating the record build', () => {
    const entry = sharedBuildEntry(record);
    expect(entry.source).toBe('library');
    expect(entry.key).toBe(`lib:${record.id}`);
    expect(entry.key).toBe('lib:shared:synthetic-evoker');
    expect(entry.name).toBe(record.name);
    expect(entry.build.name).toBe(record.buildName);
    expect(entry.build.originSharedId).toBe(record.id);
    expect(entry.build.specializationId).toBe('spec:evoker');
    expect(entry.build.party[0].creatureId).toBe('creature:aegis-angel');
    expect(entry.build.party[0].fusionId).toBe('creature:diamond-paragon');
    expect(entry.record).toBe(record);
    expect(entry.subtitle).toContain('Evoker');
    expect(entry.subtitle).toContain('Submitter');
    expect(entry.subtitle).toContain('RD 420');
    expect('originSharedId' in record.build).toBe(false);
    expect('originCommunityId' in entry.build).toBe(false);

    const exp = sharedBuildEntry({ ...record, id: 'shared:exp', experimental: true, rd: null, author: '', credit: 'Credit Only' });
    expect(exp.subtitle).toContain('experimental');
    expect(exp.subtitle).toContain('Credit Only');
    expect(exp.subtitle).not.toContain('RD ');
  });

  it('provides spec and stage helpers without legacy directory/confidence constants', () => {
    expect(sharedSpecLabel(record)).toBe('Evoker');
    expect(sharedSpecLabel({ ...record, specName: null })).toBe('Any specialization');
    expect(SHARED_STAGE_FILTERS.map((s) => s.id)).toEqual(['story', 'post-story', 'gotg', 'guilds']);
    expect(stageFilterFor('gotg')).toMatchObject({ id: 'gotg', label: 'Gate of the Gods', band: 'RD 240+' });
    expect(stageFilterFor('unknown')).toMatchObject({ id: 'unknown', label: 'Stage not stated' });
    expect(stageFilterFor('other')).toEqual({ id: 'other', label: 'other', band: '', hint: '' });
  });

  it('publishes a consistent shard and synthetic shared builds validate against the snapshot', () => {
    expect(Array.isArray(data.sharedBuilds.builds)).toBe(true);
    expect(data.sharedBuilds.meta.count).toBe(data.sharedBuilds.builds.length);
    for (const rec of data.sharedBuilds.builds) {
      expect(index.sharedBuildById?.get(rec.id)).toBe(rec);
      expect(validateBuild(rec.build, data, index).filter((i) => i.severity === 'error')).toEqual([]);
    }
    expect(validateBuild(record.build, data, index)).toEqual([]);
    expect(validateBuild(fixtureBuild(), data, index)).toEqual([]);
  });
});

describe('legacy community note sanitization', () => {
  it('removes the exact generated builder note and keeps user notes', () => {
    expect(stripLegacyCommunityNotes(LEGACY_NOTE)).toBe('');
    expect(stripLegacyCommunityNotes(`${LEGACY_NOTE} My own note kept here.`)).toBe('My own note kept here.');
    expect(stripLegacyCommunityNotes(`My note first. ${LEGACY_NOTE}`)).toBe('My note first.');
    expect(stripLegacyCommunityNotes(`${LEGACY_NOTE}\n\nMy line one\nMy line two`)).toBe('My line one\nMy line two');

    // CRLF and blank-line normalization on user notes.
    expect(stripLegacyCommunityNotes('  First line  \r\n\r\n\r\n\r\nSecond line  ')).toBe('First line\n\nSecond line');
    expect(stripLegacyCommunityNotes('   ')).toBe('');
    expect(stripLegacyCommunityNotes(null)).toBe('');
    expect(stripLegacyCommunityNotes(42)).toBe('');
  });

  it('handles every legacy stage/confidence variant and the capped-anointments note', () => {
    const variants = [
      'Story · RD 1–64 · 2.0 era · high confidence.',
      'Post-story · RD 65+ · tested at Realm Depth 90 · 2.0 beta era · medium confidence.',
      'Gate of the Gods · RD 240+ · Pre-2.0 era · older link (still decodes in the 2.0 planner).',
      'Guilds · RD 415+ · tested at Realm Depth 540 · 2.0 era · high confidence.',
      'Story era (inferred from post) · mentioned RD 85 · Pre-2.0 era · older link (still decodes in the 2.0 planner).',
      'Late game (inferred from post) · mentioned RD 1275 · tested at Realm Depth 1275 · Pre-2.0 era · older link (still decodes in the 2.0 planner).',
      'Stage not stated · 2.0 beta era · medium confidence.',
    ];
    for (const stage of variants) {
      const note = [
        'Community build by Tester (Reddit — r/Siralim).',
        stage,
        'Source: the Siralim Planner link encodes the specialization, creatures + fusions + traits, Nether traits, Anointments and Relics only. Artifact types/tiers/materials, Spell Gems, cards, scrolls and specialization perks are not in the link — fill them in the workbench and read the author\'s guide for those details.',
        'Planner link: https://berated-bert.github.io/siralim-planner/?b=xyz',
      ].join(' ');
      expect(stripLegacyCommunityNotes(note), stage).toBe('');
      expect(stripLegacyCommunityNotes(`${note} User addendum.`), stage).toBe('User addendum.');
    }
  });

  it('aggressively strips fragments when legacy origin fields are present', () => {
    const fragmentsOnly = 'My note. Community build by Tester (Forum). Planner link: https://berated-bert.github.io/siralim-planner/?b=xyz  Trailing note.';
    expect(stripLegacyCommunityNotes(fragmentsOnly)).toContain('Community build by Tester');
    expect(stripLegacyCommunityNotes(fragmentsOnly, { aggressive: true })).toBe('My note.\n\nTrailing note.');
  });
});

describe('legacy build migration', () => {
  it('strips dead origins and generated notes while keeping user notes and all build data', () => {
    const original = fixtureBuild('Legacy copy');
    original.notes = `${LEGACY_NOTE}\n\nKeep this user note.\n\n\nAlso this line.`;
    original.anointments = [data.perks.find((p) => p.anointmentEligible)!.id];
    original.cardTargets = { [data.cards[0].id]: 2 };
    const legacyRaw = {
      ...original,
      originCommunityId: 'community:never-battle-occultist-evoker',
      originPresetId: 'preset:old-sample',
    };

    const migrated = migrateLegacyBuild(legacyRaw)!;
    expect(migrated).toBeTruthy();
    expect(migrated).not.toBe(legacyRaw);
    expect('originCommunityId' in migrated).toBe(false);
    expect('originPresetId' in migrated).toBe(false);
    expect(migrated.originSharedId).toBeUndefined();
    expect(migrated.notes).toBe('Keep this user note.\n\nAlso this line.');
    expect(migrated.party).toHaveLength(6);
    expect(migrated.party[0].creatureId).toBe('creature:aegis-angel');
    expect(migrated.party[0].fusionId).toBe('creature:diamond-paragon');
    expect(migrated.party[1].creatureId).toBe('creature:asura-blooddrinker');
    expect(migrated.specializationId).toBe('spec:evoker');
    expect(migrated.anointments).toEqual(original.anointments);
    expect(migrated.cardTargets).toEqual(original.cardTargets);
    expect(migrated.relics).toEqual(original.relics);
    expect('originCommunityId' in migrated).toBe(false);
    expect((legacyRaw as unknown as Record<string, unknown>).originCommunityId).toBe('community:never-battle-occultist-evoker');
    expect(legacyRaw.notes).toContain('Community build by');

    // The migrated copy stays a valid build against the current snapshot.
    expect(validateBuild(migrated, data, index)).toEqual([]);
  });

  it('keeps only a valid originSharedId and never throws on malformed legacy values', () => {
    const raw = {
      ...fixtureBuild('Shared copy'),
      originSharedId: '  shared:synthetic-evoker  ',
      originCommunityId: { bad: true },
      originPresetId: 42,
      notes: null,
      isSample: false,
    };
    const migrated = migrateLegacyBuild(raw)!;
    expect(migrated.originSharedId).toBe('shared:synthetic-evoker');
    expect('originCommunityId' in migrated).toBe(false);
    expect('originPresetId' in migrated).toBe(false);
    expect(migrated.notes).toBe('');
    expect('isSample' in migrated).toBe(false);

    for (const bad of ['', '   ', 'bad id', 'x'.repeat(250), 17, null, undefined, {}, []]) {
      const out = migrateLegacyBuild({ ...fixtureBuild(), originSharedId: bad })!;
      expect('originSharedId' in out).toBe(false);
      expect(out.originSharedId).toBeUndefined();
    }
    expect(normalizeOriginSharedId(' shared:ok ')).toBe('shared:ok');
    expect(normalizeOriginSharedId('shared:ok')).toBe('shared:ok');
    expect(normalizeOriginSharedId('x'.repeat(201))).toBeUndefined();

    // Non-object inputs are rejected safely.
    for (const input of [null, undefined, 42, 'text', true, [], [1, 2]]) {
      expect(() => migrateLegacyBuild(input)).not.toThrow();
      expect(migrateLegacyBuild(input)).toBeNull();
    }
  });

  it('migrates the persisted builds list, dropping samples and invalid entries', () => {
    const legacy = { ...fixtureBuild('Legacy stored'), originCommunityId: 'community:old', notes: `${LEGACY_NOTE} Kept.` };
    const sharedCopy = { ...fixtureBuild('Shared stored'), originSharedId: 'shared:synthetic-evoker' };
    const sample = { ...fixtureBuild('Old sample'), isSample: true };
    const out = migrateStoredBuilds([
      legacy,
      null,
      'garbage',
      sample,
      { id: 'no_party', notes: '' },
      { ...fixtureBuild('No id'), id: '' },
      sharedCopy,
    ]);
    expect(out).toHaveLength(2);
    expect(out[0].name).toBe('Legacy stored');
    expect('originCommunityId' in out[0]).toBe(false);
    expect(out[0].notes).toBe('Kept.');
    expect(out[1].name).toBe('Shared stored');
    expect(out[1].originSharedId).toBe('shared:synthetic-evoker');
    expect(migrateStoredBuilds(null)).toEqual([]);
    expect(migrateStoredBuilds({ builds: [] })).toEqual([]);
  });
});

describe('community Simulated evidence', () => {
  it('returns null instead of throwing for unusable data', () => {
    expect(computeSimulatedEvidence({} as AppData, makeTestBuild())).toBeNull();
    expect(computeSimulatedEvidence(testData, null)).toBeNull();
    expect(computeSimulatedEvidence(testData, { party: null } as never)).toBeNull();
  });

  it('computes deterministic Simulated evidence with finite metrics for a real fixture build', () => {
    const build = makeTestBuild({ name: 'Evidence Fixture' });
    const evidence = computeSimulatedEvidence(testData, build, { index: testIndex, generatedAt: '2026-12-22T12:00:00.000Z' });
    expect(evidence).not.toBeNull();
    const e = evidence!;
    expect(e.kind).toBe('simulated');
    expect(e.generatedAt).toBe('2026-12-22T12:00:00.000Z');
    expect(e.dataVersion).toBe(String(testData.meta.snapshot));
    expect(Number.isFinite(e.dummy.expectedDamage)).toBe(true);
    expect(e.dummy.expectedDamage).toBeGreaterThanOrEqual(0);
    expect(Number.isFinite(e.enemy.survivabilityPct)).toBe(true);
    expect(e.enemy.survivabilityPct).toBeGreaterThanOrEqual(0);
    expect(e.enemy.survivabilityPct).toBeLessThanOrEqual(100);
    expect(e.dummy.consistencyPct).toBeGreaterThanOrEqual(0);
    expect(e.dummy.consistencyPct).toBeLessThanOrEqual(100);
    expect(typeof e.score).toBe('number');
    expect(e.score!).toBeGreaterThanOrEqual(0);
    expect(e.score!).toBeLessThanOrEqual(100);
    expect(e.coverage.exactPct + e.coverage.approxPct + e.coverage.unmodeledPct).toBeGreaterThan(0);
    expect(hasUsableEvidence(e)).toBe(true);
    expect(hasUsableEvidence(null)).toBe(false);
    expect(hasUsableEvidence({} as never)).toBe(false);

    // Deterministic for the same build/seed except for the generated timestamp.
    const again = computeSimulatedEvidence(testData, build, { index: testIndex, generatedAt: '2026-12-22T12:00:00.000Z' })!;
    expect(again.dummy).toEqual(e.dummy);
    expect(again.enemy).toEqual(e.enemy);
    expect(again.coverage).toEqual(e.coverage);
    expect(again.score).toBe(e.score);
  });

  it('clamps bar percentages to 0–100', () => {
    expect(evidenceBarPct(52.34)).toBe(52.3);
    expect(evidenceBarPct(-5)).toBe(0);
    expect(evidenceBarPct(140)).toBe(100);
    expect(evidenceBarPct(null)).toBe(0);
    expect(evidenceBarPct(Number.NaN)).toBe(0);
  });
});

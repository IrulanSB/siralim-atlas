// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import fs from 'node:fs';
import type { AppData, Build, SharedBuildRecord } from '../../lib/types';
import { buildIndexes } from '../../lib/data';
import { createEmptyBuild, makeEmptyGem } from '../../lib/build';

export function readShard<T>(name: string): T {
  const url = new URL(`../../../public/data/${name}.json`, import.meta.url);
  return JSON.parse(fs.readFileSync(url, 'utf8')) as T;
}

export const testData: AppData = {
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

export const testIndex = buildIndexes(testData);

export function makeTestBuild(overrides: Partial<Build> = {}): Build {
  const build = createEmptyBuild(testData.meta.snapshot, 'Test Evoker');
  build.specializationId = 'spec:evoker';
  const creature = testData.creatures.find((c) => c.name === 'Aegis Angel');
  if (creature) build.party[0].creatureId = creature.id;
  build.party[0].gems = [makeEmptyGem(), makeEmptyGem(), makeEmptyGem()];
  return { ...build, ...overrides };
}

export function makeTestSharedRecord(build: Build, overrides: Partial<SharedBuildRecord> = {}): SharedBuildRecord {
  const slug = overrides.slug ?? 'test-shared-build';
  return {
    id: overrides.id ?? `shared:${slug}`,
    slug,
    submissionId: null,
    name: overrides.name ?? 'Shared test build',
    buildName: overrides.buildName ?? build.name,
    specId: overrides.specId !== undefined ? overrides.specId : build.specializationId,
    specName: overrides.specName !== undefined ? overrides.specName : 'Evoker',
    anySpec: overrides.anySpec ?? false,
    stage: overrides.stage ?? 'story',
    stageLabel: overrides.stageLabel ?? 'Story · RD 1–64',
    rd: overrides.rd ?? null,
    experimental: overrides.experimental ?? false,
    tags: overrides.tags ?? [],
    author: overrides.author ?? 'Test Author',
    credit: overrides.credit ?? 'Test Author',
    description: overrides.description ?? 'Shared test description.',
    whenToUse: overrides.whenToUse ?? 'When testing exports.',
    mandatory: overrides.mandatory ?? 'Keep the fixture creature.',
    gate: overrides.gate ?? 'Story gate note.',
    weakness: overrides.weakness ?? 'Weakness note from fixture.',
    setup: overrides.setup ?? 'Setup note from fixture.',
    turnOrder: overrides.turnOrder ?? 'Turn order note from fixture.',
    macros: overrides.macros ?? 'Macro line from fixture.',
    statPriorities: overrides.statPriorities ?? 'Stat priority note from fixture.',
    matchups: overrides.matchups ?? 'Matchup note from fixture.',
    changelog: overrides.changelog ?? 'Revision note from fixture.',
    contentWarnings: overrides.contentWarnings ?? ['Fixture content note.'],
    anointNotes: overrides.anointNotes ?? 'Anointment note from fixture.',
    relicNotes: overrides.relicNotes ?? 'Relic note from fixture.',
    reviewer: overrides.reviewer ?? 'Test Reviewer',
    reviewerNote: overrides.reviewerNote ?? 'Reviewed for tests.',
    reviewedAt: overrides.reviewedAt ?? '2026-12-01T00:00:00.000Z',
    approvedAt: overrides.approvedAt ?? '2026-12-02T00:00:00.000Z',
    publishedRevision: overrides.publishedRevision ?? 1,
    provenanceNote: overrides.provenanceNote ?? 'Test provenance.',
    build,
    extras: overrides.extras ?? {
      fusionCount: 0, anointmentCount: 0, relicCount: 0, netherTraitCount: 0,
      artifactTraitCount: 0, creatureCount: 1, missing: [],
    },
    ...overrides,
  };
}

export function dataWithShared(...records: SharedBuildRecord[]): AppData {
  return {
    ...testData,
    sharedBuilds: {
      ...testData.sharedBuilds,
      builds: records,
      meta: { ...testData.sharedBuilds.meta, count: records.length },
    },
  };
}

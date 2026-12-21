// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { AppData, Build, SharedBuildRecord } from './types';
import { buildIndexes } from './sim/dataCore';
import { createEmptyBuild } from './build';
import {
  clearComparePicks,
  defaultSharedAnchors,
  formatCompareKey,
  initialCompareSelection,
  loadComparePicks,
  normalizeCompareKeys,
  orderSavedBuildsForCompare,
  parseCompareSearch,
  recordCoverageCacheKey,
  resolveCompareEntries,
  resolveCompareEntriesDetailed,
  saveComparePicks,
  savedBuildCoverageCacheKey,
  savedBuildKeysForCompare,
  serializeCompareSearch,
  storageKeyForCompare,
  suggestRelevantLibrary,
  type CompareStorage,
} from './compare';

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

let syntheticSeq = 0;
const EMPTY_EXTRAS = {
  fusionCount: 0, anointmentCount: 0, relicCount: 0, netherTraitCount: 0, artifactTraitCount: 0, creatureCount: 0, missing: [],
};
const FULL_EXTRAS = {
  fusionCount: 1, anointmentCount: 5, relicCount: 2, netherTraitCount: 1, artifactTraitCount: 1, creatureCount: 3, missing: [],
};

function makeRecord(build: Build, overrides: Partial<SharedBuildRecord> = {}): SharedBuildRecord {
  const slug = overrides.slug ?? `synthetic-${syntheticSeq++}`;
  const id = overrides.id ?? `shared:${slug}`;
  const specId = overrides.specId !== undefined ? overrides.specId : build.specializationId;
  const spec = specId ? index.specById.get(specId) : null;
  const name = overrides.name ?? `Synthetic ${slug}`;
  return {
    id,
    slug,
    submissionId: null,
    name,
    buildName: overrides.buildName ?? `${spec?.name ?? 'Any spec'} — ${name}`,
    specId,
    specName: overrides.specName !== undefined ? overrides.specName : spec?.name ?? null,
    anySpec: overrides.anySpec ?? !specId,
    stage: overrides.stage ?? 'story',
    stageLabel: overrides.stageLabel ?? 'Story · RD 1–64',
    rd: overrides.rd ?? null,
    experimental: overrides.experimental ?? false,
    tags: overrides.tags ?? [],
    author: overrides.author ?? 'Author',
    credit: overrides.credit ?? 'Author',
    description: overrides.description ?? '',
    reviewer: 'Reviewer',
    reviewedAt: '2026-01-01T00:00:00.000Z',
    approvedAt: '2026-01-01T00:00:00.000Z',
    publishedRevision: 1,
    provenanceNote: '',
    build,
    extras: overrides.extras ?? EMPTY_EXTRAS,
    ...overrides,
  };
}

function withLibrary(builds: SharedBuildRecord[]): AppData {
  return {
    ...data,
    sharedBuilds: {
      ...data.sharedBuilds,
      meta: { ...data.sharedBuilds.meta, count: builds.length },
      builds,
    },
  };
}

function makeFixtureBuild(name: string, specId: string = 'spec:evoker'): Build {
  const b = createEmptyBuild(data.meta.snapshot, name);
  b.specializationId = specId;
  b.party[0].creatureId = 'creature:aegis-angel';
  b.party[0].fusionId = 'creature:diamond-paragon';
  b.party[1].creatureId = 'creature:asura-blooddrinker';
  return b;
}

const anchorRec = makeRecord(makeFixtureBuild('Evoker — Anchor'), {
  id: 'shared:evoker-anchor',
  slug: 'evoker-anchor',
  name: 'Evoker Anchor',
  specId: 'spec:evoker',
  specName: 'Evoker',
  stage: 'guilds',
  stageLabel: 'Guilds · RD 415+',
  rd: 420,
  tags: ['boss-killer', 'endgame'],
  author: 'Anchor Author',
  extras: FULL_EXTRAS,
});

const sameSpecRec = makeRecord(makeFixtureBuild('Evoker — Same'), {
  id: 'shared:evoker-same',
  slug: 'evoker-same',
  name: 'Evoker Same',
  specId: 'spec:evoker',
  specName: 'Evoker',
  stage: 'guilds',
  stageLabel: 'Guilds · RD 415+',
  rd: 430,
  tags: ['boss-killer', 'endgame'],
  author: 'Same Author',
  extras: { ...FULL_EXTRAS, relicCount: 1, anointmentCount: 2 },
});

const otherCleanRec = makeRecord(makeFixtureBuild('Cleric — Clean', 'spec:cleric'), {
  id: 'shared:cleric-clean',
  slug: 'cleric-clean',
  name: 'Cleric Clean',
  specId: 'spec:cleric',
  specName: 'Cleric',
  stage: 'story',
  stageLabel: 'Story · RD 1–64',
  rd: 40,
  tags: ['beginner-friendly'],
  author: 'Cleric Author',
  extras: { ...EMPTY_EXTRAS, fusionCount: 1, creatureCount: 3 },
});

const experimentalRec = makeRecord(makeFixtureBuild('Evoker — Experimental'), {
  id: 'shared:evoker-experimental',
  slug: 'evoker-experimental',
  name: 'Evoker Experimental',
  specId: 'spec:evoker',
  specName: 'Evoker',
  stage: 'guilds',
  stageLabel: 'Guilds · RD 415+',
  rd: 420,
  tags: ['boss-killer', 'endgame'],
  experimental: true,
  author: 'Exp Author',
  extras: FULL_EXTRAS,
});

function savedBuild(id: string, name: string, updatedAt: string, options: { originSharedId?: string; createdAt?: string } = {}): Build {
  const b = makeFixtureBuild(name);
  b.id = id;
  b.createdAt = options.createdAt ?? updatedAt;
  b.updatedAt = updatedAt;
  if (options.originSharedId) b.originSharedId = options.originSharedId;
  return b;
}

function savedCopyOf(record: SharedBuildRecord, id: string, updatedAt = '2026-05-01T00:00:00.000Z', name?: string): Build {
  return {
    ...record.build,
    id,
    name: name ?? `${record.name} (copy)`,
    createdAt: updatedAt,
    updatedAt,
    originSharedId: record.id,
  };
}

function memoryStorage(): CompareStorage & { dump: () => Record<string, string> } {
  const map = new Map<string, string>();
  return {
    getItem: (key) => (map.has(key) ? map.get(key)! : null),
    setItem: (key, value) => { map.set(key, value); },
    removeItem: (key) => { map.delete(key); },
    dump: () => Object.fromEntries(map),
  };
}

describe('compare auto-fill with an empty shared library', () => {
  const emptyData = withLibrary([]);

  it('auto-fills saved builds up to 3, most recently updated first, deterministically', () => {
    const saved = [
      savedBuild('build_old', 'Old', '2026-01-01T00:00:00.000Z'),
      savedBuild('build_new', 'Newest', '2026-04-01T00:00:00.000Z'),
      savedBuild('build_mid', 'Middle', '2026-03-01T00:00:00.000Z'),
      savedBuild('build_tie_b', 'Alpha', '2026-02-01T00:00:00.000Z'),
      savedBuild('build_tie_a', 'Beta', '2026-02-01T00:00:00.000Z'),
    ];
    const result = initialCompareSelection({ myBuilds: saved, data: emptyData, index });
    expect(result.entries.map((e) => e.key)).toEqual(['mine:build_new', 'mine:build_mid', 'mine:build_tie_b']);
    expect(result.entries.every((e) => e.source === 'mine')).toBe(true);
    expect(result.anchorKey).toBe('mine:build_new');
    expect(initialCompareSelection({ myBuilds: [...saved].reverse(), data: emptyData, index }).entries.map((e) => e.key))
      .toEqual(result.entries.map((e) => e.key));

    const two = initialCompareSelection({ myBuilds: saved, data: emptyData, index, limit: 2 });
    expect(two.entries.map((e) => e.key)).toEqual(['mine:build_new', 'mine:build_mid']);
    expect(two.anchorKey).toBe('mine:build_new');

    // createdAt then name/id break ties when updatedAt matches.
    const tieCreated = [
      savedBuild('build_a', 'Alpha', '2026-02-01T00:00:00.000Z', { createdAt: '2026-01-01T00:00:00.000Z' }),
      savedBuild('build_b', 'Zeta', '2026-02-01T00:00:00.000Z', { createdAt: '2026-02-01T00:00:00.000Z' }),
    ];
    expect(initialCompareSelection({ myBuilds: tieCreated, data: emptyData, index }).anchorKey).toBe('mine:build_b');
  });

  it('returns empty when neither saved builds nor shared builds exist', () => {
    expect(initialCompareSelection({ data: emptyData, index })).toEqual({ entries: [], anchorKey: null });
    expect(initialCompareSelection({ myBuilds: [], data: emptyData, index })).toEqual({ entries: [], anchorKey: null });
    expect(initialCompareSelection({ anchor: null, myBuilds: [], data: emptyData, index })).toEqual({ entries: [], anchorKey: null });
  });

  it('puts an explicit anchor first and fills remaining slots with other saved builds when the library is empty', () => {
    const anchor = savedBuild('build_anchor', 'Explicit Anchor', '2025-12-01T00:00:00.000Z');
    const saved = [
      savedBuild('build_old', 'Old', '2026-01-01T00:00:00.000Z'),
      savedBuild('build_new', 'Newest', '2026-04-01T00:00:00.000Z'),
      savedBuild('build_mid', 'Middle', '2026-03-01T00:00:00.000Z'),
      anchor,
    ];
    const result = initialCompareSelection({ anchor, myBuilds: saved, data: emptyData, index });
    expect(result.anchorKey).toBe('mine:build_anchor');
    expect(result.entries.map((e) => e.key)).toEqual(['mine:build_anchor', 'mine:build_new', 'mine:build_mid']);
    expect(result.entries.every((e) => e.source === 'mine')).toBe(true);

    const onlyAnchor = initialCompareSelection({ anchor, data: emptyData, index });
    expect(onlyAnchor.entries.map((e) => e.key)).toEqual(['mine:build_anchor']);
    expect(onlyAnchor.anchorKey).toBe('mine:build_anchor');

    const limitOne = initialCompareSelection({ anchor, myBuilds: saved, data: emptyData, index, limit: 1 });
    expect(limitOne.entries.map((e) => e.key)).toEqual(['mine:build_anchor']);
  });
});

describe('compare auto-fill with shared builds', () => {
  const libData = withLibrary([anchorRec, sameSpecRec, otherCleanRec, experimentalRec]);

  it('uses an explicit anchor first, fills with relevant shared suggestions and never other saved builds', () => {
    const anchor = savedCopyOf(anchorRec, 'build_anchor', '2025-12-01T00:00:00.000Z', 'Anchor Copy');
    const latestSaved = savedBuild('build_latest', 'Latest Saved', '2026-04-01T00:00:00.000Z');
    const otherSaved = savedBuild('build_other', 'Other Saved', '2026-03-01T00:00:00.000Z');
    const result = initialCompareSelection({ anchor, myBuilds: [otherSaved, anchor, latestSaved], data: libData, index });

    expect(result.anchorKey).toBe('mine:build_anchor');
    expect(result.entries[0].key).toBe('mine:build_anchor');
    expect(result.entries).toHaveLength(3);
    expect(result.entries.slice(1).every((e) => e.source === 'library')).toBe(true);
    expect(result.entries.some((e) => e.key === 'mine:build_latest' || e.key === 'mine:build_other')).toBe(false);
    expect(result.entries.some((e) => e.record?.id === anchorRec.id)).toBe(false);
    expect(result.entries.some((e) => e.record?.id === experimentalRec.id)).toBe(false);
    expect(result.entries.slice(1).every((e) => !e.record?.experimental)).toBe(true);
    expect(new Set(result.entries.map((e) => e.key)).size).toBe(3);
    // Same spec suggestion comes first.
    expect(result.entries[1].record?.id).toBe(sameSpecRec.id);
    expect(result.entries[1].build.originSharedId).toBe(sameSpecRec.id);

    const limitTwo = initialCompareSelection({ anchor, myBuilds: [latestSaved], data: libData, index, limit: 2 });
    expect(limitTwo.entries.map((e) => e.key)).toEqual(['mine:build_anchor', `lib:${sameSpecRec.id}`]);
  });

  it('uses the latest saved build as anchor when no explicit anchor is given', () => {
    const older = savedCopyOf(anchorRec, 'build_older', '2026-01-01T00:00:00.000Z', 'Older saved');
    const latest = savedBuild('build_latest', 'Latest saved', '2026-04-01T00:00:00.000Z');
    const other = savedBuild('build_other', 'Other saved', '2026-03-01T00:00:00.000Z');
    const result = initialCompareSelection({ myBuilds: [older, other, latest], data: libData, index });
    expect(result.anchorKey).toBe('mine:build_latest');
    expect(result.entries[0].key).toBe('mine:build_latest');
    expect(result.entries).toHaveLength(3);
    expect(result.entries.slice(1).every((e) => e.source === 'library')).toBe(true);
    expect(result.entries.some((e) => e.key === 'mine:build_older' || e.key === 'mine:build_other')).toBe(false);
    expect(new Set(result.entries.map((e) => e.key)).size).toBe(3);

    // Deterministic tie-break by name then id regardless of input order.
    const alpha = savedBuild('build_b', 'Alpha', '2026-04-01T00:00:00.000Z');
    const beta = savedBuild('build_a', 'Beta', '2026-04-01T00:00:00.000Z');
    expect(initialCompareSelection({ myBuilds: [beta, alpha], data: libData, index }).anchorKey).toBe('mine:build_b');
    expect(initialCompareSelection({ myBuilds: [alpha, beta], data: libData, index }).anchorKey).toBe('mine:build_b');
  });

  it('picks a clean default shared anchor and relevant suggestions when there are no saved builds', () => {
    const omitted = initialCompareSelection({ data: libData, index });
    const empty = initialCompareSelection({ myBuilds: [], data: libData, index });
    const defaults = defaultSharedAnchors(libData, index, 1);
    expect(defaults).toHaveLength(1);
    expect(defaults[0].experimental).toBe(false);
    expect(defaults[0].id).toBe(anchorRec.id);

    expect(omitted.entries).toHaveLength(3);
    expect(omitted.entries[0].source).toBe('library');
    expect(omitted.entries[0].key).toBe(`lib:${defaults[0].id}`);
    expect(omitted.anchorKey).toBe(omitted.entries[0].key);
    expect(omitted.entries.every((e) => !e.record?.experimental)).toBe(true);
    expect(omitted.entries.map((e) => e.key)).toEqual(empty.entries.map((e) => e.key));
    expect(new Set(omitted.entries.map((e) => e.key)).size).toBe(3);
    expect(omitted.entries.slice(1).every((e) => e.source === 'library')).toBe(true);
    expect(omitted.entries.some((e) => e.record?.id === defaults[0].id && e !== omitted.entries[0])).toBe(false);

    const expectedSuggestions = suggestRelevantLibrary(omitted.entries[0].build, libData, index, libData.sharedBuilds.builds.length)
      .filter((s) => !s.record.experimental)
      .slice(0, 2);
    expect(expectedSuggestions.map((s) => s.record.id)).toEqual(omitted.entries.slice(1).map((e) => e.record?.id));
    expect(expectedSuggestions.flatMap((s) => s.reasons).length).toBeGreaterThan(0);
  });

  it('passes coverage preferences through to auto-fill', () => {
    const highRec = makeRecord(makeFixtureBuild('Evoker — High'), {
      ...sameSpecRec, id: 'shared:evoker-high', slug: 'evoker-high', name: 'Evoker High',
    });
    const lowRec = makeRecord(makeFixtureBuild('Evoker — Low'), {
      ...sameSpecRec, id: 'shared:evoker-low', slug: 'evoker-low', name: 'Evoker Low',
    });
    const covData = withLibrary([anchorRec, highRec, lowRec, experimentalRec]);
    const anchor = savedCopyOf(anchorRec, 'build_anchor');
    const coverageByRecord: Record<string, number> = {
      [anchorRec.id]: 60,
      [highRec.id]: 95,
      [lowRec.id]: 30,
      [experimentalRec.id]: 99,
    };
    const result = initialCompareSelection({ anchor, data: covData, index, coverageByRecord });
    expect(result.entries.map((e) => e.record?.id ?? e.key)).toEqual([
      'mine:build_anchor',
      highRec.id,
      lowRec.id,
    ]);
    expect(result.entries.some((e) => e.record?.id === experimentalRec.id)).toBe(false);
  });

  it('allows experimental defaults only when the whole shared library is experimental', () => {
    const expData = withLibrary([experimentalRec]);
    const selected = initialCompareSelection({ data: expData, index });
    expect(selected.entries.length).toBeGreaterThanOrEqual(1);
    expect(selected.entries[0].source).toBe('library');
    expect(selected.entries[0].record?.experimental).toBe(true);
    expect(selected.anchorKey).toBe(`lib:${experimentalRec.id}`);
  });
});

describe('defaultSharedAnchors', () => {
  const evokerTop = makeRecord(makeFixtureBuild('Evoker — Top'), {
    id: 'shared:top-evoker', slug: 'top-evoker', name: 'Top Evoker',
    stage: 'guilds', stageLabel: 'Guilds · RD 415+', rd: 420, tags: ['endgame'],
    sourceUrl: 'https://example.test/top', plannerUrl: 'https://berated-bert.github.io/siralim-planner/?b=top',
    extras: FULL_EXTRAS,
  });
  const evokerSecond = makeRecord(makeFixtureBuild('Evoker — Second'), {
    id: 'shared:second-evoker', slug: 'second-evoker', name: 'Second Evoker',
    stage: 'post-story', stageLabel: 'Post-story · RD 65+', rd: 90,
    extras: { ...EMPTY_EXTRAS, fusionCount: 1, creatureCount: 3 },
  });
  const clericMid = makeRecord(makeFixtureBuild('Cleric — Mid', 'spec:cleric'), {
    id: 'shared:mid-cleric', slug: 'mid-cleric', name: 'Mid Cleric',
    specId: 'spec:cleric', specName: 'Cleric',
    stage: 'story', stageLabel: 'Story · RD 1–64', rd: 25, tags: ['beginner-friendly'],
    extras: { ...FULL_EXTRAS, anointmentCount: 2, relicCount: 1, artifactTraitCount: 0, netherTraitCount: 0 },
  });
  const animatorLower = makeRecord(makeFixtureBuild('Animator — Lower', 'spec:animator'), {
    id: 'shared:lower-animator', slug: 'lower-animator', name: 'Lower Animator',
    specId: 'spec:animator', specName: 'Animator',
    stage: 'story', stageLabel: 'Story · RD 1–64', rd: 45,
    extras: { ...EMPTY_EXTRAS, fusionCount: 1, creatureCount: 3 },
  });
  const experimentalTop = makeRecord(makeFixtureBuild('Experimental — Top'), {
    id: 'shared:experimental-top', slug: 'experimental-top', name: 'Experimental Top',
    stage: 'guilds', stageLabel: 'Guilds · RD 415+', rd: 500, tags: ['boss-killer'],
    experimental: true,
    sourceUrl: 'https://example.test/exp', plannerUrl: 'https://berated-bert.github.io/siralim-planner/?b=exp',
    extras: { ...FULL_EXTRAS, anointmentCount: 5, relicCount: 6, artifactTraitCount: 6 },
  });

  it('is deterministic, spec-diverse, prefers clean complete builds and excludes experimental while clean exists', () => {
    const mixed = withLibrary([animatorLower, clericMid, experimentalTop, evokerSecond, evokerTop]);
    const a = defaultSharedAnchors(mixed, index, 3);
    const b = defaultSharedAnchors(mixed, index, 3);
    expect(a.map((r) => r.id)).toEqual(b.map((r) => r.id));
    expect(a).toHaveLength(3);
    expect(new Set(a.map((r) => r.id)).size).toBe(3);
    expect(new Set(a.map((r) => r.specId ?? '__any__')).size).toBeGreaterThan(1);
    expect(a.every((r) => !r.experimental)).toBe(true);
    expect(a[0].id).toBe(evokerTop.id);

    // When requesting more than the clean count, experimental entries are still not mixed in.
    expect(defaultSharedAnchors(mixed, index, 5).every((r) => !r.experimental)).toBe(true);
    expect(defaultSharedAnchors(mixed, index, 5)).toHaveLength(4);
    expect(defaultSharedAnchors(mixed, index, 0)).toEqual([]);
  });

  it('handles empty, all-experimental and broken records safely', () => {
    const empty = withLibrary([]);
    expect(defaultSharedAnchors(empty, index, 2)).toEqual([]);
    expect(initialCompareSelection({ data: empty, index })).toEqual({ entries: [], anchorKey: null });

    const allExperimental = withLibrary([experimentalTop]);
    expect(defaultSharedAnchors(allExperimental, index, 1).map((r) => r.id)).toEqual([experimentalTop.id]);

    const broken = {
      ...clericMid,
      id: 'shared:broken',
      slug: 'broken',
      extras: undefined,
      build: { ...clericMid.build, party: undefined },
    } as unknown as SharedBuildRecord;
    const brokenData = withLibrary([broken]);
    expect(() => defaultSharedAnchors(brokenData, index, 2)).not.toThrow();
    expect(defaultSharedAnchors(brokenData, index, 2).map((r) => r.id)).toEqual(['shared:broken']);
  });
});

describe('resolveCompareEntries', () => {
  const libData = withLibrary([anchorRec, sameSpecRec, otherCleanRec, experimentalRec]);

  it('resolves live Saved and shared entries, skips missing keys and old lib:community keys', () => {
    const copy = savedCopyOf(anchorRec, 'build_copy');
    const otherBuild = savedBuild('build_other', 'Other saved', '2026-02-01T00:00:00.000Z');
    const live = resolveCompareEntries(
      [
        'mine:build_copy',
        'lib:missing',
        'lib:community:chain-lightning-evoker',
        'lib:shared:deleted-record',
        'garbage',
        'mine:deleted',
        `lib:${otherCleanRec.id}`,
      ],
      [copy, otherBuild],
      libData,
    );
    expect(live.map((e) => e.key)).toEqual(['mine:build_copy', `lib:${otherCleanRec.id}`]);
    expect(live[0].source).toBe('mine');
    expect(live[1].source).toBe('library');
    expect(live[1].record).toBe(otherCleanRec);

    // Old stored picks are ignored gracefully.
    expect(resolveCompareEntries(['lib:community:old-build', 'lib:community:another'], [copy], libData)).toEqual([]);
    const storage = memoryStorage();
    saveComparePicks('legacy', ['lib:community:old-build', 'mine:deleted'], storage);
    expect(resolveCompareEntries(loadComparePicks('legacy', storage), [copy], libData)).toEqual([]);
  });

  it('dedupes a saved copy and its originSharedId shared record; first occurrence wins', () => {
    const copy = savedCopyOf(anchorRec, 'build_copy');
    const mineFirst = resolveCompareEntries([`mine:${copy.id}`, `lib:${anchorRec.id}`], [copy], libData);
    expect(mineFirst.map((e) => e.key)).toEqual([`mine:${copy.id}`]);

    const libFirst = resolveCompareEntries([`lib:${anchorRec.id}`, `mine:${copy.id}`], [copy], libData);
    expect(libFirst.map((e) => e.key)).toEqual([`lib:${anchorRec.id}`]);
    expect(libFirst[0].record).toBe(anchorRec);

    // originSharedId aliases (build id / slug) canonicalize to the same shared origin.
    const aliasCopy: Build = { ...copy, id: 'build_alias', originSharedId: anchorRec.build.id };
    expect(resolveCompareEntries([`mine:${aliasCopy.id}`, `lib:${anchorRec.id}`], [aliasCopy], libData).map((e) => e.key))
      .toEqual(['mine:build_alias']);
    expect(resolveCompareEntries([`lib:${anchorRec.id}`, `mine:${aliasCopy.id}`], [aliasCopy], libData).map((e) => e.key))
      .toEqual([`lib:${anchorRec.id}`]);
    const slugCopy: Build = { ...copy, id: 'build_slug', originSharedId: anchorRec.slug };
    expect(resolveCompareEntries([`lib:${anchorRec.id}`, `mine:${slugCopy.id}`], [slugCopy], libData).map((e) => e.key))
      .toEqual([`lib:${anchorRec.id}`]);

    // Two copies of the same origin remain distinct Saved builds.
    const copy2: Build = { ...copy, id: 'build_copy2', name: 'Second copy' };
    expect(resolveCompareEntries(['mine:build_copy', 'mine:build_copy2'], [copy, copy2], libData).map((e) => e.key))
      .toEqual(['mine:build_copy', 'mine:build_copy2']);
  });

  it('caps at 3 by default and resolves every valid key with Infinity', () => {
    const plain = savedBuild('build_extra', 'Extra saved', '2026-01-01T00:00:00.000Z');
    const fourKeys = [
      `lib:${anchorRec.id}`,
      `mine:${plain.id}`,
      `lib:${sameSpecRec.id}`,
      `lib:${otherCleanRec.id}`,
    ];
    const capped = resolveCompareEntries(fourKeys, [plain], libData);
    expect(capped).toHaveLength(3);
    expect(capped.map((e) => e.key)).toEqual(fourKeys.slice(0, 3));
    const all = resolveCompareEntries(fourKeys, [plain], libData, Infinity);
    expect(all.map((e) => e.key)).toEqual(fourKeys);
    expect(resolveCompareEntries(fourKeys, [plain], libData, 0)).toEqual([]);
  });
});

describe('resolveCompareEntriesDetailed diagnostics', () => {
  const libData = withLibrary([anchorRec, sameSpecRec, otherCleanRec, experimentalRec]);

  it('reports localOnly saved keys and unavailable shared keys without throwing', () => {
    const copy = savedCopyOf(anchorRec, 'build_copy');
    const res = resolveCompareEntriesDetailed(
      ['mine:build_missing', 'lib:shared:deleted-record', 'lib:community:old-key', `lib:${sameSpecRec.id}`, 'garbage', 'lib:'],
      [copy],
      libData,
    );
    expect(res.entries.map((e) => e.key)).toEqual([`lib:${sameSpecRec.id}`]);
    expect(res.resolvedKeys).toEqual([`lib:${sameSpecRec.id}`]);
    const byReason = (reason: string) => res.diagnostics.filter((d) => d.reason === reason);
    expect(byReason('localOnly').map((d) => d.key)).toEqual(['mine:build_missing']);
    expect(byReason('localOnly')[0].message).toMatch(/another device|deleted/i);
    expect(byReason('unavailable').map((d) => d.key)).toEqual(['lib:shared:deleted-record', 'lib:community:old-key']);
    expect(byReason('invalid').map((d) => d.key)).toEqual(['garbage', 'lib:']);
    // Every diagnostic carries a non-empty human-readable recovery message.
    expect(res.diagnostics.every((d) => typeof d.message === 'string' && d.message.length > 0)).toBe(true);
  });

  it('reports dedupedOrigin in both orders and duplicate keys', () => {
    const copy = savedCopyOf(anchorRec, 'build_copy');
    // Saved copy first → its shared origin is deduped.
    const mineFirst = resolveCompareEntriesDetailed(
      [`mine:${copy.id}`, `lib:${anchorRec.id}`, `mine:${copy.id}`],
      [copy],
      libData,
    );
    expect(mineFirst.entries.map((e) => e.key)).toEqual([`mine:${copy.id}`]);
    expect(mineFirst.diagnostics.map((d) => d.reason)).toEqual(['dedupedOrigin', 'duplicate']);
    expect(mineFirst.diagnostics[0].message).toMatch(/shared origin/i);
    expect(mineFirst.diagnostics[0].name).toBe('Evoker Anchor');
    expect(mineFirst.diagnostics[1].message).toMatch(/more than once/i);

    // Shared record first → the saved copy is deduped.
    const libFirst = resolveCompareEntriesDetailed(
      [`lib:${anchorRec.id}`, `mine:${copy.id}`],
      [copy],
      libData,
    );
    expect(libFirst.entries.map((e) => e.key)).toEqual([`lib:${anchorRec.id}`]);
    expect(libFirst.diagnostics).toHaveLength(1);
    expect(libFirst.diagnostics[0].reason).toBe('dedupedOrigin');
    expect(libFirst.diagnostics[0].name).toBe('Evoker Anchor (copy)');
    expect(libFirst.diagnostics[0].message).toMatch(/shared origin/i);
    expect(libFirst.diagnostics[0].message).toContain('Evoker Anchor');

    // Two copies of the same origin remain distinct, no diagnostics.
    const copy2 = savedCopyOf(anchorRec, 'build_copy2', '2026-05-02T00:00:00.000Z', 'Second copy');
    const twoCopies = resolveCompareEntriesDetailed([`mine:${copy.id}`, `mine:${copy2.id}`], [copy, copy2], libData);
    expect(twoCopies.entries.map((e) => e.key)).toEqual([`mine:${copy.id}`, `mine:${copy2.id}`]);
    expect(twoCopies.diagnostics).toEqual([]);
  });

  it('reports valid picks beyond the Compare cap as limit diagnostics', () => {
    const plain = savedBuild('build_extra', 'Extra saved', '2026-01-01T00:00:00.000Z');
    const keys = [
      `lib:${anchorRec.id}`,
      `mine:${plain.id}`,
      `lib:${sameSpecRec.id}`,
      `lib:${otherCleanRec.id}`,
    ];
    const res = resolveCompareEntriesDetailed(keys, [plain], libData);
    expect(res.entries.map((e) => e.key)).toEqual(keys.slice(0, 3));
    expect(res.diagnostics).toHaveLength(1);
    expect(res.diagnostics[0]).toMatchObject({ key: keys[3], reason: 'limit', name: 'Cleric Clean' });
    expect(res.diagnostics[0].message).toMatch(/at most 3 builds/i);
    // Infinity resolves everything with no limit diagnostic.
    const all = resolveCompareEntriesDetailed(keys, [plain], libData, Infinity);
    expect(all.entries).toHaveLength(4);
    expect(all.diagnostics).toEqual([]);
    // Malformed-only input resolves to nothing with invalid diagnostics.
    const none = resolveCompareEntriesDetailed(['nope', ''], [], libData);
    expect(none.entries).toEqual([]);
    expect(none.diagnostics.every((d) => d.reason === 'invalid')).toBe(true);
  });
});

describe('saved-build compare ordering + cache keys', () => {
  it('orders saved builds deterministically and caps keys for Compare my saved builds', () => {
    const builds = [
      savedBuild('build_old', 'Old', '2026-01-01T00:00:00.000Z'),
      savedBuild('build_new', 'Newest', '2026-04-01T00:00:00.000Z'),
      savedBuild('build_mid', 'Middle', '2026-03-01T00:00:00.000Z'),
      savedBuild('build_tie_b', 'Alpha', '2026-02-01T00:00:00.000Z'),
      savedBuild('build_tie_a', 'Beta', '2026-02-01T00:00:00.000Z'),
    ];
    expect(orderSavedBuildsForCompare(builds).map((b) => b.id)).toEqual([
      'build_new', 'build_mid', 'build_tie_b', 'build_tie_a', 'build_old',
    ]);
    expect(orderSavedBuildsForCompare([...builds].reverse()).map((b) => b.id)).toEqual(
      orderSavedBuildsForCompare(builds).map((b) => b.id),
    );
    expect(savedBuildKeysForCompare(builds)).toEqual(['mine:build_new', 'mine:build_mid', 'mine:build_tie_b']);
    expect(savedBuildKeysForCompare(builds, 2)).toEqual(['mine:build_new', 'mine:build_mid']);
    expect(savedBuildKeysForCompare(builds, 99)).toHaveLength(5);
    expect(savedBuildKeysForCompare(builds, 0)).toEqual([]);
    expect(savedBuildKeysForCompare([])).toEqual([]);
    expect(orderSavedBuildsForCompare(builds)).not.toBe(builds);
    expect(builds[0].id).toBe('build_old');
  });

  it('invalidates saved-build coverage cache keys when updatedAt or content changes', () => {
    const sig = 'sig1';
    const base = savedBuild('build_cache', 'Cache', '2026-01-01T00:00:00.000Z');
    const key1 = savedBuildCoverageCacheKey(sig, base);
    expect(savedBuildCoverageCacheKey(sig, { ...base })).toBe(key1);
    // Same id + content but newer updatedAt → new key.
    const touched = { ...base, updatedAt: '2026-01-02T00:00:00.000Z' };
    expect(savedBuildCoverageCacheKey(sig, touched)).not.toBe(key1);
    // Same id + updatedAt but changed party → new key (content hash).
    const edited = structuredClone(base);
    edited.party[0].creatureId = 'creature:asura-blooddrinker';
    expect(savedBuildCoverageCacheKey(sig, edited)).not.toBe(key1);
    // Same id + updatedAt but changed anointment / artifact / notes-only.
    const anointed = { ...base, anointments: ['perk:some'] };
    expect(savedBuildCoverageCacheKey(sig, anointed)).not.toBe(key1);
    const cosmetic = { ...base, name: 'Renamed', notes: 'cosmetic' };
    expect(savedBuildCoverageCacheKey(sig, cosmetic)).toBe(key1);
    // Options signature changes the key too.
    expect(savedBuildCoverageCacheKey('sig2', base)).not.toBe(key1);
    // Two saved builds with different origins/ids differ.
    const otherId = { ...base, id: 'build_cache_2' };
    expect(savedBuildCoverageCacheKey(sig, otherId)).not.toBe(key1);

    const recKey = recordCoverageCacheKey(sig, anchorRec);
    expect(recordCoverageCacheKey(sig, { ...anchorRec })).toBe(recKey);
    expect(recordCoverageCacheKey(sig, { ...anchorRec, publishedRevision: 2 })).not.toBe(recKey);
    expect(recordCoverageCacheKey(sig, { ...anchorRec, id: 'shared:other' })).not.toBe(recKey);
    expect(recordCoverageCacheKey('sig2', anchorRec)).not.toBe(recKey);
    const changedRec = { ...anchorRec, build: structuredClone(anchorRec.build) };
    changedRec.build.party[1].creatureId = 'creature:asura-blooddrinker-2';
    expect(recordCoverageCacheKey(sig, changedRec)).not.toBe(recKey);
  });
});

describe('compare URL and session helpers', () => {
  const libData = withLibrary([anchorRec, sameSpecRec]);

  it('parses and serializes compare picks in URL query/hash forms robustly', () => {
    const keys = ['mine:build_1', `lib:${anchorRec.id}`, `lib:${sameSpecRec.id}`];
    const serialized = serializeCompareSearch(keys);
    expect(serialized).toBe('?b=mine:build_1,lib:shared:evoker-anchor,lib:shared:evoker-same');
    expect(parseCompareSearch(serialized)).toEqual(keys);
    expect(parseCompareSearch(serialized.slice(1))).toEqual(keys);
    expect(parseCompareSearch(`#/compare${serialized}`)).toEqual(keys);
    expect(parseCompareSearch(`https://example.test/app/#/compare${serialized}`)).toEqual(keys);
    expect(parseCompareSearch(`https://example.test/compare${serialized}#frag`)).toEqual(keys);
    expect(parseCompareSearch(`#/compare?x=1&b=${serialized.slice(3)}&y=2`)).toEqual(keys);

    // URLSearchParams-built query (fully percent-encoded) decodes too.
    const encoded = new URLSearchParams({ b: keys.join(',') }).toString();
    expect(encoded).not.toContain('lib:');
    expect(parseCompareSearch(`?${encoded}`)).toEqual(keys);

    // Malformed/unsupported keys are dropped, duplicates collapsed, order preserved.
    expect(parseCompareSearch('?b=mine:ok,lib:,nope:x,lib:shared:ok2,mine:ok,garbage&other=1'))
      .toEqual(['mine:ok', 'lib:shared:ok2']);
    expect(parseCompareSearch('')).toEqual([]);
    expect(parseCompareSearch('?b=')).toEqual([]);
    expect(serializeCompareSearch([])).toBe('');
    expect(serializeCompareSearch(['garbage', 'lib:'])).toBe('');
    expect(normalizeCompareKeys(['mine:a', 'mine:a', 'bad:x', 'lib:b'])).toEqual(['mine:a', 'lib:b']);
    // Old community keys still parse as legacy lib ids but simply do not resolve against shared data.
    expect(parseCompareSearch('?b=lib:community:old')).toEqual(['lib:community:old']);
    expect(resolveCompareEntries(parseCompareSearch('?b=lib:community:old'), [], libData)).toEqual([]);

    // Ids containing URL delimiters round-trip safely.
    const weird = ['mine:id,with,commas', 'lib:shared:id:with:colons', 'lib:with%percent'];
    expect(parseCompareSearch(serializeCompareSearch(weird))).toEqual(weird);
    expect(serializeCompareSearch(['mine:a', 'mine:a', 'lib:b'])).toBe('?b=mine:a,lib:b');
  });

  it('sessionStorage helpers round-trip scoped picks and degrade gracefully when storage is unavailable', () => {
    const storage = memoryStorage();
    const keys = ['mine:build_1', `lib:${anchorRec.id}`];
    saveComparePicks('global', keys, storage);
    expect(storage.dump()[storageKeyForCompare('global')]).toBe(JSON.stringify(keys));
    expect(loadComparePicks('global', storage)).toEqual(keys);
    expect(loadComparePicks('build:other', storage)).toEqual([]);

    saveComparePicks('build:other', [`lib:${sameSpecRec.id}`], storage);
    expect(loadComparePicks('build:other', storage)).toEqual([`lib:${sameSpecRec.id}`]);
    expect(loadComparePicks('global', storage)).toEqual(keys);

    saveComparePicks('build:norm', ['mine:a', 'mine:a', 'bad:x', 'lib:'], storage);
    expect(loadComparePicks('build:norm', storage)).toEqual(['mine:a']);
    clearComparePicks('global', storage);
    expect(loadComparePicks('global', storage)).toEqual([]);

    // Corrupt/non-array payloads do not throw.
    storage.setItem(storageKeyForCompare('corrupt'), '{not json');
    expect(loadComparePicks('corrupt', storage)).toEqual([]);
    storage.setItem(storageKeyForCompare('object'), JSON.stringify({ b: ['mine:a'] }));
    expect(loadComparePicks('object', storage)).toEqual([]);

    // Explicitly unavailable storage.
    expect(loadComparePicks('global', null)).toEqual([]);
    expect(() => saveComparePicks('global', keys, null)).not.toThrow();
    expect(() => clearComparePicks('global', null)).not.toThrow();
    const brokenStorage: CompareStorage = {
      getItem: () => { throw new Error('blocked'); },
      setItem: () => { throw new Error('quota'); },
      removeItem: () => { throw new Error('blocked'); },
    };
    expect(() => saveComparePicks('global', keys, brokenStorage)).not.toThrow();
    expect(loadComparePicks('global', brokenStorage)).toEqual([]);
    expect(() => clearComparePicks('global', brokenStorage)).not.toThrow();

    expect(storageKeyForCompare('global')).toBe('atlas.compare.picks.v1.global');
    expect(storageKeyForCompare('  ')).toBe('atlas.compare.picks.v1.global');
    expect(storageKeyForCompare('build:abc')).toBe('atlas.compare.picks.v1.build:abc');

    // Default resolver with no window/sessionStorage (Node without webstorage) returns [] safely.
    if (typeof window === 'undefined') {
      const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');
      try {
        Object.defineProperty(globalThis, 'sessionStorage', { value: undefined, configurable: true, writable: true });
        expect(loadComparePicks('global')).toEqual([]);
        expect(() => saveComparePicks('global', keys)).not.toThrow();
        expect(loadComparePicks('global')).toEqual([]);
      } finally {
        if (descriptor) Object.defineProperty(globalThis, 'sessionStorage', descriptor);
        else delete (globalThis as { sessionStorage?: unknown }).sessionStorage;
      }
    }
  });
});

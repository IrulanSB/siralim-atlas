// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { AppData, Build, SharedBuildRecord } from './types';
import { buildIndexes } from './sim/dataCore';
import { createEmptyBuild } from './build';
import * as compareLib from './compare';
import {
  buildContentFingerprint,
  coverageOptionsSignature,
  formatCompareKey,
  myBuildEntry,
  parseCompareKey,
  sharedEntry,
  suggestRelevantLibrary,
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

function evokerBuild(name = 'Evoker Base'): Build {
  const b = createEmptyBuild(data.meta.snapshot, name);
  b.specializationId = 'spec:evoker';
  b.party[0].creatureId = 'creature:aegis-angel';
  b.party[0].fusionId = 'creature:diamond-paragon';
  b.party[1].creatureId = 'creature:asura-blooddrinker';
  return b;
}

const ANCHOR_EXTRAS = {
  fusionCount: 1, anointmentCount: 5, relicCount: 2, netherTraitCount: 1, artifactTraitCount: 1, creatureCount: 3, missing: [],
};

const anchorRec = makeRecord(evokerBuild('Evoker — Anchor'), {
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
  extras: ANCHOR_EXTRAS,
});

const sameSpecRec = makeRecord(evokerBuild('Evoker — Same Spec'), {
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
  extras: { ...ANCHOR_EXTRAS, relicCount: 1, anointmentCount: 2 },
});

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

describe('compare helpers on shared builds', () => {
  it('does not keep retired community-named exports', () => {
    expect('communityEntry' in compareLib).toBe(false);
    expect('defaultCommunityAnchors' in compareLib).toBe(false);
    expect(typeof compareLib.sharedEntry).toBe('function');
    expect(typeof compareLib.defaultSharedAnchors).toBe('function');
  });

  it('builds comparable shared library entries that remember their originSharedId', () => {
    const entry = sharedEntry(anchorRec);
    expect(entry.source).toBe('library');
    expect(entry.key).toBe(`lib:${anchorRec.id}`);
    expect(entry.key).toBe('lib:shared:evoker-anchor');
    expect(entry.name).toBe('Evoker Anchor');
    expect(entry.build.originSharedId).toBe(anchorRec.id);
    expect(entry.build.name).toBe(anchorRec.buildName);
    expect(entry.build.party[0].creatureId).toBe('creature:aegis-angel');
    expect(entry.record).toBe(anchorRec);
    expect(entry.subtitle).toContain('Evoker');
    expect(entry.subtitle).toContain('Anchor Author');
    expect(entry.subtitle).toContain('RD 420');
    expect(entry.subtitle).not.toContain('experimental');
    const exp = sharedEntry(makeRecord(evokerBuild(), { id: 'shared:exp', slug: 'exp', experimental: true, tags: [], extras: EMPTY_EXTRAS }));
    expect(exp.subtitle).toContain('experimental');
  });

  it('wraps saved builds as Saved builds entries', () => {
    const b = { ...evokerBuild('Test build'), id: 'build_test' };
    const entry = myBuildEntry(b);
    expect(entry.source).toBe('mine');
    expect(entry.key).toBe('mine:build_test');
    expect(entry.name).toBe('Test build');
    expect(entry.build.id).toBe('build_test');
    expect(entry.record).toBeUndefined();
  });

  it('suggests relevant shared builds with truthful reasons and excludes the anchor origin', () => {
    const libData = withLibrary([anchorRec, sameSpecRec]);
    const copy = savedCopyOf(anchorRec, 'build_anchor');
    const suggestions = suggestRelevantLibrary(copy, libData, index, 6);
    expect(suggestions.map((s) => s.record.id)).toEqual([sameSpecRec.id]);
    const [s] = suggestions;
    expect(s.score).toBeGreaterThan(0);
    expect(s.reasons).toContain('same specialization (Evoker)');
    expect(s.reasons.some((r) => r.startsWith('shares '))).toBe(true);
    expect(s.reasons.some((r) => r.startsWith('shares traits:'))).toBe(true);
    expect(s.reasons).toContain('same stage (Guilds · RD 415+)');
    expect(s.reasons).toContain('similar tested Realm Depth');
    expect(s.reasons.some((r) => r.startsWith('shared tags:'))).toBe(true);
    expect(s.reasons.every((r) => !/community/i.test(r))).toBe(true);
    expect(suggestions.some((x) => x.record.id === anchorRec.id)).toBe(false);

    // Deterministic repeat call.
    expect(suggestRelevantLibrary(copy, libData, index, 6).map((x) => [x.record.id, x.score, x.reasons])).toEqual(
      suggestions.map((x) => [x.record.id, x.score, x.reasons]),
    );
  });

  it('suggests same-specialization builds even for a custom build with no shared origin', () => {
    const libData = withLibrary([anchorRec, sameSpecRec]);
    const custom: Build = { ...evokerBuild('Custom Evoker'), originSharedId: undefined };
    const suggestions = suggestRelevantLibrary(custom, libData, index, 4);
    expect(suggestions.length).toBeGreaterThan(0);
    expect(suggestions.some((s) => s.record.specId === 'spec:evoker' && s.reasons.some((r) => r.startsWith('same specialization')))).toBe(true);
    // Without an origin, stage/RD/tag reasons are not invented.
    for (const s of suggestions) {
      expect(s.reasons.some((r) => r.startsWith('same stage') || r.startsWith('shared tags:') || r === 'similar tested Realm Depth')).toBe(false);
    }
  });

  it('ranks any-specialization matches and uses truthful fallback reasons', () => {
    const anySpecBuild = createEmptyBuild(data.meta.snapshot, 'Any spec');
    const anySpec = makeRecord(anySpecBuild, {
      id: 'shared:any-spec', slug: 'any-spec', name: 'Any Spec Pick', specId: null, specName: null, anySpec: true,
      extras: EMPTY_EXTRAS,
    });
    const libData = withLibrary([anySpec]);
    const custom: Build = { ...evokerBuild('Custom'), originSharedId: undefined };
    const suggestions = suggestRelevantLibrary(custom, libData, index, 4);
    expect(suggestions.map((s) => s.record.id)).toEqual([anySpec.id]);
    expect(suggestions[0].reasons).toContain('any-specialization build');
    expect(suggestions[0].reasons.every((r) => !/community library build/i.test(r))).toBe(true);

    // Break ties deterministically by name then stable id.
    const alpha = makeRecord(createEmptyBuild(data.meta.snapshot, 'Alpha'), {
      id: 'shared:alpha', slug: 'alpha', name: 'Alpha', specId: 'spec:evoker', specName: 'Evoker', extras: EMPTY_EXTRAS,
    });
    const zeta = makeRecord(createEmptyBuild(data.meta.snapshot, 'Zeta'), {
      id: 'shared:zeta', slug: 'zeta', name: 'Zeta', specId: 'spec:evoker', specName: 'Evoker', extras: EMPTY_EXTRAS,
    });
    const tieAnchor: Build = { ...createEmptyBuild(data.meta.snapshot, 'Tie anchor'), specializationId: 'spec:evoker' };
    const tied = suggestRelevantLibrary(tieAnchor, withLibrary([zeta, alpha]), index, 4);
    expect(tied.map((s) => s.record.id)).toEqual([alpha.id, zeta.id]);
    expect(tied[0].score).toBe(tied[1].score);
    expect(tied.every((s) => s.reasons.length > 0)).toBe(true);
  });

  it('penalizes experimental suggestions with an explicit reason and excludes them when clean builds exist', () => {
    const expRec = makeRecord(structuredClone(sameSpecRec.build), {
      ...sameSpecRec,
      id: 'shared:evoker-exp',
      slug: 'evoker-exp',
      name: 'Experimental Evoker',
      experimental: true,
    });
    const libData = withLibrary([anchorRec, sameSpecRec, expRec]);
    const copy = savedCopyOf(anchorRec, 'build_anchor');
    const long = suggestRelevantLibrary(copy, libData, index, 6);
    const clean = long.find((s) => s.record.id === sameSpecRec.id)!;
    const exp = long.find((s) => s.record.id === expRec.id)!;
    expect(clean.score - exp.score).toBeCloseTo(45, 5);
    expect(clean.reasons).not.toContain('experimental');
    expect(exp.reasons).toContain('experimental');
    expect(long.indexOf(clean)).toBeLessThan(long.indexOf(exp));
    const scores = long.map((s) => s.score);
    expect(scores).toEqual([...scores].sort((a, b) => b - a));

    // Clean default anchor + clean suggestion stays clean; even huge coverage does not let experimental win.
    const withCoverage = suggestRelevantLibrary(copy, libData, index, 6, {
      coverageByRecord: { [anchorRec.id]: 70, [sameSpecRec.id]: 45, [expRec.id]: 99 },
    });
    expect(withCoverage.map((s) => s.record.id)).toEqual([sameSpecRec.id, expRec.id]);
    const expWithCoverage = withCoverage.find((s) => s.record.id === expRec.id)!;
    expect(expWithCoverage.reasons).toContain('experimental');
  });

  it('supports exclusions by shared id and compare key', () => {
    const third = makeRecord(evokerBuild('Third'), {
      id: 'shared:evoker-third', slug: 'evoker-third', name: 'Evoker Third', specId: 'spec:evoker', specName: 'Evoker', extras: EMPTY_EXTRAS,
    });
    const libData = withLibrary([anchorRec, sameSpecRec, third]);
    const copy = savedCopyOf(anchorRec, 'build_anchor');
    const all = suggestRelevantLibrary(copy, libData, index, 6);
    expect(all.length).toBe(2);
    const first = all[0].record;
    const second = all[1].record;
    const filtered = suggestRelevantLibrary(copy, libData, index, 6, {
      excludeSharedIds: [first.id],
      excludeKeys: [formatCompareKey('library', second.id)],
    });
    expect(filtered).toEqual([]);
  });

  it('applies modeled coverage guardrails via map or callback and respects preferCoverage', () => {
    const highRec = makeRecord(structuredClone(sameSpecRec.build), {
      ...sameSpecRec, id: 'shared:evoker-high', slug: 'evoker-high', name: 'Evoker High',
    });
    const lowRec = makeRecord(structuredClone(sameSpecRec.build), {
      ...sameSpecRec, id: 'shared:evoker-low', slug: 'evoker-low', name: 'Evoker Low',
    });
    const libData = withLibrary([anchorRec, highRec, lowRec]);
    const copy = savedCopyOf(anchorRec, 'build_anchor');
    const coverageByRecord: Record<string, number> = {
      [anchorRec.id]: 60,
      [highRec.id]: 95,
      [lowRec.id]: 30,
    };
    const withCoverage = suggestRelevantLibrary(copy, libData, index, 6, { coverageByRecord });
    const high = withCoverage.find((s) => s.record.id === highRec.id)!;
    const low = withCoverage.find((s) => s.record.id === lowRec.id)!;
    expect(withCoverage.indexOf(high)).toBeLessThan(withCoverage.indexOf(low));
    expect(high.reasons).toContain('higher modeled coverage');
    expect(low.reasons).not.toContain('higher modeled coverage');
    expect(high.score).toBeGreaterThan(low.score);

    // Callback form matches the map form exactly.
    const coverageOf = (record: SharedBuildRecord) => coverageByRecord[record.id] ?? null;
    const withCallback = suggestRelevantLibrary(copy, libData, index, 6, { coverageOf });
    expect(withCallback.map((s) => [s.record.id, s.score, s.reasons])).toEqual(
      withCoverage.map((s) => [s.record.id, s.score, s.reasons]),
    );

    // preferCoverage: false restores pure similarity ordering/scores.
    const noCoverage = suggestRelevantLibrary(copy, libData, index, 6, { coverageByRecord, preferCoverage: false });
    const highNoCov = noCoverage.find((s) => s.record.id === highRec.id)!;
    const lowNoCov = noCoverage.find((s) => s.record.id === lowRec.id)!;
    expect(highNoCov.score).toBe(lowNoCov.score);
    expect(highNoCov.reasons).not.toContain('higher modeled coverage');
    expect(lowNoCov.reasons).not.toContain('higher modeled coverage');

    // Unknown anchor coverage uses the absolute coverage guardrail; high coverage is labeled.
    const customAnchor: Build = { ...evokerBuild('Custom anchor'), originSharedId: undefined };
    const absolute = suggestRelevantLibrary(customAnchor, libData, index, 6, {
      coverageByRecord: { [highRec.id]: 90, [lowRec.id]: 40 },
    });
    const absHigh = absolute.find((s) => s.record.id === highRec.id)!;
    const absLow = absolute.find((s) => s.record.id === lowRec.id)!;
    expect(absHigh.reasons).toContain('high modeled coverage');
    expect(absLow.reasons).not.toContain('high modeled coverage');
    expect(absHigh.score).toBeGreaterThan(absLow.score);
  });

  it('parses canonical compare keys for saved builds and shared library ids (including colons)', () => {
    expect(parseCompareKey('mine:build_1')).toEqual({ source: 'mine', id: 'build_1' });
    expect(parseCompareKey('  lib:shared:chain-lightning-evoker  ')).toEqual({ source: 'library', id: 'shared:chain-lightning-evoker' });
    expect(formatCompareKey('library', 'shared:id:with:colons')).toBe('lib:shared:id:with:colons');
    expect(formatCompareKey('mine', '  ')).toBe('');
    expect(parseCompareKey('')).toBeNull();
    expect(parseCompareKey('lib:')).toBeNull();
    expect(parseCompareKey('community:old')).toBeNull();
    expect(parseCompareKey(42 as unknown as string)).toBeNull();
  });

  it('produces deterministic content fingerprints that ignore cosmetic fields', () => {
    const base = evokerBuild('Fingerprint');
    base.id = 'build_fp';
    const fp = buildContentFingerprint(base);
    expect(fp).toBe(buildContentFingerprint({ ...base }));
    expect(fp).not.toBe('none');
    expect(buildContentFingerprint({ ...base, name: 'Renamed', notes: 'cosmetic', updatedAt: '2099-01-01T00:00:00.000Z' })).toBe(fp);
    const edited = structuredClone(base);
    edited.party[0].creatureId = 'creature:abomination-brute';
    expect(buildContentFingerprint(edited)).not.toBe(fp);
    const anointed = { ...base, anointments: ['perk:some'] };
    expect(buildContentFingerprint(anointed)).not.toBe(fp);
    const artifacts = structuredClone(base);
    artifacts.party[0].artifact.tier = 50;
    expect(buildContentFingerprint(artifacts)).not.toBe(fp);
    expect(buildContentFingerprint(null)).toBe('none');
    expect(buildContentFingerprint(undefined)).toBe('none');
  });

  it('omits zero-signal unrelated records and handles an empty library safely', () => {
    const unrelatedBuild = createEmptyBuild(data.meta.snapshot, 'Empty unrelated');
    const unrelated = makeRecord(unrelatedBuild, {
      id: 'shared:unrelated', slug: 'unrelated', name: 'Unrelated', specId: null, specName: null, anySpec: false, extras: EMPTY_EXTRAS,
    });
    const copy = savedCopyOf(anchorRec, 'build_anchor');
    expect(suggestRelevantLibrary(copy, withLibrary([unrelated]), index, 6)).toEqual([]);
    expect(suggestRelevantLibrary(copy, withLibrary([]), index, 6)).toEqual([]);
    expect(compareLib.defaultSharedAnchors(withLibrary([]), index, 3)).toEqual([]);
  });
});

describe('scenario-independent coverage cache signature', () => {
  it('ignores scenario/scenarioId/encounter/enemyLevel but reacts to derivation settings', () => {
    const base = {
      level: 100, horizon: 5, scenario: 'dummy' as const, gearMode: 'benchmark' as const,
      baseline: { guildBonuses: false, mastery: false, knowledge: false, personality: false },
      dummy: { hp: null, defense: null }, scenarioId: null, realmDepth: 64, enemyLevel: null, encounter: null,
    };
    const sig = coverageOptionsSignature(base);
    expect(coverageOptionsSignature({ ...base, scenario: 'library', scenarioId: 'gate:4080:d1', enemyLevel: 250 })).toBe(sig);
    expect(coverageOptionsSignature({
      ...base,
      scenario: 'custom',
      encounter: { label: 'X', waves: [[{ creatureId: 'creature:aegis-angel' }]] },
    })).toBe(sig);
    expect(coverageOptionsSignature({ ...base, level: 99 })).not.toBe(sig);
    expect(coverageOptionsSignature({ ...base, gearMode: 'max' })).not.toBe(sig);
    expect(coverageOptionsSignature({ ...base, baseline: { ...base.baseline, mastery: true } })).not.toBe(sig);
    expect(coverageOptionsSignature({ ...base, horizon: 8 })).not.toBe(sig);
  });
});

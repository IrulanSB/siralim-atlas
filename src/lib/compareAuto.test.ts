// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { AppData, Build, CommunityBuildRecord } from './types';
import { buildIndexes } from './sim/dataCore';
import {
  clearComparePicks,
  communityEntry,
  defaultCommunityAnchors,
  formatCompareKey,
  initialCompareSelection,
  loadComparePicks,
  normalizeCompareKeys,
  parseCompareSearch,
  resolveCompareEntries,
  saveComparePicks,
  serializeCompareSearch,
  storageKeyForCompare,
  suggestRelevantLibrary,
  type CompareStorage,
} from './compare';

function readShard<T>(name: string): T {
  const url = new URL(`../../public/data/${name}.json`, import.meta.url);
  return JSON.parse(fs.readFileSync(url, 'utf8')) as T;
}

function readOptionalShard<T>(name: string, fallback: T): T {
  try {
    return readShard<T>(name);
  } catch {
    return fallback;
  }
}

const data = {
  meta: readShard('meta'),
  creatures: readShard('creatures'),
  traits: readShard('traits'),
  materials: readShard('materials'),
  spells: readShard('spells'),
  specs: readShard('specs'),
  perks: readShard('perks'),
  relics: readShard('relics'),
  cards: readShard('cards'),
  artifactMods: readShard('artifactMods'),
  gemProps: readShard('gemProps'),
  reference: readShard('reference'),
  rules: readShard('rules'),
  communityBuilds: readShard('communityBuilds'),
  // The data pipeline is adding the scenarios shard; pick it up when present without breaking before it lands.
  scenarios: readOptionalShard('scenarios', []),
} as unknown as AppData;
const index = buildIndexes(data);
const library = data.communityBuilds.builds;
const anchorRecord = library.find((b) => b.name === 'Chain Lightning Evoker')!;
const westrahRecord = library.find((b) => b.id === 'community:never-battle-occultist-evoker')!;
const legacyTopRecord = library.find((b) => b.id === 'community:h-26d1273745')!;

function savedCopyOf(record: CommunityBuildRecord, id: string, updatedAt = '2026-05-01T00:00:00.000Z', name?: string): Build {
  return {
    ...record.build,
    id,
    name: name ?? `${record.name} (copy)`,
    createdAt: updatedAt,
    updatedAt,
    originCommunityId: record.id,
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

describe('compare auto-fill', () => {
  it('initialCompareSelection with an anchor fills anchor + two relevant library builds and excludes origin', () => {
    const anchor = savedCopyOf(anchorRecord, 'build_anchor', '2026-06-01T00:00:00.000Z', 'Chain Lightning Evoker');
    const result = initialCompareSelection({ anchor, data, index });

    expect(result.anchorKey).toBe('mine:build_anchor');
    expect(result.entries[0].key).toBe('mine:build_anchor');
    expect(result.entries).toHaveLength(3);
    expect(new Set(result.entries.map((e) => e.key)).size).toBe(3);
    expect(result.entries[0].source).toBe('mine');
    expect(result.entries[0].build.id).toBe('build_anchor');
    expect(result.entries.slice(1).every((e) => e.source === 'library')).toBe(true);
    // The copied My build's origin library record must never appear alongside it.
    expect(result.entries.some((e) => e.record?.id === anchorRecord.id)).toBe(false);
    expect(result.entries.some((e) => e.key === `lib:${anchorRecord.id}`)).toBe(false);
    // Suggestions are relevant: same spec or any-spec, and positive records.
    for (const entry of result.entries.slice(1)) {
      expect(entry.record).toBeTruthy();
      expect(entry.record!.specId === anchorRecord.specId || entry.record!.anySpec).toBe(true);
    }

    const fewer = initialCompareSelection({ anchor, data, index, limit: 2 });
    expect(fewer.entries).toHaveLength(2);
    expect(fewer.entries[0].key).toBe('mine:build_anchor');
    expect(fewer.anchorKey).toBe('mine:build_anchor');
  });

  it('returns just the anchor when no positive relevant suggestions exist', () => {
    const anchor = savedCopyOf(anchorRecord, 'build_anchor');
    const emptyData = { ...data, communityBuilds: { ...data.communityBuilds, builds: [] } } as AppData;
    const empty = initialCompareSelection({ anchor, data: emptyData, index });
    expect(empty.entries.map((e) => e.key)).toEqual(['mine:build_anchor']);
    expect(empty.anchorKey).toBe('mine:build_anchor');

    // Non-empty library with only a zero-signal unrelated legacy record still yields no filler.
    const unrelated: CommunityBuildRecord = {
      ...westrahRecord,
      id: 'community:unrelated-legacy',
      slug: 'unrelated-legacy',
      name: 'Unrelated legacy build',
      specId: null,
      specName: null,
      anySpec: false,
      confidence: 'legacy',
      experimental: false,
      stage: 'unknown',
      stageLabel: 'Stage not stated',
      rd: null,
      extras: { fusionCount: 0, anointmentCount: 0, relicCount: 0, netherTraitCount: 0, artifactTraitCount: 0, creatureCount: 0, missing: [] },
      build: { ...westrahRecord.build, party: [], specializationId: null },
    };
    const sparseData = { ...data, communityBuilds: { ...data.communityBuilds, builds: [unrelated] } } as AppData;
    const sparse = initialCompareSelection({ anchor, data: sparseData, index });
    expect(sparse.entries.map((e) => e.key)).toEqual(['mine:build_anchor']);
  });

  it('guardrail prefers 2.0/confidence and higher modeled coverage over pure similarity', () => {
    const copy = { ...anchorRecord.build, originCommunityId: anchorRecord.id };

    // Without coverage data: confidence guardrail puts the 2.0 Evoker above the pre-2.0 link
    // that pure similarity (same spec + one shared creature/trait + same stage/RD) ranked higher.
    const base = suggestRelevantLibrary(copy, data, index, 6);
    const baseIds = base.map((s) => s.record.id);
    expect(baseIds).toContain(westrahRecord.id);
    expect(baseIds).toContain(legacyTopRecord.id);
    const baseWestrah = base.find((s) => s.record.id === westrahRecord.id)!;
    const baseLegacy = base.find((s) => s.record.id === legacyTopRecord.id)!;
    expect(baseWestrah.reasons).toContain('2.0 · high confidence');
    expect(baseWestrah.reasons.some((r) => /coverage/i.test(r))).toBe(false);
    expect(baseWestrah.score).toBeGreaterThan(baseLegacy.score);
    expect(baseIds.indexOf(westrahRecord.id)).toBeLessThan(baseIds.indexOf(legacyTopRecord.id));
    const baseScores = base.map((s) => s.score);
    expect(baseScores).toEqual([...baseScores].sort((a, b) => b - a));

    // With modeled coverage: high-coverage 2.0 relevant build outranks lower-coverage legacy link.
    const coverageByRecord: Record<string, number> = {
      [anchorRecord.id]: 60,
      [westrahRecord.id]: 92,
      [legacyTopRecord.id]: 35,
    };
    const withCoverage = suggestRelevantLibrary(copy, data, index, 6, { coverageByRecord });
    const covWestrah = withCoverage.find((s) => s.record.id === westrahRecord.id)!;
    const covLegacy = withCoverage.find((s) => s.record.id === legacyTopRecord.id)!;
    expect(covWestrah.reasons).toContain('higher modeled coverage');
    expect(covWestrah.score).toBeGreaterThan(baseWestrah.score);
    expect(covLegacy.score).toBeLessThan(baseLegacy.score);
    const withCoverageIds = withCoverage.map((s) => s.record.id);
    expect(withCoverageIds.indexOf(westrahRecord.id)).toBeLessThan(withCoverageIds.indexOf(legacyTopRecord.id));

    // Callback form matches the map form.
    const coverageOf = (record: CommunityBuildRecord) => coverageByRecord[record.id] ?? null;
    const withCallback = suggestRelevantLibrary(copy, data, index, 6, { coverageOf });
    expect(withCallback.map((s) => [s.record.id, s.score, s.reasons])).toEqual(
      withCoverage.map((s) => [s.record.id, s.score, s.reasons]),
    );

    // Coverage genuinely factors in: very low coverage on the 2.0 build lets the high-coverage legacy link overtake it.
    const lowCoverageMap = {
      [anchorRecord.id]: 60,
      [westrahRecord.id]: 30,
      [legacyTopRecord.id]: 95,
    };
    const lowCov = suggestRelevantLibrary(copy, data, index, 6, { coverageByRecord: lowCoverageMap });
    const lowWestrah = lowCov.find((s) => s.record.id === westrahRecord.id)!;
    const highLegacy = lowCov.find((s) => s.record.id === legacyTopRecord.id)!;
    expect(lowWestrah.score).toBeLessThan(baseWestrah.score);
    expect(highLegacy.score).toBeGreaterThan(baseLegacy.score);
    expect(highLegacy.score).toBeGreaterThan(lowWestrah.score);

    // preferCoverage: false restores confidence-only ranking.
    const noCoveragePref = suggestRelevantLibrary(copy, data, index, 6, { coverageByRecord: lowCoverageMap, preferCoverage: false });
    expect(noCoveragePref.find((s) => s.record.id === westrahRecord.id)!.score).toBe(baseWestrah.score);
    expect(noCoveragePref.find((s) => s.record.id === westrahRecord.id)!.score).toBeGreaterThan(
      noCoveragePref.find((s) => s.record.id === legacyTopRecord.id)!.score,
    );
  });

  it('penalizes experimental suggestions and labels them whenever they are included', () => {
    const belphegorRecord = library.find((r) => r.id === 'community:belphegor-leaving-demonologist')!;
    const defaultAnchor = defaultCommunityAnchors(data, index, 1)[0];
    const defaultAnchorBuild = communityEntry(defaultAnchor).build;

    // Same relevance signals, only the experimental flag differs: clean must rank first and experimental must say so.
    const cleanClone: CommunityBuildRecord = { ...belphegorRecord, id: 'community:clean-clone', slug: 'clean-clone', experimental: false };
    const expClone: CommunityBuildRecord = { ...belphegorRecord, id: 'community:exp-clone', slug: 'exp-clone', experimental: true };
    const cloneData = { ...data, communityBuilds: { ...data.communityBuilds, builds: [cleanClone, expClone] } } as AppData;
    const cloned = suggestRelevantLibrary(defaultAnchorBuild, cloneData, index, 4);
    expect(cloned.map((s) => s.record.id)).toEqual(['community:clean-clone', 'community:exp-clone']);
    const [cleanSuggestion, expSuggestion] = cloned;
    expect(cleanSuggestion.score).toBeGreaterThan(expSuggestion.score);
    expect(cleanSuggestion.reasons).not.toContain('experimental');
    expect(expSuggestion.reasons).toContain('experimental');
    expect(expSuggestion.reasons).toContain('2.0 · high confidence');
    expect(expSuggestion.score).toBeGreaterThan(0);

    // Even a much higher modeled-coverage score does not let the flagged experimental clone beat the clean one.
    const clonedWithCoverage = suggestRelevantLibrary(defaultAnchorBuild, cloneData, index, 4, {
      coverageByRecord: {
        [defaultAnchor.id]: 70,
        'community:clean-clone': 45,
        'community:exp-clone': 96,
      },
    });
    expect(clonedWithCoverage.map((s) => s.record.id)).toEqual(['community:clean-clone', 'community:exp-clone']);

    // Fresh-global defaults: the default picker and its two auto-filled suggestions stay clean.
    const fresh = initialCompareSelection({ data, index });
    expect(fresh.entries).toHaveLength(3);
    expect(fresh.entries.every((entry) => !entry.record?.experimental)).toBe(true);
    const freshSuggestions = suggestRelevantLibrary(defaultAnchorBuild, data, index, 6);
    expect(freshSuggestions.length).toBeGreaterThanOrEqual(2);
    expect(freshSuggestions.some((s) => s.record.experimental)).toBe(false);
    expect(freshSuggestions.every((s) => s.record.confidence === '2.0')).toBe(true);

    // When an experimental build still makes a longer suggestion list, it carries an explicit warning and lower score.
    const longer = suggestRelevantLibrary(defaultAnchorBuild, data, index, 80);
    const belphegor = longer.find((s) => s.record.id === belphegorRecord.id);
    expect(belphegor).toBeTruthy();
    expect(belphegor!.reasons).toContain('experimental');
    expect(belphegor!.score).toBeLessThan(freshSuggestions[0].score);
    for (const s of longer.filter((x) => x.record.experimental)) {
      expect(s.reasons).toContain('experimental');
    }
  });

  it('keeps the existing suggestion contract and supports exclusions', () => {
    const copy = { ...anchorRecord.build, originCommunityId: anchorRecord.id };
    const suggestions = suggestRelevantLibrary(copy, data, index, 6);
    expect(suggestions.length).toBeGreaterThan(0);
    expect(suggestions.length).toBeLessThanOrEqual(6);
    expect(suggestions.some((s) => s.record.id === anchorRecord.id)).toBe(false);
    for (const s of suggestions) {
      expect(s.score).toBeGreaterThan(0);
      expect(s.reasons.length).toBeGreaterThan(0);
      expect(s.reasons.every((r) => typeof r === 'string' && r.length > 0)).toBe(true);
    }
    const scores = suggestions.map((s) => s.score);
    expect(scores).toEqual([...scores].sort((a, b) => b - a));
    // Deterministic repeat call.
    expect(suggestRelevantLibrary(copy, data, index, 6).map((s) => [s.record.id, s.score, s.reasons])).toEqual(
      suggestions.map((s) => [s.record.id, s.score, s.reasons]),
    );

    // Default limit remains 5.
    const defaultLimit = suggestRelevantLibrary(copy, data, index);
    expect(defaultLimit.length).toBeGreaterThan(0);
    expect(defaultLimit.length).toBeLessThanOrEqual(5);

    // Exclusions by community id and compare key.
    const [first, second] = suggestions;
    const filtered = suggestRelevantLibrary(copy, data, index, 6, {
      excludeCommunityIds: [first.record.id],
      excludeKeys: [formatCompareKey('library', second.record.id)],
    });
    expect(filtered.some((s) => s.record.id === first.record.id || s.record.id === second.record.id)).toBe(false);
    expect(filtered.length).toBeGreaterThan(0);

    // Custom build with no community origin still gets same-spec suggestions.
    const custom = { ...anchorRecord.build, originCommunityId: undefined };
    const customSuggestions = suggestRelevantLibrary(custom, data, index, 4);
    expect(customSuggestions.length).toBeGreaterThan(0);
    expect(customSuggestions.some((s) => s.record.specId === anchorRecord.specId && s.reasons.some((r) => r.startsWith('same specialization')))).toBe(true);
  });

  it('global defaults use the latest saved My build as anchor and do not auto-fill other My builds', () => {
    const older = savedCopyOf(anchorRecord, 'build_older', '2026-01-01T00:00:00.000Z', 'Older saved');
    const latest: Build = {
      ...anchorRecord.build,
      id: 'build_latest',
      name: 'Latest saved',
      createdAt: '2026-02-01T00:00:00.000Z',
      updatedAt: '2026-04-01T00:00:00.000Z',
      originCommunityId: anchorRecord.id,
    };
    const other: Build = {
      ...westrahRecord.build,
      id: 'build_other',
      name: 'Other saved',
      createdAt: '2026-03-01T00:00:00.000Z',
      updatedAt: '2026-03-01T00:00:00.000Z',
      originCommunityId: westrahRecord.id,
    };
    const result = initialCompareSelection({ myBuilds: [older, other, latest], data, index });

    expect(result.anchorKey).toBe('mine:build_latest');
    expect(result.entries[0].key).toBe('mine:build_latest');
    expect(result.entries).toHaveLength(3);
    expect(result.entries.slice(1).every((e) => e.source === 'library')).toBe(true);
    expect(result.entries.some((e) => e.key === 'mine:build_older' || e.key === 'mine:build_other')).toBe(false);
    expect(result.entries.some((e) => e.record?.id === anchorRecord.id)).toBe(false);
    expect(new Set(result.entries.map((e) => e.key)).size).toBe(3);

    // Same updatedAt: deterministic tie-break by name then id regardless of input order.
    const alpha: Build = { ...older, id: 'build_b', name: 'Alpha' };
    const beta: Build = { ...older, id: 'build_a', name: 'Beta' };
    expect(initialCompareSelection({ myBuilds: [beta, alpha], data, index }).anchorKey).toBe('mine:build_b');
    expect(initialCompareSelection({ myBuilds: [alpha, beta], data, index }).anchorKey).toBe('mine:build_b');
  });

  it('global defaults without saved builds pick a valid community anchor plus two relevant suggestions', () => {
    const omitted = initialCompareSelection({ data, index });
    const empty = initialCompareSelection({ myBuilds: [], data, index });
    const defaults = defaultCommunityAnchors(data, index, 1);
    expect(defaults).toHaveLength(1);
    expect(defaults.every((record) => !record.experimental)).toBe(true);

    expect(omitted.entries).toHaveLength(3);
    expect(omitted.entries[0].source).toBe('library');
    expect(omitted.entries.every((entry) => !entry.record?.experimental)).toBe(true);
    expect(omitted.anchorKey).toBe(omitted.entries[0].key);
    expect(omitted.anchorKey).toBe(`lib:${defaults[0].id}`);
    expect(omitted.entries.map((e) => e.key)).toEqual(empty.entries.map((e) => e.key));
    expect(new Set(omitted.entries.map((e) => e.key)).size).toBe(3);
    expect(omitted.entries.slice(1).every((e) => e.source === 'library')).toBe(true);
    expect(omitted.entries.some((e) => e.record?.id === defaults[0].id && e !== omitted.entries[0])).toBe(false);

    // The default anchor is clean and valid against the current data/index.
    const defaultAnchor = defaults[0];
    expect(defaultAnchor.confidence).toBe('2.0');
    expect(defaultAnchor.experimental).toBe(false);
    expect(defaultAnchor.specId).toBeTruthy();
    expect(index.specById.has(defaultAnchor.specId!)).toBe(true);
    expect(defaultAnchor.anySpec).toBe(false);
    expect(defaultAnchor.extras.creatureCount).toBeGreaterThanOrEqual(1);
    expect(defaultAnchor.build.party.some((s) => s.creatureId && index.creatureById.has(s.creatureId))).toBe(true);
    expect(defaultAnchor.id).not.toBe('community:belphegor-leaving-demonologist');

    // Default suggestions are clean, relevant and not the anchor itself.
    const expectedSuggestions = suggestRelevantLibrary(communityEntry(defaultAnchor).build, data, index, 2);
    expect(expectedSuggestions).toHaveLength(2);
    for (const [i, entry] of omitted.entries.slice(1).entries()) {
      expect(entry.record).toBe(expectedSuggestions[i].record);
      expect(entry.record!.id).not.toBe(defaultAnchor.id);
      expect(entry.record!.experimental).toBe(false);
      expect(entry.record!.confidence).toBe('2.0');
      expect(expectedSuggestions[i].reasons.length).toBeGreaterThan(0);
    }
    expect(expectedSuggestions.flatMap((s) => s.reasons).join(' | ')).toMatch(/same specialization|shares |same stage|any-specialization/i);
  });

  it('defaultCommunityAnchors is deterministic, diverse and safe on sparse/empty data', () => {
    const a = defaultCommunityAnchors(data, index, 3);
    const b = defaultCommunityAnchors(data, index, 3);
    expect(a.map((r) => r.id)).toEqual(b.map((r) => r.id));
    expect(a).toHaveLength(3);
    expect(new Set(a.map((r) => r.id)).size).toBe(3);
    expect(new Set(a.map((r) => r.specId ?? '__any__')).size).toBeGreaterThan(1);
    expect(a.every((r) => r.confidence === '2.0' && !r.experimental)).toBe(true);
    expect(defaultCommunityAnchors(data, index, 0)).toEqual([]);

    // Experimental builds never fill default slots while any non-experimental candidate exists.
    const belphegorRecord = library.find((r) => r.id === 'community:belphegor-leaving-demonologist')!;
    const mixedData = {
      ...data,
      communityBuilds: {
        ...data.communityBuilds,
        builds: [belphegorRecord, anchorRecord, westrahRecord],
      },
    } as AppData;
    expect(defaultCommunityAnchors(mixedData, index, 3).map((r) => r.id).sort()).toEqual([anchorRecord.id, westrahRecord.id].sort());
    expect(defaultCommunityAnchors(mixedData, index, 3).some((r) => r.experimental)).toBe(false);
    expect(defaultCommunityAnchors(mixedData, index, 5)).toHaveLength(2);
    expect(defaultCommunityAnchors(mixedData, index, 5).some((r) => r.experimental)).toBe(false);

    // Empty library: no crash, no selection.
    const emptyLibrary = { ...data, communityBuilds: { ...data.communityBuilds, builds: [] } } as AppData;
    expect(defaultCommunityAnchors(emptyLibrary, index, 2)).toEqual([]);
    expect(initialCompareSelection({ data: emptyLibrary, index })).toEqual({ entries: [], anchorKey: null });

    // Experimental-only fallback still returns something rather than crashing.
    const experimentalOnly = {
      ...data,
      communityBuilds: {
        ...data.communityBuilds,
        builds: [{ ...westrahRecord, experimental: true }],
      },
    } as AppData;
    expect(defaultCommunityAnchors(experimentalOnly, index, 1).map((r) => r.id)).toEqual([westrahRecord.id]);

    // Broken/missing extras and party data must not throw.
    const brokenRecord = {
      ...westrahRecord,
      id: 'community:broken',
      extras: undefined,
      build: { ...westrahRecord.build, party: undefined },
    } as unknown as CommunityBuildRecord;
    const brokenData = { ...data, communityBuilds: { ...data.communityBuilds, builds: [brokenRecord] } } as AppData;
    expect(() => defaultCommunityAnchors(brokenData, index, 2)).not.toThrow();
    expect(defaultCommunityAnchors(brokenData, index, 2).map((r) => r.id)).toEqual(['community:broken']);
  });

  it('resolveCompareEntries resolves live entries, skips missing keys and dedupes copied origins', () => {
    const copy = savedCopyOf(anchorRecord, 'build_copy');
    const otherBuild = { ...westrahRecord.build, id: 'build_other', name: 'Other saved' };
    const live = resolveCompareEntries(
      ['mine:build_copy', 'lib:missing', `lib:${westrahRecord.id}`, 'garbage', 'mine:deleted'],
      [copy, otherBuild],
      data,
    );
    expect(live.map((e) => e.key)).toEqual(['mine:build_copy', `lib:${westrahRecord.id}`]);
    expect(live[0].source).toBe('mine');
    expect(live[1].source).toBe('library');
    expect(live[1].record).toBe(westrahRecord);

    // A My copy and its origin library record are never both emitted; first occurrence wins.
    const mineFirst = resolveCompareEntries([`mine:${copy.id}`, `lib:${anchorRecord.id}`], [copy], data);
    expect(mineFirst.map((e) => e.key)).toEqual([`mine:${copy.id}`]);
    const libFirst = resolveCompareEntries([`lib:${anchorRecord.id}`, `mine:${copy.id}`], [copy], data);
    expect(libFirst.map((e) => e.key)).toEqual([`lib:${anchorRecord.id}`]);
    expect(libFirst[0].record?.id).toBe(anchorRecord.id);

    // Two My copies of the same origin are still distinct My builds; only the library origin conflicts.
    const copy2: Build = { ...copy, id: 'build_copy2', name: 'Second copy' };
    expect(resolveCompareEntries(['mine:build_copy', 'mine:build_copy2'], [copy, copy2], data).map((e) => e.key)).toEqual([
      'mine:build_copy',
      'mine:build_copy2',
    ]);

    // Default cap is Compare's max of 3; Infinity resolves every valid key.
    const fourKeys = [`lib:${anchorRecord.id}`, `lib:${westrahRecord.id}`, 'mine:build_copy2', `lib:${legacyTopRecord.id}`];
    const capped = resolveCompareEntries(fourKeys, [copy2], data);
    expect(capped).toHaveLength(3);
    const all = resolveCompareEntries(fourKeys, [], data, Infinity);
    expect(all.map((e) => e.key)).toEqual([`lib:${anchorRecord.id}`, `lib:${westrahRecord.id}`, `lib:${legacyTopRecord.id}`]);
  });

  it('parses and serializes compare picks in URL query/hash forms robustly', () => {
    const keys = ['mine:build_1', `lib:${anchorRecord.id}`, `lib:${westrahRecord.id}`];
    const serialized = serializeCompareSearch(keys);
    expect(serialized).toBe(`?b=mine:build_1,lib:${anchorRecord.id},lib:${westrahRecord.id}`);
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
    expect(parseCompareSearch('?b=mine:ok,lib:,nope:x,lib:ok2,mine:ok,garbage&other=1')).toEqual(['mine:ok', 'lib:ok2']);
    expect(parseCompareSearch('')).toEqual([]);
    expect(parseCompareSearch('?b=')).toEqual([]);
    expect(serializeCompareSearch([])).toBe('');
    expect(serializeCompareSearch(['garbage', 'lib:'])).toBe('');
    expect(normalizeCompareKeys(['mine:a', 'mine:a', 'bad:x', 'lib:b'])).toEqual(['mine:a', 'lib:b']);

    // Ids containing URL delimiters round-trip safely.
    const weird = ['mine:id,with,commas', 'lib:id:with:colons', 'lib:with%percent'];
    expect(parseCompareSearch(serializeCompareSearch(weird))).toEqual(weird);
    // Serialization normalizes/dedupes its input.
    expect(serializeCompareSearch(['mine:a', 'mine:a', 'lib:b'])).toBe('?b=mine:a,lib:b');
  });

  it('sessionStorage helpers round-trip scoped picks and degrade gracefully when storage is unavailable', () => {
    const storage = memoryStorage();
    const keys = ['mine:build_1', `lib:${anchorRecord.id}`];
    saveComparePicks('global', keys, storage);
    expect(storage.dump()[storageKeyForCompare('global')]).toBe(JSON.stringify(keys));
    expect(loadComparePicks('global', storage)).toEqual(keys);
    expect(loadComparePicks('build:other', storage)).toEqual([]);

    saveComparePicks('build:other', [`lib:${westrahRecord.id}`], storage);
    expect(loadComparePicks('build:other', storage)).toEqual([`lib:${westrahRecord.id}`]);
    expect(loadComparePicks('global', storage)).toEqual(keys);

    // Saves are normalized/deduped and invalid entries are dropped.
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

import LZString from 'lz-string';
import { describe, expect, it } from 'vitest';
import { createEmptyBuild, specPerks, makeEmptyGem, relicCostTotal } from './build';
import * as compareLib from './compare';
import {
  buildContentFingerprint, coverageOptionsSignature, formatCompareKey, initialCompareSelection,
  loadComparePicks, normalizeCompareKeys, orderSavedBuildsForCompare, parseCompareSearch, recordCoverageCacheKey,
  resolveCompareEntries, resolveCompareEntriesDetailed, saveComparePicks, savedBuildCoverageCacheKey,
  savedBuildKeysForCompare, serializeCompareSearch, sharedEntry, sharedBuildEntry, defaultSharedAnchors,
  suggestRelevantLibrary, myBuildEntry, clearComparePicks, storageKeyForCompare, parseCompareKey,
} from './compare';
import type { CompareStorage, CompareEntry } from './compare';
import {
  bestIndicesFor, buildCompareCsv, buildCompareMarkdown, buildMetricRows, buildSourceComparison,
  columnLeadLabel, coverageCaution, coverageInfoFromSummary, coverageSummaryText, diffBuilds, diffChangedLines,
  formatDelta, formatGemsText, groupMetricRows, leadSummaryText, missingPlanItems, sourceKindLabel,
  summarizeLeads, teamRowsForBuild,
} from './compareReport';
import type { CompareColumn, CompareReportInput } from './compareReport';
import { buildCompareScenarioCsv, buildCompareScenarioMarkdown, COMPARE_STATUS_DEFINITIONS } from './compareScenarioReport';
import type { CompareScenarioReportInput, CompareScenarioReportScenario } from './compareScenarioReport';
import {
  buildComparePath, buildCompareSearch, buildCompareShareLink, buildCompareUrl, clearCompareScenarioSet,
  decodeCompareEmbeddedBuilds, decodeCompareScenarioSet, decodeCompareSettings, encodeCompareEmbeddedBuilds,
  encodeCompareScenarioSet, encodeCompareSettings, loadCompareScenarioSet, parseCompareShareLocation,
  saveCompareScenarioSet, storageKeyForCompareScenarioSet,
} from './compareShare';
import { buildAcquisitionGuide, creatureWhere, GUIDE_PHASES, phaseForRealmDepth, phaseForSharedStage, spellGatePhase } from './guide';
import type { BuildGuide } from './guide';
import { evaluateScenarioOutcome } from './sim/compareEvaluate';
import { COMPARE_SCENARIO_SET_VERSION, DEFAULT_MIDGAME_PACK_ID } from './sim/compareScenarios';
import type { CompareMetricProfile, CompareScenarioPlan } from './sim/compareScenarios';
import { normalizeSimOptions } from './sim/settings';
import { DEFAULT_SIM_OPTIONS } from './sim/types';
import type { CoverageSummary, SimMetrics, SimOptions, SimResult } from './sim/types';
import type { AppData, Build, SharedBuildRecord } from './types';
import { testEnv } from './advisor/testFixtures';

const { data, index } = testEnv();

const EMPTY_EXTRAS = {
  fusionCount: 0, anointmentCount: 0, relicCount: 0, netherTraitCount: 0, artifactTraitCount: 0, creatureCount: 0, missing: [],
};
const FULL_EXTRAS = {
  fusionCount: 1, anointmentCount: 5, relicCount: 2, netherTraitCount: 1, artifactTraitCount: 1, creatureCount: 3, missing: [],
};

function makeRecord(build: Build, overrides: Partial<SharedBuildRecord> = {}): SharedBuildRecord {
  const slug = overrides.slug ?? 'synthetic-record';
  const specId = overrides.specId !== undefined ? overrides.specId : build.specializationId;
  const spec = specId ? index.specById.get(specId) : null;
  return {
    id: overrides.id ?? `shared:${slug}`,
    slug,
    submissionId: null,
    name: overrides.name ?? `Synthetic ${slug}`,
    buildName: overrides.buildName ?? `${spec?.name ?? 'Any spec'} — ${overrides.name ?? 'Build'}`,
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
  return { ...data, sharedBuilds: { ...data.sharedBuilds, meta: { ...data.sharedBuilds.meta, count: builds.length }, builds } };
}
function fixtureBuild(name: string, specId: string = 'spec:evoker'): Build {
  const b = createEmptyBuild(data.meta.snapshot, name);
  b.specializationId = specId;
  b.party[0].creatureId = 'creature:aegis-angel';
  b.party[0].fusionId = 'creature:diamond-paragon';
  b.party[1].creatureId = 'creature:asura-blooddrinker';
  return b;
}
const anchorRec = makeRecord(fixtureBuild('Evoker — Anchor'), {
  id: 'shared:evoker-anchor', slug: 'evoker-anchor', name: 'Evoker Anchor', specId: 'spec:evoker', specName: 'Evoker',
  stage: 'guilds', stageLabel: 'Guilds · RD 415+', rd: 420, tags: ['boss-killer', 'endgame'], author: 'Anchor Author', extras: FULL_EXTRAS,
});
const sameSpecRec = makeRecord(fixtureBuild('Evoker — Same'), {
  id: 'shared:evoker-same', slug: 'evoker-same', name: 'Evoker Same', specId: 'spec:evoker', specName: 'Evoker',
  stage: 'guilds', stageLabel: 'Guilds · RD 415+', rd: 430, tags: ['boss-killer', 'endgame'], author: 'Same Author',
  extras: { ...FULL_EXTRAS, relicCount: 1, anointmentCount: 2 },
});
const clericRec = makeRecord(fixtureBuild('Cleric — Clean', 'spec:cleric'), {
  id: 'shared:cleric-clean', slug: 'cleric-clean', name: 'Cleric Clean', specId: 'spec:cleric', specName: 'Cleric',
  stage: 'story', stageLabel: 'Story · RD 1–64', rd: 40, tags: ['beginner-friendly'], author: 'Cleric Author',
  extras: { ...EMPTY_EXTRAS, fusionCount: 1, creatureCount: 3 },
});
const experimentalRec = makeRecord(fixtureBuild('Evoker — Experimental'), {
  id: 'shared:evoker-experimental', slug: 'evoker-experimental', name: 'Evoker Experimental', specId: 'spec:evoker', specName: 'Evoker',
  stage: 'guilds', stageLabel: 'Guilds · RD 415+', rd: 420, tags: ['boss-killer', 'endgame'], experimental: true, author: 'Exp Author', extras: FULL_EXTRAS,
});
function savedCopyOf(record: SharedBuildRecord, id: string, updatedAt = '2026-05-01T00:00:00.000Z', name?: string): Build {
  return { ...record.build, id, name: name ?? `${record.name} (copy)`, createdAt: updatedAt, updatedAt, originSharedId: record.id };
}
function savedBuild(id: string, name: string, updatedAt: string, options: { originSharedId?: string; createdAt?: string } = {}): Build {
  const b = fixtureBuild(name);
  b.id = id;
  b.createdAt = options.createdAt ?? updatedAt;
  b.updatedAt = updatedAt;
  if (options.originSharedId) b.originSharedId = options.originSharedId;
  return b;
}
function memoryStore(): CompareStorage & { dump: () => Record<string, string> } {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => { map.set(key, value); },
    removeItem: (key) => { map.delete(key); },
    dump: () => Object.fromEntries(map),
  };
}

describe('compare helpers on shared builds', () => {
  it('builds shared and saved entries and parses canonical keys and fingerprints', () => {
    expect('communityEntry' in compareLib).toBe(false);
    expect('defaultCommunityAnchors' in compareLib).toBe(false);
    const entry = sharedEntry(anchorRec);
    expect(entry).toMatchObject({ source: 'library', key: 'lib:shared:evoker-anchor', name: 'Evoker Anchor', record: anchorRec });
    expect(entry.build).toMatchObject({ originSharedId: anchorRec.id, name: anchorRec.buildName });
    expect(entry.subtitle).toContain('Evoker');
    expect(entry.subtitle).toContain('Anchor Author');
    expect(entry.subtitle).toContain('RD 420');
    const expEntry = sharedEntry(makeRecord(fixtureBuild('Exp'), { id: 'shared:exp', experimental: true }));
    expect(expEntry.subtitle).toContain('experimental');
    const mine = myBuildEntry({ ...fixtureBuild('Test build'), id: 'build_test' });
    expect(mine).toMatchObject({ source: 'mine', key: 'mine:build_test', name: 'Test build' });
    expect(mine.record).toBeUndefined();

    expect(parseCompareKey('mine:build_1')).toEqual({ source: 'mine', id: 'build_1' });
    expect(parseCompareKey('  lib:shared:chain-lightning-evoker  ')).toEqual({ source: 'library', id: 'shared:chain-lightning-evoker' });
    expect(formatCompareKey('library', 'shared:id:with:colons')).toBe('lib:shared:id:with:colons');
    expect(formatCompareKey('mine', '  ')).toBe('');
    for (const bad of ['', 'lib:', 'community:old', 42 as unknown as string]) expect(parseCompareKey(bad)).toBeNull();

    const base = fixtureBuild('Fingerprint');
    base.id = 'build_fp';
    const fp = buildContentFingerprint(base);
    expect(fp).not.toBe('none');
    expect(buildContentFingerprint({ ...base, name: 'Renamed', notes: 'cosmetic', updatedAt: '2099-01-01T00:00:00.000Z' })).toBe(fp);
    const edited = structuredClone(base);
    edited.party[0].creatureId = 'creature:abomination-brute';
    expect(buildContentFingerprint(edited)).not.toBe(fp);
    expect(buildContentFingerprint({ ...base, anointments: ['perk:some'] })).not.toBe(fp);
    expect(buildContentFingerprint(null)).toBe('none');
    expect(buildContentFingerprint(undefined)).toBe('none');
  });

  it('suggests relevant shared builds with truthful reasons, exclusions and experimental penalties', () => {
    const libData = withLibrary([anchorRec, sameSpecRec]);
    const copy = savedCopyOf(anchorRec, 'build_anchor');
    const suggestions = suggestRelevantLibrary(copy, libData, index, 6);
    expect(suggestions.map((s) => s.record.id)).toEqual([sameSpecRec.id]);
    expect(suggestions[0].score).toBeGreaterThan(0);
    for (const reason of ['same specialization (Evoker)', 'same stage (Guilds · RD 415+)', 'similar tested Realm Depth']) {
      expect(suggestions[0].reasons).toContain(reason);
    }
    expect(suggestions[0].reasons.some((r) => r.startsWith('shares traits:'))).toBe(true);
    expect(suggestions[0].reasons.every((r) => !/community/i.test(r))).toBe(true);
    expect(suggestRelevantLibrary(copy, libData, index, 6)).toEqual(suggestions);

    const custom: Build = { ...fixtureBuild('Custom Evoker'), originSharedId: undefined };
    const customSuggestions = suggestRelevantLibrary(custom, libData, index, 4);
    expect(customSuggestions.length).toBeGreaterThan(0);
    for (const s of customSuggestions) {
      expect(s.reasons.some((r) => r.startsWith('same stage') || r.startsWith('shared tags:') || r === 'similar tested Realm Depth')).toBe(false);
    }
    const anySpec = makeRecord(createEmptyBuild(data.meta.snapshot, 'Any'), {
      id: 'shared:any-spec', name: 'Any Spec Pick', specId: null, specName: null, anySpec: true, extras: EMPTY_EXTRAS,
    });
    expect(suggestRelevantLibrary(custom, withLibrary([anySpec]), index, 4)[0].reasons).toContain('any-specialization build');
    const alpha = makeRecord(createEmptyBuild(data.meta.snapshot, 'Alpha'), { id: 'shared:alpha', name: 'Alpha', specId: 'spec:evoker' });
    const zeta = makeRecord(createEmptyBuild(data.meta.snapshot, 'Zeta'), { id: 'shared:zeta', name: 'Zeta', specId: 'spec:evoker' });
    const tieAnchor: Build = { ...createEmptyBuild(data.meta.snapshot, 'Tie'), specializationId: 'spec:evoker' };
    const tied = suggestRelevantLibrary(tieAnchor, withLibrary([zeta, alpha]), index, 4);
    expect(tied.map((s) => s.record.id)).toEqual([alpha.id, zeta.id]);
    expect(tied[0].score).toBe(tied[1].score);

    const expRec = { ...sameSpecRec, id: 'shared:evoker-exp', slug: 'evoker-exp', name: 'Experimental Evoker', experimental: true };
    const expLib = withLibrary([anchorRec, sameSpecRec, expRec]);
    const long = suggestRelevantLibrary(copy, expLib, index, 6);
    const clean = long.find((s) => s.record.id === sameSpecRec.id)!;
    const exp = long.find((s) => s.record.id === expRec.id)!;
    expect(clean.score - exp.score).toBeCloseTo(45, 5);
    expect(exp.reasons).toContain('experimental');
    expect(long.indexOf(clean)).toBeLessThan(long.indexOf(exp));

    const third = makeRecord(fixtureBuild('Third'), { id: 'shared:evoker-third', name: 'Evoker Third', specId: 'spec:evoker', extras: EMPTY_EXTRAS });
    const all = suggestRelevantLibrary(copy, withLibrary([anchorRec, sameSpecRec, third]), index, 6);
    expect(all).toHaveLength(2);
    const filtered = suggestRelevantLibrary(copy, withLibrary([anchorRec, sameSpecRec, third]), index, 6, {
      excludeSharedIds: [all[0].record.id],
      excludeKeys: [formatCompareKey('library', all[1].record.id)],
    });
    expect(filtered).toEqual([]);
    const unrelated = makeRecord(createEmptyBuild(data.meta.snapshot, 'Empty'), {
      id: 'shared:unrelated', name: 'Unrelated', specId: null, specName: null, anySpec: false, extras: EMPTY_EXTRAS,
    });
    expect(suggestRelevantLibrary(copy, withLibrary([unrelated]), index, 6)).toEqual([]);
    expect(suggestRelevantLibrary(copy, withLibrary([]), index, 6)).toEqual([]);
  });

  it('applies coverage guardrails and keeps cache signatures scenario-independent', () => {
    const highRec = { ...sameSpecRec, id: 'shared:evoker-high', slug: 'evoker-high', name: 'Evoker High', build: structuredClone(sameSpecRec.build) };
    const lowRec = { ...sameSpecRec, id: 'shared:evoker-low', slug: 'evoker-low', name: 'Evoker Low', build: structuredClone(sameSpecRec.build) };
    const libData = withLibrary([anchorRec, highRec, lowRec]);
    const copy = savedCopyOf(anchorRec, 'build_anchor');
    const coverageByRecord: Record<string, number> = { [anchorRec.id]: 60, [highRec.id]: 95, [lowRec.id]: 30 };
    const withCoverage = suggestRelevantLibrary(copy, libData, index, 6, { coverageByRecord });
    const high = withCoverage.find((s) => s.record.id === highRec.id)!;
    const low = withCoverage.find((s) => s.record.id === lowRec.id)!;
    expect(withCoverage.indexOf(high)).toBeLessThan(withCoverage.indexOf(low));
    expect(high.reasons).toContain('higher modeled coverage');
    expect(high.score).toBeGreaterThan(low.score);
    const withCallback = suggestRelevantLibrary(copy, libData, index, 6, { coverageOf: (r) => coverageByRecord[r.id] ?? null });
    expect(withCallback.map((s) => [s.record.id, s.score, s.reasons])).toEqual(withCoverage.map((s) => [s.record.id, s.score, s.reasons]));
    const noCoverage = suggestRelevantLibrary(copy, libData, index, 6, { coverageByRecord, preferCoverage: false });
    expect(noCoverage.find((s) => s.record.id === highRec.id)!.score).toBe(noCoverage.find((s) => s.record.id === lowRec.id)!.score);
    const customAnchor: Build = { ...fixtureBuild('Custom anchor'), originSharedId: undefined };
    const absolute = suggestRelevantLibrary(customAnchor, libData, index, 6, { coverageByRecord: { [highRec.id]: 90, [lowRec.id]: 40 } });
    expect(absolute.find((s) => s.record.id === highRec.id)!.reasons).toContain('high modeled coverage');
    expect(absolute.find((s) => s.record.id === lowRec.id)!.reasons).not.toContain('high modeled coverage');

    const base = {
      level: 100, horizon: 5, scenario: 'dummy' as const, gearMode: 'benchmark' as const,
      baseline: { guildBonuses: false, mastery: false, knowledge: false, personality: false },
      dummy: { hp: null, defense: null }, scenarioId: null, realmDepth: 64, enemyLevel: null, encounter: null,
    };
    const sig = coverageOptionsSignature(base);
    expect(coverageOptionsSignature({ ...base, scenario: 'library', scenarioId: 'gate:4080:d1', enemyLevel: 250 })).toBe(sig);
    expect(coverageOptionsSignature({ ...base, scenario: 'custom', encounter: { label: 'X', waves: [[{ creatureId: 'creature:aegis-angel' }]] } })).toBe(sig);
    expect(coverageOptionsSignature({ ...base, level: 99 })).not.toBe(sig);
    expect(coverageOptionsSignature({ ...base, gearMode: 'max' })).not.toBe(sig);
    expect(coverageOptionsSignature({ ...base, baseline: { ...base.baseline, mastery: true } })).not.toBe(sig);
    expect(coverageOptionsSignature({ ...base, horizon: 8 })).not.toBe(sig);
  });
});

describe('compare auto-fill and entry resolution', () => {

  it('auto-fills with shared suggestions, default anchors and coverage preferences', () => {
    const libData = withLibrary([anchorRec, sameSpecRec, clericRec, experimentalRec]);
    const anchor = savedCopyOf(anchorRec, 'build_anchor', '2025-12-01T00:00:00.000Z', 'Anchor Copy');
    const latest = savedBuild('build_latest', 'Latest Saved', '2026-04-01T00:00:00.000Z');
    const other = savedBuild('build_other', 'Other Saved', '2026-03-01T00:00:00.000Z');
    const result = initialCompareSelection({ anchor, myBuilds: [other, anchor, latest], data: libData, index });
    expect(result.anchorKey).toBe('mine:build_anchor');
    expect(result.entries).toHaveLength(3);
    expect(result.entries.slice(1).every((e) => e.source === 'library' && !e.record?.experimental)).toBe(true);
    expect(result.entries[1].record?.id).toBe(sameSpecRec.id);
    expect(result.entries.some((e) => e.record?.id === anchorRec.id || e.key === 'mine:build_latest')).toBe(false);
    expect(initialCompareSelection({ anchor, myBuilds: [latest], data: libData, index, limit: 2 }).entries.map((e) => e.key))
      .toEqual(['mine:build_anchor', `lib:${sameSpecRec.id}`]);

    const autoAnchor = initialCompareSelection({ myBuilds: [savedCopyOf(anchorRec, 'build_older', '2026-01-01T00:00:00.000Z'), latest, other], data: libData, index });
    expect(autoAnchor.anchorKey).toBe('mine:build_latest');
    expect(autoAnchor.entries[0].key).toBe('mine:build_latest');
    expect(autoAnchor.entries.slice(1).every((e) => e.source === 'library')).toBe(true);
    const alpha = savedBuild('build_b', 'Alpha', '2026-04-01T00:00:00.000Z');
    const beta = savedBuild('build_a', 'Beta', '2026-04-01T00:00:00.000Z');
    expect(initialCompareSelection({ myBuilds: [beta, alpha], data: libData, index }).anchorKey).toBe('mine:build_b');
    expect(initialCompareSelection({ myBuilds: [alpha, beta], data: libData, index }).anchorKey).toBe('mine:build_b');

    const omitted = initialCompareSelection({ data: libData, index });
    const defaults = defaultSharedAnchors(libData, index, 1);
    expect(defaults[0].id).toBe(anchorRec.id);
    expect(omitted.entries).toHaveLength(3);
    expect(omitted.entries[0].key).toBe(`lib:${anchorRec.id}`);
    expect(omitted.entries.every((e) => !e.record?.experimental)).toBe(true);
    expect(initialCompareSelection({ myBuilds: [], data: libData, index }).entries.map((e) => e.key)).toEqual(omitted.entries.map((e) => e.key));

    const highRec = { ...sameSpecRec, id: 'shared:evoker-high', slug: 'evoker-high', name: 'Evoker High', build: fixtureBuild('Evoker — High') };
    const lowRec = { ...sameSpecRec, id: 'shared:evoker-low', slug: 'evoker-low', name: 'Evoker Low', build: fixtureBuild('Evoker — Low') };
    const covData = withLibrary([anchorRec, highRec, lowRec, experimentalRec]);
    const cov = initialCompareSelection({
      anchor: savedCopyOf(anchorRec, 'build_anchor'), data: covData, index,
      coverageByRecord: { [anchorRec.id]: 60, [highRec.id]: 95, [lowRec.id]: 30, [experimentalRec.id]: 99 },
    });
    expect(cov.entries.map((e) => e.record?.id ?? e.key)).toEqual(['mine:build_anchor', highRec.id, lowRec.id]);
    const expData = withLibrary([experimentalRec]);
    expect(initialCompareSelection({ data: expData, index }).entries[0]).toMatchObject({ source: 'library', record: { experimental: true } });
  });

  it('resolves picks with dedupe, diagnostics, saved ordering and cache keys', () => {
    const libData = withLibrary([anchorRec, sameSpecRec, clericRec, experimentalRec]);
    const copy = savedCopyOf(anchorRec, 'build_copy');
    const plain = savedBuild('build_extra', 'Extra saved', '2026-01-01T00:00:00.000Z');
    const live = resolveCompareEntries(
      ['mine:build_copy', 'lib:missing', 'lib:community:old', 'lib:shared:deleted', 'garbage', 'mine:deleted', `lib:${clericRec.id}`],
      [copy], libData,
    );
    expect(live.map((e) => e.key)).toEqual(['mine:build_copy', `lib:${clericRec.id}`]);
    expect(live[1].record).toBe(clericRec);
    expect(resolveCompareEntries([`mine:${copy.id}`, `lib:${anchorRec.id}`], [copy], libData).map((e) => e.key)).toEqual(['mine:build_copy']);
    expect(resolveCompareEntries([`lib:${anchorRec.id}`, `mine:${copy.id}`], [copy], libData).map((e) => e.key)).toEqual([`lib:${anchorRec.id}`]);
    const aliasCopy: Build = { ...copy, id: 'build_alias', originSharedId: anchorRec.slug };
    expect(resolveCompareEntries([`lib:${anchorRec.id}`, `mine:${aliasCopy.id}`], [aliasCopy], libData).map((e) => e.key))
      .toEqual([`lib:${anchorRec.id}`]);
    const copy2: Build = { ...copy, id: 'build_copy2', name: 'Second copy' };
    expect(resolveCompareEntries(['mine:build_copy', 'mine:build_copy2'], [copy, copy2], libData)).toHaveLength(2);

    const fourKeys = [`lib:${anchorRec.id}`, `mine:${plain.id}`, `lib:${sameSpecRec.id}`, `lib:${clericRec.id}`];
    expect(resolveCompareEntries(fourKeys, [plain], libData).map((e) => e.key)).toEqual(fourKeys.slice(0, 3));
    expect(resolveCompareEntries(fourKeys, [plain], libData, Infinity)).toHaveLength(4);
    expect(resolveCompareEntries(fourKeys, [plain], libData, 0)).toEqual([]);

    const detailed = resolveCompareEntriesDetailed(
      ['mine:build_missing', 'lib:shared:deleted', 'lib:community:old', `lib:${sameSpecRec.id}`, 'garbage', 'lib:'],
      [copy], libData,
    );
    expect(detailed.entries.map((e) => e.key)).toEqual([`lib:${sameSpecRec.id}`]);
    expect(detailed.diagnostics.filter((d) => d.reason === 'localOnly').map((d) => d.key)).toEqual(['mine:build_missing']);
    expect(detailed.diagnostics.filter((d) => d.reason === 'unavailable').map((d) => d.key)).toEqual(['lib:shared:deleted', 'lib:community:old']);
    expect(detailed.diagnostics.filter((d) => d.reason === 'invalid').map((d) => d.key)).toEqual(['garbage', 'lib:']);
    const mineFirst = resolveCompareEntriesDetailed([`mine:${copy.id}`, `lib:${anchorRec.id}`, `mine:${copy.id}`], [copy], libData);
    expect(mineFirst.entries.map((e) => e.key)).toEqual(['mine:build_copy']);
    expect(mineFirst.diagnostics.map((d) => d.reason)).toEqual(['dedupedOrigin', 'duplicate']);
    expect(mineFirst.diagnostics[0].name).toBe('Evoker Anchor');
    const limited = resolveCompareEntriesDetailed(fourKeys, [plain], libData);
    expect(limited.diagnostics).toMatchObject([{ key: fourKeys[3], reason: 'limit', name: 'Cleric Clean' }]);
    expect(resolveCompareEntriesDetailed(fourKeys, [plain], libData, Infinity).diagnostics).toEqual([]);

    const builds = [
      savedBuild('build_old', 'Old', '2026-01-01T00:00:00.000Z'), savedBuild('build_new', 'Newest', '2026-04-01T00:00:00.000Z'),
      savedBuild('build_mid', 'Middle', '2026-03-01T00:00:00.000Z'), savedBuild('build_tie_b', 'Alpha', '2026-02-01T00:00:00.000Z'),
      savedBuild('build_tie_a', 'Beta', '2026-02-01T00:00:00.000Z'),
    ];
    expect(orderSavedBuildsForCompare(builds).map((b) => b.id)).toEqual(['build_new', 'build_mid', 'build_tie_b', 'build_tie_a', 'build_old']);
    expect(orderSavedBuildsForCompare(builds)).not.toBe(builds);
    expect(savedBuildKeysForCompare(builds)).toEqual(['mine:build_new', 'mine:build_mid', 'mine:build_tie_b']);
    expect(savedBuildKeysForCompare(builds, 2)).toEqual(['mine:build_new', 'mine:build_mid']);
    expect(savedBuildKeysForCompare(builds, 0)).toEqual([]);

    const base = savedBuild('build_cache', 'Cache', '2026-01-01T00:00:00.000Z');
    const sig = 'sig1';
    const key1 = savedBuildCoverageCacheKey(sig, base);
    expect(savedBuildCoverageCacheKey(sig, { ...base })).toBe(key1);
    expect(savedBuildCoverageCacheKey(sig, { ...base, updatedAt: '2026-01-02T00:00:00.000Z' })).not.toBe(key1);
    const edited = structuredClone(base);
    edited.party[0].creatureId = 'creature:asura-blooddrinker';
    expect(savedBuildCoverageCacheKey(sig, edited)).not.toBe(key1);
    expect(savedBuildCoverageCacheKey(sig, { ...base, anointments: ['perk:some'] })).not.toBe(key1);
    expect(savedBuildCoverageCacheKey(sig, { ...base, name: 'Renamed', notes: 'cosmetic' })).toBe(key1);
    expect(savedBuildCoverageCacheKey('sig2', base)).not.toBe(key1);
    const recKey = recordCoverageCacheKey(sig, anchorRec);
    expect(recordCoverageCacheKey(sig, { ...anchorRec })).toBe(recKey);
    expect(recordCoverageCacheKey(sig, { ...anchorRec, publishedRevision: 2 })).not.toBe(recKey);
    expect(recordCoverageCacheKey(sig, { ...anchorRec, id: 'shared:other' })).not.toBe(recKey);
  });
});

describe('compare URL and session helpers', () => {
  it('parses and serializes picks in query and hash forms and stores picks per scope', () => {
    const libData = withLibrary([anchorRec, sameSpecRec]);
    const keys = ['mine:build_1', `lib:${anchorRec.id}`, `lib:${sameSpecRec.id}`];
    const serialized = serializeCompareSearch(keys);
    expect(serialized).toBe('?b=mine:build_1,lib:shared:evoker-anchor,lib:shared:evoker-same');
    for (const input of [
      serialized, serialized.slice(1), `#/compare${serialized}`, `https://example.test/app/#/compare${serialized}`,
      `https://example.test/compare${serialized}#frag`, `#/compare?x=1&b=${serialized.slice(3)}&y=2`,
      `?${new URLSearchParams({ b: keys.join(',') }).toString()}`,
    ]) {
      expect(parseCompareSearch(input), input).toEqual(keys);
    }
    expect(parseCompareSearch('?b=mine:ok,lib:,nope:x,lib:shared:ok2,mine:ok,garbage&other=1')).toEqual(['mine:ok', 'lib:shared:ok2']);
    expect(parseCompareSearch('')).toEqual([]);
    expect(serializeCompareSearch([])).toBe('');
    expect(serializeCompareSearch(['garbage', 'lib:'])).toBe('');
    expect(normalizeCompareKeys(['mine:a', 'mine:a', 'bad:x', 'lib:b'])).toEqual(['mine:a', 'lib:b']);
    expect(resolveCompareEntries(parseCompareSearch('?b=lib:community:old'), [], libData)).toEqual([]);
    const weird = ['mine:id,with,commas', 'lib:shared:id:with:colons', 'lib:with%percent'];
    expect(parseCompareSearch(serializeCompareSearch(weird))).toEqual(weird);

    const storage = memoryStore();
    saveComparePicks('global', keys, storage);
    expect(loadComparePicks('global', storage)).toEqual(keys);
    expect(loadComparePicks('build:other', storage)).toEqual([]);
    saveComparePicks('build:other', [`lib:${sameSpecRec.id}`], storage);
    expect(loadComparePicks('global', storage)).toEqual(keys);
    saveComparePicks('build:norm', ['mine:a', 'mine:a', 'bad:x', 'lib:'], storage);
    expect(loadComparePicks('build:norm', storage)).toEqual(['mine:a']);
    clearComparePicks('global', storage);
    expect(loadComparePicks('global', storage)).toEqual([]);
    storage.setItem(storageKeyForCompare('corrupt'), '{not json');
    expect(loadComparePicks('corrupt', storage)).toEqual([]);
    const brokenStorage: CompareStorage = {
      getItem: () => { throw new Error('blocked'); },
      setItem: () => { throw new Error('quota'); },
      removeItem: () => { throw new Error('blocked'); },
    };
    expect(() => saveComparePicks('global', keys, brokenStorage)).not.toThrow();
    expect(loadComparePicks('global', brokenStorage)).toEqual([]);
    expect(storageKeyForCompare('global')).toBe('atlas.compare.picks.v1.global');
    expect(storageKeyForCompare('build:abc')).toBe('atlas.compare.picks.v1.build:abc');
    expect(loadComparePicks('global', null)).toEqual([]);
  });
});

describe('compare share links and scenario sets', () => {
  const sharedRec = (() => {
    const b = fixtureBuild('Shared Alpha Build');
    b.id = 'shared_build_alpha';
    return makeRecord(b, { id: 'shared:alpha', name: 'Shared Alpha' });
  })();
  const localSaved = myBuildEntry(savedBuild('build_local_1', 'Local One', '2026-01-01T00:00:00.000Z'));
  const embeddedCopy = myBuildEntry(savedBuild('embed_0', 'Embedded Copy', '2026-01-01T00:00:00.000Z', { originSharedId: 'shared:alpha' }));
  const sharedCompareEntry = sharedBuildEntry(sharedRec);
  function sampleOptions(): SimOptions {
    return normalizeSimOptions({
      ...DEFAULT_SIM_OPTIONS, level: 100, horizon: 7, scenario: 'library', scenarioId: 'some-scenario-id',
      realmDepth: 42, enemyLevel: 105, gearMode: 'max',
      baseline: { guildBonuses: true, mastery: false, knowledge: true, personality: false }, dummy: { hp: 12345, defense: 77 },
    });
  }
  const scenarioPlan: CompareScenarioPlan = {
    version: COMPARE_SCENARIO_SET_VERSION, mode: 'custom', gateDifficulty: 2,
    picks: [{ kind: 'current' }, { kind: 'dummy' }, { kind: 'enemy-attack' }, { kind: 'library', id: DEFAULT_MIDGAME_PACK_ID }],
  };

  it('round-trips settings snapshots and embedded saved builds', () => {
    const opts = sampleOptions();
    const encoded = encodeCompareSettings(opts);
    expect(encoded).not.toMatch(/[\s"{}]/);
    expect(decodeCompareSettings(encoded)).toEqual(opts);
    expect(decodeCompareSettings(encodeURIComponent(encoded))).toEqual(opts);
    expect(encodeCompareSettings(null)).toBe('');
    for (const bad of ['', null, undefined, 'not-lz-string', 123 as unknown as string]) expect(decodeCompareSettings(bad)).toBeNull();
    expect(parseCompareShareLocation('?s=%%%')).toMatchObject({ settings: null, settingsInvalid: true });

    const src = fixtureBuild('Local Nine');
    src.id = 'build_local_9';
    src.relics = [{ id: 'relic_x', relicId: data.relics[0].id, bearer: 0, rank: 3 }];
    src.notes = 'Keep these notes';
    const decoded = decodeCompareEmbeddedBuilds(encodeCompareEmbeddedBuilds([src]), data, index);
    expect(decoded.failed).toBe(0);
    expect(decoded.builds[0]).toMatchObject({ id: 'embed_0', name: 'Local Nine', notes: 'Keep these notes' });
    expect(decoded.builds[0].party[0].creatureId).toBe('creature:aegis-angel');
    expect(decoded.builds[0].relics[0]).toMatchObject({ relicId: src.relics[0].relicId, bearer: 0, rank: 3 });
    expect(encodeCompareEmbeddedBuilds([])).toBe('');
    expect(encodeCompareEmbeddedBuilds(null)).toBe('');
    expect(decodeCompareEmbeddedBuilds('garbage', data, index).failed).toBeGreaterThan(0);
    const copy = savedBuild('build_copy_origin', 'Shared Alpha (copy)', '2026-01-01T00:00:00.000Z', { originSharedId: 'shared:alpha' });
    expect(decodeCompareEmbeddedBuilds(encodeCompareEmbeddedBuilds([copy]), data, index).builds[0].originSharedId).toBe('shared:alpha');
  });

  it('builds URLs and share links with embedded saved builds and parses them back', () => {
    const picks = [`lib:${sharedRec.id}`, 'mine:build_local_1'];
    const opts = sampleOptions();
    const search = buildCompareSearch(picks, { settings: opts });
    expect(search.startsWith('?b=lib:shared:alpha,mine:build_local_1&s=')).toBe(true);
    const parsed = parseCompareShareLocation(search);
    expect(parsed).toMatchObject({ picks, settings: opts, hasPicksParam: true, hasSettingsParam: true });
    expect(buildComparePath(picks, { settings: opts })).toBe(`/compare${search}`);
    expect(buildComparePath(picks, { route: '/build/build_local_1/compare' })).toBe(`/build/build_local_1/compare?b=lib:shared:alpha,mine:build_local_1`);
    expect(buildCompareSearch([], {})).toBe('?b=');
    const url = buildCompareUrl({ picks, settings: opts, origin: 'https://atlas.example', pathname: '/app/' });
    expect(url.startsWith('https://atlas.example/app/#/compare?b=lib:shared:alpha,mine:build_local_1&s=')).toBe(true);
    expect(parseCompareShareLocation(url)).toMatchObject({ picks, settings: opts });
    expect(buildCompareUrl({ picks: ['mine:x'] })).toBe('#/compare?b=mine:x');

    const sharedOnly = buildCompareShareLink({ entries: [sharedCompareEntry, localSaved], settings: opts, origin: 'https://atlas.example', pathname: '/app/' });
    expect(sharedOnly.picks).toEqual(['lib:shared:alpha']);
    expect(sharedOnly.included.map((e) => [e.name, e.status])).toEqual([['Shared Alpha', 'shared']]);
    expect(sharedOnly.omittedLocal.map((e) => [e.name, e.status, e.included])).toEqual([['Local One', 'omitted', false]]);
    expect(sharedOnly.warnings[0]).toContain('Local One');
    expect(sharedOnly.warnings[0]).toMatch(/local-only/i);
    expect(parseCompareShareLocation(sharedOnly.url)).toMatchObject({ picks: ['lib:shared:alpha'], settings: opts, embeddedBuilds: [] });

    const withSaved = buildCompareShareLink({ entries: [sharedCompareEntry, localSaved], includeSaved: true, settings: opts, origin: 'https://atlas.example', pathname: '/app/' });
    expect(withSaved.picks).toEqual(['lib:shared:alpha', 'mine:embed_0']);
    expect(withSaved.included.map((e) => e.status)).toEqual(['shared', 'embedded']);
    expect(withSaved.warnings).toEqual([]);
    const parsedSaved = parseCompareShareLocation(withSaved.url, data, index);
    expect(parsedSaved.embeddedBuilds[0]).toMatchObject({ id: 'embed_0', name: 'Local One' });
    expect(parsedSaved.settings).toEqual(opts);

    const keepEmbedded = buildCompareShareLink({ entries: [embeddedCopy, localSaved], embeddedKeys: [embeddedCopy.key], origin: 'https://atlas.example', pathname: '/' });
    expect(keepEmbedded.picks).toEqual(['mine:embed_0']);
    expect(parseCompareShareLocation(keepEmbedded.url, data, index).embeddedBuilds[0].originSharedId).toBe('shared:alpha');
    const onlyLocal = buildCompareShareLink({ entries: [localSaved], origin: 'https://x.test', pathname: '/' });
    expect(onlyLocal.warnings.some((w) => /would not include any builds/i.test(w))).toBe(true);
    expect(onlyLocal.url).toBe('https://x.test/#/compare?b=');
    expect(buildCompareShareLink({ entries: [] }).warnings).toEqual(['No builds are selected to share.']);
    const noSettings = buildCompareShareLink({ entries: [sharedCompareEntry], origin: 'https://x.test', pathname: '/' });
    expect(noSettings.url).toBe('https://x.test/#/compare?b=lib:shared:alpha');

    expect(parseCompareShareLocation('?b=')).toMatchObject({ hasPicksParam: true, picks: [], settings: null, settingsInvalid: false });
    expect(parseCompareShareLocation('')).toMatchObject({ hasPicksParam: false, picks: [] });
    const badSettings = parseCompareShareLocation('?b=mine:build_local_1&s=not-valid-lz');
    expect(badSettings).toMatchObject({ picks: ['mine:build_local_1'], settingsInvalid: true, settings: null });
    const badEmbedded = parseCompareShareLocation('?b=mine:embed_0&sc=not-valid-lz', data, index);
    expect(badEmbedded.embeddedBuilds).toEqual([]);
    expect(badEmbedded.embeddedFailed).toBeGreaterThan(0);
    expect(parseCompareShareLocation('?b=mine:build_local_1,lib:shared:alpha,mine:embed_2').picks)
      .toEqual(['mine:build_local_1', 'lib:shared:alpha', 'mine:embed_2']);
  });

  it('round-trips scenario sets, persists them per scope and diagnoses bad picks', () => {
    const encoded = encodeCompareScenarioSet(scenarioPlan);
    expect(encoded).not.toMatch(/[\s"{}]/);
    expect(decodeCompareScenarioSet(encoded, data, index)).toMatchObject({ invalid: false, plan: scenarioPlan, diagnostics: [] });
    expect(encodeCompareScenarioSet(null)).toBe('');
    expect(decodeCompareScenarioSet(encodeURIComponent(encoded), data, index).plan).toEqual(scenarioPlan);
    const search = buildCompareSearch(['lib:shared:alpha'], { settings: sampleOptions(), scenarioSet: scenarioPlan, embedded: [] });
    expect(search).toContain('set=');
    expect(parseCompareShareLocation(search, data, index)).toMatchObject({
      scenarioSet: scenarioPlan, hasScenarioSetParam: true, scenarioSetInvalid: false, scenarioSetDiagnostics: [],
    });
    const encodedSet = encodeCompareScenarioSet(scenarioPlan);
    for (const url of [
      `?b=lib:shared:alpha&set=${encodedSet}`, `#/compare?b=lib:shared:alpha&set=${encodedSet}`,
      `https://example.test/app/#/compare?b=lib:shared:alpha&set=${encodedSet}`, `#b=lib:shared:alpha&set=${encodedSet}`,
    ]) {
      expect(parseCompareShareLocation(url, data, index)).toMatchObject({ picks: ['lib:shared:alpha'], scenarioSet: scenarioPlan });
    }
    const withSettings = buildCompareShareLink({ entries: [sharedCompareEntry], settings: sampleOptions(), scenarioSet: scenarioPlan, origin: 'https://atlas.test', pathname: '/' });
    expect(withSettings.url).toContain('&set=');
    expect(parseCompareShareLocation(withSettings.url, data, index).scenarioSet).toEqual(scenarioPlan);
    const withoutSettings = buildCompareShareLink({ entries: [sharedCompareEntry], settings: null, scenarioSet: scenarioPlan, origin: 'https://atlas.test', pathname: '/' });
    expect(withoutSettings.url).not.toContain('set=');

    const profileOnlyId = data.scenarios.scenarios.find((d) => d.statsPolicy === 'profile-only')!.id;
    const badPayload = LZString.compressToEncodedURIComponent(JSON.stringify({
      v: 1, mode: 'custom', gateDifficulty: 99,
      picks: ['realm', 'bogus', `library:${profileOnlyId}`, 'library:missing:nope', 'dummy', 'dummy', 'enemy-attack', 'current',
        `library:${DEFAULT_MIDGAME_PACK_ID}`, 'library:gate:4080:d1'],
    }));
    const decoded = decodeCompareScenarioSet(badPayload, data, index);
    expect(decoded.invalid).toBe(false);
    expect(decoded.plan?.gateDifficulty).toBe(10);
    expect(decoded.plan?.picks.map((p) => (p.kind === 'library' ? `library:${p.id}` : p.kind)))
      .toEqual(['dummy', 'enemy-attack', 'current', `library:${DEFAULT_MIDGAME_PACK_ID}`]);
    expect(decoded.diagnostics.map((d) => d.reason)).toEqual(expect.arrayContaining(['legacy', 'invalid', 'profileOnly', 'unavailable', 'duplicate', 'limit']));

    const bad = parseCompareShareLocation(`?b=lib:shared:alpha&s=${encodeCompareSettings(sampleOptions())}&set=not-valid-lz`, data, index);
    expect(bad).toMatchObject({ picks: ['lib:shared:alpha'], settings: sampleOptions(), scenarioSet: null, scenarioSetInvalid: true });
    expect(bad.scenarioSetDiagnostics[0]?.reason).toBe('invalid');
    expect(decodeCompareScenarioSet(LZString.compressToEncodedURIComponent(JSON.stringify({ v: 99, picks: ['dummy'] })), data, index)).toMatchObject({ plan: null, invalid: true });
    expect(decodeCompareScenarioSet('', data, index).invalid).toBe(true);

    expect(storageKeyForCompareScenarioSet('global')).toBe('atlas.compare.set.v1.global');
    expect(storageKeyForCompareScenarioSet('build:abc')).toBe('atlas.compare.set.v1.build:abc');
    const storage = memoryStore();
    saveCompareScenarioSet('build:abc', scenarioPlan, storage);
    expect(JSON.parse(storage.dump()['atlas.compare.set.v1.build:abc'])).toEqual({
      v: 1, mode: 'custom', gateDifficulty: 2, picks: ['current', 'dummy', 'enemy-attack', `library:${DEFAULT_MIDGAME_PACK_ID}`],
    });
    expect(loadCompareScenarioSet('build:abc', storage)).toMatchObject({ plan: scenarioPlan, invalid: false });
    expect(loadCompareScenarioSet('other', storage)).toBeNull();
    storage.setItem('atlas.compare.set.v1.bad', '{not json');
    expect(loadCompareScenarioSet('bad', storage)).toMatchObject({ plan: null, invalid: true });
    clearCompareScenarioSet('build:abc', storage);
    expect(loadCompareScenarioSet('build:abc', storage)).toBeNull();
    expect(loadCompareScenarioSet('x', null)).toBeNull();
  });
});

const CLEAR = { isClear: true, horizon: 5 };
const DUMMY = { isClear: false, horizon: 5 };

function metrics(over: Partial<SimMetrics> = {}): SimMetrics {
  return {
    rng: 'expected', totalDamage: 1000, rawDamage: 1000, overkillDamage: 0, damagePerTurn: [500, 500], perTurn: [],
    ttkTurns: 2, targetHp: 1000, enemyHpRemainingPct: 0, damageTaken: 100, healingDone: 0, teamHpRemainingPct: 100,
    deaths: 0, firstActor: 'Alpha', allyOrder: ['Alpha'], breakdown: [], log: [],
    combatants: [{
      side: 'ally', name: 'Alpha', klass: 'Chaos', slot: 0, base: { health: 100, attack: 50, intelligence: 50, defense: 50, speed: 40 },
      final: { health: 100, attack: 50, intelligence: 50, defense: 50, speed: 40 }, maxHp: 100, hpRemaining: 100,
      spellGems: [], artifact: null, traits: [],
    }],
    ...over,
  };
}
function coverage(over: Partial<CoverageSummary> = {}): CoverageSummary {
  return { total: 10, modeled: 8, pct: 80, entries: [], ignored: [], ...over };
}
function simResult(opts: { expected?: Partial<SimMetrics>; best?: Partial<SimMetrics>; worst?: Partial<SimMetrics>; coverage?: Partial<CoverageSummary>; assumptions?: string[] } = {}): SimResult {
  const expected = metrics(opts.expected);
  const best = metrics({ ...opts.expected, ...opts.best, totalDamage: opts.best?.totalDamage ?? expected.totalDamage });
  const worst = metrics({ ...opts.expected, ...opts.worst, totalDamage: opts.worst?.totalDamage ?? expected.totalDamage });
  return {
    expected, best, worst, bounds: { low: worst.totalDamage, high: best.totalDamage },
    coverage: coverage(opts.coverage), assumptions: opts.assumptions ?? ['Assumption A'], options: {} as SimResult['options'],
  };
}
function column(name: string, result: SimResult | null, extra: Partial<CompareColumn> = {}): CompareColumn {
  return { key: `k:${name}`, name, result, error: null, empty: false, ...extra };
}

describe('compareReport metrics, leads, diffs and single-scenario report', () => {
  it('builds metric rows with groups, clear/dummy rules, ties and errors', () => {
    const cols = [
      column('A', simResult({ expected: { rawDamage: 1400, overkillDamage: 400, waves: 3, wavesCleared: 3, clearTurns: 2 }, best: { totalDamage: 1000 }, worst: { totalDamage: 1000 } })),
      column('B', simResult({ expected: { rawDamage: 1300, overkillDamage: 100, waves: 3, wavesCleared: 2, clearTurns: null, ttkTurns: null, totalDamage: 1000, enemyHpRemainingPct: 20 }, best: { totalDamage: 1000 }, worst: { totalDamage: 1000 } })),
    ];
    const rows = buildMetricRows(cols, CLEAR);
    expect(rows.map((r) => r.key)).toEqual(['exp', 'raw', 'overkill', 'heal', 'surv', 'taken', 'deaths', 'enemyHp', 'cons', 'cov', 'ttk', 'waves', 'speed', 'first']);
    expect(rows.find((r) => r.key === 'exp')!.label).toBe('Damage to clear');
    expect(rows.find((r) => r.key === 'raw')!.cells.map((c) => c.raw)).toEqual([1400, 1300]);
    expect(rows.find((r) => r.key === 'waves')!.cells.map((c) => c.text)).toEqual(['3/3', '2/3']);
    const ttk = rows.find((r) => r.key === 'ttk')!;
    expect(ttk.cells.map((c) => c.raw)).toEqual([2, 6]);
    expect(ttk.cells[1].text).toBe('>5');
    const groups = groupMetricRows(rows);
    expect(groups.map((g) => g.key)).toEqual(['offense', 'defense', 'reliability', 'ordering']);
    expect(groups.map((g) => g.label)).toEqual(['Offense', 'Defense & survival', 'Reliability & plan', 'Ordering & turns']);
    expect(groups[0].rows.map((r) => r.key)).toEqual(['exp', 'raw', 'overkill', 'heal']);

    const dummyRows = buildMetricRows([
      column('A', simResult({ expected: { totalDamage: 1000 }, best: { totalDamage: 1300 }, worst: { totalDamage: 700 } })),
      column('B', simResult({ expected: { totalDamage: 900 }, best: { totalDamage: 1200 }, worst: { totalDamage: 600 } })),
    ], DUMMY);
    expect(dummyRows.map((r) => r.key)).toEqual(['exp', 'best', 'worst', 'heal', 'surv', 'taken', 'deaths', 'cons', 'cov', 'ttk', 'speed', 'first']);
    expect(dummyRows.find((r) => r.key === 'exp')!.label).toBe('Expected damage');
    expect(dummyRows.find((r) => r.key === 'best')!.cells.map((c) => c.raw)).toEqual([1300, 1200]);

    const errRows = buildMetricRows([column('A', simResult({ expected: { totalDamage: 500 } })), column('B', null, { error: 'boom' }), column('C', null, { empty: true })], DUMMY);
    const exp = errRows.find((r) => r.key === 'exp')!;
    expect(exp.cells.map((c) => c.text)).toEqual(['500', 'Error', '—']);
    expect(exp.bestIndices).toEqual([]);
    expect(exp.comparable).toBe(false);
    expect(errRows.find((r) => r.key === 'first')!.cells.map((c) => c.text)).toEqual(['Alpha', 'Error', '—']);

    expect(bestIndicesFor([100, 100, 50], 'max')).toEqual([0, 1]);
    expect(bestIndicesFor([4, 2, 2], 'min')).toEqual([1, 2]);
    expect(bestIndicesFor([100, null], 'max')).toEqual([]);
    expect(bestIndicesFor([100, 50], 'none')).toEqual([]);
    const tieRows = buildMetricRows([
      column('A', simResult({ expected: { totalDamage: 1000, teamHpRemainingPct: 80 } })),
      column('B', simResult({ expected: { totalDamage: 1000, teamHpRemainingPct: 60 } })),
      column('C', simResult({ expected: { totalDamage: 500, teamHpRemainingPct: 60 } })),
    ], DUMMY);
    expect(tieRows.find((r) => r.key === 'exp')!).toMatchObject({ bestIndices: [0, 1], isTie: true });
    expect(tieRows.find((r) => r.key === 'surv')!).toMatchObject({ bestIndices: [0], isTie: false });
  });

  it('summarizes leads without covering quality or info rows, and formats coverage cautions', () => {
    const cols = [
      column('A', simResult({ expected: { totalDamage: 2000, healingDone: 500, deaths: 2, damageTaken: 100, teamHpRemainingPct: 90, firstActor: 'A' }, coverage: { pct: 99, total: 10, modeled: 10 } })),
      column('B', simResult({ expected: { totalDamage: 2000, healingDone: 600, deaths: 0, damageTaken: 100, teamHpRemainingPct: 90, firstActor: 'B' }, coverage: { pct: 20, total: 10, modeled: 2 } })),
      column('C', null, { error: 'nope' }),
    ];
    const rows = buildMetricRows(cols, DUMMY);
    const summary = summarizeLeads(rows, 3);
    expect(summary.leads[2]).toBe(0);
    expect(summary.ties[2]).toBe(0);
    expect(summary.leads.reduce((n, v) => n + v, 0) + summary.tiedMetrics + summary.na).toBe(summary.totalOutcome);
    expect(summary.comparable).toBe(summary.tiedMetrics + summary.leads.reduce((n, v) => n + v, 0));
    const covOnly = buildMetricRows([
      column('A', simResult({ expected: { totalDamage: 1000 }, coverage: { pct: 100, total: 10, modeled: 10 } })),
      column('B', simResult({ expected: { totalDamage: 1000 }, coverage: { pct: 10, total: 10, modeled: 1 } })),
    ], DUMMY).filter((r) => r.key === 'cov');
    expect(covOnly[0]).toMatchObject({ grade: 'quality', countsTowardLeads: false, bestIndices: [], isTie: false });
    expect(summarizeLeads(covOnly, 2)).toMatchObject({ totalOutcome: 0, leads: [0, 0] });
    expect(rows.find((r) => r.key === 'first')).toMatchObject({ countsTowardLeads: false, bestIndices: [] });

    const leadCols = [
      column('A', simResult({ expected: { totalDamage: 2000, deaths: 0, healingDone: 500, damageTaken: 50, teamHpRemainingPct: 95 } })),
      column('B', simResult({ expected: { totalDamage: 1000, deaths: 2, healingDone: 100, damageTaken: 200, teamHpRemainingPct: 60 } })),
      column('C', null, { error: 'nope' }),
    ];
    const leadSummary = summarizeLeads(buildMetricRows(leadCols, DUMMY), 3);
    const leadText = leadSummaryText(leadSummary, ['A', 'B', 'C']);
    expect(leadText).toContain('A leads');
    expect(leadText).not.toMatch(/wins?/i);
    expect(leadText).toMatch(/N\/A/);
    expect(columnLeadLabel(leadSummary, 0)).toMatch(/^\d+ leads? · \d+ tie(?:s)? · \d+ N\/A$/);
    const tieSummary = summarizeLeads(buildMetricRows([
      column('A', simResult({ expected: { totalDamage: 1000, deaths: 1, healingDone: 100, damageTaken: 10, teamHpRemainingPct: 90, firstActor: 'A' } })),
      column('B', simResult({ expected: { totalDamage: 1000, deaths: 1, healingDone: 100, damageTaken: 10, teamHpRemainingPct: 90, firstActor: 'B' } })),
    ], DUMMY), 2);
    expect(leadSummaryText(tieSummary, ['A', 'B'])).toMatch(/No unique leads/);
    expect(leadSummaryText(summarizeLeads([], 2), ['A', 'B'])).toMatch(/No outcome metrics/);

    const high = coverage({ pct: 90, modeled: 9, total: 10, ignored: ['Foo', 'Bar'] });
    const low = coverage({ pct: 40, modeled: 4, total: 10, ignored: ['Baz'] });
    const differs = coverageCaution([{ name: 'A', coverage: high }, { name: 'B', coverage: low }]);
    expect(differs).toMatchObject({ show: true, differs: true, low: false });
    expect(differs.text).toMatch(/Coverage differs between these builds/i);
    expect(differs.values[0]).toMatchObject({ name: 'A', pct: 90, modeled: 9, total: 10, unmodeledCount: 2, unmodeled: ['Foo', 'Bar'] });
    const lowSame = coverageCaution([
      { name: 'A', coverage: coverage({ pct: 55, modeled: 6, total: 11 }) },
      { name: 'B', coverage: coverage({ pct: 55, modeled: 6, total: 11 }) },
    ]);
    expect(lowSame).toMatchObject({ show: true, differs: false, low: true });
    expect(lowSame.text).toMatch(/low/i);
    expect(lowSame.text).toMatch(/70%/);
    expect(coverageCaution([{ name: 'A', coverage: coverage({ pct: 85 }) }, { name: 'B', coverage: coverage({ pct: 85 }) }]).show).toBe(false);
    expect(coverageCaution([{ name: 'A', coverage: coverage({ pct: 70 }) }]).show).toBe(false);
    expect(coverageCaution([{ name: 'A', coverage: null }]).show).toBe(false);
    const info = coverageInfoFromSummary(coverage({ pct: 60, modeled: 6, total: 10, ignored: ['A', 'B', 'C', 'D'] }));
    expect(info).toMatchObject({ pct: 60, modeled: 6, total: 10, unmodeledCount: 4 });
    expect(coverageSummaryText(info!)).toBe('60% modeled (6/10) · 4 unmodeled: A, B, C +1 more');
    expect(coverageSummaryText(coverageInfoFromSummary(coverage({ pct: 100, total: 5, modeled: 5, ignored: [] }))!)).toBe('100% modeled (5/5) · 0 unmodeled');
    expect(coverageSummaryText(coverageInfoFromSummary(coverage({ pct: 100, total: 0, modeled: 0, ignored: [] }))!)).toBe('No active effects (0/0 modeled)');
    expect(coverageInfoFromSummary(null)).toBeNull();
  });

  it('diffs loadouts/team rows, unions damage sources and renders Markdown/CSV reports', () => {
    function buildWith(over: Partial<Build> = {}): Build {
      const b = createEmptyBuild(data.meta.snapshot, 'Test build');
      b.id = 'build_diff';
      b.specializationId = 'spec:evoker';
      const slot = b.party[0];
      slot.creatureId = 'creature:aegis-angel';
      slot.fusionId = 'creature:diamond-paragon';
      slot.notes = 'Lead slot';
      slot.artifact.typeId = index.artifactTypeById.keys().next().value ?? null;
      slot.gems[0].spellId = index.spellById.keys().next().value ?? null;
      slot.gems[0].tier = 5;
      slot.gems[0].propertyIds[0] = index.gemPropById.keys().next().value ?? null;
      slot.nether.enabled = true;
      slot.nether.rarity = 1;
      slot.nether.traitIds[0] = index.traitById.keys().next().value ?? null;
      b.relics = [{ id: 'relic_1', relicId: index.relicById.keys().next().value ?? null, bearer: 0, rank: 2 }];
      const perkId = index.perkById.keys().next().value ?? null;
      b.perkRanks = perkId ? { [perkId]: 2 } : {};
      b.anointments = perkId ? [perkId] : [];
      const cardId = index.cardById.keys().next().value ?? null;
      b.cardTargets = cardId ? { [cardId]: 1 } : {};
      b.guildTargets = { [data.reference.guilds[0]?.id ?? 'guild_1']: 4 };
      b.notes = 'Base notes';
      return { ...b, ...over };
    }
    const base = buildWith();
    const target = buildWith();
    target.party[0].notes = 'Changed slot note';
    target.party[1].creatureId = 'creature:asura-blooddrinker';
    target.relics = [{ id: 'relic_1', relicId: index.relicById.keys().next().value ?? null, bearer: 0, rank: 5 }];
    const perkIds = [...index.perkById.keys()];
    target.anointments = perkIds.slice(0, 2);
    target.perkRanks = { [perkIds[0]]: 5 };
    target.cardTargets = { [[...index.cardById.keys()][0]]: 3 };
    target.guildTargets = { [data.reference.guilds[0]?.id ?? 'guild_1']: 10 };
    target.notes = 'Target notes';
    target.ascensionAllSpecs = true;

    const diff = diffBuilds(base, target, { data, index });
    expect(diff.sections.map((s) => s.key)).toEqual(['team', 'slot-0', 'slot-1', 'slot-2', 'slot-3', 'slot-4', 'slot-5']);
    const team = diff.sections[0];
    expect(team.label).toBe('Team & plan');
    expect(team.rows.map((r) => r.label)).toEqual(['Specialization', 'Ascension mode', 'Anointments', 'Perk ranks', 'Card targets', 'Guild targets', 'Build notes']);
    expect(team.rows.find((r) => r.label === 'Specialization')!.changed).toBe(false);
    for (const label of ['Ascension mode', 'Anointments', 'Perk ranks', 'Card targets', 'Guild targets', 'Build notes']) {
      expect(team.rows.find((r) => r.label === label)!.changed, label).toBe(true);
    }
    const slot0 = diff.sections[1];
    expect(slot0.rows.find((r) => r.label === 'Slot commentary')!.changed).toBe(true);
    expect(slot0.rows.some((r) => r.label === 'Slot notes')).toBe(false);
    expect(slot0.rows.find((r) => r.label === 'Nether stone')!.target).toContain('rarity 1');
    expect(formatGemsText(base.party[0], index)).toContain('T5');
    expect(diff.changedCount).toBe(diff.sections.reduce((sum, s) => sum + s.changedCount, 0));
    expect(diff.changedCount).toBeGreaterThanOrEqual(8);
    expect(diffChangedLines(diff).some((line) => line.includes('→'))).toBe(true);
    expect(diffBuilds(base, buildWith(), { data, index }).changedCount).toBe(0);
    const noBase = diffBuilds(null, target, { data, index });
    expect(noBase.changedCount).toBe(0);
    expect(noBase.sections[0].rows.every((r) => r.base === '—' && !r.changed)).toBe(true);
    expect(diffChangedLines(null)).toEqual([]);

    const ordered = buildWith();
    const perks = specPerks(ordered, data).filter((p) => !p.ascension).slice(0, 2);
    ordered.perkRanks = { [perks[0].id]: 2, [perks[1].id]: 1 };
    ordered.perkOrder = [perks[1].id, perks[0].id];
    expect(teamRowsForBuild(ordered, index, data).find((r) => r.key === 'perkRanks')!.value)
      .toBe(`1. ${perks[1].name} +1; 2. ${perks[0].name} +2`);
    expect(teamRowsForBuild(ordered, index, data).find((r) => r.key === 'guildTargets')!.value).toContain('rank 4');
    expect(missingPlanItems(ordered, index)).toEqual([]);
    const empty = createEmptyBuild(data.meta.snapshot, 'Empty');
    expect(missingPlanItems(empty, index)).toContain('Party creatures');
    empty.party[0].creatureId = 'creature:aegis-angel';
    expect(missingPlanItems(empty, index)).toEqual(['Artifact type', 'Spell Gems', 'Relics', 'Anointments', 'Perk ranks', 'Card targets', 'Guild targets']);

    const comp = buildSourceComparison([
      [{ source: 'Attack', kind: 'attack', amount: 100, pct: 60 }, { source: 'Spell: Fireball', kind: 'spell', amount: 50, pct: 40 }],
      [{ source: 'Attack', kind: 'attack', amount: 120, pct: 50 }, { source: 'Trait: Smolder', kind: 'trait', amount: 100, pct: 50 }],
      null,
    ]);
    expect(comp.totals).toEqual([150, 220, 0]);
    expect(comp.rows.map((r) => r.source)).toEqual(['Attack', 'Trait: Smolder', 'Spell: Fireball']);
    expect(comp.rows[0]).toMatchObject({ kind: 'attack', total: 220, max: 120 });
    expect(comp.rows[0].cells).toEqual([{ amount: 100, pct: 60 }, { amount: 120, pct: 50 }, null]);
    expect(sourceKindLabel('attack')).toBe('Attack');
    expect(sourceKindLabel('attack + spell')).toBe('Attack + Spell');
    expect(sourceKindLabel('')).toBe('Other');
    const merged = buildSourceComparison([[{ source: 'Attack', kind: 'attack', amount: 10, pct: 25 }, { source: 'Attack', kind: 'attack', amount: 30, pct: 75 }]]);
    expect(merged.rows[0].cells[0]).toEqual({ amount: 40, pct: 100 });
    expect(buildSourceComparison([]).rows).toEqual([]);

    const cols = [
      column('Evoker Start', simResult({ expected: { totalDamage: 1000, rawDamage: 1200, overkillDamage: 200, waves: 1, wavesCleared: 1, clearTurns: 2, teamHpRemainingPct: 80, healingDone: 100, deaths: 1, breakdown: [{ source: 'Attack', kind: 'attack', amount: 1000, pct: 100 }] }, coverage: { pct: 80, modeled: 8, total: 10, ignored: ['Foo'] } })),
      column('Evoker Better', simResult({ expected: { totalDamage: 1500, rawDamage: 2000, overkillDamage: 500, waves: 1, wavesCleared: 1, clearTurns: 1, teamHpRemainingPct: 90, healingDone: 200, deaths: 0, breakdown: [{ source: 'Attack', kind: 'attack', amount: 1000, pct: 66.7 }, { source: 'Spell: Fireball', kind: 'spell', amount: 500, pct: 33.3 }] }, coverage: { pct: 60, modeled: 6, total: 10, ignored: ['Foo', 'Bar'] } })),
    ];
    const rows = buildMetricRows(cols, CLEAR);
    const leadSummary = summarizeLeads(rows, 2);
    const report: CompareReportInput = {
      title: 'Compare builds', generatedAt: 'Dec 21, 2026', snapshot: data.meta.snapshot,
      scenario: 'Clear · Custom encounter', scenarioDetail: '1 wave / 1 enemy · Lv 100',
      settingsSummary: 'Ally Lv 100 · Enemy Lv 100 · 5 turns · Benchmark gear',
      columns: cols.map((c) => ({ name: c.name, kind: 'Saved build' })), metricRows: rows, leadSummary,
      leadText: leadSummaryText(leadSummary, cols.map((c) => c.name)),
      coverage: cols.map((c) => {
        const info = coverageInfoFromSummary(c.result!.coverage)!;
        return { name: c.name, pct: info.pct, modeled: info.modeled, total: info.total, unmodeled: info.unmodeled };
      }),
      coverageCaution: coverageCaution(cols.map((c) => ({ name: c.name, coverage: c.result!.coverage }))).text,
      sources: buildSourceComparison(cols.map((c) => c.result!.expected.breakdown)),
      teamRows: [
        { label: 'Anointments', values: ['—', 'Perk A, Perk B'] },
        { label: 'Build notes', values: ['Keep it simple', 'First line\nSecond "quoted", clause'] },
      ],
      diffLines: ['Evoker Better · Team & plan · Anointments: — → Perk A, Perk B'],
      notes: ['Coverage (plan quality) is excluded from outcome leads.'], includeDeltas: true,
    };
    const md = buildCompareMarkdown(report);
    for (const expected of [
      '# Siralim Atlas — Compare builds', '**Scenario:** Clear · Custom encounter — 1 wave / 1 enemy · Lv 100',
      '**Settings:** Ally Lv 100', '## Leader summary', '## Metrics', '**Offense**', '**Defense & survival**',
      '**Reliability & plan**', '**Ordering & turns**', '[best]', '(+50%)', 'Coverage caution', '## Damage by source',
      '| Attack | Attack |', '| Total |', '## Coverage', 'Evoker Start**: 80% modeled (8/10) — unmodeled: Foo',
      '## Team & plan', 'Perk A, Perk B', '## Differences vs starting build', '## Notes',
    ]) {
      expect(md, expected).toContain(expected);
    }
    expect(md).not.toMatch(/ wins? /i);
    const csv = buildCompareCsv(report);
    const lines = csv.split('\r\n').filter(Boolean);
    expect(lines[0]).toBe('Section,Metric,Evoker Start,Evoker Better');
    expect(lines.some((l) => l.startsWith('Offense,Damage to clear,1.00k,1.50k [best] (+50%)'))).toBe(true);
    expect(lines.find((l) => l.startsWith('Reliability & plan,Modeled coverage,'))).toBe('Reliability & plan,Modeled coverage,80%,60% (−20 pp)');
    expect(lines.some((l) => l.startsWith('Damage by source,Attack (Attack),1.00k (100%),1.00k (66.7%)'))).toBe(true);
    expect(lines.some((l) => l.startsWith('Coverage,Unmodeled effects,Foo,Foo; Bar'))).toBe(true);
    expect(lines.find((l) => l.startsWith('Team & plan,Build notes,'))).toBe('Team & plan,Build notes,Keep it simple,"First line\nSecond ""quoted"", clause"');

    const noDeltas = buildCompareMarkdown({ scenario: 'Training dummy', columns: cols.map((c) => ({ name: c.name })), metricRows: rows, includeDeltas: false });
    expect(noDeltas).not.toContain('(+50%)');
    expect(buildCompareMarkdown({ scenario: 'Training dummy', columns: [], metricRows: [] })).toContain('No metrics available.');
  });
});

function fakeMetric(o: { dmg: number; best?: number; worst?: number; ttk?: number | null; surv?: number; taken?: number; deaths?: number; heal?: number; enemyHp?: number; clear?: boolean; waves?: number; wavesCleared?: number; raw?: number; overkill?: number }): SimMetrics {
  const dmg = o.dmg;
  const stat = { health: 100, attack: 10, intelligence: 10, defense: 10, speed: 100 };
  return {
    rng: 'expected', totalDamage: dmg, rawDamage: o.raw ?? dmg, overkillDamage: o.overkill ?? 0, damagePerTurn: [dmg], perTurn: [],
    ttkTurns: o.ttk === undefined ? 3 : o.ttk, ...(o.clear ? { clearTurns: o.ttk === undefined ? 3 : o.ttk } : {}),
    targetHp: 5000, enemyHpRemainingPct: o.enemyHp ?? 0, damageTaken: o.taken ?? 100, healingDone: o.heal ?? 0,
    teamHpRemainingPct: o.surv ?? 100, deaths: o.deaths ?? 0, firstActor: 'Hero', allyOrder: ['Hero'],
    breakdown: [{ source: 'Attack', kind: 'attack', amount: dmg, pct: 100 }], log: [],
    combatants: [{ side: 'ally', name: 'Hero', klass: 'Chaos', slot: 0, base: stat, final: stat, maxHp: 100, hpRemaining: 100, spellGems: [], artifact: null, traits: [] }],
    ...(o.clear && o.waves != null ? { waves: o.waves, wavesCleared: o.wavesCleared ?? o.waves } : {}),
  };
}
function fakeResult(o: Parameters<typeof fakeMetric>[0]): SimResult {
  const expected = fakeMetric(o);
  const best = { ...fakeMetric({ ...o, dmg: o.best ?? o.dmg }), rng: 'best' as const, totalDamage: o.best ?? o.dmg };
  const worst = { ...fakeMetric({ ...o, dmg: o.worst ?? o.dmg }), rng: 'worst' as const, totalDamage: o.worst ?? o.dmg };
  const coverage: CoverageSummary = { total: 10, modeled: 8, pct: 80, entries: [], ignored: [] };
  return {
    expected, best, worst, bounds: { low: worst.totalDamage, high: best.totalDamage }, assumptions: [],
    coverage: { ...coverage },
    enemyCoverage: o.clear ? { ...coverage, total: 4, modeled: 3, pct: 75, ignored: ['Enemy thing'] } : { ...coverage, total: 0, modeled: 0, pct: 0 },
    options: { scenario: o.clear ? 'library' : 'dummy' } as SimOptions,
  };
}

function scenarioInput(): CompareScenarioReportInput {
  const colsFor = (entries: [string, SimResult | null][]): CompareColumn[] =>
    entries.map(([name, result], i) => ({ key: `k${i}`, name, result, error: result ? null : 'boom', empty: false }));
  const dummyCols = colsFor([['Alpha', fakeResult({ dmg: 1000, ttk: 3, best: 1000, worst: 500 })], ['Beta', fakeResult({ dmg: 800, ttk: 4, best: 800, worst: 800 })]]);
  const clearCols = colsFor([
    ['Alpha', fakeResult({ dmg: 4200, ttk: 2, best: 4500, worst: 3000, surv: 60, taken: 150, deaths: 1, enemyHp: 20, heal: 200, clear: true, waves: 2, wavesCleared: 1, raw: 4600, overkill: 400 })],
    ['Beta', fakeResult({ dmg: 3000, ttk: null, best: 3200, worst: 2500, surv: 100, taken: 400, deaths: 0, enemyHp: 0, heal: 50, clear: true, waves: 2, wavesCleared: 2, raw: 3000, overkill: 0 })],
  ]);
  const makeScenario = (args: { pickKey: string; title: string; detail: string; typeLabel: string; profile: CompareMetricProfile; columns: CompareColumn[]; isClear: boolean; reasons?: string[]; caveats?: string[]; warnings?: string[]; targetHp?: number }): CompareScenarioReportScenario => {
    const { rows, outcome } = evaluateScenarioOutcome({
      pickKey: args.pickKey, title: args.title, profile: args.profile, columns: args.columns, horizon: 5, isClear: args.isClear,
    });
    return {
      pickKey: args.pickKey, title: args.title, detail: args.detail, typeLabel: args.typeLabel, profile: args.profile,
      isCurrent: false, actorSummary: 'Ally Lv 100 vs Enemy Lv 100', reasons: args.reasons ?? ['Why reason'],
      caveats: args.caveats ?? ['Caveat line'], warnings: args.warnings ?? [], notes: outcome.metricView.notes, horizon: 5,
      isClear: args.isClear, targetHp: args.targetHp, metricRows: rows, outcome,
      sources: args.profile === 'dummy' || args.isClear ? buildSourceComparison(args.columns.map((c) => c.result?.expected.breakdown ?? null)) : undefined,
    };
  };
  const dummy = makeScenario({
    pickKey: 'dummy', title: 'Training Dummy', detail: 'Training dummy · no enemy turns · Lv 100', typeLabel: 'Dummy', profile: 'dummy',
    columns: dummyCols, isClear: false, reasons: ['Always included baseline'], caveats: ['No enemy turns'],
  });
  const enemy = makeScenario({
    pickKey: 'enemy-attack', title: 'Enemy attack benchmark', detail: 'Custom · clear · Ally Lv 100 vs Enemy Lv 100', typeLabel: 'Enemy attack', profile: 'enemy-attack',
    columns: clearCols, isClear: true, reasons: ['Always included benchmark'], caveats: ['Deterministic benchmark encounter'], warnings: ['Enemy warning'], targetHp: 6000,
  });
  const clear = makeScenario({
    pickKey: 'library:gate:4080:d1', title: '4080 — Gate of the Gods (Difficulty 1)', detail: 'Gate of the Gods · clear · Ally Lv 100 vs Enemy Lv 100',
    typeLabel: 'Gate proxy', profile: 'clear', columns: clearCols, isClear: true, targetHp: 6000,
    reasons: ['Triggered by tested RD 420 → Gate of the Gods proxy (65% indirect DR; fixed Ally Lv 100 vs Enemy Lv 100).'],
    caveats: ['Gate D1 proxy · 65% indirect DR applied to all enemies · fixed Ally Lv 100 vs Enemy Lv 100 — enemy numbers are approximations.'],
  });
  return {
    title: 'Compare builds', generatedAt: '2026-12-21 12:00', snapshot: '2026-12-19', settingsSummary: 'Lv 100 · 5 turns · benchmark gear',
    columns: [
      { name: 'Alpha', kind: 'Shared build', subtitle: 'Evoker · 6/6 creatures' },
      { name: 'Beta', kind: 'Saved build', subtitle: 'Necromancer · 4/6 creatures' },
    ],
    scenarios: [dummy, enemy, clear],
    overview: {
      verdictText: 'Alpha leads in 1 of 2 scenarios. Beta leads in 1 of 2 scenarios.', scenarioCount: 2, totalScenarios: 3,
      entries: [
        { index: 0, name: 'Alpha', leadsIn: 1, tiedIn: 0, paretoIn: 1, dominatedIn: 0, onlyIn: 0, notEvaluatedIn: 0 },
        { index: 1, name: 'Beta', leadsIn: 1, tiedIn: 0, paretoIn: 1, dominatedIn: 0, onlyIn: 0, notEvaluatedIn: 0 },
      ],
      caveats: ['Partial party: Beta has 4/6 creatures.', 'Different specializations compared: Evoker, Necromancer.'],
    },
    coverage: [{ name: 'Alpha', pct: 80, modeled: 8, total: 10, unmodeled: ['Foo'] }, { name: 'Beta', pct: 70, modeled: 7, total: 10, unmodeled: [] }],
    coverageCaution: 'Coverage differs between these builds.',
    teamRows: [{ label: 'Specialization', values: ['Evoker', 'Necromancer'] }],
    diffLines: ['Beta · Team & plan · Specialization: Evoker → Necromancer'],
    notes: ['Same simulator settings and assumptions are used for every compared build.'], includeDeltas: true,
  };
}

describe('multi-scenario compare reports', () => {
  it('renders Markdown breakdown, overview, per-scenario sections and once-only footer', () => {
    const input = scenarioInput();
    const md = buildCompareScenarioMarkdown(input);
    for (const expected of [
      '# Siralim Atlas — Compare builds', '**Settings:** Lv 100 · 5 turns · benchmark gear',
      '**Builds:** Alpha (Shared build) — Evoker · 6/6 creatures', '**Coverage caution:** Coverage differs between these builds.',
      '## Benchmark scenarios', '**Training Dummy** — Dummy', 'Why chosen: Always included baseline',
      'Caveats: Deterministic benchmark encounter', '## At a glance', '**Verdict:** Alpha leads in 1 of 2 scenarios.',
      '| Build | Training Dummy | Enemy attack benchmark | 4080 — Gate of the Gods (Difficulty 1) |',
      COMPARE_STATUS_DEFINITIONS, '**Comparison caveats:**', '- Partial party: Beta has 4/6 creatures.',
      '## Scenario 1 — Training Dummy', '## Scenario 2 — Enemy attack benchmark',
      '## Scenario 3 — 4080 — Gate of the Gods (Difficulty 1)', '**Target HP:** 6.00k', '**Verdict:** Alpha leads',
      '**Rationale:**', '- Alpha leads Expected damage: 1.00k', '**Focus metrics:**',
      'Hidden on this profile (not scored):', '**Mechanisms (informational only — not scored):**',
      '| Build | Debuffs | Statuses | Triggers | Dodges | Crits | Resurrections | Minions |',
      '**Enemy coverage:**', 'Enemy coverage on Alpha: 75% modeled (3/4); unmodeled enemy effects: Enemy thing',
      '**Additional metrics (not scored in this scenario’s verdict):**', '**Damage by source:**',
      '- **Alpha**: 80% modeled (8/10) — unmodeled: Foo',
      'Beta · Team & plan · Specialization: Evoker → Necromancer',
    ]) {
      expect(md, expected).toContain(expected);
    }
    expect((md.match(/## Coverage\n/g) ?? []).length).toBe(1);
    expect((md.match(/## Team & plan\n/g) ?? []).length).toBe(1);
    expect((md.match(/## Differences vs starting build\n/g) ?? []).length).toBe(1);
    expect((md.match(/## Notes\n/g) ?? []).length).toBe(1);
    expect(md).not.toContain('## Metrics\n');

    const current = scenarioInput();
    current.scenarios[0] = { ...current.scenarios[0], isCurrent: true };
    current.columns = [...current.columns, { name: 'Broken', kind: 'Saved build', error: 'boom' }];
    const currentMd = buildCompareScenarioMarkdown(current);
    expect(currentMd).toContain('**Training Dummy** (current settings scenario) — Dummy');
    expect(currentMd).toContain('**Broken** evaluation error: boom');
  });

  it('renders scenario CSV and delegates from the single-report entry points', () => {
    const input = scenarioInput();
    const csv = buildCompareScenarioCsv(input);
    expect(csv.split('\r\n')[0]).toBe('Section,Scenario,Metric,Detail,Alpha,Beta');
    for (const expected of [
      'Overview,,Overall verdict,Alpha leads in 1 of 2 scenarios.',
      'Benchmark scenarios,Training Dummy,Type,Dummy',
      'Overview matrix,Training Dummy,Status,,Best,Pareto',
      'Focus metrics,Training Dummy,Expected damage,Offense,1.00k [best],800',
      'Rationale,Training Dummy,Rationale,Alpha leads Expected damage: 1.00k',
      'Mechanisms,Training Dummy,Debuffs,informational only — not scored,0,0',
      'Damage by source,Training Dummy,Attack (Attack),,1.00k (100%),800 (100%)',
      'Coverage,,Modeled coverage %,,80%,70%',
      'Team & plan,,Specialization,,Evoker,Necromancer',
      'Differences vs starting build,,Beta · Team & plan · Specialization: Evoker → Necromancer',
    ]) {
      expect(csv, expected).toContain(expected);
    }
    const lines = csv.split('\r\n');
    expect(lines.filter((l) => l.startsWith('Focus metrics,Training Dummy,Expected damage,')).length).toBe(1);
    expect(lines.filter((l) => l.startsWith('Focus metrics,Enemy attack benchmark,Team HP left,')).length).toBe(1);

    const legacyShape: CompareReportInput = {
      title: input.title, generatedAt: input.generatedAt, snapshot: input.snapshot, settingsSummary: input.settingsSummary,
      scenario: 'legacy placeholder', metricRows: [], columns: input.columns.map((c) => ({ name: c.name, kind: c.kind, subtitle: c.subtitle })),
      scenarios: input.scenarios, overview: input.overview, coverage: input.coverage, coverageCaution: input.coverageCaution,
      teamRows: input.teamRows, diffLines: input.diffLines, notes: input.notes, includeDeltas: true,
    };
    expect(buildCompareMarkdown(legacyShape)).toBe(buildCompareScenarioMarkdown(input));
    expect(buildCompareCsv(legacyShape)).toBe(buildCompareScenarioCsv(input));

    const legacy: CompareReportInput = {
      title: 'Legacy Compare', scenario: 'Training Dummy', scenarioDetail: 'No enemy turns', settingsSummary: 'Lv 100',
      columns: [{ name: 'A', kind: 'Saved build' }, { name: 'B', kind: 'Shared build' }],
      metricRows: [{
        key: 'exp', label: 'Expected damage', group: 'offense', groupLabel: 'Offense', definition: 'Expected damage.',
        dir: 'max', grade: 'outcome', deltaKind: 'pct', format: 'damage',
        cells: [{ raw: 100, text: '100', delta: null }, { raw: 120, text: '120', delta: { text: '+20%', tone: 'better' } }],
        bestIndices: [1], isTie: false, comparable: true, countsTowardLeads: true,
      }],
      coverage: [{ name: 'A', pct: 50, modeled: 1, total: 2, unmodeled: ['X'] }], notes: ['Legacy note'], includeDeltas: true,
    };
    const legacyMd = buildCompareMarkdown(legacy);
    expect(legacyMd).toContain('**Scenario:** Training Dummy — No enemy turns');
    expect(legacyMd).toContain('| Expected damage | 100 | 120 [best] (+20%) |');
    expect(legacyMd).not.toContain('## At a glance');
    expect(buildCompareCsv(legacy).split('\r\n')[0]).toBe('Section,Metric,A,B');
  });
});

describe('acquisition guide on shared and custom builds', () => {
  function dataWithShared(...records: SharedBuildRecord[]): AppData {
    return { ...data, sharedBuilds: { ...data.sharedBuilds, builds: records, meta: { ...data.sharedBuilds.meta, count: records.length } } };
  }
  const allSteps = (guide: BuildGuide) => guide.phases.flatMap((p) => p.steps);
  const shopItems = (guide: BuildGuide) => guide.shopping.flatMap((g) => g.items);

  it('maps shared record fields onto GuideOrigin with defaults and custom fallbacks', () => {
    const build = fixtureBuild('Guide fixture build');
    build.party[1].creatureId = null;
    build.relics = [{ id: 'r1', relicId: 'relic:arbiter', bearer: 0, rank: 10 }];
    build.anointments = ['perk:astrologer:ascendant'];
    build.cardTargets = { [data.cards[0].id]: 1 };
    build.guildTargets = { [data.reference.guilds[0].id]: 5 };
    const record = makeRecord(build, {
      id: 'shared:gate-evoker', slug: 'gate-evoker', name: 'Gate Evoker', buildName: 'Evoker — Gate Evoker',
      stage: 'guilds', stageLabel: 'Guilds · RD 415+', rd: 420, author: 'Author Name', credit: 'Credit Name', reviewer: 'Reviewer Name',
      reviewedAt: '2026-11-01T10:00:00.000Z', reviewerNote: 'Validated against snapshot.', approvedAt: '2026-11-02T11:00:00.000Z',
      description: 'Shared description.', mandatory: 'Mandatory setup text.', gate: 'Gate notes.', weakness: 'Weak notes.',
      setup: 'Setup notes.', whenToUse: 'Use notes.', turnOrder: 'Turn order.', macros: 'Macro notes.',
      statPriorities: 'Stat priority.', matchups: 'Matchup notes.', changelog: 'Revision notes.',
      contentWarnings: ['Warning one.', 'Warning two.'], anointNotes: 'Anoint notes.', relicNotes: 'Relic notes.',
      sourceUrl: 'https://example.test/shared-post', plannerUrl: 'https://berated-bert.github.io/siralim-planner/?b=abc',
      provenanceNote: 'Owner-approved provenance.', tags: ['endgame', 'combo'],
      extras: { fusionCount: 1, anointmentCount: 1, relicCount: 1, netherTraitCount: 0, artifactTraitCount: 0, creatureCount: 1, missing: ['Cards', 'Spell Gems'] },
    });
    build.originSharedId = record.id;
    const sharedData = dataWithShared(record);
    const guide = buildAcquisitionGuide(build, sharedData, index);
    expect(guide).toMatchObject({ empty: false, community: guide.origin });
    expect(guide.origin).toMatchObject({
      kind: 'shared', name: 'Gate Evoker', author: 'Author Name', credit: 'Credit Name', reviewer: 'Reviewer Name',
      stageLabel: 'Guilds · RD 415+', rd: 420, description: 'Shared description.', mandatory: 'Mandatory setup text.',
      contentWarnings: ['Warning one.', 'Warning two.'], provenanceNote: 'Owner-approved provenance.', missing: ['Cards', 'Spell Gems'],
      sourceUrl: 'https://example.test/shared-post', plannerUrl: 'https://berated-bert.github.io/siralim-planner/?b=abc',
    });
    expect('directoryUrl' in guide.origin).toBe(false);
    expect('confidenceLabel' in guide.origin).toBe(false);
    expect(buildAcquisitionGuide(build, data, index, { shared: record }).origin).toEqual(guide.origin);
    expect(guide.totals).toMatchObject({
      relics: 1, piety: relicCostTotal(10, data).total, anointments: 1, guildTargets: 1, creatures: 2, fusions: 1,
    });
    expect(guide.totals.cards).toBe(data.cards[0].tiers.find((t) => t.tier === 1)?.required ?? 0);
    expect(guide.phases.map((p) => p.meta.id)).toEqual(['unlock', 'story', 'campaign', 'poststory', 'guilds']);
    expect(allSteps(guide).find((s) => s.kind === 'guild')?.claims[0]?.label).toBe('Siralim Ultimate Wiki — Guilds');
    for (const l of guide.links) expect(l.url).toMatch(/^https:\/\//);

    const bare = fixtureBuild('Bare');
    const bareRec = makeRecord(bare, {
      id: 'shared:bare-fields', slug: 'bare-fields', description: '',
      extras: { fusionCount: 0, anointmentCount: 0, relicCount: 0, netherTraitCount: 0, artifactTraitCount: 0, creatureCount: 0, missing: [] },
    });
    bare.originSharedId = bareRec.id;
    const bareGuide = buildAcquisitionGuide(bare, dataWithShared(bareRec), index);
    for (const field of ['description', 'mandatory', 'setup', 'gate', 'weakness', 'whenToUse', 'turnOrder', 'macros', 'statPriorities', 'matchups', 'changelog', 'anointNotes', 'relicNotes', 'reviewerNote'] as const) {
      expect(bareGuide.origin[field], field).toBe('');
    }
    expect(bareGuide.origin.contentWarnings).toEqual([]);
    expect(bareGuide.origin.sourceUrl).toBeUndefined();
    expect(bareGuide.origin.plannerUrl).toBeUndefined();

    const empty = buildAcquisitionGuide(createEmptyBuild(data.meta.snapshot, 'Empty'), data, index);
    expect(empty).toMatchObject({ empty: true, phases: [], shopping: [], community: empty.origin });
    expect(empty.origin).toMatchObject({ kind: 'custom', missing: [] });
    expect(empty.origin.author).toBeUndefined();
    expect(empty.totals.brimstone).toBe(0);
    const custom = fixtureBuild('Custom');
    const customGuide = buildAcquisitionGuide(custom, data, index);
    expect(customGuide.origin.kind).toBe('custom');
    expect(customGuide.origin.author).toBeUndefined();
    const legacy = { ...custom, originCommunityId: 'community:legacy-copy', notes: 'Community build by Someone (Directory). Story · RD 1–64 · 2.0 era · high confidence. My note.' } as unknown as Build;
    expect(buildAcquisitionGuide(legacy, data, index)).toMatchObject({ empty: false, origin: { kind: 'custom' } });
    const dangling: Build = { ...custom, originSharedId: 'shared:not-published' };
    expect(buildAcquisitionGuide(dangling, dataWithShared(makeRecord(fixtureBuild('Other'))), index).origin.kind).toBe('custom');
  });

  it('walks a full synthetic shared build with phase order, gates and factual sources', () => {
    const build = fixtureBuild('Full synthetic', 'spec:animator');
    const creatures = data.creatures.filter((c) => c.acquisition.length > 0).slice(0, 12);
    for (let i = 0; i < 6; i += 1) {
      build.party[i].creatureId = creatures[i].id;
      build.party[i].fusionId = creatures[i + 6].id;
    }
    build.relics = [{ id: 'rel_1', relicId: data.relics[0].id, bearer: 0, rank: 1 }, { id: 'rel_2', relicId: data.relics[1].id, bearer: 1, rank: 5 }];
    build.anointments = data.perks.filter((p) => p.anointmentEligible).slice(0, 2).map((p) => p.id);
    const perks = specPerks(build, data).filter((p) => !p.ascension).slice(0, 2);
    build.perkRanks = { [perks[0].id]: 2, [perks[1].id]: 1 };
    build.perkOrder = [perks[1].id, perks[0].id];
    const record = makeRecord(build, {
      id: 'shared:full-synthetic', slug: 'full-synthetic', name: 'Full synthetic relay', specId: 'spec:animator', specName: 'Animator',
      stage: 'post-story', stageLabel: 'Post-story · RD 65+', rd: 90,
      extras: { fusionCount: 6, anointmentCount: 2, relicCount: 2, netherTraitCount: 0, artifactTraitCount: 0, creatureCount: 6, missing: ['Cards', 'Specialization perks'] },
    });
    const sharedData = dataWithShared(record);
    const guide = buildAcquisitionGuide(build, sharedData, index);
    expect(guide).toEqual(buildAcquisitionGuide(build, sharedData, index));
    expect(guide.spec?.name).toBe('Animator');
    const phaseOrder = GUIDE_PHASES.map((p) => p.id);
    const order = guide.phases.map((ph) => phaseOrder.indexOf(ph.meta.id));
    expect(order).toEqual([...order].sort((a, b) => a - b));
    for (const ph of guide.phases) {
      for (const s of ph.steps) expect(s).toMatchObject({ phase: ph.meta.id });
    }

    const expectedCounts = new Map<string, number>();
    for (const slot of build.party) {
      const primary = index.creatureById.get(slot.creatureId!)!;
      expectedCounts.set(primary.name, (expectedCounts.get(primary.name) ?? 0) + 1);
      if (slot.fusionId) {
        const partner = index.creatureById.get(slot.fusionId)!;
        expectedCounts.set(partner.name, (expectedCounts.get(partner.name) ?? 0) + 1);
      }
    }
    const creatureItems = guide.shopping.find((g) => g.category === 'Creatures')?.items ?? [];
    expect(creatureItems).toHaveLength(expectedCounts.size);
    for (const item of creatureItems) {
      expect(item.qty).toBe(`×${expectedCounts.get(item.name)}`);
      expect(item.claims.length).toBeGreaterThan(0);
    }
    const piety = build.relics.reduce((sum, r) => sum + (r.relicId ? relicCostTotal(r.rank, data).total : 0), 0);
    const perkPts = specPerks(build, data).reduce((sum, perk) => sum + (build.perkRanks[perk.id] ?? 0) * perk.costPerRank, 0);
    expect(guide.totals).toMatchObject({ brimstone: 0, piety, relics: 2, anointments: 2, fusions: 6, creatures: expectedCounts.size, creatureCopies: 12, perkPoints: perkPts });
    const keys = shopItems(guide).map((i) => `${i.name}|${i.qty}`);
    expect(new Set(keys).size).toBe(keys.length);

    const guildSpell = data.spells.find((s) => s.acquisition.length > 0 && s.acquisition.every((c) => c.kind === 'guild' || c.kind === 'falseGod'))!;
    const avatarSpell = data.spells.find((s) => s.acquisition.length > 0 && s.acquisition.every((c) => c.kind === 'special' && /^Avatar of\b/i.test(c.label)))!;
    const storySpell = data.spells.find((s) => spellGatePhase(s) === 'story' && s.acquisition.length > 0)!;
    expect(spellGatePhase(guildSpell)).toBe('guilds');
    expect(spellGatePhase(avatarSpell)).toBe('gate');
    const props = data.gemProps.slice(0, 3).map((p) => p.id);
    const gemBuild = createEmptyBuild(data.meta.snapshot, 'Gem gate');
    gemBuild.specializationId = 'spec:evoker';
    gemBuild.party[0].creatureId = 'creature:aegis-angel';
    gemBuild.party[1].creatureId = 'creature:asura-blooddrinker';
    gemBuild.party[0].gems = [
      { ...makeEmptyGem(), spellId: guildSpell.id, tier: 15, propertyIds: [props[0], props[1], props[2]] },
      { ...makeEmptyGem(), spellId: avatarSpell.id, tier: 10, propertyIds: [props[0], props[1], null] },
      { ...makeEmptyGem(), spellId: storySpell.id, tier: 5, propertyIds: [props[0], null, null] },
    ];
    gemBuild.party[1].artifact.typeId = 'sword';
    gemBuild.party[1].artifact.tier = 50;
    gemBuild.party[1].artifact.spellSlotId = avatarSpell.id;
    const gemGuide = buildAcquisitionGuide(gemBuild, data, index);
    const gemSteps = allSteps(gemGuide);
    const stepsOf = (kind: string, needle: string) => gemSteps.filter((s) => s.kind === kind && s.title.includes(needle));
    expect(stepsOf('gem', `${guildSpell.name} Spell Gem`).map((s) => s.phase)).toEqual(['guilds']);
    expect(stepsOf('gem-tier', 'to tier 15').map((s) => s.phase)).toEqual(['guilds']);
    expect(stepsOf('gem-prop', data.gemProps.find((p) => p.id === props[2])!.name).map((s) => s.phase)).toEqual(['guilds']);
    expect(stepsOf('gem', `${avatarSpell.name} Spell Gem`).map((s) => s.phase)).toEqual(['gate']);
    expect(stepsOf('artifact-spell', avatarSpell.name).map((s) => s.phase)).toEqual(['gate']);
    expect(stepsOf('gem', `${storySpell.name} Spell Gem`).map((s) => s.phase)).toEqual(['story']);
    const craftStep = gemSteps.find((s) => s.kind === 'artifact-craft')!;
    expect(craftStep.bullets?.join(' ')).toContain('Innate artifact stat + 3 socketed Stat Slots (tiers 3, 10, 35)');
    expect(craftStep.bullets?.join(' ')).not.toMatch(/verified|official|patch notes/i);
    expect(gemSteps.find((s) => s.kind === 'artifact-tier' && s.title.includes('tier 50'))?.phase).toBe('gate');
    expect(gemGuide.totals.brimstone).toBeGreaterThan(0);

    const starterCreature = data.creatures.find((c) => c.acquisition.some((a) => a.kind === 'starter'))!;
    const guildCreature = data.creatures.find((c) => c.acquisition.some((a) => a.kind === 'guild') && !c.acquisition.some((a) => a.kind === 'starter'))!;
    const gateCreature = data.creatures.find((c) => c.acquisition.some((a) => a.kind === 'gotg'))!;
    const creatureBuild = createEmptyBuild(data.meta.snapshot, 'Creature gates');
    creatureBuild.specializationId = 'spec:evoker';
    [starterCreature, guildCreature, gateCreature].forEach((c, i) => { creatureBuild.party[i].creatureId = c.id; });
    const creatureSteps = allSteps(buildAcquisitionGuide(creatureBuild, data, index)).filter((s) => s.kind === 'creature');
    expect(creatureSteps.find((s) => s.title.startsWith(`Get ${starterCreature.name}`))?.phase).toBe('unlock');
    expect(creatureSteps.find((s) => s.title.startsWith(`Get ${guildCreature.name}`))?.phase).toBe('guilds');
    expect(creatureSteps.find((s) => s.title.startsWith(`Get ${gateCreature.name}`))?.phase).toBe('gate');

    const aggBuild = createEmptyBuild(data.meta.snapshot, 'Aggregate test');
    aggBuild.specializationId = 'spec:evoker';
    aggBuild.party[0].creatureId = 'creature:aegis-angel';
    aggBuild.party[1].creatureId = 'creature:asura-blooddrinker';
    const guildOnly = data.spells.find((s) => spellGatePhase(s) === 'guilds')!;
    aggBuild.party[0].artifact = { ...aggBuild.party[0].artifact, typeId: 'sword', tier: 50, spellSlotId: guildOnly.id };
    const netherTarget = { enabled: true, rarity: 0, traitIds: [null, null, null], spellIds: [guildOnly.id, null, null], extraGemSlots: 0, note: '' };
    aggBuild.party[0].nether = { ...netherTarget, traitIds: [null, null, null], spellIds: [guildOnly.id, null, null] };
    aggBuild.party[1].nether = { ...netherTarget, traitIds: [null, null, null], spellIds: [guildOnly.id, null, null] };
    const aggRows = shopItems(buildAcquisitionGuide(aggBuild, data, index)).filter((i) => i.name === guildOnly.name);
    expect(aggRows).toHaveLength(1);
    expect(aggRows[0].qty).toMatch(/1 Artifact Spell Slot \+ 2 Nether targets/);

    const trait = data.traits.find((t) => t.id === 'trait:disturbance')!;
    const prop = data.gemProps.find((g) => g.id === 'gemprop:cascading')!;
    const materialBuild = createEmptyBuild(data.meta.snapshot, 'Trait shop + gem favor');
    materialBuild.specializationId = 'spec:evoker';
    materialBuild.party[0].creatureId = 'creature:vortex-observer';
    materialBuild.party[0].artifact = { ...materialBuild.party[0].artifact, typeId: 'sword', tier: 50 };
    materialBuild.party[0].artifactTraitId = trait.id;
    materialBuild.party[0].gems = [{ ...makeEmptyGem(), spellId: data.spells[0].id, tier: 15, propertyIds: [prop.id, null, null] }];
    const materialGuide = buildAcquisitionGuide(materialBuild, data, index);
    const trainStep = allSteps(materialGuide).find((s) => s.kind === 'artifact-trait')!;
    expect(trainStep.where).toContain('Aeolian God Shop');
    expect(trainStep.where).toContain('Assassination Mission (Knowledge rank S)');
    const propStep = allSteps(materialGuide).find((s) => s.kind === 'gem-prop')!;
    expect(propStep.where).toContain('Favor Rank 4 · 1 Emblem in 2.0');
    const unknownTrait = data.traits.find((t) => {
      const kinds = new Set(t.acquisition.map((c) => c.kind));
      return !kinds.has('godShop') && !kinds.has('mission') && !kinds.has('special') && kinds.has('unknown');
    })!;
    const unknownBuild = createEmptyBuild(data.meta.snapshot, 'Unknown trait');
    unknownBuild.specializationId = 'spec:evoker';
    unknownBuild.party[0].creatureId = 'creature:aegis-angel';
    unknownBuild.party[0].artifactTraitId = unknownTrait.id;
    const unknownGuide = buildAcquisitionGuide(unknownBuild, data, index);
    expect(allSteps(unknownGuide).find((s) => s.kind === 'artifact-trait')!.where).toContain('No documented material source');
    const visible = JSON.stringify({
      phases: unknownGuide.phases.map((p) => p.steps.map((s) => [s.title, s.where, s.cost, s.gate, s.bullets, s.items])),
      shopping: unknownGuide.shopping.map((g) => g.items.map((i) => [i.name, i.where, i.cost, i.note])),
    });
    expect(visible).not.toMatch(/verified|official|patch[- ]?(?:notes?|2\.0)|thylacinestudios/i);
    expect(creatureWhere([{ kind: 'unknown', label: 'Unknown', evidence: 'none', confidence: 'unknown' }])).toBe('No documented source yet');
    expect(creatureWhere([])).toBe('Source not documented');
  });

  it('maps shared stages and realm depths to acquisition phases', () => {
    expect(phaseForSharedStage('story')).toBe('story');
    expect(phaseForSharedStage('post-story')).toBe('poststory');
    expect(phaseForSharedStage('gotg')).toBe('gate');
    expect(phaseForSharedStage('guilds')).toBe('guilds');
    expect(phaseForSharedStage('unknown')).toBeNull();
    expect(phaseForSharedStage(null)).toBeNull();
    expect(phaseForRealmDepth(25)).toBe('story');
    expect(phaseForRealmDepth(26)).toBe('campaign');
    expect(phaseForRealmDepth(65)).toBe('poststory');
    expect(phaseForRealmDepth(240)).toBe('gate');
    expect(phaseForRealmDepth(415)).toBe('guilds');
  });
});

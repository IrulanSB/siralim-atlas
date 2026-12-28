import { describe, expect, it } from 'vitest';
import creaturesJson from '../../../public/data/creatures.json';
import traitsJson from '../../../public/data/traits.json';
import materialsJson from '../../../public/data/materials.json';
import spellsJson from '../../../public/data/spells.json';
import specsJson from '../../../public/data/specs.json';
import perksJson from '../../../public/data/perks.json';
import relicsJson from '../../../public/data/relics.json';
import cardsJson from '../../../public/data/cards.json';
import artifactModsJson from '../../../public/data/artifactMods.json';
import gemPropsJson from '../../../public/data/gemProps.json';
import referenceJson from '../../../public/data/reference.json';
import scenariosJson from '../../../public/data/scenarios.json';
import metaJson from '../../../public/data/meta.json';
import sharedBuildsJson from '../../../public/data/sharedBuilds.json';
import type { AppData } from '../../lib/types';
import {
  EXPLORER_CATEGORIES,
  buildExplorerRecords,
  codexHrefFor,
  explorerCategoryCounts,
  explorerCategoryOptions,
  explorerReferenceCounts,
  explorerSourceCounts,
  explorerSourceFilterLabel,
  filterExplorerRecords,
  normalizeExplorerSort,
  parseExplorerSort,
  toggleExplorerSort,
} from './explorer';

const data = {
  meta: metaJson,
  creatures: creaturesJson,
  traits: traitsJson,
  materials: materialsJson,
  spells: spellsJson,
  specs: specsJson,
  perks: perksJson,
  relics: relicsJson,
  cards: cardsJson,
  artifactMods: artifactModsJson,
  gemProps: gemPropsJson,
  reference: referenceJson,
  scenarios: scenariosJson,
  sharedBuilds: sharedBuildsJson,
} as unknown as AppData;

const records = buildExplorerRecords(data);
const counts = explorerCategoryCounts(records);

const SHARD_KEYS: Array<[string, keyof typeof counts.byCategory, number]> = [
  ['creatures', 'creatures', creaturesJson.length],
  ['traits', 'traits', traitsJson.length],
  ['materials', 'materials', materialsJson.length],
  ['spells', 'spells', spellsJson.length],
  ['specs', 'specs', specsJson.length],
  ['perks', 'perks', perksJson.length],
  ['relics', 'relics', relicsJson.length],
  ['cards', 'cards', cardsJson.length],
  ['artifactMods', 'artifactMods', artifactModsJson.length],
  ['gemProps', 'gemProps', gemPropsJson.length],
  ['scenarios', 'scenarios', scenariosJson.scenarios.length],
];

describe('Data explorer record builder', () => {
  it('covers every catalog/shard record and scenario exactly once (counts follow data shards + meta)', () => {
    const seen = new Set<string>();
    for (const record of records) {
      expect(seen.has(record.key)).toBe(false);
      seen.add(record.key);
    }
    for (const [metaKey, category, expected] of SHARD_KEYS) {
      expect(counts.byCategory[category], category).toBe(expected);
      const metaCount = (metaJson.counts as Record<string, number>)[metaKey];
      expect(metaCount, `${metaKey} meta count`).toBe(expected);
    }
    const catalogTotal = SHARD_KEYS
      .filter(([, category]) => category !== 'scenarios')
      .reduce((sum, [, category]) => sum + counts.byCategory[category], 0);
    const indexedTotal = catalogTotal + scenariosJson.scenarios.length;
    expect(counts.byCategory.scenarios).toBe(scenariosJson.scenarios.length);
    expect(counts.indexed).toBe(indexedTotal);
    expect(counts.all).toBe(indexedTotal);

    const coverageTotal = Object.values(metaJson.coverage).reduce((sum, entry) => sum + entry.total, 0);
    expect(coverageTotal).toBe(indexedTotal);
    expect(counts.indexed).toBe(coverageTotal);
  });

  it('keeps reference tables separate from the indexed record count', () => {
    const referenceCount = counts.byCategory.reference;
    expect(referenceCount).toBeGreaterThan(0);
    const referenceRecords = records.filter((r) => r.category === 'reference');
    expect(referenceRecords).toHaveLength(referenceCount);
    for (const category of EXPLORER_CATEGORIES.filter((c) => c.indexed)) {
      const filtered = filterExplorerRecords(records, { category: category.id });
      expect(filtered).toHaveLength(counts.byCategory[category.id]);
    }
    const all = filterExplorerRecords(records, { category: 'all' });
    expect(all).toHaveLength(counts.indexed);
    expect(all.some((r) => r.category === 'reference')).toBe(false);
    expect(filterExplorerRecords(records, { category: 'reference' })).toHaveLength(referenceCount);
    expect(explorerCategoryOptions(counts).find((o) => o.id === 'all')?.count).toBe(counts.indexed);
  });

  it('explains Reference 354 = Codex 324 + 30 realms in the explorer header counts', () => {
    const ref = explorerReferenceCounts(data);
    expect(ref).toEqual({ codex: 324, realms: 30, total: 354 });
    expect(ref.codex + ref.realms).toBe(ref.total);
    expect(counts.byCategory.reference).toBe(ref.total);
  });

  it('does not include Shared builds', () => {
    const keys = new Set(records.map((r) => r.key));
    const sharedBuilds = sharedBuildsJson.builds as Array<{ id: string }>;
    for (const build of sharedBuilds) {
      expect(keys.has(`sharedBuilds:${build.id}`)).toBe(false);
    }
    expect(records.every((r) => !r.key.startsWith('sharedBuilds:') && !r.key.startsWith('atlasGuides:'))).toBe(true);
  });

  it('derives per-record source labels that match the ledger coverage buckets', () => {
    const bucketMap: Record<string, 'game' | 'wiki' | 'both' | 'unknown'> = {
      gameOnly: 'game', wikiOnly: 'wiki', gameAndWiki: 'both', unknownOnly: 'unknown',
    };
    const coverage = metaJson.coverage as Record<string, { bySource: Record<string, number> }>;
    for (const [metaKey, category] of SHARD_KEYS) {
      const expected = coverage[metaKey].bySource;
      const actual = explorerSourceCounts(records, category);
      expect(actual.game, `${metaKey} game`).toBe(expected.gameOnly);
      expect(actual.wiki, `${metaKey} wiki`).toBe(expected.wikiOnly);
      expect(actual.both, `${metaKey} both`).toBe(expected.gameAndWiki);
      expect(actual.unknown, `${metaKey} unknown`).toBe(expected.unknownOnly);
      expect(actual.all).toBe(actual.game + actual.wiki + actual.both + actual.unknown);
      for (const [bucket, count] of Object.entries(expected)) {
        expect(actual[bucketMap[bucket]], `${metaKey} ${bucket}`).toBe(count);
      }
    }
    // 17 trait materials + 17 traits stay explicitly Unknown.
    expect(explorerSourceCounts(records, 'materials').unknown).toBe(17);
    expect(explorerSourceCounts(records, 'traits').unknown).toBe(17);
    expect(explorerSourceCounts(records, 'all').all).toBe(counts.indexed);
    expect(explorerSourceFilterLabel('all')).toBe('All sources');
    expect(explorerSourceFilterLabel('both')).toBe('Game + Wiki');
  });

  it('never surfaces pipeline confidence wording in displayed source labels or visible record copy', () => {
    const banned = /verified|official|patch[- ]?(?:notes?|2\.0)/i;
    const sourceLabels = new Set(records.map((r) => r.source));
    expect([...sourceLabels].sort()).toEqual(['Game', 'Game + Wiki', 'Unknown', 'Wiki']);
    for (const record of records) {
      expect(record.source).not.toMatch(banned);
      expect(record.name).not.toMatch(banned);
      expect(record.subtitle).not.toMatch(banned);
      expect(record.text).not.toMatch(banned);
      for (const badge of record.badges) expect(badge).not.toMatch(banned);
      for (const detail of record.details) {
        expect(detail.value, `${record.key} ${detail.label}`).not.toMatch(banned);
      }
      for (const claim of record.claims) {
        expect(claim.label).not.toMatch(banned);
        expect(claim.detail ?? '').not.toMatch(banned);
        expect(claim.source).not.toMatch(banned);
      }
    }
  });

  it('keeps full trait text unclamped and includes the fields needed by the drawer', () => {
    const trait = records.find((r) => r.category === 'traits' && r.refId === 'trait:flesh-rot');
    expect(trait).toBeDefined();
    const source = traitsJson.find((t) => t.id === 'trait:flesh-rot')!;
    expect(trait!.text).toBe(source.text);
    expect(trait!.text.length).toBeGreaterThan(80);
    expect(trait!.details.map((d) => d.label)).toEqual(expect.arrayContaining(['Class', 'Family', 'Creature', 'Material', 'Record id']));
    expect(trait!.codexHref).toBe('/codex?tab=traits&entryTab=traits&entry=trait%3Aflesh-rot');

    const creature = records.find((r) => r.category === 'creatures' && r.refId === 'creature:4080');
    expect(creature).toBeDefined();
    expect(creature!.details.map((d) => d.label)).toEqual(expect.arrayContaining(['Base stats', 'Realm Depth', 'Innate trait']));
    expect(creature!.codexHref).toContain('/codex?tab=creatures');
  });

  it('renders scenarios with honest category, realm/RD and readiness labels', () => {
    const scenario = records.find((r) => r.category === 'scenarios' && r.refId === 'scenario:gate:4080') ?? records.find((r) => r.category === 'scenarios');
    expect(scenario).toBeDefined();
    expect(scenario!.source).toMatch(/^(Game|Wiki|Game \+ Wiki|Unknown)$/);
    expect(scenario!.scenario).toBeDefined();
    expect(scenario!.scenario!.statsPolicyLabel).not.toMatch(/verified/i);
    expect(scenario!.scenario!.confidenceLabel).not.toMatch(/verified|official/i);
    expect(scenario!.subtitle).toContain(scenario!.scenario!.categoryLabel);
    const scenarioRecords = records.filter((r) => r.category === 'scenarios');
    for (const record of scenarioRecords) {
      expect(record.details.some((d) => d.label === 'Stats policy')).toBe(true);
      expect(record.codexHref).toBe(`/codex?tab=scenarios&entryTab=scenarios&entry=${encodeURIComponent(record.refId)}`);
    }
  });

  it('builds Codex deep links for every catalog category, scenarios and reference rows', () => {
    expect(codexHrefFor('creatures', 'creature:4080')).toBe('/codex?tab=creatures&entryTab=creatures&entry=creature%3A4080');
    expect(codexHrefFor('materials', 'material:brute-stitches')).toBe('/codex?tab=materials&entryTab=ingredients&entry=material%3Abrute-stitches');
    expect(codexHrefFor('artifactMods', 'artmod:x')).toBe('/codex?tab=artifacts&entryTab=artifacts&entry=artmod%3Ax');
    expect(codexHrefFor('gemProps', 'gemprop:x')).toContain('tab=gems');
    expect(codexHrefFor('scenarios', 'scenario:x')).toBe('/codex?tab=scenarios&entryTab=scenarios&entry=scenario%3Ax');
    expect(codexHrefFor('reference', 'status:agile')).toBe('/codex?tab=reference&entryTab=reference&entry=status%3Aagile');
    const referenceRecords = records.filter((record) => record.category === 'reference');
    expect(referenceRecords.length).toBeGreaterThan(0);
    for (const record of referenceRecords) {
      expect(record.codexHref, record.key).toBe(`/codex?tab=reference&entryTab=reference&entry=${encodeURIComponent(record.refId)}`);
    }
  });
});

describe('Data explorer search, source filter and sorting', () => {
  it('ranks name matches ahead of text/keyword matches', () => {
    const results = filterExplorerRecords(records, { category: 'traits', query: 'flesh rot' });
    expect(results.length).toBeGreaterThan(0);
    expect(results[0].name).toBe('Flesh Rot');
    expect(results[0].category).toBe('traits');

    const spell = filterExplorerRecords(records, { category: 'all', query: 'absolute corruption' });
    expect(spell[0].name).toBe('Absolute Corruption');
    expect(spell[0].category).toBe('spells');
  });

  it('searches key fields, text, tags and claims across categories', () => {
    const byKey = filterExplorerRecords(records, { category: 'artifactMods', query: 'attackdamage' });
    expect(byKey.some((r) => r.refId === 'artmod:attackdamage')).toBe(true);

    const byText = filterExplorerRecords(records, { category: 'spells', query: 'buffs converted' });
    expect(byText.some((r) => r.refId === 'spell:absolute-corruption')).toBe(true);

    const byReference = filterExplorerRecords(records, { category: 'reference', query: 'agile' });
    expect(byReference.some((r) => r.refId === 'buff:agile' || r.name === 'Agile')).toBe(true);

    const byScenario = filterExplorerRecords(records, { category: 'scenarios', query: 'Luckmantria' });
    expect(byScenario.length).toBeGreaterThan(0);
    expect(byScenario.every((r) => r.category === 'scenarios')).toBe(true);
  });

  it('applies source filters and returns counts for the active category', () => {
    const creaturesGame = filterExplorerRecords(records, { category: 'creatures', source: 'game' });
    expect(creaturesGame).toHaveLength(177);
    expect(creaturesGame.every((r) => r.source === 'Game')).toBe(true);
    const traitsUnknown = filterExplorerRecords(records, { category: 'traits', source: 'unknown' });
    expect(traitsUnknown).toHaveLength(17);
    expect(traitsUnknown.every((r) => r.source === 'Unknown')).toBe(true);
    const sourceCounts = explorerSourceCounts(records, 'creatures');
    expect(sourceCounts).toEqual({ all: 1362, game: 177, wiki: 1183, both: 2, unknown: 0 });
    const allSources = explorerSourceCounts(records, 'all');
    const coverageRows = Object.values(metaJson.coverage) as Array<{
      bySource: { gameOnly: number; wikiOnly: number; gameAndWiki: number; unknownOnly: number };
    }>;
    const expectedAll = coverageRows.reduce(
      (sum, entry) => ({
        all: sum.all + entry.bySource.gameOnly + entry.bySource.wikiOnly + entry.bySource.gameAndWiki + entry.bySource.unknownOnly,
        game: sum.game + entry.bySource.gameOnly,
        wiki: sum.wiki + entry.bySource.wikiOnly,
        both: sum.both + entry.bySource.gameAndWiki,
        unknown: sum.unknown + entry.bySource.unknownOnly,
      }),
      { all: 0, game: 0, wiki: 0, both: 0, unknown: 0 },
    );
    expect(expectedAll.all).toBe(counts.indexed);
    expect(allSources).toEqual(expectedAll);
  });

  it('sorts by name A–Z (legacy "name" alias) and Z–A while preserving default order otherwise', () => {
    const byName = filterExplorerRecords(records, { category: 'relics', sort: 'name' });
    const names = byName.map((r) => r.name);
    const sorted = [...names].sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base', numeric: true }));
    expect(names).toEqual(sorted);
    const byNameDesc = filterExplorerRecords(records, { category: 'relics', sort: 'name-desc' });
    expect(byNameDesc).toHaveLength(byName.length);
    const descNames = byNameDesc.map((r) => r.name);
    for (let i = 1; i < descNames.length; i += 1) {
      expect(descNames[i - 1].localeCompare(descNames[i], 'en', { sensitivity: 'base', numeric: true })).toBeGreaterThanOrEqual(0);
    }
    const byDefault = filterExplorerRecords(records, { category: 'creatures' });
    expect(byDefault[0].refId).toBe('creature:4080');
    expect(byDefault.map((r) => r.refId)).toEqual(creaturesJson.map((c) => c.id));
  });

  it('toggles every column asc/desc, keeps unknown values last and breaks ties deterministically', () => {
    expect(toggleExplorerSort('default', 'name')).toBe('name-asc');
    expect(toggleExplorerSort('name-asc', 'name')).toBe('name-desc');
    expect(toggleExplorerSort('name-desc', 'name')).toBe('name-asc');
    expect(toggleExplorerSort('name-asc', 'category')).toBe('category-asc');
    expect(normalizeExplorerSort('not-a-sort')).toBe('default');
    expect(normalizeExplorerSort('name')).toBe('name-asc');
    expect(parseExplorerSort('realm-desc')).toEqual({ key: 'realm', dir: 'desc' });

    // Realm depth: numeric asc/desc, the 10 undocumented scenarios stay last in both directions.
    const realmAsc = filterExplorerRecords(records, { category: 'scenarios', sort: 'realm-asc' });
    const ascValues = realmAsc.map((r) => r.scenario?.realmDepth ?? null);
    const ascUnknown = ascValues.findIndex((v) => v == null);
    expect(ascUnknown).toBeGreaterThan(0);
    expect(ascValues.slice(ascUnknown).every((v) => v == null)).toBe(true);
    expect(ascValues.slice(ascUnknown)).toHaveLength(10);
    const ascKnown = ascValues.slice(0, ascUnknown) as number[];
    for (let i = 1; i < ascKnown.length; i += 1) expect(ascKnown[i]).toBeGreaterThanOrEqual(ascKnown[i - 1]);

    const realmDesc = filterExplorerRecords(records, { category: 'scenarios', sort: 'realm-desc' });
    const descValues = realmDesc.map((r) => r.scenario?.realmDepth ?? null);
    const descUnknown = descValues.findIndex((v) => v == null);
    expect(descUnknown).toBeGreaterThan(0);
    expect(descValues.slice(descUnknown).every((v) => v == null)).toBe(true);
    const descKnown = descValues.slice(0, descUnknown) as number[];
    for (let i = 1; i < descKnown.length; i += 1) expect(descKnown[i]).toBeLessThanOrEqual(descKnown[i - 1]);

    // Stable + deterministic: repeated calls return identical key order; unknown-source rows sort last.
    expect(filterExplorerRecords(records, { category: 'scenarios', sort: 'realm-desc' }).map((r) => r.key))
      .toEqual(realmDesc.map((r) => r.key));
    const bySource = filterExplorerRecords(records, { category: 'traits', sort: 'source-desc' });
    const tones = bySource.map((r) => r.sourceTone);
    const unknownSource = tones.indexOf('unknown');
    expect(unknownSource).toBeGreaterThan(0);
    expect(tones.slice(unknownSource).every((t) => t === 'unknown')).toBe(true);

    // Category sort is bidirectional too.
    const catAsc = filterExplorerRecords(records, { category: 'all', sort: 'category-asc' }).map((r) => r.categoryLabel);
    const catDesc = filterExplorerRecords(records, { category: 'all', sort: 'category-desc' }).map((r) => r.categoryLabel);
    expect(catAsc[0]).toBe('Artifact mods');
    expect(catDesc[0]).toBe('Traits');
    expect(catDesc[catDesc.length - 1]).toBe('Artifact mods');

    // Explicit sorts still respect category/source filters (and override relevance for a query).
    const filtered = filterExplorerRecords(records, { category: 'creatures', source: 'game', sort: 'name-desc' });
    expect(filtered.length).toBeGreaterThan(0);
    expect(filtered.every((r) => r.category === 'creatures' && r.sourceTone === 'game')).toBe(true);
    const filteredNames = filtered.map((r) => r.name);
    for (let i = 1; i < filteredNames.length; i += 1) {
      expect(filteredNames[i - 1].localeCompare(filteredNames[i], 'en', { sensitivity: 'base', numeric: true })).toBeGreaterThanOrEqual(0);
    }
    const queried = filterExplorerRecords(records, { category: 'scenarios', query: 'Luckmantria', sort: 'name-desc' });
    expect(queried.length).toBeGreaterThan(0);
    expect(queried.every((r) => r.category === 'scenarios')).toBe(true);
  });

  it('filters reference tables by subcategory and keeps table notes out of record counts', () => {
    const statuses = records.filter((r) => r.category === 'reference' && r.key.startsWith('reference:status:'));
    expect(statuses).toHaveLength(38);
    const minions = records.filter((r) => r.category === 'reference' && r.key.startsWith('reference:minion:'));
    expect(minions).toHaveLength(27);
    const realmProps = records.filter((r) => r.category === 'reference' && r.key.startsWith('reference:realmprop:'));
    expect(realmProps).toHaveLength(67);
    const favorRanks = records.filter((r) => r.category === 'reference' && r.key.startsWith('reference:favorrank:'));
    expect(favorRanks).toHaveLength(100);
  });
});

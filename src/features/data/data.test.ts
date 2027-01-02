import { describe, expect, it } from 'vitest';
import artifactModsJson from '../../../public/data/artifactMods.json';
import cardsJson from '../../../public/data/cards.json';
import creaturesJson from '../../../public/data/creatures.json';
import gemPropsJson from '../../../public/data/gemProps.json';
import materialsJson from '../../../public/data/materials.json';
import metaJson from '../../../public/data/meta.json';
import perksJson from '../../../public/data/perks.json';
import referenceJson from '../../../public/data/reference.json';
import relicsJson from '../../../public/data/relics.json';
import scenariosJson from '../../../public/data/scenarios.json';
import sharedBuildsJson from '../../../public/data/sharedBuilds.json';
import specsJson from '../../../public/data/specs.json';
import spellsJson from '../../../public/data/spells.json';
import traitsJson from '../../../public/data/traits.json';
import type { AppData } from '../../lib/types';
import { buildTrustSummary, proseTeaser, visibleSnapshotNotes } from './DataOverview';
import {
  dataRedirectTarget,
  defaultDataSection,
  explorerCategoryForSection,
  explorerSectionForCategory,
  isDataSectionId,
  parseDataSection,
} from './dataSections';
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
const coverage = metaJson.coverage as Record<
  string,
  { bySource: { gameOnly: number; wikiOnly: number; gameAndWiki: number; unknownOnly: number } }
>;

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

describe('DataOverview notes, prose and trust summary', () => {
  it('filters legacy guide keys, teases prose and derives every summary count from shards', () => {
    expect(visibleSnapshotNotes({
      gameStrings: 'Installed 2.0 strings.',
      sharedBuilds: 'Owner-approved builds only.',
      scenarios: 'Scenario library notes.',
      atlasGuides: 'Atlas builds: curated guides.',
      atlasGuideBuilds: 'Any atlas key is removed.',
    }).map(([key]) => key)).toEqual(['gameStrings', 'sharedBuilds', 'scenarios']);
    expect(visibleSnapshotNotes(undefined)).toEqual([]);
    expect(visibleSnapshotNotes(null)).toEqual([]);

    const long = 'Creature data comes from the Siralim Wiki creature infoboxes and the installed 2.0 game strings: all creatures are covered by the snapshot.';
    const teaser = proseTeaser(long, 64);
    expect(teaser.length).toBeLessThanOrEqual(65);
    expect(teaser.endsWith('…')).toBe(true);
    expect(proseTeaser('Short note.', 64)).toBe('Short note.');
    expect(proseTeaser('', 64)).toBe('');
    expect(proseTeaser(null, 64)).toBe('');

    const scenarioList = scenariosJson.scenarios;
    const summary = buildTrustSummary(data);
    const coverageTotal = Object.values(coverage).reduce((sum, entry) => sum + entry.bySource.gameOnly + entry.bySource.wikiOnly + entry.bySource.gameAndWiki + entry.bySource.unknownOnly, 0);
    const ref = explorerReferenceCounts(data);
    expect(summary.totalRecords).toBe(coverageTotal);
    expect(summary.scenarioCount).toBe(scenarioList.length);
    expect(summary.simulatable).toBe(scenarioList.filter((entry) => entry.statsPolicy !== 'profile-only').length);
    expect(summary.profileOnly).toBe(scenarioList.filter((entry) => entry.statsPolicy === 'profile-only').length);
    expect(summary.simulatable + summary.profileOnly).toBe(summary.scenarioCount);
    expect(summary.creatureCount).toBe(creaturesJson.length);
    expect(summary.referenceTotal).toBe(ref.total);
    expect(summary.referenceCodex).toBe(ref.codex);
    expect(summary.referenceRealms).toBe(ref.realms);
  });

  it('recomputes scenario policy counts when the scenario shard changes', () => {
    const changed = {
      ...data,
      meta: {
        ...metaJson,
        coverage: {
          ...metaJson.coverage,
          scenarios: {
            ...(metaJson.coverage as Record<string, unknown>).scenarios as object,
            total: 4,
          },
        },
      },
      scenarios: {
        meta: scenariosJson.meta,
        scenarios: ['data-backed', 'proxy', 'mixed', 'profile-only'].map((statsPolicy, index) => ({
          id: `s${index + 1}`, statsPolicy, waves: statsPolicy === 'profile-only' ? [] : [{ enemies: [{}] }],
        })),
      },
    } as unknown as AppData;
    const summary = buildTrustSummary(changed);
    expect(summary.scenarioCount).toBe(4);
    expect(summary.dataBacked).toBe(1);
    expect(summary.proxy).toBe(1);
    expect(summary.mixed).toBe(1);
    expect(summary.profileOnly).toBe(1);
    expect(summary.simulatable).toBe(3);
    expect(summary.totalRecords).toBe(
      Object.values(coverage).reduce((sum, entry) => sum + entry.bySource.gameOnly + entry.bySource.wikiOnly + entry.bySource.gameAndWiki + entry.bySource.unknownOnly, 0)
        - scenariosJson.scenarios.length + 4,
    );
  });
});

describe('Data explorer sections and legacy /data redirects', () => {
  it('round-trips explorer categories and aliases legacy overview URLs to explorer:all', () => {
    expect(isDataSectionId('explorer:all')).toBe(true);
    expect(explorerCategoryForSection('explorer:all')).toBe('all');
    for (const category of EXPLORER_CATEGORIES) {
      const section = explorerSectionForCategory(category.id);
      expect(section).toBe(`explorer:${category.id}`);
      expect(isDataSectionId(section)).toBe(true);
      expect(explorerCategoryForSection(section)).toBe(category.id);
    }
    for (const legacy of ['overview', 'coverage', 'sources', 'matches', 'gaps', 'rules', 'registry', 'shared', 'snapshot']) {
      expect(isDataSectionId(legacy), legacy).toBe(false);
    }
    for (const invalid of ['explorer:bogus', 'nope', null, undefined]) expect(isDataSectionId(invalid)).toBe(false);

    expect(defaultDataSection('explorer')).toBe('explorer:all');
    expect(defaultDataSection('overview' as never)).toBe('explorer:all');
    for (const [section, view, expected] of [
      [null, null, { dataView: 'explorer', dataSection: 'explorer:all' }],
      [null, 'overview', { dataView: 'explorer', dataSection: 'explorer:all' }],
      ['coverage', null, { dataView: 'explorer', dataSection: 'explorer:all' }],
      ['registry', 'overview', { dataView: 'explorer', dataSection: 'explorer:all' }],
      ['explorer:creatures', 'overview', { dataView: 'explorer', dataSection: 'explorer:creatures' }],
      ['bogus', 'overview', { dataView: 'explorer', dataSection: 'explorer:all' }],
      ['bogus', 'x', { dataView: 'explorer', dataSection: 'explorer:all' }],
    ] as const) {
      expect(parseDataSection(section, view)).toEqual(expected);
    }

    expect(dataRedirectTarget('')).toBe('/codex?tab=data');
    const target = new URLSearchParams(dataRedirectTarget('?dataView=overview&dataSection=snapshot&utm=keep').split('?')[1]);
    expect(target.get('tab')).toBe('data');
    expect(target.get('dataView')).toBeNull();
    expect(target.get('dataSection')).toBeNull();
    expect(target.get('utm')).toBe('keep');
    const section = new URLSearchParams(dataRedirectTarget('?dataSection=explorer%3Acreatures&q=x').split('?')[1]);
    expect(section.get('tab')).toBe('data');
    expect(section.get('dataSection')).toBe('explorer:creatures');
    expect(section.get('q')).toBe('x');
  });
});

describe('Data explorer record builder', () => {
  it('covers every catalog shard and scenario once, matches meta counts, and keeps reference separate', () => {
    const seen = new Set<string>();
    for (const record of records) {
      expect(seen.has(record.key), record.key).toBe(false);
      seen.add(record.key);
    }
    for (const [metaKey, category, expected] of SHARD_KEYS) {
      expect(counts.byCategory[category], category).toBe(expected);
      expect((metaJson.counts as Record<string, number>)[metaKey], `${metaKey} meta count`).toBe(expected);
    }
    const catalogTotal = SHARD_KEYS
      .filter(([, category]) => category !== 'scenarios')
      .reduce((sum, [, category]) => sum + counts.byCategory[category], 0);
    const indexedTotal = catalogTotal + scenariosJson.scenarios.length;
    const coverageTotal = Object.values(coverage).reduce((sum, entry) => sum + entry.bySource.gameOnly + entry.bySource.wikiOnly + entry.bySource.gameAndWiki + entry.bySource.unknownOnly, 0);
    expect(counts.indexed).toBe(indexedTotal);
    expect(counts.all).toBe(indexedTotal);
    expect(coverageTotal).toBe(indexedTotal);

    const referenceCount = counts.byCategory.reference;
    const ref = explorerReferenceCounts(data);
    expect(ref.total).toBe(ref.codex + ref.realms);
    expect(ref.realms).toBe(referenceJson.realms.length);
    expect(referenceCount).toBe(ref.total);
    expect(records.filter((r) => r.category === 'reference')).toHaveLength(referenceCount);
    for (const category of EXPLORER_CATEGORIES.filter((c) => c.indexed)) {
      expect(filterExplorerRecords(records, { category: category.id })).toHaveLength(counts.byCategory[category.id]);
    }
    const all = filterExplorerRecords(records, { category: 'all' });
    expect(all).toHaveLength(counts.indexed);
    expect(all.some((r) => r.category === 'reference')).toBe(false);
    expect(explorerCategoryOptions(counts).find((option) => option.id === 'all')?.count).toBe(counts.indexed);

    const keys = new Set(records.map((r) => r.key));
    for (const build of sharedBuildsJson.builds as Array<{ id: string }>) expect(keys.has(`sharedBuilds:${build.id}`)).toBe(false);
    expect(records.every((r) => !r.key.startsWith('sharedBuilds:') && !r.key.startsWith('atlasGuides:'))).toBe(true);
  });

  it('derives source labels matching ledger coverage buckets across every shard', () => {
    const bucketMap: Record<string, 'game' | 'wiki' | 'both' | 'unknown'> = {
      gameOnly: 'game', wikiOnly: 'wiki', gameAndWiki: 'both', unknownOnly: 'unknown',
    };
    for (const [metaKey, category] of SHARD_KEYS) {
      const expected = coverage[metaKey].bySource;
      const actual = explorerSourceCounts(records, category);
      for (const [bucket, count] of Object.entries(expected)) {
        expect(actual[bucketMap[bucket]], `${metaKey} ${bucket}`).toBe(count);
      }
      expect(actual.all).toBe(actual.game + actual.wiki + actual.both + actual.unknown);
    }
    for (const category of ['materials', 'traits'] as const) {
      expect(explorerSourceCounts(records, category).unknown).toBeGreaterThan(0);
      expect(explorerSourceCounts(records, category).unknown).toBe(coverage[category].bySource.unknownOnly);
    }
    expect(explorerSourceCounts(records, 'all').all).toBe(counts.indexed);
    expect(explorerSourceFilterLabel('all')).toBe('All sources');
    expect(explorerSourceFilterLabel('both')).toBe('Game + Wiki');
    for (const category of SHARD_KEYS.map(([, category]) => category)) {
      expect(explorerSourceCounts(records, category).all).toBe(counts.byCategory[category]);
    }
  });

  it('keeps full trait text, honest labels, drawer fields and Codex deep links for every record', () => {
    const banned = /verified|official|patch[- ]?(?:notes?|2\.0)/i;
    const sourceLabels = new Set(records.map((r) => r.source));
    expect([...sourceLabels].sort()).toEqual(['Game', 'Game + Wiki', 'Unknown', 'Wiki']);
    for (const record of records) {
      for (const text of [record.name, record.subtitle, record.text, ...record.badges, ...record.claims.flatMap((claim) => [claim.label, claim.detail ?? '', claim.source])]) {
        expect(text, record.key).not.toMatch(banned);
      }
      for (const detail of record.details) expect(detail.value, `${record.key} ${detail.label}`).not.toMatch(banned);
      expect(record.details.map((detail) => detail.label), record.key).not.toContain('Source URL');
      for (const claim of record.claims) {
        expect(claim.sourceTone, `${record.key} claim`).not.toBe('unknown');
        expect(claim.source, `${record.key} claim`).not.toBe('Unknown');
      }
    }

    const trait = records.find((r) => r.category === 'traits' && r.refId === 'trait:flesh-rot');
    const traitSource = traitsJson.find((t) => t.id === 'trait:flesh-rot')!;
    expect(trait?.text).toBe(traitSource.text);
    expect(trait?.text.length).toBeGreaterThan(80);
    expect(trait?.details.map((d) => d.label)).toEqual(expect.arrayContaining(['Class', 'Family', 'Creature', 'Material', 'Record id']));
    expect(trait?.codexHref).toBe('/codex?tab=traits&entryTab=traits&entry=trait%3Aflesh-rot');

    const creature = records.find((r) => r.category === 'creatures' && r.refId === 'creature:4080');
    expect(creature?.details.map((d) => d.label)).toEqual(expect.arrayContaining(['Base stats', 'Realm Depth', 'Innate trait']));
    expect(creature?.codexHref).toContain('/codex?tab=creatures');

    const scenarios = records.filter((r) => r.category === 'scenarios');
    expect(scenarios.length).toBeGreaterThan(0);
    for (const record of scenarios) {
      expect(record.source).toMatch(/^(Game|Wiki|Game \+ Wiki|Unknown)$/);
      expect(record.scenario?.confidenceLabel).not.toMatch(/verified|official/i);
      expect(record.subtitle).toContain(record.scenario!.categoryLabel);
      expect(record.details.some((d) => d.label === 'Stats policy')).toBe(true);
      expect(record.codexHref).toBe(`/codex?tab=scenarios&entryTab=scenarios&entry=${encodeURIComponent(record.refId)}`);
    }
    for (const record of records.filter((r) => r.category === 'reference')) {
      expect(record.codexHref, record.key).toBe(`/codex?tab=reference&entryTab=reference&entry=${encodeURIComponent(record.refId)}`);
    }
    for (const [category, id] of [
      ['creatures', 'creature:4080'], ['materials', 'material:brute-stitches'], ['artifactMods', 'artmod:x'],
      ['gemProps', 'gemprop:x'], ['scenarios', 'scenario:x'], ['reference', 'status:agile'],
    ] as const) {
      expect(codexHrefFor(category, id), `${category}`).toContain('entry=');
      expect(codexHrefFor(category, id)).toContain(encodeURIComponent(id));
    }
    expect(codexHrefFor('creatures', 'creature:4080')).toBe('/codex?tab=creatures&entryTab=creatures&entry=creature%3A4080');
    expect(codexHrefFor('materials', 'material:brute-stitches')).toBe('/codex?tab=materials&entryTab=ingredients&entry=material%3Abrute-stitches');
    expect(codexHrefFor('artifactMods', 'artmod:x')).toBe('/codex?tab=artifacts&entryTab=artifacts&entry=artmod%3Ax');
    expect(codexHrefFor('gemProps', 'gemprop:x')).toContain('tab=gems');
  });
});

describe('Data explorer search, source filter and sorting', () => {
  it('ranks name matches first and searches keys, text, tags and claims across categories', () => {
    const trait = filterExplorerRecords(records, { category: 'traits', query: 'flesh rot' });
    expect(trait.length).toBeGreaterThan(0);
    expect(trait[0]).toMatchObject({ name: 'Flesh Rot', category: 'traits' });
    const spell = filterExplorerRecords(records, { category: 'all', query: 'absolute corruption' });
    expect(spell[0]).toMatchObject({ name: 'Absolute Corruption', category: 'spells' });
    expect(filterExplorerRecords(records, { category: 'artifactMods', query: 'attackdamage' }).some((r) => r.refId === 'artmod:attackdamage')).toBe(true);
    expect(filterExplorerRecords(records, { category: 'spells', query: 'buffs converted' }).some((r) => r.refId === 'spell:absolute-corruption')).toBe(true);
    expect(filterExplorerRecords(records, { category: 'reference', query: 'agile' }).some((r) => r.refId === 'buff:agile' || r.name === 'Agile')).toBe(true);
    const scenario = filterExplorerRecords(records, { category: 'scenarios', query: 'Luckmantria' });
    expect(scenario.length).toBeGreaterThan(0);
    expect(scenario.every((r) => r.category === 'scenarios')).toBe(true);
  });

  it('applies source filters and returns counts derived from the coverage ledger', () => {
    const creaturesGame = filterExplorerRecords(records, { category: 'creatures', source: 'game' });
    expect(creaturesGame).toHaveLength(coverage.creatures.bySource.gameOnly);
    expect(creaturesGame.every((r) => r.source === 'Game')).toBe(true);
    for (const [category, sourceKey] of [['traits', 'unknown'], ['traits', 'game'], ['spells', 'wiki']] as const) {
      const filtered = filterExplorerRecords(records, { category, source: sourceKey });
      const expectedKey = { game: 'gameOnly', wiki: 'wikiOnly', both: 'gameAndWiki', unknown: 'unknownOnly' }[sourceKey] as 'gameOnly' | 'wikiOnly' | 'gameAndWiki' | 'unknownOnly';
      expect(filtered, `${category}:${sourceKey}`).toHaveLength(coverage[category].bySource[expectedKey]);
    }
    const totals = Object.values(coverage).reduce(
      (sum, entry) => ({
        all: sum.all + entry.bySource.gameOnly + entry.bySource.wikiOnly + entry.bySource.gameAndWiki + entry.bySource.unknownOnly,
        game: sum.game + entry.bySource.gameOnly,
        wiki: sum.wiki + entry.bySource.wikiOnly,
        both: sum.both + entry.bySource.gameAndWiki,
        unknown: sum.unknown + entry.bySource.unknownOnly,
      }),
      { all: 0, game: 0, wiki: 0, both: 0, unknown: 0 },
    );
    expect(totals.all).toBe(counts.indexed);
    expect(explorerSourceCounts(records, 'all')).toEqual(totals);
  });

  it('sorts every column both ways, keeps unknown values last and breaks ties deterministically', () => {
    expect(toggleExplorerSort('default', 'name')).toBe('name-asc');
    expect(toggleExplorerSort('name-asc', 'name')).toBe('name-desc');
    expect(toggleExplorerSort('name-desc', 'name')).toBe('name-asc');
    expect(toggleExplorerSort('name-asc', 'category')).toBe('category-asc');
    expect(normalizeExplorerSort('not-a-sort')).toBe('default');
    expect(normalizeExplorerSort('name')).toBe('name-asc');
    expect(parseExplorerSort('realm-desc')).toEqual({ key: 'realm', dir: 'desc' });

    const byName = filterExplorerRecords(records, { category: 'relics', sort: 'name' }).map((r) => r.name);
    expect(byName).toEqual([...byName].sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base', numeric: true })));
    const descNames = filterExplorerRecords(records, { category: 'relics', sort: 'name-desc' }).map((r) => r.name);
    expect(descNames).toHaveLength(byName.length);
    for (let i = 1; i < descNames.length; i += 1) {
      expect(descNames[i - 1].localeCompare(descNames[i], 'en', { sensitivity: 'base', numeric: true })).toBeGreaterThanOrEqual(0);
    }
    expect(filterExplorerRecords(records, { category: 'creatures' }).map((r) => r.refId)).toEqual(creaturesJson.map((c) => c.id));

    const scenarioUnknownExpected = scenariosJson.scenarios.filter((s) => !s.realmDepth).length;
    for (const sort of ['realm-asc', 'realm-desc'] as const) {
      const ordered = filterExplorerRecords(records, { category: 'scenarios', sort });
      const values = ordered.map((r) => r.scenario?.realmDepth ?? null);
      const known = values.filter((v) => v != null) as number[];
      expect(values.slice(known.length).every((v) => v == null)).toBe(true);
      expect(values.length - known.length).toBe(scenarioUnknownExpected);
      for (let i = 1; i < known.length; i += 1) {
        expect(sort === 'realm-asc' ? known[i] >= known[i - 1] : known[i] <= known[i - 1]).toBe(true);
      }
      expect(filterExplorerRecords(records, { category: 'scenarios', sort }).map((r) => r.key)).toEqual(ordered.map((r) => r.key));
    }
    const tones = filterExplorerRecords(records, { category: 'traits', sort: 'source-desc' }).map((r) => r.sourceTone);
    const unknownSource = tones.indexOf('unknown');
    expect(unknownSource).toBeGreaterThan(0);
    expect(tones.slice(unknownSource).every((tone) => tone === 'unknown')).toBe(true);

    const catAsc = filterExplorerRecords(records, { category: 'all', sort: 'category-asc' }).map((r) => r.categoryLabel);
    const catDesc = filterExplorerRecords(records, { category: 'all', sort: 'category-desc' }).map((r) => r.categoryLabel);
    expect(catAsc[0]).toBe([...catAsc].sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' }))[0]);
    expect(catDesc[catDesc.length - 1]).toBe(catAsc[0]);

    const filtered = filterExplorerRecords(records, { category: 'creatures', source: 'game', sort: 'name-desc' });
    expect(filtered.length).toBeGreaterThan(0);
    expect(filtered.every((r) => r.category === 'creatures' && r.sourceTone === 'game')).toBe(true);
    const queried = filterExplorerRecords(records, { category: 'scenarios', query: 'Luckmantria', sort: 'name-desc' });
    expect(queried.length).toBeGreaterThan(0);
    expect(queried.every((r) => r.category === 'scenarios')).toBe(true);
  });

  it('builds reference rows for every reference subcategory without counting notes', () => {
    for (const [prefix, items] of [
      ['reference:status:', referenceJson.statuses],
      ['reference:minion:', referenceJson.minions],
      ['reference:realmprop:', referenceJson.realmProperties],
      ['reference:favorrank:', referenceJson.favorRanks],
    ] as const) {
      const rows = records.filter((r) => r.category === 'reference' && r.key.startsWith(prefix));
      expect(rows, prefix).toHaveLength((items as unknown[]).length);
    }
  });
});

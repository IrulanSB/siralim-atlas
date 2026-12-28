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
import rulesJson from '../../../public/data/rules.json';
import sharedBuildsJson from '../../../public/data/sharedBuilds.json';
import type { AppData, ArtifactMod, CardSet, Creature, GemProp, Material, Perk, ReferenceData, Relic, ScenarioDef, Spec, Spell, Trait } from '../../lib/types';
import { buildIndexes } from '../../lib/sim/dataCore';
import { GLOSSARY_ENTRIES, resolveGlossaryEntry } from '../../data/glossary';
import {
  REFERENCE_SECTIONS, referenceEntries, referenceEntryById, referenceEntrySectionCounts,
  referenceIdBuilders,
} from '../../lib/referenceEntries';
import { codexTabForDetailTab, type DetailRef } from './codexUtils';
import { codexEntryRoute, resolveCodexEntrySummary } from './codexEntries';
import { applyEntryParams, entryShareUrl, parseCodexUrl, writeCodexFilters } from './codexUrl';
import { buildCodexDocs } from './codexDocs';
import { createQueryMatcher } from './codexSearch';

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
  rules: rulesJson,
  sharedBuilds: sharedBuildsJson,
} as unknown as AppData;
const index = buildIndexes(data);

function expectDeepLinkResolves(ref: DetailRef, label: string): void {
  const summary = resolveCodexEntrySummary(ref, data, index);
  expect(summary, `${label}: resolver`).not.toBeNull();
  const route = codexEntryRoute(ref);
  const query = route.slice(route.indexOf('?') + 1);
  const parsed = parseCodexUrl(new URLSearchParams(query));
  expect(parsed.entry, `${label}: parsed entry`).toEqual(ref);
  expect(parsed.tab, `${label}: hosting tab`).toBe(codexTabForDetailTab(ref.tab));
}

function expectHrefRoundTrip(href: string, label: string): void {
  const hash = href.startsWith('#') ? href.slice(1) : href;
  const query = hash.slice(hash.indexOf('?') + 1);
  const parsed = parseCodexUrl(new URLSearchParams(query));
  expect(parsed.entry, `${label}: href entry`).not.toBeNull();
}

describe('Codex coverage — every committed entity has a searchable detail and deep link', () => {
  const shardRefs: Array<{ label: string; tab: DetailRef['tab']; items: Array<{ id: string; name?: string; family?: string }> }> = [
    { label: 'creatures', tab: 'creatures', items: data.creatures as Creature[] },
    { label: 'traits', tab: 'traits', items: data.traits as Trait[] },
    { label: 'spells', tab: 'spells', items: data.spells as Spell[] },
    { label: 'artifacts', tab: 'artifacts', items: data.artifactMods as ArtifactMod[] },
    { label: 'gems', tab: 'gems', items: data.gemProps as GemProp[] },
    { label: 'relics', tab: 'relics', items: data.relics as Relic[] },
    { label: 'specs', tab: 'specs', items: data.specs as Spec[] },
    { label: 'perks', tab: 'perks', items: data.perks as Perk[] },
    { label: 'cards', tab: 'cards', items: data.cards as CardSet[] },
    { label: 'materials', tab: 'ingredients', items: data.materials as Material[] },
    { label: 'scenarios', tab: 'scenarios', items: data.scenarios.scenarios as ScenarioDef[] },
  ];

  it('resolves every shard record with a working route', () => {
    let checked = 0;
    for (const { label, tab, items } of shardRefs) {
      expect(items.length, label).toBeGreaterThan(0);
      for (const item of items) {
        expectDeepLinkResolves({ tab, id: item.id }, `${label}:${item.id}`);
        checked += 1;
      }
    }
    expect(checked).toBe(
      data.creatures.length + data.traits.length + data.spells.length + data.artifactMods.length
      + data.gemProps.length + data.relics.length + data.specs.length + data.perks.length
      + data.cards.length + data.materials.length + data.scenarios.scenarios.length,
    );
  });

  it('covers every reference row and every realm detail row', () => {
    const entries = referenceEntries(data.reference);
    expect(entries).toHaveLength(354);
    expect(new Set(entries.map((entry) => entry.id)).size).toBe(entries.length);
    const counts = referenceEntrySectionCounts(entries);
    expect(counts.gods).toBe(30);
    expect(counts.avatars).toBe(31);
    expect(counts.guilds).toBe(5);
    expect(counts.falseGods).toBe(10);
    expect(counts.statuses).toBe(38);
    expect(counts.minions).toBe(27);
    expect(counts.realmProperties).toBe(67);
    expect(counts.nemesis).toBe(16);
    expect(counts.favor).toBe(100);
    expect(counts.realms).toBe(30);
    expect(REFERENCE_SECTIONS).toHaveLength(10);
    for (const entry of entries) {
      expect(entry.name.trim(), entry.id).not.toBe('');
      expectDeepLinkResolves({ tab: 'reference', id: entry.id }, `reference:${entry.id}`);
      expect(referenceEntryById(data.reference, entry.id)).toBe(entry);
    }
    // Exact wiki links on reference entries where the snapshot has a page.
    const aeolian = referenceEntryById(data.reference, referenceIdBuilders.godRealm('Aeolian'))!;
    expect(aeolian.wikiUrls.map((link) => link.url)).toEqual([
      'https://siralimultimate.wiki.gg/wiki/Aeolian',
      'https://siralimultimate.wiki.gg/wiki/Unsullied_Meadows',
    ]);
    const hydranox = referenceEntryById(data.reference, referenceIdBuilders.falseGod('Hydranox'))!;
    expect(hydranox.wikiUrls).toEqual([{
      label: 'Hydranox False God page',
      url: 'https://siralimultimate.wiki.gg/wiki/Hydranox',
    }]);
    expect(hydranox.related.some((rel) => rel.kind === 'spec')).toBe(true);
    expect(hydranox.related.some((rel) => rel.kind === 'spell')).toBe(true);
    // Every status reference entry links to a real glossary entry.
    for (const status of entries.filter((entry) => entry.section === 'statuses')) {
      expect(resolveGlossaryEntry(status.name), status.name).not.toBeNull();
    }
  });

  it('covers every glossary entry with a deep link, including aliases', () => {
    expect(GLOSSARY_ENTRIES.length).toBeGreaterThan(100);
    for (const entry of GLOSSARY_ENTRIES) {
      expectDeepLinkResolves({ tab: 'terms', id: entry.id }, `term:${entry.id}`);
      expect(resolveCodexEntrySummary({ tab: 'terms', id: entry.id }, data, index)?.title).toBe(entry.title);
    }
    expectDeepLinkResolves({ tab: 'terms', id: 'confused' }, 'term alias slug');
  });

  it('returns null for unknown ids so the rail can show an honest not-found state', () => {
    expect(resolveCodexEntrySummary({ tab: 'creatures', id: 'creature:does-not-exist' }, data, index)).toBeNull();
    expect(resolveCodexEntrySummary({ tab: 'reference', id: 'god:not-a-god' }, data, index)).toBeNull();
    expect(resolveCodexEntrySummary({ tab: 'terms', id: 'term:not-a-term' }, data, index)).toBeNull();
    expect(resolveCodexEntrySummary(null, data, index)).toBeNull();
    // A well-formed deep link to a missing entry still parses and routes to the hosting tab.
    const parsed = parseCodexUrl(new URLSearchParams('entry=creature%3Adoes-not-exist'));
    expect(parsed.tab).toBe('creatures');
    expect(parsed.entry).toEqual({ tab: 'creatures', id: 'creature:does-not-exist' });
  });

  it('resolves short deep links for every reference prefix and shares them', () => {
    const samples: DetailRef[] = [
      { tab: 'reference', id: referenceIdBuilders.godRealm('Aeolian') },
      { tab: 'reference', id: referenceIdBuilders.realm('Forgotten Lab') },
      { tab: 'reference', id: referenceIdBuilders.avatar('4080') },
      { tab: 'reference', id: referenceIdBuilders.guild('chaos') },
      { tab: 'reference', id: referenceIdBuilders.falseGod('Hydranox') },
      { tab: 'reference', id: referenceIdBuilders.status('Agile') },
      { tab: 'reference', id: referenceIdBuilders.minion('Amalgamation') },
      { tab: 'reference', id: referenceIdBuilders.realmProperty('Always Critical Damage') },
      { tab: 'reference', id: referenceIdBuilders.nemesis('Agile') },
      { tab: 'reference', id: referenceIdBuilders.favorRank(10) },
    ];
    for (const ref of samples) {
      const short = parseCodexUrl(new URLSearchParams(`entry=${encodeURIComponent(ref.id)}`));
      expect(short.tab, ref.id).toBe('reference');
      expect(short.entry, ref.id).toEqual(ref);
      const shared = new URL(entryShareUrl('https://example.test/atlas/#/codex?tab=reference', ref));
      const params = new URLSearchParams(shared.hash.split('?')[1]);
      expect(params.get('tab')).toBe('reference');
      expect(params.get('entryTab')).toBe('reference');
      expect(params.get('entry')).toBe(ref.id);
      expectHrefRoundTrip(codexEntryRoute(ref), ref.id);
    }
  });

  it('builds search documents for every shard entry and finds Magnet by its real effect text', () => {
    const docs = buildCodexDocs(data, index);
    expect(docs.creatures.size).toBe(data.creatures.length);
    expect(docs.traits.size).toBe(data.traits.length);
    expect(docs.spells.size).toBe(data.spells.length);
    expect(docs.artifacts.size).toBe(data.artifactMods.length);
    expect(docs.gems.size).toBe(data.gemProps.length);
    expect(docs.relics.size).toBe(data.relics.length);
    expect(docs.specs.size).toBe(data.specs.length);
    expect(docs.perks.size).toBe(data.perks.length);
    expect(docs.cards.size).toBe(data.cards.length);
    expect(docs.materials.size).toBe(data.materials.length);
    expect(docs.scenarios.size).toBe(data.scenarios.scenarios.length);
    const matcher = createQueryMatcher('potency party');
    const magnetic = docs.gems.get('gemprop:magnetic')!;
    expect(Number.isFinite(matcher.score(magnetic))).toBe(true);
    expect(Number.isFinite(createQueryMatcher('ethereal copy').score(docs.gems.get('gemprop:shared')!))).toBe(true);
  });
});

describe('Codex URL state — Data section fold + filters round-trip', () => {
  it('writes and clears dataSection around dataView defaults', () => {
    const params = new URLSearchParams('tab=data&dataView=overview');
    const state = parseCodexUrl(params);
    state.dataSection = 'coverage';
    writeCodexFilters(params, state);
    expect(params.get('dataView')).toBe('overview');
    expect(params.get('dataSection')).toBe('coverage');

    const explorerParams = new URLSearchParams('tab=data');
    const explorerState = parseCodexUrl(explorerParams);
    expect(explorerState.dataView).toBe('explorer');
    expect(explorerState.dataSection).toBe('explorer:all');
    explorerState.dataSection = 'explorer:gemProps';
    writeCodexFilters(explorerParams, explorerState);
    expect(explorerParams.get('dataSection')).toBe('explorer:gemProps');
    expect(explorerParams.get('dataView')).toBeNull();

    // Default explorer section is not written; explicit explorer param stays preserved.
    const plain = new URLSearchParams('tab=data');
    writeCodexFilters(plain, parseCodexUrl(plain));
    expect(plain.get('dataSection')).toBeNull();
  });

  it('round-trips an entry through applyEntryParams while preserving filters', () => {
    const params = new URLSearchParams('tab=reference&q=guild');
    applyEntryParams(params, { tab: 'reference', id: 'guild:chaos' });
    const parsed = parseCodexUrl(params);
    expect(parsed.tab).toBe('reference');
    expect(parsed.entry).toEqual({ tab: 'reference', id: 'guild:chaos' });
    expect(parsed.query).toBe('guild');
    applyEntryParams(params, null);
    expect(params.get('entry')).toBeNull();
    expect(params.get('entryTab')).toBeNull();
  });
});

describe('reference catalog helpers', () => {
  it('uses a stable unique id for every reference table row', () => {
    const ref = referenceJson as unknown as ReferenceData;
    const entries = referenceEntries(ref);
    expect(entries.filter((entry) => entry.section === 'gods').every((entry) => entry.id.startsWith('god:'))).toBe(true);
    expect(entries.filter((entry) => entry.section === 'realms').every((entry) => entry.id.startsWith('realmref:'))).toBe(true);
    expect(entries.filter((entry) => entry.section === 'falseGods').every((entry) => entry.id.startsWith('falsegodref:'))).toBe(true);
    expect(entries.every((entry) => entry.search.includes(entry.name.toLowerCase()))).toBe(true);
  });
});

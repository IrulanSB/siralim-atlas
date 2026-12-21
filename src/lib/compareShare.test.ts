// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { AppData, Build, SharedBuildRecord } from './types';
import { buildIndexes } from './sim/dataCore';
import { createEmptyBuild } from './build';
import { DEFAULT_SIM_OPTIONS, type SimOptions } from './sim/types';
import { normalizeSimOptions } from './sim/settings';
import {
  buildComparePath,
  buildCompareSearch,
  buildCompareShareLink,
  buildCompareUrl,
  decodeCompareEmbeddedBuilds,
  decodeCompareSettings,
  encodeCompareEmbeddedBuilds,
  encodeCompareSettings,
  parseCompareShareLocation,
} from './compareShare';
import { formatCompareKey, myBuildEntry, sharedBuildEntry, type CompareEntry } from './compare';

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

function makeBuild(id: string, name: string, extra: Partial<Build> = {}): Build {
  const b = createEmptyBuild(data.meta.snapshot, name);
  b.id = id;
  b.specializationId = 'spec:evoker';
  b.party[0].creatureId = 'creature:aegis-angel';
  b.party[0].fusionId = 'creature:diamond-paragon';
  b.party[1].creatureId = 'creature:asura-blooddrinker';
  b.notes = `Notes for ${name}`;
  b.originSharedId = extra.originSharedId;
  return { ...b, ...extra, id, name };
}

const EMPTY_EXTRAS = {
  fusionCount: 1, anointmentCount: 0, relicCount: 0, netherTraitCount: 0, artifactTraitCount: 0, creatureCount: 2, missing: [],
};

function makeRecord(id: string, name: string, build: Build): SharedBuildRecord {
  return {
    id,
    slug: id.replace(/[^a-z0-9]+/gi, '-'),
    submissionId: null,
    name,
    buildName: build.name,
    specId: 'spec:evoker',
    specName: 'Evoker',
    anySpec: false,
    stage: 'guilds',
    stageLabel: 'Guilds · RD 415+',
    rd: 420,
    experimental: false,
    tags: [],
    author: 'Author',
    credit: 'Author',
    description: '',
    reviewer: 'Reviewer',
    reviewedAt: '2026-01-01T00:00:00.000Z',
    approvedAt: '2026-01-01T00:00:00.000Z',
    publishedRevision: 1,
    provenanceNote: '',
    build,
    extras: EMPTY_EXTRAS,
  };
}

function sampleOptions(): SimOptions {
  return normalizeSimOptions({
    ...DEFAULT_SIM_OPTIONS,
    level: 100,
    horizon: 7,
    scenario: 'library',
    scenarioId: 'some-scenario-id',
    realmDepth: 42,
    enemyLevel: 105,
    gearMode: 'max',
    baseline: { guildBonuses: true, mastery: false, knowledge: true, personality: false },
    dummy: { hp: 12345, defense: 77 },
  });
}

const sharedRec = makeRecord('shared:alpha', 'Shared Alpha', makeBuild('shared_build_alpha', 'Shared Alpha Build'));
const sharedEntry = sharedBuildEntry(sharedRec);
const localSaved = myBuildEntry(makeBuild('build_local_1', 'Local One'));
const embeddedCopy = myBuildEntry(makeBuild('embed_0', 'Embedded Copy', { originSharedId: 'shared:alpha' }));

describe('compare settings snapshot', () => {
  it('round-trips normalized SimOptions through compact URL-safe encoding', () => {
    const opts = sampleOptions();
    const encoded = encodeCompareSettings(opts);
    expect(encoded.length).toBeGreaterThan(0);
    expect(encoded).not.toMatch(/[\s"{}]/);
    expect(decodeCompareSettings(encoded)).toEqual(opts);
    // Double-encoded (URLSearchParams / encodeURIComponent callers) still decodes.
    expect(decodeCompareSettings(encodeURIComponent(encoded))).toEqual(opts);
    expect(encodeCompareSettings(null)).toBe('');
    expect(encodeCompareSettings(undefined)).toBe('');
  });

  it('returns null for corrupt, empty or non-object snapshots', () => {
    expect(decodeCompareSettings('')).toBeNull();
    expect(decodeCompareSettings(null)).toBeNull();
    expect(decodeCompareSettings(undefined)).toBeNull();
    expect(decodeCompareSettings('not-lz-string')).toBeNull();
    expect(decodeCompareSettings(123 as unknown as string)).toBeNull();
    // Valid LZString of a JSON array is not a settings object.
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    expect(parseCompareShareLocation('?s=%%%').settings).toBeNull();
    expect(parseCompareShareLocation('?s=%%%').settingsInvalid).toBe(true);
  });
});

describe('embedded saved builds', () => {
  it('encodes saved builds as share codes and decodes with deterministic embed ids', () => {
    const src = makeBuild('build_local_9', 'Local Nine');
    src.relics = [{ id: 'relic_x', relicId: data.relics[0]?.id ?? null, bearer: 0, rank: 3 }];
    src.notes = 'Keep these notes';
    const encoded = encodeCompareEmbeddedBuilds([src]);
    expect(encoded.length).toBeGreaterThan(0);
    const decoded = decodeCompareEmbeddedBuilds(encoded, data, index);
    expect(decoded.failed).toBe(0);
    expect(decoded.builds).toHaveLength(1);
    const out = decoded.builds[0];
    expect(out.id).toBe('embed_0');
    expect(out.name).toBe('Local Nine');
    expect(out.notes).toBe('Keep these notes');
    expect(out.party[0].creatureId).toBe('creature:aegis-angel');
    expect(out.relics[0]).toMatchObject({ relicId: src.relics[0].relicId, bearer: 0, rank: 3 });
    expect(encodeCompareEmbeddedBuilds([])).toBe('');
    expect(encodeCompareEmbeddedBuilds(null)).toBe('');
    expect(decodeCompareEmbeddedBuilds('garbage').builds).toEqual([]);
    expect(decodeCompareEmbeddedBuilds('garbage').failed).toBeGreaterThan(0);
  });

  it('preserves originSharedId so an embedded copy still dedupes against its shared origin', () => {
    const copy = makeBuild('build_copy_origin', 'Shared Alpha (copy)', { originSharedId: 'shared:alpha' });
    const decoded = decodeCompareEmbeddedBuilds(encodeCompareEmbeddedBuilds([copy]), data, index);
    expect(decoded.builds[0].id).toBe('embed_0');
    expect(decoded.builds[0].originSharedId).toBe('shared:alpha');
    // Embed id references resolve against the decoded builds with myBuildEntry semantics.
    expect(formatCompareKey('mine', decoded.builds[0].id)).toBe('mine:embed_0');
  });
});

describe('compare URL builders', () => {
  it('builds canonical search/path/url with shared picks, saved keys and settings snapshot', () => {
    const picks = [`lib:${sharedRec.id}`, 'mine:build_local_1'];
    const opts = sampleOptions();
    const search = buildCompareSearch(picks, { settings: opts });
    expect(search.startsWith('?b=lib:shared:alpha,mine:build_local_1&s=')).toBe(true);
    const parsed = parseCompareShareLocation(search);
    expect(parsed.picks).toEqual(picks);
    expect(parsed.settings).toEqual(opts);
    expect(parsed.hasPicksParam).toBe(true);
    expect(parsed.hasSettingsParam).toBe(true);

    expect(buildComparePath(picks, { settings: opts })).toBe(`/compare${search}`);
    expect(buildComparePath(picks, { route: '/build/build_local_1/compare' })).toBe(`/build/build_local_1/compare?b=lib:shared:alpha,mine:build_local_1`);
    expect(buildCompareSearch([], {})).toBe('?b=');
    expect(buildCompareSearch(['bad'], {})).toBe('?b=');
  });

  it('builds full hash-router URLs (explicit base for Node/tests, window fallback in browsers)', () => {
    const picks = ['mine:build_local_1', `lib:${sharedRec.id}`];
    const url = buildCompareUrl({ picks, settings: sampleOptions(), origin: 'https://atlas.example', pathname: '/app/' });
    expect(url.startsWith('https://atlas.example/app/#/compare?b=mine:build_local_1,lib:shared:alpha&s=')).toBe(true);
    const parsed = parseCompareShareLocation(url);
    expect(parsed.picks).toEqual(picks);
    expect(parsed.settings).toEqual(sampleOptions());
    // Missing origin → hash-only fallback (non-browser callers).
    expect(buildCompareUrl({ picks: ['mine:x'] })).toBe('#/compare?b=mine:x');
    // Without picks the URL still explicitly records an empty tray.
    expect(buildComparePath([], { route: '/compare' })).toBe('/compare?b=');
  });
});

describe('share link v1', () => {
  const opts = sampleOptions();

  it('is shared-only by default and warns about omitted local saved builds', () => {
    const entries: CompareEntry[] = [sharedEntry, localSaved];
    const result = buildCompareShareLink({
      entries,
      settings: opts,
      origin: 'https://atlas.example',
      pathname: '/app/',
    });
    expect(result.picks).toEqual([`lib:${sharedRec.id}`]);
    expect(result.picks.some((k) => k.startsWith('mine:'))).toBe(false);
    expect(result.embedded).toEqual([]);
    expect(result.included.map((e) => [e.name, e.status])).toEqual([['Shared Alpha', 'shared']]);
    expect(result.omittedLocal.map((e) => [e.name, e.status, e.included])).toEqual([['Local One', 'omitted', false]]);
    expect(result.warnings.length).toBe(1);
    expect(result.warnings[0]).toContain('Local One');
    expect(result.warnings[0]).toMatch(/local-only/i);
    expect(result.warnings[0]).toContain('left out');
    expect(result.url).toContain('https://atlas.example/app/#/compare?b=lib:shared:alpha&s=');
    expect(result.url).not.toContain('sc=');
    // The URL never carries a silent local-only mine key.
    const parsed = parseCompareShareLocation(result.url);
    expect(parsed.picks).toEqual([`lib:${sharedRec.id}`]);
    expect(parsed.settings).toEqual(opts);
    expect(parsed.hasEmbeddedParam).toBe(false);
    expect(parsed.embeddedBuilds).toEqual([]);
  });

  it('embeds saved builds as share codes only when includeSaved is enabled', () => {
    const entries: CompareEntry[] = [sharedEntry, localSaved];
    const result = buildCompareShareLink({
      entries,
      includeSaved: true,
      settings: opts,
      origin: 'https://atlas.example',
      pathname: '/app/',
    });
    expect(result.picks).toEqual([`lib:${sharedRec.id}`, 'mine:embed_0']);
    expect(result.embedded).toHaveLength(1);
    expect(result.embedded[0].name).toBe('Local One');
    expect(result.omittedLocal).toEqual([]);
    expect(result.warnings).toEqual([]);
    expect(result.included.map((e) => e.status)).toEqual(['shared', 'embedded']);
    expect(result.url).toContain('mine:embed_0');
    expect(result.url).toContain('&sc=');

    const parsed = parseCompareShareLocation(result.url, data, index);
    expect(parsed.picks).toEqual([`lib:${sharedRec.id}`, 'mine:embed_0']);
    expect(parsed.embeddedBuilds).toHaveLength(1);
    expect(parsed.embeddedBuilds[0].id).toBe('embed_0');
    expect(parsed.embeddedBuilds[0].name).toBe('Local One');
    expect(parsed.embeddedFailed).toBe(0);
    expect(parsed.settings).toEqual(opts);
  });

  it('keeps entries that are already embedded share-code copies without needing includeSaved', () => {
    const result = buildCompareShareLink({
      entries: [embeddedCopy, localSaved],
      includeSaved: false,
      embeddedKeys: [embeddedCopy.key],
      origin: 'https://atlas.example',
      pathname: '/',
    });
    expect(result.picks).toEqual(['mine:embed_0']);
    expect(result.embedded).toHaveLength(1);
    expect(result.included.map((e) => [e.key, e.status])).toEqual([[embeddedCopy.key, 'embedded']]);
    expect(result.omittedLocal.map((e) => e.key)).toEqual([localSaved.key]);
    expect(result.warnings[0]).toContain('Local One');
    const parsed = parseCompareShareLocation(result.url, data, index);
    expect(parsed.embeddedBuilds[0].originSharedId).toBe('shared:alpha');
  });

  it('warns when nothing is included and handles empty input', () => {
    const onlyLocal = buildCompareShareLink({ entries: [localSaved], origin: 'https://x.test', pathname: '/' });
    expect(onlyLocal.picks).toEqual([]);
    expect(onlyLocal.warnings.some((w) => w.includes('Local One'))).toBe(true);
    expect(onlyLocal.warnings.some((w) => /would not include any builds/i.test(w))).toBe(true);
    expect(onlyLocal.url).toBe('https://x.test/#/compare?b=');
    const empty = buildCompareShareLink({ entries: [] });
    expect(empty.picks).toEqual([]);
    expect(empty.warnings).toEqual(['No builds are selected to share.']);
    expect(empty.url).toBe('#/compare?b=');
  });

  it('omits the settings snapshot when not supplied', () => {
    const result = buildCompareShareLink({ entries: [sharedEntry], origin: 'https://x.test', pathname: '/' });
    expect(result.url).toBe('https://x.test/#/compare?b=lib:shared:alpha');
    expect(result.url).not.toContain('s=');
  });
});

describe('parseCompareShareLocation', () => {
  it('parses picks, settings and embedded builds from query, hash-router and full URLs', () => {
    const opts = sampleOptions();
    const search = buildCompareSearch([`lib:${sharedRec.id}`, 'mine:embed_0'], { settings: opts, embedded: [localSaved.build] });
    for (const input of [
      search,
      search.slice(1),
      `#/compare${search}`,
      `https://atlas.example/app/#/compare${search}`,
      `https://atlas.example/compare${search}#frag`,
    ]) {
      const parsed = parseCompareShareLocation(input, data, index);
      expect(parsed.picks).toEqual([`lib:${sharedRec.id}`, 'mine:embed_0']);
      expect(parsed.hasPicksParam).toBe(true);
      expect(parsed.hasSettingsParam).toBe(true);
      expect(parsed.settings).toEqual(opts);
      expect(parsed.embeddedBuilds.map((b) => [b.id, b.name])).toEqual([['embed_0', 'Local One']]);
      expect(parsed.hasEmbeddedParam).toBe(true);
    }
  });

  it('flags explicit empty picks and invalid settings/embedded payloads', () => {
    const empty = parseCompareShareLocation('?b=');
    expect(empty.hasPicksParam).toBe(true);
    expect(empty.picks).toEqual([]);
    expect(empty.hasSettingsParam).toBe(false);
    expect(empty.settings).toBeNull();
    expect(empty.settingsInvalid).toBe(false);

    const none = parseCompareShareLocation('');
    expect(none.hasPicksParam).toBe(false);
    expect(none.picks).toEqual([]);
    expect(none.settings).toBeNull();

    const badSettings = parseCompareShareLocation('?b=mine:build_local_1&s=not-valid-lz');
    expect(badSettings.picks).toEqual(['mine:build_local_1']);
    expect(badSettings.hasSettingsParam).toBe(true);
    expect(badSettings.settingsInvalid).toBe(true);
    expect(badSettings.settings).toBeNull();

    const badEmbedded = parseCompareShareLocation('?b=mine:embed_0&sc=not-valid-lz', data, index);
    expect(badEmbedded.embeddedBuilds).toEqual([]);
    expect(badEmbedded.embeddedFailed).toBeGreaterThan(0);
    expect(badEmbedded.hasEmbeddedParam).toBe(true);
  });

  it('accepts both mine:<id> and lib:<id> picks (including ids with colons)', () => {
    const parsed = parseCompareShareLocation('?b=mine:build_local_1,lib:shared:alpha,mine:embed_2');
    expect(parsed.picks).toEqual(['mine:build_local_1', 'lib:shared:alpha', 'mine:embed_2']);
    expect(parseCompareShareLocation('duck=1&b=lib:shared:alpha').picks).toEqual(['lib:shared:alpha']);
  });
});

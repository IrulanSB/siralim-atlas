// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import fs from 'node:fs';
import LZString from 'lz-string';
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
  clearCompareScenarioSet,
  decodeCompareEmbeddedBuilds,
  decodeCompareScenarioSet,
  decodeCompareSettings,
  encodeCompareEmbeddedBuilds,
  encodeCompareScenarioSet,
  encodeCompareSettings,
  loadCompareScenarioSet,
  parseCompareShareLocation,
  saveCompareScenarioSet,
  storageKeyForCompareScenarioSet,
} from './compareShare';
import { formatCompareKey, myBuildEntry, sharedBuildEntry, type CompareEntry, type CompareStorage } from './compare';
import {
  COMPARE_SCENARIO_SET_VERSION,
  DEFAULT_MIDGAME_PACK_ID,
  type CompareScenarioPlan,
} from './sim/compareScenarios';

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

// ---------------------------------------------------------------------------
// Scenario set (`set=`) + sessionStorage
// ---------------------------------------------------------------------------

function memorySessionStorage(): CompareStorage & { dump: () => Record<string, string> } {
  const map = new Map<string, string>();
  return {
    getItem: (key) => (map.has(key) ? map.get(key) as string : null),
    setItem: (key, value) => { map.set(key, value); },
    removeItem: (key) => { map.delete(key); },
    dump: () => Object.fromEntries(map.entries()),
  };
}

const scenarioPlan: CompareScenarioPlan = {
  version: COMPARE_SCENARIO_SET_VERSION,
  mode: 'custom',
  picks: [
    { kind: 'current' },
    { kind: 'dummy' },
    { kind: 'enemy-attack' },
    { kind: 'library', id: DEFAULT_MIDGAME_PACK_ID },
  ],
  gateDifficulty: 2,
};

describe('scenario set share parameter (set=)', () => {
  it('round-trips a scenario set through URL-safe encoding and parseCompareShareLocation', () => {
    const encoded = encodeCompareScenarioSet(scenarioPlan);
    expect(encoded.length).toBeGreaterThan(0);
    expect(encoded).not.toMatch(/[\s"{}]/);
    const decoded = decodeCompareScenarioSet(encoded, data, index);
    expect(decoded.invalid).toBe(false);
    expect(decoded.plan).toEqual(scenarioPlan);
    expect(decoded.diagnostics).toEqual([]);
    expect(encodeCompareScenarioSet(null)).toBe('');
    expect(decodeCompareScenarioSet(encodeURIComponent(encoded), data, index).plan).toEqual(scenarioPlan);

    const search = buildCompareSearch(['lib:shared:alpha'], {
      settings: sampleOptions(),
      scenarioSet: scenarioPlan,
      embedded: [],
    });
    expect(search).toContain('set=');
    const parsed = parseCompareShareLocation(search, data, index);
    expect(parsed.hasPicksParam).toBe(true);
    expect(parsed.hasSettingsParam).toBe(true);
    expect(parsed.hasScenarioSetParam).toBe(true);
    expect(parsed.scenarioSet).toEqual(scenarioPlan);
    expect(parsed.scenarioSetInvalid).toBe(false);
    expect(parsed.scenarioSetDiagnostics).toEqual([]);
  });

  it('parses set= from bare query, hash-router URL and full URL', () => {
    const encoded = encodeCompareScenarioSet(scenarioPlan);
    for (const url of [
      `?b=lib:shared:alpha&set=${encoded}`,
      `#/compare?b=lib:shared:alpha&set=${encoded}`,
      `https://example.test/app/#/compare?b=lib:shared:alpha&set=${encoded}`,
      `#b=lib:shared:alpha&set=${encoded}`,
    ]) {
      const parsed = parseCompareShareLocation(url, data, index);
      expect(parsed.picks).toEqual(['lib:shared:alpha']);
      expect(parsed.scenarioSet).toEqual(scenarioPlan);
    }
  });

  it('is carried in share links only when the settings snapshot is included', () => {
    const withSettings = buildCompareShareLink({
      entries: [sharedEntry], settings: sampleOptions(), scenarioSet: scenarioPlan,
      origin: 'https://atlas.test', pathname: '/',
    });
    expect(withSettings.url).toContain('#/compare?b=');
    expect(withSettings.url).toContain('&s=');
    expect(withSettings.url).toContain('&set=');
    expect(parseCompareShareLocation(withSettings.url, data, index).scenarioSet).toEqual(scenarioPlan);

    const withoutSettings = buildCompareShareLink({
      entries: [sharedEntry], settings: null, scenarioSet: scenarioPlan,
      origin: 'https://atlas.test', pathname: '/',
    });
    expect(withoutSettings.url).not.toContain('s=');
    expect(withoutSettings.url).not.toContain('set=');
    expect(parseCompareShareLocation(withoutSettings.url, data, index).hasScenarioSetParam).toBe(false);
    expect(parseCompareShareLocation(withoutSettings.url, data, index).scenarioSet).toBeNull();
  });

  it('legacy s= links keep the explicit scenario in settings with no scenario set param', () => {
    const legacyOpts = sampleOptions();
    const search = buildCompareSearch(['lib:shared:alpha', 'lib:shared:beta'], { settings: legacyOpts });
    const parsed = parseCompareShareLocation(search, data, index);
    expect(parsed.hasSettingsParam).toBe(true);
    expect(parsed.settings?.scenario).toBe('library');
    expect(parsed.settings?.scenarioId).toBe('some-scenario-id');
    expect(parsed.settings?.enemyLevel).toBe(105);
    expect(parsed.hasScenarioSetParam).toBe(false);
    expect(parsed.scenarioSet).toBeNull();
    expect(parsed.scenarioSetInvalid).toBe(false);
  });

  it('tolerates invalid, unknown, legacy, profile-only, duplicate and over-limit set picks with diagnostics', () => {
    const profileOnlyId = data.scenarios.scenarios.find((d) => d.statsPolicy === 'profile-only')!.id;
    const badPayload = LZStringCompress({ v: 1, mode: 'custom', gateDifficulty: 99, picks: [
      'realm', 'bogus', `library:${profileOnlyId}`, 'library:missing:nope', 'dummy', 'dummy',
      'enemy-attack', 'current', `library:${DEFAULT_MIDGAME_PACK_ID}`, 'library:gate:4080:d1',
    ] });
    const decoded = decodeCompareScenarioSet(badPayload, data, index);
    expect(decoded.invalid).toBe(false);
    expect(decoded.plan?.gateDifficulty).toBe(10);
    expect(decoded.plan?.picks.map((p) => (p.kind === 'library' ? `library:${p.id}` : p.kind))).toEqual([
      'dummy', 'enemy-attack', 'current', `library:${DEFAULT_MIDGAME_PACK_ID}`,
    ]);
    const reasons = decoded.diagnostics.map((d) => d.reason);
    expect(reasons).toEqual(expect.arrayContaining(['legacy', 'invalid', 'profileOnly', 'unavailable', 'duplicate', 'limit']));

    const parsed = parseCompareShareLocation(`?b=lib:shared:alpha&s=${encodeCompareSettings(sampleOptions())}&set=${badPayload}`, data, index);
    expect(parsed.scenarioSet?.picks.length).toBe(4);
    expect(parsed.scenarioSetDiagnostics.length).toBeGreaterThan(0);
    expect(parsed.scenarioSetInvalid).toBe(false);
  });

  it('flags undecodable or malformed scenario sets without breaking picks/settings parsing', () => {
    const bad = parseCompareShareLocation(`?b=lib:shared:alpha&s=${encodeCompareSettings(sampleOptions())}&set=not-valid-lz`, data, index);
    expect(bad.picks).toEqual(['lib:shared:alpha']);
    expect(bad.settings).toEqual(sampleOptions());
    expect(bad.hasScenarioSetParam).toBe(true);
    expect(bad.scenarioSet).toBeNull();
    expect(bad.scenarioSetInvalid).toBe(true);
    expect(bad.scenarioSetDiagnostics[0]?.reason).toBe('invalid');

    const wrongVersion = decodeCompareScenarioSet(LZStringCompress({ v: 99, mode: 'custom', picks: ['dummy'] }));
    expect(wrongVersion.plan).toBeNull();
    expect(wrongVersion.invalid).toBe(true);
    expect(decodeCompareScenarioSet('').invalid).toBe(true);
    expect(decodeCompareScenarioSet(null).invalid).toBe(true);
  });

  it('persists scenario sets per scope in sessionStorage and degrades gracefully', () => {
    expect(storageKeyForCompareScenarioSet('global')).toBe('atlas.compare.set.v1.global');
    expect(storageKeyForCompareScenarioSet('build:abc')).toBe('atlas.compare.set.v1.build:abc');
    expect(storageKeyForCompareScenarioSet('  ')).toBe('atlas.compare.set.v1.global');
    const storage = memorySessionStorage();
    saveCompareScenarioSet('build:abc', scenarioPlan, storage);
    const stored = storage.dump()['atlas.compare.set.v1.build:abc'];
    expect(JSON.parse(stored)).toEqual({
      v: 1, mode: 'custom', gateDifficulty: 2,
      picks: ['current', 'dummy', 'enemy-attack', `library:${DEFAULT_MIDGAME_PACK_ID}`],
    });
    const loaded = loadCompareScenarioSet('build:abc', storage);
    expect(loaded?.plan).toEqual(scenarioPlan);
    expect(loaded?.diagnostics).toEqual([]);
    expect(loaded?.invalid).toBe(false);
    expect(loadCompareScenarioSet('other', storage)).toBeNull();

    // Corrupt stored payload -> invalid diagnostic, never throws.
    storage.setItem('atlas.compare.set.v1.bad', '{not json');
    const bad = loadCompareScenarioSet('bad', storage);
    expect(bad?.plan).toBeNull();
    expect(bad?.invalid).toBe(true);
    expect(bad?.diagnostics[0]?.reason).toBe('invalid');

    clearCompareScenarioSet('build:abc', storage);
    expect(loadCompareScenarioSet('build:abc', storage)).toBeNull();
    // Unavailable storage -> no-ops / null.
    saveCompareScenarioSet('x', scenarioPlan, null);
    clearCompareScenarioSet('x', null);
    expect(loadCompareScenarioSet('x', null)).toBeNull();
  });
});

function LZStringCompress(value: unknown): string {
  // Mirrors encodeCompareScenarioSet but lets tests craft invalid/mixed payloads.
  return LZString.compressToEncodedURIComponent(JSON.stringify(value));
}

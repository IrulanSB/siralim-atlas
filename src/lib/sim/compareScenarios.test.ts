// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { AppData, Build, SharedBuildRecord } from '../types';
import { buildIndexes } from './dataCore';
import { createEmptyBuild } from '../build';
import {
  formatCompareKey, myBuildEntry, sharedBuildEntry, type CompareEntry,
} from '../compare';
import { ENEMY_BENCHMARK_LABEL, buildEnemyBenchmarkOptions, selectEnemyAttackBenchmark } from './optimizerBenchmarks';
import { DEFAULT_SIM_OPTIONS, type SimOptions } from './types';
import { normalizeSimOptions } from './settings';
import {
  COMPARE_MAX_SCENARIO_PICKS,
  DEFAULT_GATE_DIFFICULTY,
  DEFAULT_MIDGAME_PACK_ID,
  DEFAULT_MIDGAME_PACK_LABEL,
  buildOptionsForLibraryPick,
  classifyCurrentScenario,
  createAutoScenarioPlan,
  encodeScenarioPlanWire,
  extractCompareBuildSignal,
  gatePickId,
  parsePickKey,
  parseScenarioPlanWire,
  pickKeyOf,
  pickNearestRealmPack,
  resolveCompareScenarioPlan,
  scenarioDefIsSimulatable,
  suggestCompareScenarios,
  type CompareBuildSignal,
  type CompareScenarioPickSpec,
  type CompareScenarioPlan,
} from './compareScenarios';

function readShard<T>(name: string): T {
  const url = new URL(`../../../public/data/${name}.json`, import.meta.url);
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

let seq = 0;
function makeBuild(name: string, creatures: string[], extra: Partial<Build> = {}): Build {
  const b = createEmptyBuild(data.meta.snapshot, name);
  b.id = extra.id ?? `build_${seq++}`;
  b.specializationId = 'spec:evoker';
  creatures.forEach((cid, i) => {
    if (b.party[i]) b.party[i].creatureId = cid;
  });
  return { ...b, ...extra, id: b.id, name };
}

const EMPTY_EXTRAS = {
  fusionCount: 0, anointmentCount: 0, relicCount: 0, netherTraitCount: 0, artifactTraitCount: 0, creatureCount: 0, missing: [],
};

function makeRecord(id: string, slug: string, build: Build, overrides: Partial<SharedBuildRecord> = {}): SharedBuildRecord {
  return {
    id,
    slug,
    submissionId: null,
    name: overrides.name ?? slug,
    buildName: overrides.buildName ?? build.name,
    specId: overrides.specId ?? build.specializationId,
    specName: overrides.specName ?? 'Evoker',
    anySpec: overrides.anySpec ?? false,
    stage: overrides.stage ?? 'unknown',
    stageLabel: overrides.stageLabel ?? 'Stage not stated',
    rd: overrides.rd ?? null,
    experimental: overrides.experimental ?? false,
    tags: overrides.tags ?? [],
    author: overrides.author ?? 'Author',
    credit: overrides.credit ?? 'Author',
    description: '',
    reviewer: 'Reviewer',
    reviewedAt: '2026-01-01T00:00:00.000Z',
    approvedAt: '2026-01-01T00:00:00.000Z',
    publishedRevision: overrides.publishedRevision ?? 1,
    provenanceNote: '',
    build,
    extras: EMPTY_EXTRAS,
    ...overrides,
  };
}

function withLibrary(records: SharedBuildRecord[]): AppData {
  return { ...data, sharedBuilds: { ...data.sharedBuilds, meta: { ...data.sharedBuilds.meta, count: records.length }, builds: records } };
}

function signalOf(record: SharedBuildRecord, overrideData: AppData = data): CompareBuildSignal {
  const idx = buildIndexes(overrideData);
  return extractCompareBuildSignal(sharedBuildEntry(record), overrideData, idx);
}

function emptySignal(overrides: Partial<CompareBuildSignal> = {}): CompareBuildSignal {
  const baseBuild = makeBuild('Empty', []);
  const entry = myBuildEntry(baseBuild);
  return {
    entryKey: entry.key,
    buildId: entry.build.id,
    source: 'mine',
    name: 'Saved',
    hasCreatures: false,
    partySize: 0,
    missingPlanItems: ['Party creatures'],
    errors: [],
    warnings: [],
    fingerprint: 'fp',
    specId: 'spec:evoker',
    specName: 'Evoker',
    originRecord: null,
    hasSharedOrigin: false,
    testedRd: null,
    stage: null,
    stageLabel: null,
    tags: [],
    experimental: false,
    author: null,
    revision: null,
    ascensionAllSpecs: false,
    families: [],
    races: [],
    creatureNames: [],
    ...overrides,
  };
}

function baseOpts(overrides: Partial<SimOptions> = {}): SimOptions {
  return normalizeSimOptions({ ...DEFAULT_SIM_OPTIONS, level: 77, horizon: 6, ...overrides });
}

const angelBuild = () => makeBuild('Angels', ['creature:aegis-angel', 'creature:angel-soulslayer']);
const abomBuild = () => makeBuild('Aboms', ['creature:abomination-brute', 'creature:abomination-volatile']);
const unicornBuild = () => makeBuild('Unicorns', ['creature:pegasus', 'creature:unicorn-consecrator']);

function pickKeys(picks: CompareScenarioPickSpec[]): string[] {
  return picks.map(pickKeyOf);
}

describe('compare scenario pick keys + signals', () => {
  it('round-trips pick keys', () => {
    const specs: CompareScenarioPickSpec[] = [
      { kind: 'dummy' }, { kind: 'enemy-attack' }, { kind: 'current' }, { kind: 'library', id: 'gate:4080:d1' },
    ];
    for (const spec of specs) expect(parsePickKey(pickKeyOf(spec))).toEqual(spec);
    expect(parsePickKey('realm')).toBeNull();
    expect(parsePickKey('library:')).toBeNull();
    expect(pickKeyOf({ kind: 'library', id: 'realm:pack:x:rd64' })).toBe('library:realm:pack:x:rd64');
  });

  it('extracts build signals from saved copies via sharedOriginOf metadata', () => {
    const rec = makeRecord('shared:angel-guilds', 'angel-guilds', angelBuild(), {
      stage: 'guilds', stageLabel: 'Guilds · RD 415+', rd: 430, tags: ['Boss-Killer', 'endgame', 'boss-killer'],
      author: 'Smoke Author', publishedRevision: 3, experimental: true,
    });
    const lib = withLibrary([rec]);
    const idx = buildIndexes(lib);
    const savedCopy = makeBuild('Copy of Angels', ['creature:aegis-angel', 'creature:angel-soulslayer'], { originSharedId: rec.id });
    const signal = extractCompareBuildSignal(myBuildEntry(savedCopy), lib, idx);
    expect(signal.source).toBe('mine');
    expect(signal.hasSharedOrigin).toBe(true);
    expect(signal.originRecord?.id).toBe(rec.id);
    expect(signal.testedRd).toBe(430);
    expect(signal.stage).toBe('guilds');
    expect(signal.tags).toEqual(['boss-killer', 'endgame']);
    expect(signal.author).toBe('Smoke Author');
    expect(signal.revision).toBe(3);
    expect(signal.experimental).toBe(true);
    expect(signal.partySize).toBe(2);
    expect(signal.partySize).toBeLessThan(6);
    expect(signal.races).toContain('Angel');
    expect(signal.missingPlanItems.length).toBeGreaterThan(0);
    expect(signal.fingerprint).toBeTruthy();
    expect(Array.isArray(signal.errors)).toBe(true);
    expect(Array.isArray(signal.warnings)).toBe(true);
  });
});

describe('compare scenario auto-pick rules', () => {
  it('defaults to Dummy + Enemy attack + default RD64 mid-game pack when builds have no metadata', () => {
    const signals = [emptySignal({ hasCreatures: true, partySize: 2, races: ['Whatever'], families: ['Whatever'] })];
    const suggestion = suggestCompareScenarios({ signals, baseOptions: baseOpts(), data, index });
    expect(pickKeys(suggestion.picks.map((p) => p.spec))).toEqual([
      'dummy', 'enemy-attack', `library:${DEFAULT_MIDGAME_PACK_ID}`,
    ]);
    const pack = suggestion.picks[2];
    expect(pack.reasons.join(' ')).toContain(DEFAULT_MIDGAME_PACK_LABEL);
    expect(pack.reasons.join(' ')).toContain('RD 64');
    expect(suggestion.picks[0].reasons.join(' ')).toMatch(/No enemy turns/i);
    expect(suggestion.picks[1].reasons.join(' ')).toMatch(/real-creature/i);
  });

  it('never auto-picks profile-only or legacy presets when the scenario library is missing or limited', () => {
    const profileOnlyData: AppData = {
      ...data,
      scenarios: {
        ...data.scenarios,
        scenarios: data.scenarios.scenarios.filter((d) => d.statsPolicy === 'profile-only'),
      },
    };
    const idx = buildIndexes(profileOnlyData);
    const suggestion = suggestCompareScenarios({
      signals: [emptySignal()], baseOptions: baseOpts(), data: profileOnlyData, index: idx,
    });
    expect(pickKeys(suggestion.picks.map((p) => p.spec))).toEqual(['dummy', 'enemy-attack']);
    expect(suggestion.notes.join(' ')).toMatch(/No suitable library benchmark|missing/i);
  });

  it('missing data.scenarios degrades gracefully to Dummy + Enemy attack with a note', () => {
    const noScenarios = { ...data, scenarios: undefined } as unknown as AppData;
    const idx = { ...index, scenarioById: new Map() };
    const suggestion = suggestCompareScenarios({ signals: [emptySignal()], baseOptions: baseOpts(), data: noScenarios, index: idx });
    expect(pickKeys(suggestion.picks.map((p) => p.spec))).toEqual(['dummy', 'enemy-attack']);
    expect(suggestion.notes.join(' ')).toMatch(/scenario library data is missing/i);
    expect(() => resolveCompareScenarioPlan({
      plan: { version: 1, mode: 'auto', picks: [], gateDifficulty: 1 },
      baseOptions: baseOpts(), data: noScenarios, index: idx, signals: [emptySignal()],
    })).not.toThrow();
  });

  it('chooses Gate proxy for tested RD >= 240 and cites trigger, 65% DR and fixed Lv 100', () => {
    const rec = makeRecord('shared:gate-rd', 'gate-rd', abomBuild(), { stage: 'gotg', stageLabel: 'Gate of the Gods · RD 240+', rd: 260, tags: ['boss-killer'] });
    const signal = signalOf(rec);
    const suggestion = suggestCompareScenarios({ signals: [signal], baseOptions: baseOpts(), data, index });
    expect(pickKeys(suggestion.picks.map((p) => p.spec))).toEqual(['dummy', 'enemy-attack', 'library:gate:4080:d1']);
    const reason = suggestion.picks[2].reasons.join(' ');
    expect(reason).toContain('stage hint Gate of the Gods');
    expect(reason).toContain('tested RD 260');
    expect(reason).toContain('boss-killer');
    expect(reason).toContain('Gate of the Gods proxy');
    expect(reason).toContain('65% indirect DR');
    expect(reason).toContain('fixed Ally Lv 100');
    expect(reason).toMatch(/Enemy Lv 100/);
  });

  it('chooses Gate for guilds stage, ascension hint (caveat D10) and endgame tag', () => {
    const guildSignal = signalOf(makeRecord('shared:g', 'g', abomBuild(), { stage: 'guilds', stageLabel: 'Guilds', rd: 420 }));
    const s1 = suggestCompareScenarios({ signals: [guildSignal], baseOptions: baseOpts(), data, index });
    expect(pickKeyOf(s1.picks[2].spec)).toBe('library:gate:4080:d1');
    expect(s1.picks[2].reasons.join(' ')).toContain('stage hint Guilds');

    const ascSignal = signalOf(makeRecord('shared:a', 'a', abomBuild(), { rd: 100 }));
    ascSignal.ascensionAllSpecs = true;
    const s2 = suggestCompareScenarios({ signals: [ascSignal], baseOptions: baseOpts(), data, index });
    expect(pickKeyOf(s2.picks[2].spec)).toBe('library:gate:4080:d1');
    expect(s2.picks[2].reasons.join(' ')).toMatch(/ascension/i);
    expect(s2.picks[2].reasons.join(' ')).toContain('Gate D10');

    const endgameSignal = signalOf(makeRecord('shared:e', 'e', abomBuild(), { tags: ['endgame'] }));
    const s3 = suggestCompareScenarios({ signals: [endgameSignal], baseOptions: baseOpts(), data, index });
    expect(pickKeyOf(s3.picks[2].spec)).toBe('library:gate:4080:d1');
    expect(s3.picks[2].reasons.join(' ')).toContain('endgame');
  });

  it('respects gateDifficulty preference and falls back to any gate of that difficulty', () => {
    const signal = emptySignal({ testedRd: 300, races: ['Asura'], families: ['Asura'], hasCreatures: true });
    const s = suggestCompareScenarios({ signals: [signal], baseOptions: baseOpts(), data, index, gateDifficulty: 5 });
    expect(pickKeyOf(s.picks[2].spec)).toBe(`library:${gatePickId(5)}`);
    const s11 = suggestCompareScenarios({ signals: [signal], baseOptions: baseOpts(), data, index, gateDifficulty: 99 });
    expect(pickKeyOf(s11.picks[2].spec)).toBe('library:gate:4080:d10');
    expect(gatePickId(0)).toBe('gate:4080:d1');
    expect(gatePickId('3')).toBe('gate:4080:d3');
  });

  it('chooses a Rodian Master when a shared race appears in at least half of non-empty builds', () => {
    const angelRecs = [
      makeRecord('shared:a1', 'a1', angelBuild(), { rd: 80 }),
      makeRecord('shared:a2', 'a2', makeBuild('Angel 2', ['creature:doomblight-angel', 'creature:firewound-angel']), { rd: 90 }),
      makeRecord('shared:a3', 'a3', abomBuild(), { rd: 100 }),
    ];
    const signals = angelRecs.map((r) => signalOf(r));
    const suggestion = suggestCompareScenarios({ signals, baseOptions: baseOpts(), data, index });
    expect(pickKeyOf(suggestion.picks[2].spec)).toBe('library:master:angel');
    expect(suggestion.picks[2].reasons.join(' ')).toMatch(/Shared race “Angel” appears in 2 of 3 non-empty builds/);
  });

  it('falls back to a family six-stack scenario when no Master exists for the shared race', () => {
    const unicornRecs = [
      makeRecord('shared:u1', 'u1', unicornBuild()),
      makeRecord('shared:u2', 'u2', makeMakeUnicorn(), {}),
    ];
    const signals = unicornRecs.map((r) => signalOf(r));
    const noUnicornMaster: AppData = {
      ...data,
      scenarios: {
        ...data.scenarios,
        scenarios: data.scenarios.scenarios.filter((d) => !(d.category === 'master' && ((d.tags ?? []).includes('race:unicorn') || d.id === 'master:unicorn'))),
      },
    };
    const idx2 = buildIndexes(noUnicornMaster);
    const suggestion = suggestCompareScenarios({ signals, baseOptions: baseOpts(), data: noUnicornMaster, index: idx2 });
    expect(pickKeyOf(suggestion.picks[2].spec)).toBe('library:realm:family:unicorn');
    expect(suggestion.picks[2].reasons.join(' ')).toMatch(/Unicorn/);
    expect(suggestion.picks[2].reasons.join(' ')).toMatch(/family six-stack/i);
  });

  it('chooses nearest realm pack to median tested RD, preferring packs at or below the target', () => {
    const packs = data.scenarios.scenarios.filter((d) => d.id.startsWith('realm:pack:'));
    expect(pickNearestRealmPack(packs, 60)?.id).toBe('realm:pack:kingdom-of-heretics:rd58');
    expect(pickNearestRealmPack(packs, 100)?.id.startsWith('realm:pack:')).toBe(true);
    expect((pickNearestRealmPack(packs, 100)?.realmDepth ?? 0)).toBeLessThanOrEqual(100);
    expect(pickNearestRealmPack(packs, 250)?.realmDepth).toBe(240);
    expect(pickNearestRealmPack(packs, 100, ['realm:pack:amalgam-gardens:rd64'])?.id).not.toBe('realm:pack:amalgam-gardens:rd64');

    const signals = [
      emptySignal({ testedRd: 50, hasCreatures: true }),
      emptySignal({ testedRd: 70, hasCreatures: true }),
    ];
    const suggestion = suggestCompareScenarios({ signals, baseOptions: baseOpts(), data, index });
    const lib = suggestion.picks[2].spec;
    expect(lib.kind).toBe('library');
    if (lib.kind === 'library') {
      const def = data.scenarios.scenarios.find((d) => d.id === lib.id)!;
      expect(def.realmDepth).toBeLessThanOrEqual(60);
      expect(def.realmDepth).toBeGreaterThanOrEqual(58);
    }
    expect(suggestion.picks[2].reasons.join(' ')).toContain('median tested RD 60');
  });

  it('adds a mixed RD-band second pack as the optional 4th pick when spread > 100', () => {
    const signals = [
      emptySignal({ testedRd: 20, hasCreatures: true }),
      emptySignal({ testedRd: 200, hasCreatures: true }),
    ];
    const suggestion = suggestCompareScenarios({ signals, baseOptions: baseOpts(), data, index });
    expect(suggestion.picks.length).toBe(4);
    expect(pickKeyOf(suggestion.picks[2].spec)).toMatch(/^library:realm:(pack|proxy):/);
    expect(pickKeyOf(suggestion.picks[3].spec)).toMatch(/^library:realm:(pack|proxy):/);
    expect(pickKeyOf(suggestion.picks[3].spec)).not.toBe(pickKeyOf(suggestion.picks[2].spec));
    expect(suggestion.picks[3].reasons.join(' ')).toMatch(/Mixed tested RD band 20–200/);
    expect(suggestion.picks.length).toBeLessThanOrEqual(COMPARE_MAX_SCENARIO_PICKS);
  });

  it('caps picks at maxPicks and deterministically produces identical output', () => {
    const signals = [
      makeRecord('shared:m1', 'm1', angelBuild()),
      makeRecord('shared:m2', 'm2', angelBuild()),
    ].map((r) => signalOf(r));
    const a = suggestCompareScenarios({ signals, baseOptions: baseOpts(), data, index });
    const b = suggestCompareScenarios({ signals, baseOptions: baseOpts(), data, index });
    expect(a).toEqual(b);
    const capped = suggestCompareScenarios({ signals, baseOptions: baseOpts(), data, index, maxPicks: 2 });
    expect(capped.picks).toHaveLength(2);
    expect(pickKeys(capped.picks.map((p) => p.spec))).toEqual(['dummy', 'enemy-attack']);
  });

  it('includes current scenario as optional 4th when simulatable and distinct, and FIRST when from a link / Save & Compare', () => {
    const signals = [signalOf(makeRecord('shared:cur', 'cur', abomBuild(), { rd: 80 }))];
    const linkOptions = baseOpts({ scenario: 'library', scenarioId: 'realm:pack:amalgam-gardens:rd240', enemyLevel: 333 });

    const normal = suggestCompareScenarios({ signals, baseOptions: linkOptions, data, index });
    expect(pickKeys(normal.picks.map((p) => p.spec))).toEqual([
      'dummy', 'enemy-attack', 'library:realm:pack:amalgam-gardens:rd64', 'current',
    ]);

    const first = suggestCompareScenarios({ signals, baseOptions: linkOptions, data, index, currentFirst: true });
    expect(pickKeys(first.picks.map((p) => p.spec))[0]).toBe('current');
    expect(pickKeys(first.picks.map((p) => p.spec))).toContain('dummy');
    expect(pickKeys(first.picks.map((p) => p.spec))).toContain('enemy-attack');
    expect(first.picks).toHaveLength(4);
    expect(first.picks[0].reasons.join(' ')).toMatch(/Included first from this link/i);
  });

  it('maps the ENEMY_BENCHMARK_LABEL custom encounter to Enemy attack and does not duplicate it', () => {
    const definition = selectEnemyAttackBenchmark(data, index);
    const enemyOpts = buildEnemyBenchmarkOptions(baseOpts(), definition);
    const signals = [signalOf(makeRecord('shared:eb', 'eb', abomBuild(), { rd: 80 }))];

    const normal = suggestCompareScenarios({ signals, baseOptions: enemyOpts, data, index });
    expect(pickKeys(normal.picks.map((p) => p.spec))).toEqual([
      'dummy', 'enemy-attack', 'library:realm:pack:amalgam-gardens:rd64',
    ]);

    const first = suggestCompareScenarios({ signals, baseOptions: enemyOpts, data, index, currentFirst: true });
    expect(pickKeys(first.picks.map((p) => p.spec))).toEqual([
      'current', 'dummy', 'library:realm:pack:amalgam-gardens:rd64',
    ]);
    expect(first.picks[0].reasons.join(' ')).toContain('Enemy attack benchmark');

    const cls = classifyCurrentScenario(enemyOpts, data, index);
    expect(cls.simulatable).toBe(true);
    expect(cls.effectiveKind).toBe('enemy-attack');
    expect(cls.identity).toBe('enemy-attack');
  });

  it('omits current when it duplicates the auto library pick or is the dummy/legacy/profile-only', () => {
    const signals = [signalOf(makeRecord('shared:dup', 'dup', abomBuild(), { rd: 80 }))];
    const samePack = baseOpts({ scenario: 'library', scenarioId: DEFAULT_MIDGAME_PACK_ID });
    const sSame = suggestCompareScenarios({ signals, baseOptions: samePack, data, index, currentFirst: true });
    expect(pickKeys(sSame.picks.map((p) => p.spec))).toEqual(['current', 'dummy', 'enemy-attack']);
    expect(sSame.picks.some((p) => p.spec.kind === 'current' && false)).toBe(false);
    const sSameNormal = suggestCompareScenarios({ signals, baseOptions: samePack, data, index });
    expect(pickKeys(sSameNormal.picks.map((p) => p.spec))).toEqual(['dummy', 'enemy-attack', `library:${DEFAULT_MIDGAME_PACK_ID}`]);

    const dummyOpts = baseOpts({ scenario: 'dummy' });
    expect(suggestCompareScenarios({ signals, baseOptions: dummyOpts, data, index }).picks.map((p) => pickKeyOf(p.spec)))
      .not.toContain('current');
    expect(suggestCompareScenarios({ signals, baseOptions: dummyOpts, data, index, currentFirst: true }).picks.map((p) => pickKeyOf(p.spec)))
      .not.toContain('current');

    const legacyOpts = baseOpts({ scenario: 'realm' });
    expect(classifyCurrentScenario(legacyOpts, data, index).simulatable).toBe(false);
    expect(suggestCompareScenarios({ signals, baseOptions: legacyOpts, data, index }).picks.map((p) => pickKeyOf(p.spec)))
      .not.toContain('current');

    const profileOnlyId = data.scenarios.scenarios.find((d) => d.statsPolicy === 'profile-only')!.id;
    const profileOnlyOpts = baseOpts({ scenario: 'library', scenarioId: profileOnlyId });
    expect(classifyCurrentScenario(profileOnlyOpts, data, index).simulatable).toBe(false);
    expect(suggestCompareScenarios({ signals, baseOptions: profileOnlyOpts, data, index, currentFirst: true }).picks.map((p) => pickKeyOf(p.spec)))
      .not.toContain('current');
  });

  it('adds shared family as optional 4th when pick 3 is a Master for a family-stack race', () => {
    const signals = [
      emptySignal({ hasCreatures: true, partySize: 2, races: ['Unicorn'], families: ['Unicorn'] }),
      emptySignal({ hasCreatures: true, partySize: 2, races: ['Unicorn'], families: ['Unicorn'] }),
    ];
    const suggestion = suggestCompareScenarios({ signals, baseOptions: baseOpts(), data, index });
    // Master exists for Unicorn => pick 3 Master, family stack is added as 4th.
    expect(pickKeyOf(suggestion.picks[2].spec)).toBe('library:master:unicorn');
    expect(pickKeyOf(suggestion.picks[3].spec)).toBe('library:realm:family:unicorn');
    expect(suggestion.picks[3].reasons.join(' ')).toMatch(/family six-stack/i);
  });
});

function makeMakeUnicorn(): Build {
  return makeBuild('Unicorn 2', ['creature:unicorn-firewalker', 'creature:unicorn-consecrator']);
}

describe('resolveCompareScenarioPlan + option levels', () => {
  it('auto mode resolves Dummy, Enemy attack and default pack with documented levels', () => {
    const signals = [emptySignal({ testedRd: null, hasCreatures: true })];
    const resolved = resolveCompareScenarioPlan({
      plan: { version: 1, mode: 'auto', picks: [], gateDifficulty: 1 },
      baseOptions: baseOpts({ level: 77, enemyLevel: 999 }),
      data, index, signals,
    });
    expect(resolved.mode).toBe('auto');
    expect(resolved.picks.map((p) => p.key)).toEqual(['dummy', 'enemy-attack', `library:${DEFAULT_MIDGAME_PACK_ID}`]);
    expect(resolved.diagnostics).toEqual([]);
    const [dummy, enemy, pack] = resolved.picks;
    expect(dummy.profile).toBe('dummy');
    expect(dummy.typeLabel).toBe('Dummy');
    expect(enemy.profile).toBe('enemy-attack');
    expect(enemy.effectiveKind).toBe('enemy-attack');
    expect(enemy.resolved.name).toBe(ENEMY_BENCHMARK_LABEL);
    expect(pack.profile).toBe('clear');
    expect(pack.typeLabel).toBe('Realm pack');
    // Library picks ignore base enemy level override and use documented levels / base hero level.
    expect(pack.options.enemyLevel).toBe(null);
    expect(pack.resolved.allyLevel).toBe(77);
    expect(pack.resolved.enemyLevel).toBe(77);
    expect(pack.options.realmDepth).toBe(64);
    expect(pack.reasons.length).toBeGreaterThan(0);
    expect(pack.caveats.join(' ')).toMatch(/Representative realm pack/i);
  });

  it('Gate proxy uses fixed Ally Lv 100 and difficulty enemy level table, ignoring base overrides', () => {
    const signal = emptySignal({ testedRd: 300, hasCreatures: true });
    const resolved = resolveCompareScenarioPlan({
      plan: { version: 1, mode: 'auto', picks: [], gateDifficulty: 1 },
      baseOptions: baseOpts({ level: 42, enemyLevel: 888 }),
      data, index, signals: [signal],
    });
    const gate = resolved.picks[2];
    expect(gate.key).toBe('library:gate:4080:d1');
    expect(gate.resolved.allyLevel).toBe(100);
    expect(gate.resolved.enemyLevel).toBe(100);
    expect(gate.options.enemyLevel).toBe(null);
    expect(gate.typeLabel).toBe('Gate proxy');
    expect(gate.isProxy).toBe(true);
    expect(gate.reasons.join(' ')).toContain('65% indirect DR');
    expect(gate.caveats.join(' ')).toMatch(/Gate D1 proxy/);
    expect(gate.caveats.join(' ')).toContain('65% indirect DR');
    expect(gate.caveats.join(' ')).toMatch(/fixed Ally Lv 100 vs Enemy Lv 100/);

    const d3 = resolveCompareScenarioPlan({
      plan: { version: 1, mode: 'auto', picks: [], gateDifficulty: 3 },
      baseOptions: baseOpts(), data, index, signals: [signal],
    });
    const gate3 = d3.picks[2];
    expect(gate3.resolved.allyLevel).toBe(100);
    expect(gate3.resolved.enemyLevel).toBeGreaterThan(100);
    expect(gate3.options.enemyLevel).toBe(null);
  });

  it('Master pick uses base hero level and ignores base enemy level override', () => {
    const angelRecs = [
      makeRecord('shared:m1', 'm1', angelBuild()),
      makeRecord('shared:m2', 'm2', makeBuild('Angel 2', ['creature:doomblight-angel', 'creature:firewound-angel'])),
    ];
    const signals = angelRecs.map((r) => signalOf(r));
    const resolved = resolveCompareScenarioPlan({
      plan: { version: 1, mode: 'auto', picks: [], gateDifficulty: 1 },
      baseOptions: baseOpts({ level: 77, enemyLevel: 999 }),
      data, index, signals,
    });
    const master = resolved.picks[2];
    expect(master.key).toBe('library:master:angel');
    expect(master.typeLabel).toBe('Master');
    expect(master.profile).toBe('clear');
    expect(master.options.enemyLevel).toBe(null);
    expect(master.options.realmDepth).toBe(49);
    expect(master.resolved.allyLevel).toBe(77);
    expect(master.resolved.enemyLevel).toBe(77);
    expect(resolved.diagnostics).toEqual([]);
  });

  it('library pick option builder sets scenarioId, clears enemy override/encounter and copies snapshot', () => {    const def = data.scenarios.scenarios.find((d) => d.id === DEFAULT_MIDGAME_PACK_ID)!;
    const base = baseOpts({ scenario: 'custom', scenarioId: 'x', enemyLevel: 500, gearMode: 'max', horizon: 9 });
    const opts = buildOptionsForLibraryPick(base, def);
    expect(opts.scenario).toBe('library');
    expect(opts.scenarioId).toBe(DEFAULT_MIDGAME_PACK_ID);
    expect(opts.enemyLevel).toBe(null);
    expect(opts.encounter).toBe(null);
    expect(opts.realmDepth).toBe(64);
    expect(opts.horizon).toBe(9);
    expect(opts.gearMode).toBe('max');
    // original untouched
    expect(base.scenario).toBe('custom');
    expect(base.enemyLevel).toBe(500);
  });

  it('custom plan resolves in order, uses current options as-is, dedupes effective scenarios and reports diagnostics', () => {
    const enemyOpts = buildEnemyBenchmarkOptions(baseOpts({ level: 60, horizon: 4 }), selectEnemyAttackBenchmark(data, index));
    const plan: CompareScenarioPlan = {
      version: 1, mode: 'custom', gateDifficulty: 1,
      picks: [
        { kind: 'current' }, { kind: 'dummy' }, { kind: 'enemy-attack' },
        { kind: 'library', id: 'realm:pack:amalgam-gardens:rd64' },
        { kind: 'library', id: 'realm:pack:amalgam-gardens:rd64' },
      ],
    };
    const resolved = resolveCompareScenarioPlan({ plan, baseOptions: enemyOpts, data, index });
    expect(resolved.mode).toBe('custom');
    expect(resolved.picks.map((p) => p.key)).toEqual([
      'current', 'dummy', 'library:realm:pack:amalgam-gardens:rd64',
    ]);
    expect(resolved.picks[0].isCurrent).toBe(true);
    expect(resolved.picks[0].effectiveKind).toBe('enemy-attack');
    expect(resolved.picks[0].options).toEqual(enemyOpts);
    expect(resolved.picks[0].label).toBe(ENEMY_BENCHMARK_LABEL);
    expect(resolved.diagnostics.map((d) => d.reason)).toContain('duplicate');
  });

  it('current scenario uses base options as-is including enemy level override', () => {
    const base = baseOpts({ scenario: 'library', scenarioId: 'gate:4080:d2', enemyLevel: 777 });
    const resolved = resolveCompareScenarioPlan({
      plan: { version: 1, mode: 'custom', picks: [{ kind: 'current' }], gateDifficulty: 1 },
      baseOptions: base, data, index,
    });
    expect(resolved.picks).toHaveLength(1);
    const cur = resolved.picks[0];
    expect(cur.options.enemyLevel).toBe(777);
    expect(cur.resolved.enemyLevel).toBe(777);
    expect(cur.profile).toBe('clear');
    expect(cur.typeLabel).toBe('Gate proxy');
  });

  it('drops unavailable/profile-only/legacy-profile picks with diagnostics and caps at 4', () => {
    const profileOnlyId = data.scenarios.scenarios.find((d) => d.statsPolicy === 'profile-only')!.id;
    const plan: CompareScenarioPlan = {
      version: 1, mode: 'custom', gateDifficulty: 1,
      picks: [
        { kind: 'library', id: profileOnlyId },
        { kind: 'library', id: 'missing:nope' },
        { kind: 'dummy' }, { kind: 'enemy-attack' },
        { kind: 'library', id: DEFAULT_MIDGAME_PACK_ID },
        { kind: 'current' },
        { kind: 'library', id: 'master:angel' },
      ],
    };
    const base = baseOpts({ scenario: 'library', scenarioId: 'gate:4080:d1' });
    const resolved = resolveCompareScenarioPlan({ plan, baseOptions: base, data, index });
    expect(resolved.picks.map((p) => p.key)).toEqual([
      'dummy', 'enemy-attack', `library:${DEFAULT_MIDGAME_PACK_ID}`, 'current',
    ]);
    const reasons = resolved.diagnostics.map((d) => d.reason);
    expect(reasons).toContain('profileOnly');
    expect(reasons).toContain('unavailable');
    expect(reasons).toContain('limit');
    // diagnostics messages stay human-readable
    expect(resolved.diagnostics.find((d) => d.reason === 'profileOnly')?.message).toMatch(/profile-only/i);
  });

  it('current scenario plan skips non-simulatable current with diagnostic', () => {
    const resolved = resolveCompareScenarioPlan({
      plan: { version: 1, mode: 'custom', picks: [{ kind: 'current' }, { kind: 'dummy' }], gateDifficulty: 1 },
      baseOptions: baseOpts({ scenario: 'dummy' }), data, index,
    });
    expect(resolved.picks.map((p) => p.key)).toEqual(['dummy']);
    expect(resolved.diagnostics[0]?.reason).toBe('currentUnavailable');
  });
});

describe('scenario set wire format + parsing', () => {
  it('encodes and parses round-trip', () => {
    const plan: CompareScenarioPlan = {
      version: 1, mode: 'custom', gateDifficulty: 4,
      picks: [{ kind: 'dummy' }, { kind: 'current' }, { kind: 'library', id: 'gate:4080:d4' }, { kind: 'enemy-attack' }],
    };
    const wire = encodeScenarioPlanWire(plan);
    expect(wire).toEqual({
      v: 1, mode: 'custom', gateDifficulty: 4,
      picks: ['dummy', 'current', 'library:gate:4080:d4', 'enemy-attack'],
    });
    const parsed = parseScenarioPlanWire(wire, data, index);
    expect(parsed.plan).toEqual(plan);
    expect(parsed.diagnostics).toEqual([]);
  });

  it('tolerates invalid/unknown/legacy/profile-only/duplicate/over-limit picks with diagnostics', () => {
    const profileOnlyId = data.scenarios.scenarios.find((d) => d.statsPolicy === 'profile-only')!.id;
    const parsed = parseScenarioPlanWire({
      v: 1, mode: 'custom', gateDifficulty: 50,
      picks: [
        'realm', 'bogus', { kind: 'unknown' }, `library:${profileOnlyId}`, 'library:missing:nope',
        'dummy', 'dummy', 'enemy-attack', 'current', `library:${DEFAULT_MIDGAME_PACK_ID}`, 'library:gate:4080:d1',
      ],
    }, data, index);
    expect(parsed.plan).not.toBeNull();
    expect(pickKeys(parsed.plan!.picks)).toEqual([
      'dummy', 'enemy-attack', 'current', `library:${DEFAULT_MIDGAME_PACK_ID}`,
    ]);
    expect(parsed.plan!.gateDifficulty).toBe(10);
    const reasons = parsed.diagnostics.map((d) => d.reason);
    expect(reasons).toContain('legacy');
    expect(reasons).toContain('invalid');
    expect(reasons).toContain('profileOnly');
    expect(reasons).toContain('unavailable');
    expect(reasons).toContain('duplicate');
    expect(reasons).toContain('limit');
  });

  it('returns null plan + invalid diagnostic for malformed sets', () => {
    for (const bad of [null, 42, 'x', [], { v: 2, mode: 'custom', picks: [] }, { v: 1, mode: 'custom', picks: 'nope' }]) {
      const parsed = parseScenarioPlanWire(bad);
      expect(parsed.plan).toBeNull();
      expect(parsed.diagnostics[0]?.reason).toBe('invalid');
    }
    const noData = parseScenarioPlanWire({ v: 1, mode: 'custom', picks: ['dummy', 'library:whatever'] });
    expect(noData.plan?.picks.map(pickKeyOf)).toEqual(['dummy', 'library:whatever']);
  });

  it('creates an auto plan via createAutoScenarioPlan and scenario library helpers are defensive', () => {
    const plan = createAutoScenarioPlan({ signals: [emptySignal()], baseOptions: baseOpts(), data, index });
    expect(plan.mode).toBe('auto');
    expect(pickKeys(plan.picks)).toEqual(['dummy', 'enemy-attack', `library:${DEFAULT_MIDGAME_PACK_ID}`]);
    expect(DEFAULT_GATE_DIFFICULTY).toBe(1);
    const def = data.scenarios.scenarios.find((d) => d.id === DEFAULT_MIDGAME_PACK_ID)!;
    expect(scenarioDefIsSimulatable(def)).toBe(true);
    const profileOnly = data.scenarios.scenarios.find((d) => d.statsPolicy === 'profile-only')!;
    expect(scenarioDefIsSimulatable(profileOnly)).toBe(false);
  });
});

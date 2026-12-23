// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { AppData, Build } from '../types';
import { buildIndexes } from './dataCore';
import { evaluateQuick } from './evaluate';
import {
  buildScenarioFit,
  deriveBuildPartyMix,
  inferBuildReadiness,
  pickContextScenarios,
  resolveBuildContext,
  scenarioMatchChangeHint,
} from './buildContext';
import {
  benchmarkLadderScenarioIds,
  buildBenchmarkLadder,
  nearestAnchorDepth,
} from './benchmarkLadder';
import {
  getBossCoverage,
  getScenarioChartData,
  getScenarioCoverage,
  getScenarioDepthBands,
  queryScenarios,
} from './scenarioCoverage';
import { describeScenario, resolveSimScenario } from './scenarios';
import { extractCompareBuildSignal, pickKeyOf, suggestCompareScenarios } from './compareScenarios';
import { myBuildEntry } from '../compare';
import { normalizeSimOptions } from './settings';
import { DEFAULT_SIM_OPTIONS, type SimOptions } from './types';
// @ts-ignore -- plain Node ESM fixture module (tutorial seed builds).
import { seedBuilds } from '../../../scripts/tutorial/seed.mjs';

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
const builds = seedBuilds() as Array<Build & { id: string }>;
const endgameBuild = builds.find((b) => b.id === 'demo_hk_end')!;
const midBuild = builds.find((b) => b.id === 'demo_hk_mid')!;

function baseOpts(overrides: Partial<SimOptions> = {}): SimOptions {
  return normalizeSimOptions({ ...DEFAULT_SIM_OPTIONS, level: 100, horizon: 3, ...overrides });
}

describe('build context + context-aware scenario picker', () => {
  it('normalizes explicit fields and derives party mix from real creatures/fusions', () => {
    const mix = deriveBuildPartyMix(midBuild, index, data);
    expect(Object.keys(mix.classes).length).toBeGreaterThan(0);
    expect(Object.keys(mix.families).length).toBeGreaterThan(0);
    const ctx = resolveBuildContext({
      context: { allyLevel: 180, targetRd: 150, goal: 'farming', partyMix: mix },
      build: midBuild,
      index,
      data,
      baseOptions: baseOpts({ level: 100 }),
    });
    expect(ctx.allyLevel).toBe(180);
    expect(ctx.targetRd).toBe(150);
    expect(ctx.goal).toBe('farming');
    expect(ctx.explicit).toMatchObject({ allyLevel: true, targetRd: true, goal: true, partyMix: true });
    expect(ctx.partyMix.classes).toEqual(mix.classes);
    expect(ctx.inferred).toBe(false);
  });

  it('does not silently default seed endgame builds to RD 64: infers RD 415 from readiness and picks near 415', () => {
    const readiness = inferBuildReadiness(endgameBuild, data);
    expect(readiness.inferredTargetRd).toBe(415);
    const ctx = resolveBuildContext({ build: endgameBuild, index, data, baseOptions: baseOpts() });
    expect(ctx.targetRd).toBe(415);
    expect(ctx.inferred).toBe(true);
    expect(ctx.notes.join(' ')).toContain('inferred RD 415');
    const picked = pickContextScenarios({ data, index, build: endgameBuild, baseOptions: baseOpts(), limit: 4 });
    expect(picked).not.toBeNull();
    expect(picked!.primary.def.realmDepth).toBe(415);
    expect(picked!.primary.def.id).not.toContain('rd64');
    expect(picked!.primary.def.statsPolicy).toBe('data-backed');
    expect(picked!.primary.info.targetRdInfluenced).toBe(true);
    expect(picked!.primary.why.join(' ')).toContain('Target RD 415');
    expect(picked!.primary.change.length).toBeGreaterThan(0);
    expect(picked!.alternatives.length).toBeGreaterThan(0);
    expect(picked!.notes.join(' ')).toContain('Target RD 415 influenced');

    const midReadiness = inferBuildReadiness(midBuild, data);
    expect(midReadiness.inferredTargetRd).toBe(64);
    const midPick = pickContextScenarios({ data, index, build: midBuild, baseOptions: baseOpts() });
    expect(midPick!.primary.def.realmDepth).toBe(64);
    expect(midPick!.primary.def.statsPolicy).toBe('data-backed');
  });

  it('Target RD 150 chooses a labeled proxy depth pack (not RD 64) and carries fit/Why/Change/Re-pick info', () => {
    const ctx = {
      allyLevel: 100,
      targetRd: 150,
      goal: 'farming' as const,
      partyMix: deriveBuildPartyMix(midBuild, index, data),
    };
    const picked = pickContextScenarios({ data, index, context: ctx, baseOptions: baseOpts({ level: 100 }), limit: 4 });
    expect(picked).not.toBeNull();
    const primary = picked!.primary;
    expect(primary.def.id).toMatch(/^realm:proxy:/);
    expect(primary.def.realmDepth).toBe(150);
    expect(primary.def.statsPolicy).toBe('proxy');
    expect(primary.def.proxy).toBe(true);
    expect(primary.def.proxyKind).toBe('realm-rd-band-pack');
    expect(primary.score).toBeGreaterThan(0);
    expect(primary.fit.total).toBe(primary.score);
    expect(primary.fit.depth).toBeGreaterThan(0.9);
    expect(primary.fit.readiness).toBeLessThan(0.5);
    expect(primary.why.join(' ')).toContain('Fit');
    expect(primary.why.join(' ')).toContain('proxy depth pack');
    expect(primary.change.join(' ')).toMatch(/Proxy coverage pick|Strong vs|Enemy classes/);
    expect(primary.alternatives.length).toBeGreaterThanOrEqual(1);
    expect(primary.alternatives[0].scenarioId).not.toBe(primary.def.id);
    expect(primary.options?.scenario).toBe('library');
    expect(primary.options?.scenarioId).toBe(primary.def.id);
    expect(primary.resolved?.kind).toBe('library');
    expect(primary.resolved?.enemyLevel).toBe(100);
    expect(primary.resolved?.category).toBe('realm');
    expect(primary.info.targetRdInfluenced).toBe(true);
    expect(primary.info.change).toEqual(primary.change);
    expect(primary.info.alternatives).toEqual(primary.alternatives);
    expect(primary.resolved?.warnings.join(' ')).toContain('labeled proxy depth pack');
  });

  it('Target RD influences choice across depths (64 data-backed vs 100-239 proxy vs 415 endgame)', () => {
    const pickAt = (rd: number) => pickContextScenarios({
      data, index, context: { targetRd: rd, goal: 'farming' }, baseOptions: baseOpts(),
    })!.primary;
    const p64 = pickAt(64);
    const p120 = pickAt(120);
    const p200 = pickAt(200);
    const p415 = pickAt(415);
    expect(p64.def.realmDepth).toBe(64);
    expect(p64.def.statsPolicy).toBe('data-backed');
    expect(p120.def.id).toMatch(/^realm:proxy:/);
    expect(Math.abs((p120.def.realmDepth ?? 0) - 120)).toBeLessThanOrEqual(20);
    expect(p200.def.realmDepth).toBe(200);
    expect(p200.def.statsPolicy).toBe('proxy');
    expect(p415.def.realmDepth).toBe(415);
    expect(p415.def.statsPolicy).toBe('data-backed');
    expect(new Set([p64.def.id, p120.def.id, p200.def.id, p415.def.id]).size).toBe(4);
  });

  it('Goal Gate picks a Gate god at the requested real Gate tier; Goal Boss picks a labeled boss proxy', () => {
    const gatePick = pickContextScenarios({
      data, index, context: { targetRd: 415, goal: 'gate', allyLevel: 100 }, baseOptions: baseOpts({ difficulty: 4 }), gateDifficulty: 4,
    })!;
    expect(gatePick.primary.def.category).toBe('gate');
    expect(gatePick.primary.def.difficulty).toBe(4);
    expect(gatePick.primary.def.id).toMatch(/^gate:.+:d4$/);
    expect(gatePick.primary.resolved?.allyLevel).toBe(100);
    expect(gatePick.primary.resolved?.enemyLevel).toBe(250);
    expect(gatePick.primary.resolved?.gateDifficulty).toBe(4);
    expect(gatePick.primary.why.join(' ')).toContain('Gate proxy template');
    expect(gatePick.primary.change.join(' ')).toContain('Set Difficulty 1-10');

    const bossPick = pickContextScenarios({
      data, index, context: { targetRd: 150, goal: 'boss' }, baseOptions: baseOpts(),
    })!;
    expect(bossPick.primary.def.proxy).toBe(true);
    expect(['nether', 'falsegod']).toContain(bossPick.primary.def.category);
    expect(bossPick.primary.def.statsPolicy).toBe('proxy');
    expect(bossPick.primary.def.id).toMatch(/(nether|falsegod):proxy:/);
    expect(bossPick.primary.why.join(' ')).toMatch(/proxy Nether Boss|proxy False God/);
    expect(bossPick.primary.change.join(' ')).toContain('profile-only reference');
  });

  it('party class/family affinity feeds fit scoring and Change advice', () => {
    const base = resolveBuildContext({ context: { targetRd: 150, goal: 'farming' }, baseOptions: baseOpts() });
    const sorceryMix = { classes: { Sorcery: 6 }, families: { Efreet: 6 }, races: { Efreet: 6 } };
    const ctx = { ...base, partyMix: sorceryMix };
    const sorceryHeavyDef = data.scenarios.scenarios.find((d) => d.id === 'realm:proxy:forgotten-lab:rd150' || d.id.startsWith('realm:proxy:'))!;
    const fit = buildScenarioFit({ def: sorceryHeavyDef, context: ctx, data, index, baseOptions: baseOpts() });
    expect(fit.fit.affinity).toBeGreaterThanOrEqual(0);
    expect(fit.fit.affinity).toBeLessThanOrEqual(1);
    expect(fit.why.join(' ')).toContain('Party mix');
    const changeHints = scenarioMatchChangeHint(fit, {
      evaluation: {
        mode: 'no-loss', label: 'No-loss', passed: false, status: 'fail', reasons: [], checks: [],
        summary: '', survivalTurns: null, cleared: true, clearTurns: 1, deaths: 2,
        teamHpRemainingPct: 40, enemyHpRemainingPct: 0, waves: 1, wavesCleared: 1,
      },
    });
    expect(changeHints.join(' ')).toContain('No-loss failed with 2 deaths');
  });

  it('context picker is pure/deterministic and safely handles empty data', () => {
    const a = pickContextScenarios({ data, index, context: { targetRd: 150, goal: 'farming' }, baseOptions: baseOpts() });
    const b = pickContextScenarios({ data, index, context: { targetRd: 150, goal: 'farming' }, baseOptions: baseOpts() });
    expect(a).toEqual(b);
    const empty = { ...data, scenarios: { ...data.scenarios, scenarios: [] } };
    expect(pickContextScenarios({ data: empty, index, context: { targetRd: 150 } })).toBeNull();
  });

  it('local seed builds no longer all default to RD 64 (signals + legacy suggestion keep working)', () => {
    const suggestions = builds.map((build) => {
      const signal = extractCompareBuildSignal(myBuildEntry(build), data, index);
      const suggestion = suggestCompareScenarios({ signals: [signal], baseOptions: baseOpts(), data, index });
      return { id: build.id, signal, library: suggestion.picks.find((p) => p.spec.kind === 'library') };
    });
    const endgame = suggestions.filter((s) => s.id !== 'demo_hk_mid');
    expect(endgame).toHaveLength(3);
    for (const s of endgame) {
      expect(s.signal.buildContext?.inferred, s.id).toBe(true);
      expect(s.signal.testedRd, s.id).toBe(415);
      expect(pickKeyOf(s.library!.spec), s.id).not.toContain('rd64');
      expect(s.library!.reasons.join(' '), s.id).toMatch(/RD 415/);
    }
    expect(suggestions.length).toBe(4);
  });
});

describe('3-check benchmark ladder helper', () => {
  it('nearest anchor depth is 240 through RD 240 and 415 above it', () => {
    expect(nearestAnchorDepth(64)).toBe(240);
    expect(nearestAnchorDepth(240)).toBe(240);
    expect(nearestAnchorDepth(241)).toBe(415);
    expect(nearestAnchorDepth(415)).toBe(415);
    expect(nearestAnchorDepth(null)).toBe(240);
  });

  it('RD 150 ladder: target proxy pack, nearest Nether Boss proxy, anchor 240 realm pack', () => {
    const ladder = buildBenchmarkLadder({ data, index, targetRd: 150, targetLevel: 100, baseOptions: baseOpts() });
    expect(ladder.targetRd).toBe(150);
    expect(ladder.anchorDepth).toBe(240);
    expect(ladder.checks.map((c) => c.id)).toEqual(['target', 'boss', 'anchor']);
    expect(ladder.checks.every((c) => c.available && c.scenarioId && c.resolved?.kind === 'library')).toBe(true);
    const [target, boss, anchor] = ladder.checks;
    expect(target.scenarioId).toMatch(/^realm:proxy:.+:rd150$/);
    expect(target.def?.statsPolicy).toBe('proxy');
    expect(target.options?.scenarioId).toBe(target.scenarioId);
    expect(boss.scenarioId).toMatch(/^nether:proxy:.+:t[123]$/);
    expect(boss.def?.proxy).toBe(true);
    expect(Math.abs((boss.realmDepth ?? 0) - 150)).toBeLessThanOrEqual(5);
    expect(anchor.scenarioId).toMatch(/^realm:pack:.+:rd240$/);
    expect(anchor.realmDepth).toBe(240);
    expect(anchor.def?.statsPolicy).toBe('data-backed');
    expect(benchmarkLadderScenarioIds(ladder)).toHaveLength(3);
    expect(new Set(benchmarkLadderScenarioIds(ladder)).size).toBe(3);
  });

  it('RD 415 ladder anchors at 415 and honors explicit target pack ids', () => {
    const ladder = buildBenchmarkLadder({ data, index, targetRd: 415, baseOptions: baseOpts() });
    expect(ladder.anchorDepth).toBe(415);
    expect(ladder.checks[0].realmDepth).toBe(415);
    expect(ladder.checks[0].def?.statsPolicy).toBe('data-backed');
    expect(ladder.checks[2].realmDepth).toBe(415);
    expect(ladder.checks[2].scenarioId).toMatch(/^realm:pack:.+:rd415$/);
    const explicit = buildBenchmarkLadder({
      data, index, targetRd: 415, targetPackId: 'realm:pack:forgotten-lab:rd240', baseOptions: baseOpts(),
    });
    expect(explicit.checks[0].scenarioId).toBe('realm:pack:forgotten-lab:rd240');
  });
});

describe('MAX coverage: catalog, proxies, coverage APIs and chart-ready aggregates', () => {
  it('reports exact new counts and preserves all 136 profile-only entries', () => {
    const cov = getScenarioCoverage(data);
    expect(cov.total).toBe(1003);
    expect(cov.simulatable).toBe(867);
    expect(cov.profileOnly).toBe(136);
    expect(cov.dataBacked).toBe(272);
    expect(cov.proxy).toBe(595);
    expect(cov.proxyTemplates).toBe(295);
    expect(cov.profileOnlyEntries).toHaveLength(136);
    expect(cov.byCategory.realm).toMatchObject({ total: 296, simulatable: 296, dataBacked: 116, proxy: 180, proxyTemplates: 180 });
    expect(cov.byCategory.nether).toMatchObject({ total: 210, simulatable: 105, profileOnly: 105, proxy: 105, proxyTemplates: 105 });
    expect(cov.byCategory.falsegod).toMatchObject({ total: 20, simulatable: 10, profileOnly: 10, proxy: 10, proxyTemplates: 10 });
    expect(cov.byCategory.gate).toMatchObject({ total: 300, simulatable: 300, proxy: 300 });
    expect(cov.byCategory.story).toMatchObject({ total: 21, simulatable: 0, profileOnly: 21 });
    expect(cov.byCategory.master).toMatchObject({ total: 156, simulatable: 156, dataBacked: 156 });
  });

  it('fills RD 100-239 with 180 labeled proxy packs and exposes depth bands + bosses', () => {
    const bands = getScenarioDepthBands(data);
    const band = bands.find((b) => b.id === 'rd-100-239')!;
    expect(band.realmProxyPackCount).toBe(180);
    expect(band.realmPackCount).toBe(0);
    expect(band.proxy).toBeGreaterThanOrEqual(180);
    expect(bands.find((b) => b.id === 'rd-240-414')!.realmPackCount).toBe(30);
    expect(bands.find((b) => b.id === 'rd-415-plus')!.byCategory.nether).toBeGreaterThan(0);
    const bosses = getBossCoverage(data);
    expect(bosses.gateGods).toMatchObject({ total: 30, enabled: 30, scenarios: 300, simulatable: 300 });
    expect(bosses.netherBosses).toMatchObject({ totalBosses: 35, profileEntries: 105, proxyEntries: 105, simulatableBosses: 35 });
    expect(bosses.falseGods).toMatchObject({ total: 10, profileEntries: 10, proxyEntries: 10, simulatable: 10 });
    expect(bosses.storyBosses).toMatchObject({ total: 21, profileOnly: 21, simulatable: 0 });
    expect(bosses.masters).toMatchObject({ total: 156, simulatable: 156 });
    expect(queryScenarios(data, { band: 'rd-100-239', category: 'realm', proxy: true })).toHaveLength(180);
    expect(queryScenarios(data, { category: 'nether', proxy: true })).toHaveLength(105);
    expect(queryScenarios(data, { category: 'falsegod', profileOnly: true })).toHaveLength(10);
    expect(queryScenarios(data, { category: 'nether', simulatableOnly: true })).toHaveLength(105);
  });

  it('builds chart-ready aggregates from real data', () => {
    const charts = getScenarioChartData(data);
    expect(charts.catalog.total).toBe(1003);
    expect(charts.catalog.categoryCounts.find((c) => c.category === 'realm')).toMatchObject({ count: 296, simulatable: 296 });
    expect(charts.catalog.readinessStacked.find((c) => c.category === 'nether')).toMatchObject({ proxy: 105, 'profile-only': 105 });
    expect(charts.depthBands).toHaveLength(7);
    expect(charts.difficulty.scope).toBe('gate-only');
    expect(charts.difficulty.nonGateLabel).toContain('Gate of the Gods only');
    expect(charts.difficulty.gateTiers).toHaveLength(10);
    expect(charts.difficulty.gateTiers[4]).toMatchObject({ tier: 5, enemyLevel: 300, allyLevel: 100, scenarioCount: 30 });
    expect(charts.difficulty.gateTiers[9]).toMatchObject({ tier: 10, enemyLevel: 1500, scenarioCount: 30 });
    expect(Object.values(charts.enemyClassMix.byBand).some((mix) => Object.keys(mix).length > 0)).toBe(true);
    expect(charts.bossCoverage.gateGods.enabled).toBe(30);
  });

  it('proxy scenarios are clearly flagged and simulatable while original profile entries stay honest', () => {
    const netherProxy = data.scenarios.scenarios.find((d) => d.id === 'nether:proxy:kiichi:t1')!;
    expect(netherProxy).toMatchObject({ proxy: true, proxyKind: 'nether-boss-template', statsPolicy: 'proxy', confidence: 'proxy', sourceProfileId: 'nether:kiichi:t1' });
    expect(netherProxy.schemaFlags).toMatchObject({ proxy: true, syntheticRoster: true, dataBackedEnemies: true });
    const fgProxy = data.scenarios.scenarios.find((d) => d.id === 'falsegod:proxy:saint-althea')!;
    expect(fgProxy).toMatchObject({ proxy: true, proxyKind: 'false-god-template', statsPolicy: 'proxy', confidence: 'proxy', sourceProfileId: 'falsegod:saint-althea' });
    expect(fgProxy.waves[0].enemies).toHaveLength(6);
    const realmProxy = data.scenarios.scenarios.find((d) => d.id === 'realm:proxy:forgotten-lab:rd150')!;
    expect(realmProxy).toMatchObject({ proxy: true, proxyKind: 'realm-rd-band-pack', statsPolicy: 'proxy', confidence: 'proxy', realmDepth: 150 });
    expect(realmProxy.schemaFlags).toMatchObject({ proxy: true, syntheticRoster: true, dataBackedEnemies: true });

    const proxyResolved = resolveSimScenario(
      { ...DEFAULT_SIM_OPTIONS, scenario: 'library', scenarioId: 'nether:proxy:kiichi:t1', level: 100 },
      data, index,
    );
    expect(proxyResolved.kind).toBe('library');
    expect(proxyResolved.statsPolicy).toBe('proxy');
    expect(proxyResolved.waves[0]).toHaveLength(6);
    expect(proxyResolved.warnings.join(' ')).toContain('labeled proxy Nether Boss template');
    expect(describeScenario(proxyResolved).badges).toContain('Labeled proxy');

    const fgResolved = resolveSimScenario(
      { ...DEFAULT_SIM_OPTIONS, scenario: 'library', scenarioId: 'falsegod:proxy:saint-althea', level: 100 },
      data, index,
    );
    expect(fgResolved.kind).toBe('library');
    expect(fgResolved.waves[0]).toHaveLength(6);
    expect(fgResolved.warnings.join(' ')).toContain('labeled proxy False God template');

    const profile = resolveSimScenario(
      { ...DEFAULT_SIM_OPTIONS, scenario: 'library', scenarioId: 'nether:kiichi:t1' },
      data, index,
    );
    expect(profile.kind).toBe('fallback-dummy');
    expect(profile.profileOnly).toBe(true);
    expect(profile.warnings.join(' ')).toContain('profile-only');
    const fgProfile = resolveSimScenario(
      { ...DEFAULT_SIM_OPTIONS, scenario: 'library', scenarioId: 'falsegod:saint-althea' },
      data, index,
    );
    expect(fgProfile.kind).toBe('fallback-dummy');
    expect(fgProfile.profileOnly).toBe(true);
  });

  it('proxy scenarios simulate through the real engine', () => {
    for (const scenarioId of ['realm:proxy:forgotten-lab:rd150', 'nether:proxy:kiichi:t1', 'falsegod:proxy:saint-althea']) {
      const options: SimOptions = {
        ...DEFAULT_SIM_OPTIONS,
        scenario: 'library',
        scenarioId,
        level: 100,
        horizon: 2,
        gearMode: 'benchmark',
      };
      let quick: ReturnType<typeof evaluateQuick> | null = null;
      expect(() => { quick = evaluateQuick(midBuild, data, index, options, `proxy-smoke:${scenarioId}`); }, scenarioId).not.toThrow();
      expect(quick, scenarioId).not.toBeNull();
      expect(quick!.expected.waves, scenarioId).toBe(1);
      expect(quick!.expected.combatants.filter((c) => c.side === 'enemy').length, scenarioId).toBe(6);
    }
  }, 120000);
});

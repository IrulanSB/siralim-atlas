// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import fs from 'node:fs';
// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import path from 'node:path';
// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import type { Build, SharedBuildRecord } from '../../lib/types';
import { summarizeIssues, validateBuild } from '../../lib/build';
import { evaluateBuild } from '../../lib/sim/evaluate';
import { consistencyOf } from '../../lib/sim/metrics';
import { DEFAULT_SIM_OPTIONS } from '../../lib/sim/types';
import { referenceEntryById } from '../../lib/referenceEntries';
import { makeTestBuild, makeTestSharedRecord, testData, testIndex } from '../playbook/playbookTestFixtures';
import { WelcomeHero, WelcomeHomeView, type WelcomeHomeViewProps } from './WelcomeHomePage';
import {
  CodexGallery, CommunityRail, FilmBand, HomeVideosSection, MoreLikeRail, RecommendedDeck, WelcomeAtlas,
} from './WelcomeSections';
import type { CommunityVideo } from '../../lib/videos';
import { loadVideosFeed, type VideosFeedState } from '../videos/videoFeed';
import {
  CURATED_LOADOUT_DEFS, SHOWCASE_INTERVAL_MS, SHOWCASE_SIZE, assetUrl, atlasTotals, buildCuratedBuild,
  curatedShowcaseSlides, evaluateShowcaseSlide, formatPercentValue, formatTurnsValue, heroArtForBuild,
  savedBuildVisual, scenarioDisplayName, showcaseMetricViews, sortSavedBuilds,
  type ShowcaseMetrics, type ShowcaseSlide,
} from './welcomeShowcase';
import {
  FX_DEFS, FILM_BAND_SPRITE_IDS, HERO_FX_BY_CURATED_KEY, heroFxSetFor, type FxKey,
} from './showcaseFx';
import {
  COMMUNITY_LIMIT, SHOWCASE_CLASSES, SHOWCASE_CREATURE_IDS, SHOWCASE_REALMS, SHOWCASE_RELIC_FX,
  SHOWCASE_RELIC_ICONS, SHOWCASE_SPEC_IDS, SHOWCASE_SPELLS, SHOWCASE_STATUSES, codexClassItems,
  codexCreatureItems, codexRealmItems, codexRelicItems, codexSpecItems, codexSpellItems,
  codexStatusItems, communityNoteFor, communityShowcaseModel, dailyFeaturedIndex, dailyFeaturedSlide,
  explorerCatalogue, filmBandSpritePaths, localDateKey, moreLikeYours, themeTokens,
} from './welcomeContent';
import { SHOWCASE_INTERVAL_MS as ROTATION_INTERVAL_MS, clampIndex, nextIndex } from './welcomeRotation';
import { isNewBuildRequest } from './homeTabs';

// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const publicFile = (rel: string) => path.join(ROOT, 'public', rel.replace(/^\/+/, ''));
const publicExistsForUrl = (url: string | null | undefined): boolean => {
  if (!url) return false;
  const rel = url.replace(/^\.?\//, '').replace(/^\/+/, '');
  return fs.existsSync(publicFile(rel));
};

const curated = curatedShowcaseSlides(testData, testIndex);
const MODE_ORDER = ['chaos', 'death', 'life', 'nature', 'sorcery'];
const METRICS_BY_KEY: Record<string, ShowcaseMetrics> = {};
for (const slide of curated) {
  const metrics = evaluateShowcaseSlide(slide, testData, testIndex);
  if (metrics) METRICS_BY_KEY[slide.key] = metrics;
}

function savedClone(curatedIndex: number, id: string, updatedAt: string, name?: string): Build {
  const base = curated[curatedIndex].build;
  return {
    ...base,
    id,
    name: name ?? base.name,
    updatedAt,
    createdAt: updatedAt,
  };
}

function emptySavedBuild(id: string, name: string, updatedAt = '2026-12-29T00:00:00.000Z'): Build {
  const base = makeTestBuild({ id, name, updatedAt, createdAt: updatedAt, specializationId: null });
  return {
    ...base,
    party: base.party.map((slot) => ({ ...slot, creatureId: null, fusionId: null })),
  };
}

/* ==========================================================================
   Curated showcase builds (committed records)
   ========================================================================== */
describe('curated home showcase builds (committed records)', () => {
  it('materializes five valid real builds across all five classes with existing assets', () => {
    expect(CURATED_LOADOUT_DEFS).toHaveLength(SHOWCASE_SIZE);
    expect(curated).toHaveLength(SHOWCASE_SIZE);
    expect(new Set(curated.map((slide) => slide.key)).size).toBe(SHOWCASE_SIZE);
    expect(new Set(curated.map((slide) => slide.slug)).size).toBe(SHOWCASE_SIZE);
    expect(curated.map((slide) => slide.classKey).sort()).toEqual([...MODE_ORDER].sort());
    expect(curated.map((slide) => slide.title)).toEqual([
      'Infernal Vanguard', 'Corpse Bloom', 'Dawnward Choir', 'Herbling Grove', 'Efreet Living Flame',
    ]);

    const scenarioIds = new Set(testData.scenarios.scenarios.map((scenario) => scenario.id));
    for (let i = 0; i < curated.length; i += 1) {
      const slide = curated[i];
      const def = CURATED_LOADOUT_DEFS[i];
      const build = buildCuratedBuild(def, testData);
      expect(build.id).toBe(`curated:${def.slug}`);
      expect(build.dataVersion).toBe(testData.meta.snapshot);
      expect(build.party).toHaveLength(6);
      expect(build.party.every((slot) => !!slot.creatureId)).toBe(true);
      const issues = validateBuild(build, testData, testIndex);
      expect(summarizeIssues(issues), `${def.slug} validation`).toEqual({ error: 0, warning: 0, info: 0 });

      expect(slide.source).toBe('curated');
      expect(slide.slug).toBe(def.slug);
      expect(slide.ctaLabel).toBe('Open build');
      expect(slide.ctaTo).toBe(`/showcase/${def.slug}`);
      expect(slide.scenarioId).toBe(def.scenarioId);
      expect(slide.scenarioRd).toBe(def.scenarioRd);
      expect(scenarioIds.has(slide.scenarioId)).toBe(true);
      expect(slide.specName).not.toBe('No specialization');
      expect(slide.specIconUrl).toBeTruthy();
      expect(slide.classIconUrl).toBeTruthy();
      expect(slide.sprites.length).toBeGreaterThanOrEqual(1);
      expect(assetUrl(slide.sprites[0])).toContain(slide.sprites[0]);
      for (const sprite of slide.sprites) expect(fs.existsSync(publicFile(sprite)), sprite).toBe(true);
      expect(fs.existsSync(publicFile(`sprites/icons/specs/${def.specId.replace(/^spec:/, '')}.png`))).toBe(true);
      expect(fs.existsSync(publicFile(`sprites/icons/classes/${slide.classKey}.png`))).toBe(true);
      expect(slide.tagline.trim().length).toBeGreaterThan(0);
    }
  });

  it('builds seven unique Living Portal hero sprites from each curated party (primaries + fusions)', () => {
    for (const slide of curated) {
      expect(slide.heroSprites, slide.key).toHaveLength(7);
      expect(new Set(slide.heroSprites).size, `${slide.key} unique`).toBe(7);
      for (const sprite of slide.heroSprites) expect(fs.existsSync(publicFile(sprite)), sprite).toBe(true);
      expect(heroArtForBuild(slide.build, testIndex)).toEqual(slide.heroSprites);
    }
    // Primary order stays first sprite = slot 1 creature (keeps ShowcaseBuildPage art intact).
    const hk = curated[0];
    expect(hk.sprites[0]).toBe('sprites/spr_crits_battle_2126.png');
    expect(hk.heroSprites[0]).toBe('sprites/spr_crits_battle_2126.png');
  });

  it('carries the curated showcase art fixtures from the approved Director\'s Cut mockup', () => {
    const byKey = Object.fromEntries(curated.map((slide) => [slide.key, slide]));
    expect(byKey['curated:cleric'].sprites.slice(0, 4)).toEqual([
      'sprites/spr_crits_battle_2708.png',
      'sprites/spr_crits_battle_2080.png',
      'sprites/spr_crits_battle_2705.png',
      'sprites/spr_crits_battle_1702.png',
    ]);
    expect(byKey['curated:grovetender'].sprites.slice(0, 4)).toEqual([
      'sprites/spr_crits_battle_2406.png',
      'sprites/spr_crits_battle_3601.png',
      'sprites/spr_crits_battle_3582.png',
      'sprites/spr_crits_battle_2716.png',
    ]);
  });
});

/* ==========================================================================
   Real animation atlases (spell + relic + creature one-shots)
   ========================================================================== */
describe('Living Portal FX atlases (public/anim manifest)', () => {
  // @ts-ignore -- node fs read of committed manifest JSON
  const manifest = JSON.parse(fs.readFileSync(publicFile('anim/manifest.json'), 'utf8')) as {
    atlases: Record<string, { url: string }>;
    sprites: Record<string, { atlas: string; fps: number; frames: number[][] }>;
  };
  const manifestSprites = Object.values(manifest.sprites);

  it('matches every FX definition to a real atlas file and frame list in manifest.json', () => {
    for (const [key, def] of Object.entries(FX_DEFS) as Array<[FxKey, (typeof FX_DEFS)[FxKey]]>) {
      expect(fs.existsSync(publicFile(def.url)), `${key} atlas ${def.url}`).toBe(true);
      const match = manifestSprites.find((sprite) => manifest.atlases[sprite.atlas]?.url === def.url
        && sprite.fps === def.fps
        && sprite.frames.length === def.frames.length
        && sprite.frames.every((frame, i) => frame[0] === def.frames[i][0] && frame[1] === def.frames[i][1]));
      expect(match, `${key} frames in manifest`).toBeTruthy();
    }
    expect(Object.keys(FX_DEFS)).toEqual(expect.arrayContaining([
      'firestorm', 'darksummoning', 'holyexplosion', 'lightningstorm', 'volcano',
      'relicblazefury', 'relicarbiter', 'relic5740ng', 'asura', 'animatus', 'herbling', 'efreet', 'seraph',
    ]));
  });

  it('maps each curated slide to its spell + relic + creature FX set', () => {
    expect(Object.keys(HERO_FX_BY_CURATED_KEY).sort()).toEqual(curated.map((slide) => slide.key).sort());
    for (const slide of curated) {
      const set = heroFxSetFor(slide.key, slide.specId);
      expect(set.spell in FX_DEFS, `${slide.key} spell`).toBe(true);
      expect(set.relic.startsWith('relic'), `${slide.key} relic`).toBe(true);
      expect(['asura', 'animatus', 'seraph', 'herbling', 'efreet']).toContain(set.creature);
    }
    expect(heroFxSetFor('curated:hk')).toEqual({ spell: 'firestorm', relic: 'relicblazefury', creature: 'asura' });
    expect(heroFxSetFor('curated:pyro')).toEqual({ spell: 'volcano', relic: 'relicarbiter', creature: 'efreet' });
    // Unknown keys fall back by spec, then to the first curated set.
    expect(heroFxSetFor(null, 'spec:cleric')).toEqual(HERO_FX_BY_CURATED_KEY['curated:cleric']);
    expect(heroFxSetFor(null, null)).toEqual(HERO_FX_BY_CURATED_KEY['curated:hk']);
  });

  it('lists 20 real battle sprites for the film band', () => {
    expect(FILM_BAND_SPRITE_IDS).toHaveLength(20);
    expect(new Set(FILM_BAND_SPRITE_IDS).size).toBe(20);
    const paths = filmBandSpritePaths();
    expect(paths).toHaveLength(20);
    for (const rel of paths) expect(fs.existsSync(publicFile(rel)), rel).toBe(true);
  });
});

/* ==========================================================================
   Metrics + honest Simulated formatting (unchanged engine)
   ========================================================================== */
describe('real evaluator metrics + honest Simulated formatting', () => {
  it('evaluates the curated showcase builds against their named scenarios with the real engine', () => {
    const byKey = Object.fromEntries(curated.map((slide) => [slide.key, slide]));
    const expectations: Array<[string, string, string]> = [
      ['curated:cleric', 'Unsullied Meadows · RD 415', '7.00k'],
      ['curated:grovetender', 'Overgrown Temple · RD 415', '6.37k'],
      ['curated:hk', 'Caustic Reactor · RD 415', '5.52k'],
      ['curated:animator', 'Amalgam Gardens · RD 415', '6.86k'],
      ['curated:pyro', 'Unicorn Family Six-Stack · RD 90', '7.24k'],
    ];
    for (const [key, label, damage] of expectations) {
      const slide = byKey[key];
      const metrics = evaluateShowcaseSlide(slide, testData, testIndex);
      expect(metrics, key).not.toBeNull();
      expect(metrics!.scenarioId).toBe(slide.scenarioId);
      expect(metrics!.scenarioLabel).toBe(label);
      const view = showcaseMetricViews(metrics);
      expect(view.map((cell) => cell.key)).toEqual(['damage', 'turns', 'survivability', 'consistency']);
      expect(view[0].value).toBe(damage);
      expect(view[1].value).toBe('1 turn');
    }

    const cleric = evaluateShowcaseSlide(byKey['curated:cleric'], testData, testIndex)!;
    expect(cleric.survivabilityPct).toBe(100);
    expect(cleric.consistencyPct).toBe(100);
    expect(showcaseMetricViews(cleric).map((cell) => cell.value)).toEqual(['7.00k', '1 turn', '100%', '100%']);

    // Cross-check against a direct engine call: the displayed numbers are not fabricated.
    const direct = evaluateBuild(
      byKey['curated:cleric'].build, testData, testIndex,
      { ...DEFAULT_SIM_OPTIONS, scenario: 'library', scenarioId: 'realm:pack:unsullied-meadows:rd415', realmDepth: 415 },
      'atlas', ['expected', 'worst'],
    );
    expect(cleric.damage).toBe(direct.expected.totalDamage);
    expect(cleric.turns).toBe(direct.expected.ttkTurns);
    expect(cleric.consistencyPct).toBe(consistencyOf(direct.expected.totalDamage, direct.worst.totalDamage).pct);
    expect(scenarioDisplayName(testData, 'realm:pack:unsullied-meadows:rd415')).toBe('Unsullied Meadows · RD 415');
    expect(scenarioDisplayName(testData, 'realm:missing')).toBe('Scenario unavailable');
  });

  it('formats empty, partial and rounded metric values honestly', () => {
    expect(showcaseMetricViews(null).map((cell) => cell.value)).toEqual(['—', '—', '—', '—']);
    expect(showcaseMetricViews(null).every((cell) => cell.zero && cell.barPct === 0)).toBe(true);
    expect(formatPercentValue(100)).toBe('100%');
    expect(formatPercentValue(99.99)).toBe('100%');
    expect(formatPercentValue(62.14)).toBe('62.1%');
    expect(formatPercentValue(null)).toBe('—');
    expect(formatTurnsValue(1)).toBe('1 turn');
    expect(formatTurnsValue(2)).toBe('2 turns');
    expect(formatTurnsValue(null)).toBe('—');
    const view = showcaseMetricViews({
      damage: 0, turns: null, survivabilityPct: 0, consistencyPct: 0,
      outcome: 'wipe', scenarioId: 'x', scenarioLabel: 'X',
    });
    expect(view.every((cell) => cell.barPct === 0)).toBe(true);
    expect(view[0].value).toBe('0');
  });

  it('sorts saved builds newest-first and exposes saved visual metadata', () => {
    const older = savedClone(0, 'old', '2026-12-01T00:00:00.000Z', 'Older');
    const newer = savedClone(1, 'new', '2026-12-29T00:00:00.000Z', 'Newer');
    const tie = savedClone(2, 'tie', '2026-12-29T00:00:00.000Z', 'Tie');
    expect(sortSavedBuilds([older, newer, tie]).map((build) => build.id)).toEqual(['new', 'tie', 'old']);

    const saved = savedClone(2, 'saved-cleric', '2026-12-29T10:00:00.000Z');
    const visual = savedBuildVisual(saved, testData, testIndex);
    expect(visual.specName).toBe('Cleric');
    expect(visual.className).toBe('Life');
    expect(visual.palette.hex).toBe('#8fb37f');
    expect(visual.partyCount).toBe(6);
    expect(visual.sprites).toHaveLength(4);
    expect(visual.specIconUrl).toBeTruthy();
    expect(visual.shortDate).toBe('Dec 29');
    expect(visual.longDate).toContain('2026');
  });
});

/* ==========================================================================
   Rotation helpers + catalogue counts
   ========================================================================== */
describe('rotation helpers and Explorer catalogue counts', () => {
  it('wraps carousel indices in both directions and uses a 6.6s interval', () => {
    expect(SHOWCASE_INTERVAL_MS).toBe(6600);
    expect(ROTATION_INTERVAL_MS).toBe(6600);
    expect(nextIndex(0, 5, 1)).toBe(1);
    expect(nextIndex(4, 5, 1)).toBe(0);
    expect(nextIndex(0, 5, -1)).toBe(4);
    expect(nextIndex(2, 5, -1)).toBe(1);
    expect(nextIndex(0, 0, 1)).toBe(0);
    expect(clampIndex(9, 5)).toBe(4);
    expect(clampIndex(-2, 5)).toBe(0);
    expect(clampIndex(3, 0)).toBe(0);
  });

  it('derives real catalogue-level Explorer counts (creatures / specs / scenarios, no records total)', () => {
    expect(atlasTotals(testData)).toEqual({ records: 6609, scenarios: 1003, creatures: 1362, specs: 43 });
    expect(explorerCatalogue(testData)).toEqual({ creatures: '1,362', specs: '43', scenarios: '1,003' });
    // Falls back to loaded shard lengths when meta counts are absent.
    const fallback = explorerCatalogue({ ...testData, meta: { ...testData.meta, counts: {} as typeof testData.meta.counts } });
    expect(fallback.creatures).toBe('1,362');
    expect(fallback.specs).toBe('43');
    expect(fallback.scenarios).toBe('1,003');
  });

  it('treats only ?new=1 as a new-build request', () => {
    expect(isNewBuildRequest('1')).toBe(true);
    expect(isNewBuildRequest('0')).toBe(false);
    expect(isNewBuildRequest('')).toBe(false);
    expect(isNewBuildRequest(null)).toBe(false);
    expect(isNewBuildRequest(undefined)).toBe(false);
  });
});

/* ==========================================================================
   Daily featured — deterministic by local date
   ========================================================================== */
describe('Daily featured (deterministic editorial pick)', () => {
  it('formats the local date key and picks the same slide for the same day', () => {
    expect(localDateKey(new Date(2026, 11, 31))).toBe('2026-12-31');
    expect(localDateKey(new Date(2027, 0, 5))).toBe('2027-01-05');
    const date = new Date(2026, 11, 31);
    const first = dailyFeaturedSlide(curated, date);
    const second = dailyFeaturedSlide(curated, new Date(2026, 11, 31, 23, 59));
    expect(first).not.toBeNull();
    expect(first!.dateKey).toBe('2026-12-31');
    expect(first!.dateLabel).toBe('Dec 31');
    expect(first!.slide.key).toBe(second!.slide.key);
    expect(first!.slide.key).toBe(curated[dailyFeaturedIndex('2026-12-31', curated.length)].key);
    expect(curated.map((slide) => slide.key)).toContain(first!.slide.key);
    expect(dailyFeaturedSlide([], date)).toBeNull();
  });

  it('cycles through valid curated slides across a month and is stable per date key', () => {
    const seen = new Set<string>();
    for (let day = 1; day <= 28; day += 1) {
      const date = new Date(2027, 1, day);
      const pick = dailyFeaturedSlide(curated, date)!;
      seen.add(pick.slide.key);
      expect(pick.slide.source).toBe('curated');
      const idx = dailyFeaturedIndex(pick.dateKey, curated.length);
      expect(idx).toBeGreaterThanOrEqual(0);
      expect(idx).toBeLessThan(curated.length);
    }
    expect(seen.size).toBeGreaterThanOrEqual(2);
    expect(dailyFeaturedIndex('2026-12-31', 0)).toBe(0);
  });
});

/* ==========================================================================
   More like your builds
   ========================================================================== */
describe('More like your builds (saved-build matching)', () => {
  it('returns nothing with zero saved builds', () => {
    expect(moreLikeYours({ savedBuilds: [], curated, community: [], data: testData, index: testIndex })).toEqual([]);
    expect(moreLikeYours({ savedBuilds: undefined, curated, community: [], data: testData, index: testIndex })).toEqual([]);
  });

  it('matches the same specialization first with an honest reason chip', () => {
    const hkMid = savedClone(0, 'saved-hk-mid', '2026-12-29T10:00:00.000Z', 'Hell Knight — Infernal Vanguard (Mid)');
    const matches = moreLikeYours({ savedBuilds: [hkMid], curated, community: [], data: testData, index: testIndex });
    expect(matches.length).toBeGreaterThanOrEqual(1);
    expect(matches[0]).toMatchObject({
      key: 'curated:curated:hk', kind: 'curated', title: 'Infernal Vanguard', badge: 'Curated',
      href: '/showcase/infernal-vanguard', reasonKind: 'spec', reasonText: 'Same spec · curated',
      slideKey: 'curated:hk',
    });
    expect(matches[0].sprites.length).toBe(4);
    for (const sprite of matches[0].sprites) expect(fs.existsSync(publicFile(sprite)), sprite).toBe(true);
  });

  it('falls back to same-class matches labelled with the saved specialization', () => {
    const evoker = savedClone(2, 'saved-evoker', '2026-12-29T00:00:00.000Z', 'My Evoker Experiment');
    evoker.specializationId = 'spec:evoker';
    const matches = moreLikeYours({ savedBuilds: [evoker], curated, community: [], data: testData, index: testIndex });
    expect(matches[0]).toMatchObject({
      title: 'Dawnward Choir', reasonKind: 'class', reasonText: 'Matches your Evoker save', badge: 'Curated',
    });
  });

  it('matches remaining builds by shared theme words when spec and class do not match', () => {
    const saved = emptySavedBuild('saved-theme', 'Herbling Fan');
    const matches = moreLikeYours({ savedBuilds: [saved], curated, community: [], data: testData, index: testIndex });
    expect(matches.length).toBe(1);
    expect(matches[0]).toMatchObject({
      title: 'Herbling Grove', reasonKind: 'theme', reasonText: 'Shares your herbling theme',
    });
    expect(themeTokens('The Herbling Build — Endgame')).toEqual(['herbling']);
  });

  it('skips curated candidates the player already saved verbatim (dedupe)', () => {
    const savedExact = savedClone(0, 'saved-exact', '2026-12-29T00:00:00.000Z', 'Infernal Vanguard');
    const matches = moreLikeYours({ savedBuilds: [savedExact], curated, community: [], data: testData, index: testIndex });
    expect(matches.find((match) => match.key === 'curated:curated:hk')).toBeUndefined();
  });

  it('prefers approved Community builds on ties with curated and links them to /shared/:slug', () => {
    const saved = savedClone(4, 'saved-pyro', '2026-12-29T00:00:00.000Z', 'My Pyro Run');
    const communityRecord: SharedBuildRecord = makeTestSharedRecord(curated[4].build, {
      id: 'shared:community-efreet', slug: 'community-efreet', name: 'Community Efreet', author: 'Ash Tester',
      specId: 'spec:pyromancer', specName: 'Pyromancer', tags: ['burn', 'efreet'],
    });
    const matches = moreLikeYours({
      savedBuilds: [saved], curated, community: [communityRecord], data: testData, index: testIndex,
    });
    expect(matches[0]).toMatchObject({
      key: 'community:shared:community-efreet', kind: 'community', badge: 'Community', title: 'Community Efreet',
      href: '/shared/community-efreet', owner: 'Ash Tester', reasonKind: 'spec', reasonText: 'Same spec · Community',
    });
    expect(matches[1]).toMatchObject({ key: 'curated:curated:pyro', kind: 'curated', reasonText: 'Same spec · curated' });
    expect(matches.length).toBeLessThanOrEqual(6);
  });

  it('caps the rail at six matches when many Community builds qualify', () => {
    const saved = savedClone(0, 'saved-hk', '2026-12-29T00:00:00.000Z', 'Hell Knight — Infernal Vanguard (Mid)');
    const communityRecords: SharedBuildRecord[] = Array.from({ length: 9 }, (_, i) => makeTestSharedRecord(curated[0].build, {
      id: `shared:chaos-${i + 1}`, slug: `chaos-${i + 1}`, name: `Chaos Community ${i + 1}`,
      specId: 'spec:hell-knight', specName: 'Hell Knight', author: 'Tester',
    }));
    const matches = moreLikeYours({
      savedBuilds: [saved], curated, community: communityRecords, data: testData, index: testIndex, limit: 6,
    });
    expect(matches).toHaveLength(6);
  });
});

/* ==========================================================================
   Community — approved Shared builds vs curated fallback
   ========================================================================== */
describe('Community showcase (approved Shared vs curated fallback)', () => {
  const communityRecord: SharedBuildRecord = makeTestSharedRecord(curated[1].build, {
    id: 'shared:test-corpse-bloom', slug: 'test-corpse-bloom', name: 'Test Corpse Bloom', author: 'Grave Tester',
    specId: 'spec:animator', specName: 'Animator',
  });

  it('shows curated fallback cards with honest notes for empty / loading / error states', () => {
    const empty = communityShowcaseModel({ seed: [], live: [], status: 'empty', curated, data: testData, index: testIndex });
    expect(empty.mode).toBe('fallback');
    expect(empty.approvedCount).toBe(0);
    expect(empty.cards).toHaveLength(COMMUNITY_LIMIT);
    expect(empty.cards.every((card) => card.kind === 'fallback' && card.badge === 'Curated fallback')).toBe(true);
    expect(empty.cards.every((card) => card.href.startsWith('/showcase/'))).toBe(true);
    expect(empty.cards.map((card) => card.title)).toEqual(['Corpse Bloom', 'Dawnward Choir', 'Herbling Grove', 'Efreet Living Flame']);
    expect(empty.note).toBe('0 approved Shared builds in this snapshot — curated fallback shown.');

    const loading = communityShowcaseModel({ seed: [], live: [], status: 'loading', curated, data: testData, index: testIndex });
    expect(loading.mode).toBe('fallback');
    expect(loading.note).toBe('Loading approved Shared builds — curated fallback shown.');
    expect(loading.cards.every((card) => card.badge === 'Curated fallback')).toBe(true);

    const failed = communityShowcaseModel({ seed: [], live: [], status: 'error', curated, data: testData, index: testIndex });
    expect(failed.mode).toBe('fallback');
    expect(failed.note).toBe('Shared feed unavailable — curated fallback shown.');
    expect(communityNoteFor('idle', 0)).toBe('0 approved Shared builds in this snapshot — curated fallback shown.');
  });

  it('shows approved Community cards when the live feed (or bundled shard) has approved records', () => {
    const live = communityShowcaseModel({ seed: [], live: [communityRecord], status: 'ready', curated, data: testData, index: testIndex });
    expect(live.mode).toBe('approved');
    expect(live.approvedCount).toBe(1);
    expect(live.cards).toHaveLength(1);
    expect(live.cards[0]).toMatchObject({
      kind: 'approved', badge: 'Community', title: 'Test Corpse Bloom', owner: 'Grave Tester',
      className: 'Death', specName: 'Animator', href: '/shared/test-corpse-bloom',
    });
    expect(live.cards[0].sprites.length).toBeGreaterThan(0);
    expect(live.note).toBe('1 approved Shared build — Community picks shown.');
    expect(communityNoteFor('ready', 3)).toBe('3 approved Shared builds — Community picks shown.');

    // Bundled snapshot records win over the fallback while the live feed is still loading.
    const seeded = communityShowcaseModel({ seed: [communityRecord], live: [], status: 'loading', curated, data: testData, index: testIndex });
    expect(seeded.mode).toBe('approved');
    expect(seeded.cards[0].badge).toBe('Community');

    const merged = communityShowcaseModel({ seed: [communityRecord], live: [communityRecord], status: 'ready', curated, data: testData, index: testIndex });
    expect(merged.cards).toHaveLength(1);
    expect(merged.approvedCount).toBe(1);
  });
});

/* ==========================================================================
   Codex visual modules (all ids verified against committed data)
   ========================================================================== */
describe('Codex visual modules (real ids, data and icons)', () => {
  it('resolves 5 classes, 10 specs, 4 spell FX, 6 creatures, 8 realms, 6 relics and 8 statuses', () => {
    const classes = codexClassItems();
    expect(classes).toHaveLength(5);
    for (const cls of classes) {
      expect(cls.href).toBe(`/codex?tab=creatures&cClass=${cls.name}`);
      expect(publicExistsForUrl(cls.iconUrl), cls.name).toBe(true);
      expect(cls.sprites).toHaveLength(2);
      for (const sprite of cls.sprites) expect(fs.existsSync(publicFile(sprite)), sprite).toBe(true);
    }

    expect(SHOWCASE_SPEC_IDS).toHaveLength(10);
    const specs = codexSpecItems(testIndex);
    expect(specs.map((spec) => spec.name)).toEqual([
      'Hell Knight', 'Animator', 'Cleric', 'Grovetender', 'Pyromancer',
      'Necromancer', 'Paladin', 'Monk', 'Toxicologist', 'Astrologer',
    ]);
    for (const spec of specs) {
      expect(testIndex.specById.has(spec.id), spec.id).toBe(true);
      expect(spec.href).toBe(`/codex?entry=${spec.id}`);
      expect(publicExistsForUrl(spec.iconUrl), spec.id).toBe(true);
    }

    expect(SHOWCASE_SPELLS).toHaveLength(4);
    const spells = codexSpellItems(testIndex);
    expect(spells.map((spell) => spell.name)).toEqual(['Firestorm', 'Holy Explosion', 'Lightning Storm', 'Meteor Shower']);
    for (const spell of spells) {
      expect(testIndex.spellById.has(spell.id), spell.id).toBe(true);
      expect(spell.fx in FX_DEFS).toBe(true);
      expect(spell.href).toBe(`/codex?entry=${spell.id}`);
    }

    expect(SHOWCASE_CREATURE_IDS).toHaveLength(6);
    const creatures = codexCreatureItems(testIndex);
    expect(creatures.map((creature) => creature.name)).toEqual([
      'Asura Bonebreaker', 'Lich King', 'Kaito Seraph', 'Herbling', 'Wildfire Efreet', 'Storm Cataclysm',
    ]);
    for (const creature of creatures) {
      expect(testIndex.creatureById.has(creature.id), creature.id).toBe(true);
      expect(creature.sprite && fs.existsSync(publicFile(creature.sprite)), creature.id).toBe(true);
      expect(creature.meta).toContain(' · ');
      expect(creature.href).toBe(`/codex?entry=${creature.id}`);
    }

    expect(SHOWCASE_REALMS).toHaveLength(8);
    const realms = codexRealmItems();
    for (const realm of realms) {
      expect(testIndex.scenarioById.has(realm.entry), realm.entry).toBe(true);
      expect(realm.href).toBe(`/codex?entry=${realm.entry}`);
      expect(publicExistsForUrl(realm.iconUrl), realm.label).toBe(true);
    }

    expect(SHOWCASE_RELIC_FX).toHaveLength(3);
    expect(SHOWCASE_RELIC_ICONS).toHaveLength(3);
    const relics = codexRelicItems(testIndex);
    expect(relics).toHaveLength(6);
    expect(relics.filter((relic) => relic.fx).map((relic) => relic.name)).toEqual(['Blazefury', 'Arbiter', '5740-NG']);
    for (const relic of relics) {
      expect(testIndex.relicById.has(relic.id), relic.id).toBe(true);
      expect(relic.href).toBe(`/codex?entry=${relic.id}`);
      if (!relic.fx) expect(publicExistsForUrl(relic.iconUrl), relic.id).toBe(true);
    }

    expect(SHOWCASE_STATUSES).toHaveLength(8);
    const statuses = codexStatusItems();
    for (const status of statuses) {
      expect(referenceEntryById(testData.reference, status.entry), status.entry).not.toBeNull();
      expect(status.href).toBe(`/codex?entry=${status.entry}`);
      expect(publicExistsForUrl(status.iconUrl), status.name).toBe(true);
    }
    expect(SHOWCASE_CLASSES.map((cls) => cls.name)).toEqual(['Chaos', 'Death', 'Life', 'Nature', 'Sorcery']);
  });
});

/* ==========================================================================
   Presentational markup (SSR)
   ========================================================================== */
describe('Director\'s Cut home markup', () => {
  const render = (node: ReturnType<typeof createElement>) => renderToStaticMarkup(createElement(MemoryRouter, null, node));
  const hkMetrics = METRICS_BY_KEY['curated:hk'] ?? null;
  const today = new Date(2026, 11, 31);
  const daily = dailyFeaturedSlide(curated, today);

  const viewProps = (overrides: Partial<WelcomeHomeViewProps> = {}): WelcomeHomeViewProps => ({
    slides: curated,
    activeIndex: 0,
    cycle: 1,
    paused: false,
    reducedMotion: false,
    metrics: hkMetrics,
    scenariosReady: true,
    savedBuilds: [] as Build[],
    data: testData,
    index: testIndex,
    metricsByKey: METRICS_BY_KEY,
    daily,
    catalogue: explorerCatalogue(testData),
    moreLike: [],
    community: communityShowcaseModel({ seed: [], live: [], status: 'empty', curated, data: testData, index: testIndex }),
    videos: { status: 'ready', videos: [], source: 'none', error: null },
    ...overrides,
  });

  it('renders the Living Portal hero with 7 sprites, 3 FX canvases, metrics, Simulated label, CTAs, arrows and 5 unlabeled dots', () => {
    const html = render(createElement(WelcomeHero, {
      slides: curated, activeIndex: 0, cycle: 1, metrics: hkMetrics, scenariosReady: true,
    }));
    expect(html).toContain('data-welcome-hero');
    expect(html).toContain('data-active-key="curated:hk"');
    expect(html).toContain('data-active-source="curated"');
    expect((html.match(/data-hero-sprite="/g) ?? []).length).toBe(7);
    expect(html).toContain('sprites/spr_crits_battle_2126.png');
    expect(html).toContain('id="heroFx"');
    expect(html).toContain('id="heroRelic"');
    expect(html).toContain('id="heroCreature"');
    expect(html).toContain('Open build');
    expect(html).toContain('href="/showcase/infernal-vanguard"');
    expect(html).toContain('Browse builds');
    expect(html).toContain('href="/builds"');
    expect(html).toContain('Simulated');
    expect(html).toContain('Caustic Reactor · RD 415');
    expect(html).toContain('5.52k');
    expect(html).toContain('1 turn');
    expect(html).toContain('aria-label="Previous build"');
    expect(html).toContain('aria-label="Next build"');
    expect((html.match(/data-hero-dot=/g) ?? []).length).toBe(5);
    // Dots are icon-only: no short text labels/tabs in the buttons.
    expect((html.match(/data-hero-dot="\d"[^>]*><\/button>/g) ?? []).length).toBe(5);
    expect(html).toContain('aria-current="true"');
    expect(html).toContain('data-hero-metrics');
    expect((html.match(/class="w-met /g) ?? []).length).toBe(4);
    // No source chip, no scroll cue, no title attributes, no inputs.
    expect(html).not.toContain('data-slide-source-chip');
    expect(html).not.toContain('Scroll to explore');
    expect(html).not.toMatch(/\stitle=/);
    expect(html).not.toMatch(/<(?:input|select|textarea|form)\b/);
    // Active title renders once; other slide names appear only inside dot aria-labels.
    expect(html).toContain('<h1 class="w-name">Infernal Vanguard</h1>');
    expect(html).not.toContain('<h1 class="w-name">Corpse Bloom</h1>');
  });

  it('renders honest pending metrics while scenarios load', () => {
    const html = render(createElement(WelcomeHero, {
      slides: curated, activeIndex: 2, cycle: 1, metrics: null, scenariosReady: false,
    }));
    expect(html).toContain('data-active-key="curated:cleric"');
    expect(html).toContain('Loading scenario data…');
    expect(html).toContain('<b>—</b>');
    expect(html).not.toContain('7.00k');
    expect(html).not.toMatch(/\stitle=/);
  });

  it('renders the film band as a duplicated eager marquee of real sprites (seamless loop)', () => {
    const html = render(createElement(FilmBand));
    expect(html).toContain('data-film-band');
    expect((html.match(/<img /g) ?? []).length).toBe(40);
    // The marquee sprites are tiny 64×64 frames translated across the viewport, so they load eagerly;
    // below-the-fold modules keep loading="lazy".
    expect((html.match(/loading="lazy"/g) ?? []).length).toBe(0);
    expect(html).toContain('sprites/spr_crits_battle_2126.png');
  });

  it('renders a quiet Your Atlas zero-saved state: compact start card, daily featured, explorer counts and quick links', () => {
    const html = render(createElement(WelcomeAtlas, {
      savedBuilds: [], data: testData, index: testIndex, daily, dailyMetrics: daily ? METRICS_BY_KEY[daily.slide.key] : null,
      catalogue: explorerCatalogue(testData), ambientSlide: curated[0],
    }));
    expect(html).toContain('id="your-atlas"');
    expect(html).toContain('data-your-atlas');
    expect(html).toContain('<h2 class="w-sec-title" id="w-atlas-title">Your Atlas</h2>');
    expect(html).not.toContain('w-sec-kicker');
    expect(html).not.toContain('Your builds, in motion.');
    expect(html).toContain('data-continue-card="empty"');
    expect(html).toContain('Start your first build');
    expect(html).not.toContain('Pick a specialization, add creatures');
    expect(html).toContain('data-empty-new');
    expect(html).toContain('href="/builds?new=1"');
    expect(html).toContain('data-empty-import');
    expect(html).toContain('href="/builds?import=1"');
    expect(html).toContain('data-recent-empty');
    expect(html).toContain('Recent builds · none yet');
    expect(html).not.toContain('data-recent-builds');
    expect((html.match(/data-recent-card=/g) ?? []).length).toBe(0);
    // Daily featured: deterministic slide, date label, Simulated chip + metric, showcase link.
    expect(html).toContain(`data-daily-featured="2026-12-31"`);
    expect(html).toContain('Daily featured · Dec 31');
    expect(html).toContain(`href="/showcase/${daily!.slide.slug}"`);
    expect(html).toContain('Simulated');
    expect(html).not.toContain('Open pick');
    // Explorer: 5/5 classes, real catalogue counts, class links, next unlock nudge (no Explore/constellation).
    expect(html).toContain('data-atlas-explorer');
    expect(html).toContain('5/5');
    expect(html).toContain('data-explorer-count="creatures"><b>1,362</b>');
    expect(html).toContain('data-explorer-count="specs"><b>43</b>');
    expect(html).toContain('data-explorer-count="scenarios"><b>1,003</b>');
    expect((html.match(/data-explorer-class=/g) ?? []).length).toBe(5);
    expect(html).toContain('href="/codex?tab=creatures&amp;cClass=Chaos"');
    expect(html).toContain('data-explorer-next');
    expect(html).toContain('href="/codex?tab=specs"');
    expect(html).toContain('Next unlock');
    expect(html).toContain('All 43 →');
    expect(html).not.toContain('Spec constellation');
    expect(html).not.toContain('Explore specs');
    // No Atlas totals panel / records total.
    expect(html).not.toContain('data-atlas-total');
    expect(html).not.toContain('6,609');
    // Quick actions are pure compact links (no sub-label filler).
    expect((html.match(/data-quick-action=/g) ?? []).length).toBe(4);
    const quickHref = (action: string) => new RegExp(`<a[^>]*href="([^"]+)"[^>]*data-quick-action="${action}"|<a[^>]*data-quick-action="${action}"[^>]*href="([^"]+)"`).exec(html)?.slice(1).find(Boolean) ?? null;
    expect(quickHref('new')).toBe('/builds?new=1');
    expect(quickHref('import')).toBe('/builds?import=1');
    expect(quickHref('codex')).toBe('/codex');
    expect(quickHref('shared')).toBe('/builds?tab=shared');
    for (const filler of ['Start fresh', 'Link or export', 'Open archive', 'Approved builds']) {
      expect(html).not.toContain(filler);
    }
    expect(html).not.toMatch(/\stitle=/);
    expect(html).not.toMatch(/<(?:input|select|textarea|form)\b/);
  });

  it('renders Your Atlas saved state with Continue, Recent builds when present and real sprites', () => {
    const saved = [
      savedClone(0, 'saved-hk', '2026-12-29T10:00:00.000Z', 'Hell Knight — Infernal Vanguard (Endgame)'),
      savedClone(1, 'saved-anim', '2026-12-20T16:15:00.000Z', 'Animator — Corpse Bloom (Endgame)'),
      savedClone(4, 'saved-pyro', '2026-12-19T21:05:00.000Z', 'Pyromancer — Efreet Living Flame (Endgame)'),
    ];
    const html = render(createElement(WelcomeAtlas, {
      savedBuilds: saved, data: testData, index: testIndex, daily,
      dailyMetrics: daily ? METRICS_BY_KEY[daily.slide.key] : null, catalogue: explorerCatalogue(testData),
    }));
    expect(html).toContain('href="/build/saved-hk"');
    expect(html).toContain('data-continue-card="saved-hk"');
    expect(html).toContain('data-continue-open="true"');
    expect(html).toContain('Continue building');
    expect(html).toContain('Hell Knight — Infernal Vanguard (Endgame)');
    expect(html).toContain('data-recent-builds');
    expect((html.match(/data-recent-card=/g) ?? []).length).toBe(3);
    expect(html).not.toContain('data-recent-empty');
    expect(html).not.toContain('data-continue-card="empty"');
    expect(html).toContain('sprites/spr_crits_battle_2126.png');
    expect(html).not.toMatch(/\stitle=/);
  });

  it('renders the compact Recommended rail: five curated builds, class · spec, one Simulated chip each and no editorial noise', () => {
    const html = render(createElement(RecommendedDeck, { slides: curated }));
    expect(html).toContain('id="recommended"');
    expect(html).toContain('<h2 class="w-sec-title" id="w-rec-title">Recommended</h2>');
    expect(html).not.toContain('w-sec-kicker');
    expect(html).not.toContain('Choose your legend');
    expect(html).not.toContain('Recommended · Curated');
    expect((html.match(/data-rec-card=/g) ?? []).length).toBe(5);
    expect(html).toContain('data-rec-card="infernal-vanguard"');
    expect(html).toContain('href="/showcase/efreet-living-flame"');
    expect(html).toContain('Infernal Vanguard');
    expect(html).toContain('Chaos · Hell Knight');
    expect(html).toContain('Sorcery · Pyromancer');
    // One compact Simulated chip per card, never repeated Sim damage/scenario lines.
    expect((html.match(/class="w-sim-chip"/g) ?? []).length).toBe(5);
    expect((html.match(/Simulated/g) ?? []).length).toBe(5);
    expect(html).not.toContain('5.52k');
    expect(html).not.toContain('7.24k');
    expect(html).not.toContain('Caustic Reactor');
    expect(html).not.toContain('Unicorn Family Six-Stack');
    expect(html).not.toContain('Open build');
    expect(html).not.toContain('w-card-tagline');
    expect(html).not.toContain('w-card-open');
    for (const slide of curated) expect(html, slide.key).not.toContain(slide.tagline);
    expect(html).not.toMatch(/\stitle=/);
  });

  it('hides More like your builds with zero saved builds and renders compact reason cards when seeded', () => {
    const emptyHtml = render(createElement(MoreLikeRail, { matches: [], metricsByKey: METRICS_BY_KEY, savedCount: 0 }));
    expect(emptyHtml).toBe('');
    const hkMid = savedClone(0, 'saved-hk-mid', '2026-12-29T10:00:00.000Z', 'Hell Knight — Infernal Vanguard (Mid)');
    const matches = moreLikeYours({ savedBuilds: [hkMid], curated, community: [], data: testData, index: testIndex });
    const html = render(createElement(MoreLikeRail, { matches, metricsByKey: METRICS_BY_KEY, savedCount: 1 }));
    expect(html).toContain('data-more-like');
    expect(html).toContain('More like your builds');
    expect(html).toContain('data-like-reason="spec"');
    expect(html).toContain('Same spec · curated');
    expect(html).toContain('data-like-card="curated:curated:hk"');
    expect(html).toContain('Curated · Simulated 5.52k');
    expect(html).not.toContain('Matched from your saved builds');
    expect(html).not.toContain('Open build');
    expect(html).not.toMatch(/\stitle=/);
  });

  it('renders Community fallback and approved Shared states with exact badges, notes and a Share yours tile', () => {
    const fallback = communityShowcaseModel({ seed: [], live: [], status: 'empty', curated, data: testData, index: testIndex });
    const fallbackHtml = render(createElement(CommunityRail, { model: fallback }));
    expect(fallbackHtml).toContain('data-community-mode="fallback"');
    expect(fallbackHtml).toContain('<h2 class="w-sec-title" id="w-comm-title">Community builds</h2>');
    expect(fallbackHtml).not.toContain('Built by players');
    expect(fallbackHtml).not.toContain('w-sec-kicker');
    expect((fallbackHtml.match(/data-community-card="fallback"/g) ?? []).length).toBe(4);
    expect((fallbackHtml.match(/>Curated fallback</g) ?? []).length).toBe(4);
    expect(fallbackHtml).toContain('0 approved Shared builds in this snapshot — curated fallback shown.');
    expect(fallbackHtml).toContain('data-community-note');
    expect(fallbackHtml).toContain('href="/builds?tab=shared"');
    expect(fallbackHtml).toContain('data-community-share');
    expect(fallbackHtml).toContain('Share yours');
    expect(fallbackHtml).toContain('Submit a build →');
    expect(fallbackHtml).not.toContain('>Community<');
    expect(fallbackHtml).not.toContain('Open build');

    const record = makeTestSharedRecord(curated[1].build, {
      id: 'shared:test-corpse-bloom', slug: 'test-corpse-bloom', name: 'Test Corpse Bloom', author: 'Grave Tester',
      specId: 'spec:animator', specName: 'Animator',
    });
    const approved = communityShowcaseModel({ seed: [], live: [record], status: 'ready', curated, data: testData, index: testIndex });
    const approvedHtml = render(createElement(CommunityRail, { model: approved }));
    expect(approvedHtml).toContain('data-community-mode="approved"');
    expect(approvedHtml).toContain('w-comm-grid is-single');
    expect(approvedHtml).toContain('w-comm-card is-wide');
    expect((approvedHtml.match(/data-community-card="approved"/g) ?? []).length).toBe(1);
    expect(approvedHtml).toContain('>Community<');
    expect(approvedHtml).toContain('href="/shared/test-corpse-bloom"');
    expect(approvedHtml).toContain('by Grave Tester');
    expect(approvedHtml).toContain('data-community-share');
    expect(approvedHtml).toContain('Share yours');
    expect(approvedHtml).not.toContain('data-community-note');
    expect(approvedHtml).not.toContain('Curated fallback');
    expect(approvedHtml).not.toContain('curated fallback shown');
  });

  it('renders the Videos section with a quiet head, ultra-compact featured, all 5 shelves without descriptions, featured excluded and honest empty/fallback states', () => {
    const makeVideo = (overrides: Partial<CommunityVideo> & { id: string; title: string }): CommunityVideo => ({
      creator: 'Atlas Tester',
      creatorUrl: 'https://www.youtube.com/@atlas',
      description: 'A community walkthrough recorded for Siralim Ultimate.',
      category: 'guides',
      durationSeconds: 754,
      recordedOn: '2025-03-14',
      tags: ['beginner', 'mechanics'],
      addedAt: 1742000000000,
      updatedAt: 1742000000000,
      ...overrides,
    });
    const videos: CommunityVideo[] = [
      makeVideo({ id: 'vidGuides01', title: 'Guides One', category: 'guides', recordedOn: '2025-05-01' }),
      makeVideo({ id: 'vidGuides02', title: 'Guides Two', category: 'guides', recordedOn: '2025-06-01' }),
      makeVideo({ id: 'vidGuides03', title: 'Guides Three', category: 'guides', recordedOn: '2025-04-01' }),
      makeVideo({ id: 'vidGuides04', title: 'Guides Four', category: 'guides', recordedOn: '2025-03-01' }),
      makeVideo({ id: 'vidGuides05', title: 'Guides Five', category: 'guides', recordedOn: '2025-02-01' }),
      makeVideo({ id: 'vidBuilds02', title: 'Builds Two', category: 'builds', recordedOn: '2025-07-01' }),
      makeVideo({ id: 'vidRuns0001', title: 'Runs Newest', category: 'runs', recordedOn: '2025-08-10' }),
      makeVideo({ id: 'vidNews0001', title: 'News One', category: 'news', recordedOn: '2025-01-10' }),
      makeVideo({ id: 'vidComm0001', title: 'Community One', category: 'community', recordedOn: '2025-01-05' }),
    ];
    const feed: VideosFeedState = { status: 'ready', videos, source: 'live', error: null };
    const html = render(createElement(HomeVideosSection, { feed }));
    // Quiet section head: Videos + All videos link, no kicker / editorial title / curator foot line.
    expect(html).toContain('data-home-videos');
    expect(html).toContain('data-videos-source="live"');
    expect(html).toContain('href="/videos"');
    expect(html).toContain('<h2 class="w-sec-title" id="w-videos-title">Videos</h2>');
    expect(html).toContain('All videos');
    expect(html).not.toContain('w-sec-kicker');
    expect(html).not.toContain('Community videos');
    expect(html).not.toContain('Curated from the Siralim Ultimate community on YouTube.');
    expect(html).not.toContain('data-videos-note');
    expect(html).not.toContain('w-videos-featured-kicker');
    // Featured newest-added (tie recordedOn -> Runs Newest); compact card with title link, chips, duration + inline play.
    expect(html).toContain('data-featured-video="vidRuns0001"');
    expect(html).toContain('data-video-featured-chip');
    expect(html).not.toContain('Featured · Newest');
    expect(html).toContain('Runs Newest');
    expect(html).toContain('href="/videos/watch/vidRuns0001"');
    expect(html).toContain('https://i.ytimg.com/vi/vidRuns0001/hqdefault.jpg');
    expect(html).toContain('aria-label="Play Runs Newest"');
    expect(html).toContain('Runs &amp; Boss Fights');
    // All five shelves in canonical order with All N links and NO descriptions.
    const shelfOrder = [...html.matchAll(/data-home-video-shelf="([a-z]+)"/g)].map((m) => m[1]);
    expect(shelfOrder).toEqual(['guides', 'builds', 'runs', 'news', 'community']);
    expect((html.match(/data-home-video-shelf=/g) ?? []).length).toBe(5);
    expect(html).toContain('data-home-video-shelf-all="guides"');
    expect(html).toContain('href="/videos?category=guides"');
    expect(html).toContain('All 5');
    expect(html).not.toContain('Walkthroughs, mechanics explainers');
    expect(html).not.toContain('Build showcases, team compositions');
    expect(html).not.toContain('Challenge runs, boss fights');
    expect(html).not.toContain('Patch news, updates');
    expect(html).not.toContain('Community events, spotlights');
    const guidesHtml = html.slice(
      html.indexOf('data-home-video-shelf="guides"'),
      html.indexOf('data-home-video-shelf="builds"'),
    );
    expect((guidesHtml.match(/data-video-card="/g) ?? []).length).toBe(4);
    expect(guidesHtml).toContain('vidGuides02');
    expect(guidesHtml).not.toContain('vidGuides05');
    // Featured (vidRuns0001) is excluded from its runs shelf; the only-video shelf shows the muted empty line.
    const runsHtml = html.slice(
      html.indexOf('data-home-video-shelf="runs"'),
      html.indexOf('data-home-video-shelf="news"'),
    );
    expect(runsHtml).toContain('data-home-video-shelf-empty="runs"');
    expect(runsHtml).toContain('No videos in this category yet.');
    expect(runsHtml).not.toContain('data-video-card=');
    expect(runsHtml).not.toContain('vidRuns0001');
    const newsHtml = html.slice(
      html.indexOf('data-home-video-shelf="news"'),
      html.indexOf('data-home-video-shelf="community"'),
    );
    expect((newsHtml.match(/data-video-card="/g) ?? []).length).toBe(1);
    expect(newsHtml).toContain('vidNews0001');
    // 1 featured + 4 guides + 1 builds + 0 runs + 1 news + 1 community = 8 cards; featured appears once.
    expect((html.match(/data-video-card="/g) ?? []).length).toBe(8);
    expect((html.match(/data-video-card="vidRuns0001"/g) ?? []).length).toBe(1);
    // Compact cards: no "Watch page" details link, no description text, inline playback only after click.
    expect(html).not.toContain('Watch page');
    expect(html).not.toContain('data-video-details');
    expect(html).not.toContain('data-video-desc');
    expect(html).not.toContain('A community walkthrough recorded for Siralim Ultimate.');
    expect(html).not.toContain('<iframe');
    expect(html).not.toContain('youtube-nocookie.com');
    expect(html).not.toMatch(/\stitle=/);
    expect(html).not.toMatch(/<(?:input|select|textarea|form)\b/);
    expect(html).not.toContain('Curated fallback');

    // A newly added video (later addedAt) becomes Featured; its category shelf updates with no duplicate.
    const newest = makeVideo({
      id: 'vidNewest01', title: 'Newest Guide', category: 'guides', recordedOn: '2024-01-01', addedAt: 1750000000001,
    });
    const withNewest = render(createElement(HomeVideosSection, { feed: { ...feed, videos: [...videos, newest] } }));
    expect(withNewest).toContain('data-featured-video="vidNewest01"');
    expect(withNewest).toContain('href="/videos/watch/vidNewest01"');
    expect((withNewest.match(/data-video-card="vidNewest01"/g) ?? []).length).toBe(1);
    expect(withNewest).toContain('All 6');
    // Previous featured returns to its own runs shelf instead of showing an empty line.
    const runsAfter = withNewest.slice(
      withNewest.indexOf('data-home-video-shelf="runs"'),
      withNewest.indexOf('data-home-video-shelf="news"'),
    );
    expect(runsAfter).toContain('data-video-card="vidRuns0001"');
    expect(runsAfter).not.toContain('No videos in this category yet.');
    // Adding an even newer video moves vidNewest01 into the guides shelf (newest-added first).
    const evenNewer = makeVideo({
      id: 'vidNewest02', title: 'Even Newer Run', category: 'runs', recordedOn: '2023-01-01', addedAt: 1750000000002,
    });
    const withTwoNewer = render(createElement(HomeVideosSection, { feed: { ...feed, videos: [...videos, newest, evenNewer] } }));
    expect(withTwoNewer).toContain('data-featured-video="vidNewest02"');
    const guidesAfter = withTwoNewer.slice(
      withTwoNewer.indexOf('data-home-video-shelf="guides"'),
      withTwoNewer.indexOf('data-home-video-shelf="builds"'),
    );
    expect((guidesAfter.match(/data-video-card="/g) ?? []).length).toBe(4);
    expect(guidesAfter.indexOf('vidNewest01')).toBeLessThan(guidesAfter.indexOf('vidGuides02'));

    const fallback = render(createElement(HomeVideosSection, {
      feed: { status: 'ready', videos: videos.slice(0, 2), source: 'fallback', error: null },
    }));
    expect(fallback).toContain('data-videos-source="fallback"');
    expect(fallback).toContain('>Curated fallback<');
    expect(fallback).toContain('data-videos-fallback-note');
    expect(fallback).toContain('Curated fallback — live video feed unavailable.');
    expect(fallback).toContain('data-video-card="vidGuides02"');

    const loading = render(createElement(HomeVideosSection, {
      feed: { status: 'loading', videos: [], source: 'none', error: null },
    }));
    expect(loading).toContain('data-videos-state="loading"');
    expect(loading).toContain('aria-busy="true"');
    expect(loading).toContain('Loading videos…');
    expect(loading).not.toContain('data-video-card=');

    const empty = render(createElement(HomeVideosSection, {
      feed: { status: 'ready', videos: [], source: 'none', error: null },
    }));
    expect(empty).toContain('data-videos-empty');
    expect(empty).toContain('No videos yet');
    expect(empty).toContain('Videos will appear here soon.');
    expect(empty).not.toContain('data-video-card=');
    expect(empty).not.toContain('data-home-video-featured');
    expect(empty).toContain('href="/videos"');
    expect(empty).not.toMatch(/\stitle=/);

    // Successful empty live feed stays live-empty: no fallback badge/note and no curated cards.
    const liveEmpty = render(createElement(HomeVideosSection, {
      feed: { status: 'ready', videos: [], source: 'live', error: null },
    }));
    expect(liveEmpty).toContain('data-videos-source="live"');
    expect(liveEmpty).toContain('data-videos-empty');
    expect(liveEmpty).toContain('No videos yet');
    expect(liveEmpty).not.toContain('Curated fallback');
    expect(liveEmpty).not.toContain('data-videos-fallback-note');
    expect(liveEmpty).not.toContain('data-video-card=');
  });

  it('loads the homepage video feed through a mocked fetcher (live, live-empty, fallback, empty, error)', async () => {
    const sample: CommunityVideo = {
      id: 'vidMocked01', title: 'Mocked Video', creator: 'Mock Creator', creatorUrl: null,
      description: 'Mocked description', category: 'guides', durationSeconds: 125, recordedOn: '2025-09-01',
      tags: ['mock'], addedAt: 1756684800000, updatedAt: 1756684800000,
    };
    const live = await loadVideosFeed(async () => ({ videos: [sample], source: 'live' }));
    expect(live).toEqual({ status: 'ready', videos: [sample], source: 'live', error: null });
    const html = render(createElement(HomeVideosSection, { feed: live }));
    expect(html).toContain('data-featured-video="vidMocked01"');
    expect(html).toContain('Mocked Video');
    expect(html).toContain('Mock Creator');
    expect(html).not.toContain('Curated fallback');

    const liveEmpty = await loadVideosFeed(async () => ({ videos: [], source: 'live' }));
    expect(liveEmpty).toEqual({ status: 'ready', videos: [], source: 'live', error: null });
    const liveEmptyHtml = render(createElement(HomeVideosSection, { feed: liveEmpty }));
    expect(liveEmptyHtml).toContain('data-videos-empty');
    expect(liveEmptyHtml).not.toContain('Curated fallback');
    expect(liveEmptyHtml).not.toContain('data-video-card=');

    const fallback = await loadVideosFeed(async () => ({ videos: [sample], source: 'fallback' }));
    expect(fallback.source).toBe('fallback');
    const fallbackHtml = render(createElement(HomeVideosSection, { feed: fallback }));
    expect(fallbackHtml).toContain('Curated fallback');
    expect(fallbackHtml).toContain('data-videos-fallback-note');

    const empty = await loadVideosFeed(async () => ({ videos: [], source: 'none' }));
    expect(empty).toEqual({ status: 'ready', videos: [], source: 'none', error: null });
    expect(render(createElement(HomeVideosSection, { feed: empty }))).toContain('Videos will appear here soon.');

    const failed = await loadVideosFeed(async () => {
      throw new Error('offline');
    });
    expect(failed).toMatchObject({ status: 'error', videos: [], source: 'none', error: 'offline' });
    const failedHtml = render(createElement(HomeVideosSection, { feed: failed }));
    expect(failedHtml).toContain('data-videos-empty');
    expect(failedHtml).toContain('Videos will appear here soon.');
    expect(failedHtml).not.toContain('data-video-card=');
  });

  it('wires the homepage container to the deferred videos feed', () => {
    const home = fs.readFileSync(path.join(ROOT, 'src/features/home/WelcomeHomePage.tsx'), 'utf8');
    expect(home).toContain('useVideosFeed({ defer: true })');
    expect(home).toContain('<HomeVideosSection feed={videos} />');
    expect(home.indexOf('<CommunityRail')).toBeLessThan(home.indexOf('<HomeVideosSection'));
    expect(home.indexOf('<HomeVideosSection')).toBeLessThan(home.indexOf('<CodexGallery'));
  });

  it('renders the simplified Codex gallery: quiet heading, plain sub-labels, ALL links, real counts/links and no editorial copy', () => {
    const html = render(createElement(CodexGallery, { index: testIndex }));
    expect(html).toContain('<h2 class="w-sec-title" id="w-codex-title">Codex</h2>');
    expect(html).toContain('Open Codex');
    expect(html).not.toContain('w-sec-kicker');
    expect(html).not.toContain('Five classes. One living codex.');
    expect(html).not.toContain('The Codex');
    const panels = [...html.matchAll(/data-codex-panel="([a-z]+)"/g)].map((m) => m[1]);
    expect(panels).toEqual(['classes', 'specs', 'spells', 'relics', 'creatures', 'realms', 'statuses']);
    for (const label of ['Classes', 'Specializations', 'Spells', 'Relics', 'Creatures', 'Realms', 'Statuses']) {
      expect(html).toContain(`>${label}</h3>`);
    }
    expect(html).toContain('All 43');
    expect((html.match(/data-codex-class=/g) ?? []).length).toBe(5);
    expect((html.match(/data-codex-spec=/g) ?? []).length).toBe(10);
    expect((html.match(/data-codex-spell=/g) ?? []).length).toBe(4);
    expect((html.match(/data-codex-creature=/g) ?? []).length).toBe(6);
    expect((html.match(/data-codex-realm=/g) ?? []).length).toBe(8);
    expect((html.match(/data-codex-relic=/g) ?? []).length).toBe(6);
    expect((html.match(/data-codex-status=/g) ?? []).length).toBe(8);
    expect((html.match(/<canvas /g) ?? []).length).toBe(7);
    expect(html).toContain('href="/codex?entry=realm:pack:caustic-reactor:rd7"');
    expect(html).toContain('href="/codex?entry=status:burning"');
    expect(html).toContain('href="/codex?entry=spell:firestorm"');
    expect(html).toContain('href="/codex?entry=spec:hell-knight"');
    expect(html).toContain('href="/codex?entry=relic:blazefury"');
    expect(html).toContain('href="/codex?entry=creature:asura-bonebreaker"');
    expect(html).toContain('href="/codex?tab=specs"');
    expect(html).toContain('href="/codex?tab=spells"');
    expect(html).toContain('href="/codex?tab=relics"');
    expect(html).toContain('href="/codex?tab=creatures"');
    expect(html).toContain('href="/codex?tab=scenarios"');
    expect(html).toContain('href="/codex?tab=reference"');
    for (const removed of [
      'Explore', 'Open realms', 'Explore specs', 'Spells in motion', 'Relics in motion',
      'Status constellation', 'Realm gates', 'All specs', 'All spells', 'All relics', 'All statuses',
    ]) {
      expect(html, removed).not.toContain(removed);
    }
    expect(html).not.toMatch(/\stitle=/);
    expect(html).not.toMatch(/<(?:input|select|textarea|form)\b/);
  });

  it('assembles the full page in Director\'s Cut order with quiet headings, no editorial/motion copy and no inputs/totals', () => {
    const zeroHtml = render(createElement(WelcomeHomeView, viewProps()));
    expect(zeroHtml).toContain('class="welcome-page"');
    expect(zeroHtml).toContain('data-welcome-home="true"');
    expect(zeroHtml).toContain('data-saved-count="0"');
    const order = [
      'data-welcome-hero', 'data-film-band', 'data-your-atlas', 'data-recommended', 'data-community',
      'data-home-videos', 'data-codex-gallery',
    ];
    let cursor = -1;
    for (const marker of order) {
      const at = zeroHtml.indexOf(marker);
      expect(at, marker).toBeGreaterThan(cursor);
      cursor = at;
    }
    for (const heading of [
      '<h2 class="w-sec-title" id="w-atlas-title">Your Atlas</h2>',
      '<h2 class="w-sec-title" id="w-rec-title">Recommended</h2>',
      '<h2 class="w-sec-title" id="w-comm-title">Community builds</h2>',
      '<h2 class="w-sec-title" id="w-videos-title">Videos</h2>',
      '<h2 class="w-sec-title" id="w-codex-title">Codex</h2>',
    ]) {
      expect(zeroHtml).toContain(heading);
    }
    expect(zeroHtml).not.toContain('w-sec-kicker');
    for (const removed of [
      'in motion', 'Choose your legend', 'Built by players', 'Community videos',
      'Five classes', 'constellation', 'Spec constellation', 'Explore specs', 'Open realms',
      'Watch page', 'Featured · Newest', 'Open pick',
      'Walkthroughs, mechanics explainers', 'Build showcases, team compositions', 'Challenge runs, boss fights',
      'Patch news, updates', 'Community events, spotlights',
      'Curated from the Siralim Ultimate community', 'Matched from your saved builds',
      'Pick a specialization, add creatures', 'Your builds, in motion.',
    ]) {
      expect(zeroHtml, removed).not.toContain(removed);
    }
    expect(zeroHtml).not.toContain('w-card-tagline');
    expect(zeroHtml).not.toContain('w-sec-kicker');
    expect(zeroHtml).not.toContain('data-more-like');
    expect(zeroHtml).not.toContain('data-atlas-total');
    expect(zeroHtml).not.toContain('6,609');
    expect(zeroHtml).not.toMatch(/<(?:input|select|textarea|form)\b/);
    expect(zeroHtml).not.toMatch(/\stitle=/);

    const saved = [
      savedClone(0, 'saved-hk-mid', '2026-12-29T10:00:00.000Z', 'Hell Knight — Infernal Vanguard (Mid)'),
      savedClone(2, 'saved-cleric', '2026-12-28T10:00:00.000Z', 'Cleric — Dawnward Choir (Endgame)'),
    ];
    const moreLike = moreLikeYours({ savedBuilds: saved, curated, community: [], data: testData, index: testIndex });
    const savedHtml = render(createElement(WelcomeHomeView, viewProps({ savedBuilds: saved, moreLike })));
    expect(savedHtml).toContain('data-saved-count="2"');
    expect(savedHtml).toContain('data-more-like');
    expect(savedHtml.indexOf('data-recommended')).toBeLessThan(savedHtml.indexOf('data-more-like'));
    expect(savedHtml.indexOf('data-more-like')).toBeLessThan(savedHtml.indexOf('data-community'));
    expect(savedHtml.indexOf('data-community')).toBeLessThan(savedHtml.indexOf('data-home-videos'));
    expect(savedHtml.indexOf('data-home-videos')).toBeLessThan(savedHtml.indexOf('data-codex-gallery'));
    expect(savedHtml).toContain('data-continue-card="saved-hk-mid"');
    expect(savedHtml).not.toContain('Start your first build');
  });
});

/* ==========================================================================
   Shell routing, nav + link-only contracts
   ========================================================================== */
describe('shell routing + nav for the Director\'s Cut home', () => {
  const app = fs.readFileSync(path.join(ROOT, 'src/App.tsx'), 'utf8');
  const homePage = fs.readFileSync(path.join(ROOT, 'src/features/home/HomePage.tsx'), 'utf8');

  it('routes / to the welcome home, /builds to Builds and keeps curated showcase + shared alias routes', () => {
    expect(app).toContain('<Route path="/" element={<WelcomeHomePage />} />');
    expect(app).toContain('<Route path="/builds" element={<HomePage />} />');
    expect(app).toContain('<Route path="/showcase/:slug" element={<ShowcaseBuildPage />} />');
    expect(app).toContain('<Route path="/shared" element={<Navigate to="/builds?tab=shared" replace />} />');
    expect(app).toContain('<Route path="/tutorial" element={<Navigate to="/builds" replace />} />');
    expect(app).toContain('<Route path="/guides" element={<Navigate to="/builds" replace />} />');
    expect(app).toContain('<Route path="/import/:code" element={<HomePage />} />');
    expect(app).toContain('<Route path="/videos" element={<VideosHubPage />} />');
    expect(app).toContain('<Route path="/videos/watch/:videoId" element={<VideoWatchPage />} />');
    expect(app).toContain("import('./features/videos/VideosHubPage')");
    expect(app).toContain("import('./features/videos/VideoWatchPage')");
  });

  it('points the brand at / and keeps Builds/Codex icon-only nav + minimal footer', () => {
    expect(app).toContain('<Link to="/" className="brand" aria-label="Siralim Atlas — Home">');
    expect(app).toContain('content="Siralim Atlas — Home"');
    expect(app).toContain('aria-label="Builds"');
    expect(app).toContain('to="/builds"');
    expect(app).toContain('to="/codex"');
    expect(app).not.toMatch(/to="\/"[^>]*>\s*<TopbarIcon[^>]*Hammer/);
    expect(app).not.toMatch(/to="\/"[^>]*aria-label="Home"/);
    const mobileStart = app.indexOf('function MobileNav()');
    const mobileEnd = app.indexOf('function ShellFooter()');
    const mobile = app.slice(mobileStart, mobileEnd);
    expect((mobile.match(/<Link\b/g) ?? []).length).toBe(2);
    expect(mobile).toContain('to="/builds"');
    expect(mobile).toContain('to="/codex"');
    const footer = app.slice(mobileEnd, app.indexOf('function RoutedApp()'));
    expect(footer).toContain('GitHub');
    expect(footer).toContain('Owner');
    for (const banned of ['Changelog', 'Tutorial', 'Wiki', 'Home', 'Snapshot', 'tagline']) {
      expect(footer).not.toContain(banned);
    }
  });

  it('implements /builds?new=1 as a one-shot createBuild + Workbench navigation', () => {
    expect(homePage).toContain('const newParam = searchParams.get(\'new\');');
    expect(homePage).toContain('if (!isNewBuildRequest(newParam))');
    expect(homePage).toContain('next.delete(\'new\');');
    expect(homePage).toContain('newBuildStartedRef.current = true;');
    expect(homePage).toContain('const created = createBuild();');
    expect(homePage).toContain('navigate(`/build/${created.id}`, { replace: true, state: { chooseSpec: true } });');
  });

  it('keeps the homepage link-only (no createBuild/edit handlers) and free of native titles/inputs', () => {
    const home = fs.readFileSync(path.join(ROOT, 'src/features/home/WelcomeHomePage.tsx'), 'utf8');
    const sections = fs.readFileSync(path.join(ROOT, 'src/features/home/WelcomeSections.tsx'), 'utf8');
    for (const text of [home, sections]) {
      expect(text).not.toMatch(/<(?:input|select|textarea|form)\b/);
      expect(text).not.toMatch(/<[a-z][a-z0-9-]*\b[^>]*\stitle=/);
      expect(text).not.toMatch(/\bcreateBuild\b/);
      expect(text).not.toMatch(/\bAtlas totals\b/);
    }
  });
});

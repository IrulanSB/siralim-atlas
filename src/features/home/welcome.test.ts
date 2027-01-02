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
import { makeEmptyGem, summarizeIssues, validateBuild } from '../../lib/build';
import { evaluateBuild } from '../../lib/sim/evaluate';
import { consistencyOf } from '../../lib/sim/metrics';
import { DEFAULT_SIM_OPTIONS } from '../../lib/sim/types';
import { referenceEntryById } from '../../lib/referenceEntries';
import { makeTestBuild, makeTestSharedRecord, testData, testIndex } from '../playbook/playbookTestFixtures';
import {
  WelcomeHero, WelcomeHomeView, heroBrandLine, type WelcomeHomeViewProps,
} from './WelcomeHomePage';
import {
  CodexGallery, CommunityRail, FilmBand, HomeVideosSection, MoreLikeRail, RecommendedDeck,
  WelcomeAtlas, homeMenuItems, homeMenuTargetFromElement, type HomeMenuTarget,
} from './WelcomeSections';
import type { CommunityVideo, CommunityVideoSeries } from '../../lib/videos';
import { loadVideosFeed, type VideosFeedState } from '../videos/videoFeed';
import { featuredVideo, homeVideoShelves, sortSeriesNewest, sortVideosNewest } from '../videos/videoModel';
import {
  APPROVED_HERO_LIMIT, APPROVED_RECOMMENDED_LIMIT, CURATED_LOADOUT_DEFS, SHOWCASE_INTERVAL_MS,
  SHOWCASE_SIZE, approvedBuildCard, approvedBuildCards, assetUrl, atlasTotals, buildCuratedBuild,
  curatedShowcaseSlides, evaluateShowcaseSlide, formatPercentValue, formatTurnsValue,
  heroArtForBuild, heroFxForBuild, savedBuildVisual, scenarioDisplayName, showcaseMetricViews,
  sortSavedBuilds, type ShowcaseMetrics,
} from './welcomeShowcase';
import { FX_DEFS, FILM_BAND_SPRITE_IDS, HERO_FX_BY_CURATED_KEY, type FxKey } from './showcaseFx';
import {
  COMMUNITY_LIMIT, SHOWCASE_CLASSES, SHOWCASE_CREATURE_IDS, SHOWCASE_REALMS, SHOWCASE_RELIC_FX,
  SHOWCASE_RELIC_ICONS, SHOWCASE_SPEC_IDS, SHOWCASE_SPELLS, SHOWCASE_STATUSES, codexClassItems,
  codexCreatureItems, codexRealmItems, codexRelicItems, codexSpecItems, codexSpellItems,
  codexStatusItems, communityModelFromCards, communityNoteFor, communityShowcaseModel,
  dailyFeaturedCard, dailyFeaturedIndex, explorerCatalogue, filmBandSpritePaths, localDateKey,
  moreLikeYours, themeTokens,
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

/* ==========================================================================
   Fixtures — real approved Shared builds (the only homepage build source)
   ========================================================================== */

/** Curated showcase definitions remain committed data for the legacy /showcase route. */
const routeSlides = curatedShowcaseSlides(testData, testIndex);
const CURATED_TITLES = ['Infernal Vanguard', 'Corpse Bloom', 'Dawnward Choir', 'Herbling Grove', 'Efreet Living Flame'];

function approvedRecord(index: number, overrides: Partial<SharedBuildRecord> = {}): SharedBuildRecord {
  const source = routeSlides[index % routeSlides.length];
  const slug = overrides.slug ?? `approved-build-${index + 1}`;
  const name = overrides.name ?? `Approved Build ${index + 1}`;
  const author = overrides.author ?? `Author ${index + 1}`;
  const specId = overrides.specId !== undefined ? overrides.specId : source.build.specializationId ?? null;
  const specName = overrides.specName !== undefined
    ? overrides.specName
    : (specId ? testIndex.specById.get(specId)?.name ?? null : null);
  return makeTestSharedRecord(overrides.build ?? source.build, {
    id: overrides.id ?? `shared:${slug}`,
    slug,
    name,
    buildName: overrides.buildName ?? name,
    specId,
    specName,
    anySpec: specId === null,
    author,
    credit: overrides.credit ?? author,
    description: overrides.description ?? `Player-shared build notes ${index + 1}.`,
    stage: overrides.stage ?? 'guilds',
    stageLabel: overrides.stageLabel ?? 'Guilds',
    rd: overrides.rd ?? null,
    tags: overrides.tags ?? [],
    approvedAt: overrides.approvedAt ?? `2026-12-${String(index + 1).padStart(2, '0')}T00:00:00.000Z`,
    ...overrides,
  });
}

const APPROVED_RECORDS: SharedBuildRecord[] = Array.from({ length: 7 }, (_, i) => approvedRecord(i));
const APPROVED_CARDS = approvedBuildCards(APPROVED_RECORDS, testIndex);
const HERO_CARDS = APPROVED_CARDS.slice(0, APPROVED_HERO_LIMIT);
const RECOMMENDED_CARDS = APPROVED_CARDS.slice(0, APPROVED_RECOMMENDED_LIMIT);
const TODAY = new Date(2026, 11, 31);
const DAILY = dailyFeaturedCard(APPROVED_CARDS, TODAY);

function savedFromSlide(index: number, id: string, updatedAt: string, name?: string): Build {
  const base = routeSlides[index % routeSlides.length].build;
  return {
    ...base,
    id,
    name: name ?? `Saved build ${index + 1}`,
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

const render = (node: ReturnType<typeof createElement>) => renderToStaticMarkup(createElement(MemoryRouter, null, node));
/** Decode React's HTML-escaped apostrophe for plain text assertions. */
const plainText = (html: string) => html.replace(/&#x27;|&#39;/g, "'");

/* ==========================================================================
   Real approved Shared builds — card mapping
   ========================================================================== */

describe('real approved Shared showcase builds (homepage source)', () => {
  it('maps approved Shared records to real cards with real metadata and assets', () => {
    expect(APPROVED_RECORDS).toHaveLength(7);
    expect(APPROVED_CARDS).toHaveLength(7);
    expect(new Set(APPROVED_CARDS.map((card) => card.slug)).size).toBe(7);
    for (const [i, card] of APPROVED_CARDS.entries()) {
      expect(card.key).toBe(`shared:approved-build-${i + 1}`);
      expect(card.slug).toBe(`approved-build-${i + 1}`);
      expect(card.title).toBe(`Approved Build ${i + 1}`);
      expect(card.owner).toBe(`Author ${i + 1}`);
      expect(card.href).toBe(`/shared/approved-build-${i + 1}`);
      expect(card.href.startsWith('/showcase/')).toBe(false);
      expect(card.className).not.toBe('No class');
      expect(card.specName).not.toBe('Any specialization');
      expect(card.specIconUrl).toBeTruthy();
      expect(card.classIconUrl).toBeTruthy();
      expect(card.stageLabel).toBe('Guilds');
      expect(card.rd).toBeNull();
      expect(card.sprites.length).toBeGreaterThanOrEqual(1);
      for (const sprite of card.sprites) expect(fs.existsSync(publicFile(sprite)), sprite).toBe(true);
      for (const sprite of card.heroSprites) expect(fs.existsSync(publicFile(sprite)), sprite).toBe(true);
      expect(card.heroSprites).toEqual(heroArtForBuild(card.build, testIndex));
      expect(card.fx.spell in FX_DEFS).toBe(true);
      expect(card.fx.relic.startsWith('relic')).toBe(true);
      expect(card.fx.creature.length).toBeGreaterThan(0);
      expect(card.description).toBe(`Player-shared build notes ${i + 1}.`);
    }
    // Five distinct real classes across the first five approved records.
    expect(new Set(HERO_CARDS.map((card) => card.className)).size).toBe(5);
    expect(APPROVED_HERO_LIMIT).toBe(5);
    expect(APPROVED_RECOMMENDED_LIMIT).toBe(6);
  });

  it('derives class from the build (fusion class first) and spec from build.specializationId via the index', () => {
    const base = makeTestBuild({ id: 'class-test', name: 'Class Test' });
    const lifeCreature = testData.creatures.find((c) => c.klass === 'Life')!;
    const deathCreature = testData.creatures.find((c) => c.klass === 'Death')!;
    const build: Build = {
      ...base,
      specializationId: 'spec:animator',
      party: base.party.map((slot, i) => (i === 0
        ? { ...slot, creatureId: lifeCreature.id, fusionId: deathCreature.id }
        : { ...slot, creatureId: null, fusionId: null })),
    };
    // Record claims a wrong spec name and no specId — the build + index win.
    const card = approvedBuildCard(makeTestSharedRecord(build, {
      id: 'shared:fusion-card', slug: 'fusion-card', name: 'Fusion Card', author: 'Real Author',
      specId: null, specName: 'Wrong Name', rd: 64, tags: ['burn', 'efreet', '  ', 'third'],
      stage: 'guilds', stageLabel: 'Guilds', description: '  Real   description  with   spaces. ',
    }), testIndex)!;
    expect(card.className).toBe('Death');
    expect(card.specId).toBe('spec:animator');
    expect(card.specName).toBe('Animator');
    expect(card.specIconUrl).toBeTruthy();
    expect(card.classIconUrl).toBeTruthy();
    expect(card.rd).toBe(64);
    expect(card.tags).toEqual(['burn', 'efreet', 'third']);
    expect(card.description).toBe('Real description with spaces.');
    expect(card.href).toBe('/shared/fusion-card');

    // Unknown stage / invalid RD are omitted rather than shown as fake metadata.
    const sparse = approvedBuildCard(makeTestSharedRecord(build, {
      id: 'shared:sparse', slug: 'sparse', name: 'Sparse', stage: 'unknown', stageLabel: 'Unknown', rd: Number.NaN,
    }), testIndex)!;
    expect(sparse.stageLabel).toBeNull();
    expect(sparse.rd).toBeNull();
    // Spec falls back to record.specName only when the build has no specializationId.
    const anySpec = approvedBuildCard(makeTestSharedRecord({ ...build, specializationId: null }, {
      id: 'shared:any', slug: 'any', name: 'Any Spec', specId: null, specName: 'Any Build',
    }), testIndex)!;
    expect(anySpec.specId).toBeNull();
    expect(anySpec.specName).toBe('Any Build');
    expect(anySpec.specIconUrl).toBeNull();
    expect(anySpec.className).toBe('Death');
  });

  it('skips invalid records, dedupes by slug and keeps the approved feed order', () => {
    const good = approvedRecord(0);
    const noBuild = { ...approvedRecord(1), build: null as unknown as Build };
    const emptyParty = approvedRecord(2, { build: { ...routeSlides[2].build, party: [] } });
    const duplicateSlug = approvedRecord(3, { slug: 'approved-build-1', id: 'shared:other-id', name: 'Duplicate' });
    const cards = approvedBuildCards([good, noBuild, emptyParty, duplicateSlug, approvedRecord(4)], testIndex);
    expect(cards.map((card) => card.slug)).toEqual(['approved-build-1', 'approved-build-5']);
    expect(approvedBuildCards(null, testIndex)).toEqual([]);
    expect(approvedBuildCards([], testIndex)).toEqual([]);
    // Slug falls back to the record id when slug is blank.
    const noSlug = approvedBuildCard(approvedRecord(0, { id: 'shared:fallback-slug', slug: '  ' }), testIndex)!;
    expect(noSlug.slug).toBe('fallback-slug');
    expect(noSlug.href).toBe('/shared/fallback-slug');
  });

  it('derives hero spell / relic / creature FX from the build contents with class fallback', () => {
    const base = emptySavedBuild('fx-build', 'FX Build');
    const slot = base.party[0];
    const clearOthers = base.party.slice(1).map((s) => ({
      ...s, creatureId: null, fusionId: null, gems: [], nether: { ...s.nether, spellIds: [] },
    }));
    const withSpell = (spellId: string) => ({
      ...slot,
      artifact: { ...slot.artifact, spellSlotId: null },
      nether: { ...slot.nether, spellIds: [] },
      gems: [{ ...makeEmptyGem(), spellId }],
    });
    const fxBuild: Build = {
      ...base,
      party: [
        { ...withSpell('spell:firestorm'), creatureId: 'creature:kaito-seraph', fusionId: null },
        ...clearOthers,
      ],
      relics: [{ id: 'fx-relic', relicId: 'relic:blazefury', bearer: 0, rank: 1 }],
    };
    expect(heroFxForBuild(fxBuild, testIndex)).toEqual({
      spell: 'firestorm', relic: 'relicblazefury', creature: 'seraph',
    });
    const meteor = { ...fxBuild, party: [{ ...withSpell('spell:meteor-shower'), creatureId: null, fusionId: null }, ...clearOthers], relics: [] };
    const natureCreature = testData.creatures.find((c) => c.klass === 'Nature'
      && !/seraph|herbling|efreet|lich|animat|asura/i.test(`${c.name} ${c.family}`))!;
    const natureBuild: Build = {
      ...meteor,
      party: [{ ...withSpell('spell:holy-explosion'), creatureId: natureCreature.id, fusionId: null }, ...clearOthers],
      relics: [{ id: 'arb', relicId: 'relic:arbiter', bearer: 0, rank: 1 }],
    };
    expect(heroFxForBuild(natureBuild, testIndex)).toEqual({
      spell: 'holyexplosion', relic: 'relicarbiter', creature: 'herbling',
    });
    // No spells, relics or recognized creatures → deterministic class fallback (empty build → gold chaos default).
    expect(heroFxForBuild(base, testIndex)).toEqual({
      spell: 'firestorm', relic: 'relicblazefury', creature: 'asura',
    });
    const lifeCreature = testData.creatures.find((c) => c.klass === 'Life'
      && !/seraph|herbling|efreet|lich|animat|asura/i.test(`${c.name} ${c.family}`))!;
    const lifeBuild: Build = {
      ...base,
      party: [{ ...slot, creatureId: lifeCreature.id, fusionId: null, gems: [], nether: { ...slot.nether, spellIds: [] } }],
      relics: [],
    };
    expect(heroFxForBuild(lifeBuild, testIndex)).toEqual({
      spell: 'holyexplosion', relic: 'relic5740ng', creature: 'seraph',
    });
  });

  it('keeps curated showcase assets available for the legacy /showcase/:slug route only', () => {
    // Curated route data still materializes valid builds (route page untouched).
    expect(CURATED_LOADOUT_DEFS).toHaveLength(SHOWCASE_SIZE);
    expect(routeSlides).toHaveLength(SHOWCASE_SIZE);
    expect(routeSlides.map((slide) => slide.title)).toEqual(CURATED_TITLES);
    for (let i = 0; i < routeSlides.length; i += 1) {
      const def = CURATED_LOADOUT_DEFS[i];
      const build = buildCuratedBuild(def, testData);
      expect(build.id).toBe(`curated:${def.slug}`);
      expect(build.party).toHaveLength(6);
      expect(summarizeIssues(validateBuild(build, testData, testIndex))).toEqual({ error: 0, warning: 0, info: 0 });
      expect(routeSlides[i].ctaTo).toBe(`/showcase/${def.slug}`);
      expect(routeSlides[i].heroSprites).toHaveLength(7);
      for (const sprite of routeSlides[i].sprites) expect(fs.existsSync(publicFile(sprite)), sprite).toBe(true);
    }
    // Homepage sources never import or render the curated showcase builds / Simulated metrics.
    const home = fs.readFileSync(path.join(ROOT, 'src/features/home/WelcomeHomePage.tsx'), 'utf8');
    const sections = fs.readFileSync(path.join(ROOT, 'src/features/home/WelcomeSections.tsx'), 'utf8');
    const content = fs.readFileSync(path.join(ROOT, 'src/features/home/welcomeContent.ts'), 'utf8');
    for (const text of [home, sections, content]) {
      expect(text).not.toContain('curatedShowcaseSlides');
      expect(text).not.toContain('evaluateShowcaseSlide');
      expect(text).not.toContain('evaluateBuild');
      expect(text).not.toContain('curatedShowcase.json');
      expect(text).not.toContain('Simulated');
    }
    expect(home).not.toContain('/showcase/');
    expect(sections).not.toContain('/showcase/');
    expect(content).not.toContain('Curated fallback');
    // Legacy route page still consumes curatedShowcaseSlides.
    const routePage = fs.readFileSync(path.join(ROOT, 'src/features/home/ShowcaseBuildPage.tsx'), 'utf8');
    expect(routePage).toContain('curatedShowcaseSlides');
    expect(fs.existsSync(path.join(ROOT, 'src/features/home/curatedShowcase.json'))).toBe(true);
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

  it('keeps the curated route FX mapping for /showcase/:slug', () => {
    expect(Object.keys(HERO_FX_BY_CURATED_KEY).sort()).toEqual(routeSlides.map((slide) => slide.key).sort());
    for (const slide of routeSlides) {
      const set = HERO_FX_BY_CURATED_KEY[slide.key];
      expect(set.spell in FX_DEFS, `${slide.key} spell`).toBe(true);
      expect(set.relic.startsWith('relic'), `${slide.key} relic`).toBe(true);
      expect(['asura', 'animatus', 'seraph', 'herbling', 'efreet']).toContain(set.creature);
    }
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
   Legacy route metrics + saved build visual metadata
   ========================================================================== */
describe('legacy route metrics formatting + saved build visuals', () => {
  it('evaluates the curated route builds with the real engine (route page only)', () => {
    const cleric = routeSlides.find((slide) => slide.key === 'curated:cleric')!;
    const metrics = evaluateShowcaseSlide(cleric, testData, testIndex)!;
    expect(metrics.scenarioId).toBe(cleric.scenarioId);
    expect(metrics.scenarioLabel).toBe('Unsullied Meadows · RD 415');
    expect(showcaseMetricViews(metrics)[0].value).toBe('7.00k');
    const direct = evaluateBuild(
      cleric.build, testData, testIndex,
      { ...DEFAULT_SIM_OPTIONS, scenario: 'library', scenarioId: 'realm:pack:unsullied-meadows:rd415', realmDepth: 415 },
      'atlas', ['expected', 'worst'],
    );
    expect(metrics.damage).toBe(direct.expected.totalDamage);
    expect(metrics.turns).toBe(direct.expected.ttkTurns);
    expect(metrics.consistencyPct).toBe(consistencyOf(direct.expected.totalDamage, direct.worst.totalDamage).pct);
    expect(scenarioDisplayName(testData, 'realm:pack:unsullied-meadows:rd415')).toBe('Unsullied Meadows · RD 415');
    expect(scenarioDisplayName(testData, 'realm:missing')).toBe('Scenario unavailable');
  });

  it('formats empty, partial and rounded metric values honestly', () => {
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
    } as ShowcaseMetrics);
    expect(view.every((cell) => cell.barPct === 0)).toBe(true);
    expect(view[0].value).toBe('0');
  });

  it('sorts saved builds newest-first and exposes saved visual metadata', () => {
    const older = savedFromSlide(0, 'old', '2026-12-01T00:00:00.000Z', 'Older');
    const newer = savedFromSlide(1, 'new', '2026-12-29T00:00:00.000Z', 'Newer');
    const tie = savedFromSlide(2, 'tie', '2026-12-29T00:00:00.000Z', 'Tie');
    expect(sortSavedBuilds([older, newer, tie]).map((build) => build.id)).toEqual(['new', 'tie', 'old']);

    const saved = savedFromSlide(2, 'saved-cleric', '2026-12-29T10:00:00.000Z');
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
    const rotationSrc = fs.readFileSync(path.join(ROOT, 'src/features/home/welcomeRotation.ts'), 'utf8');
    // No autoplay with a single slide; pause on hover/focus/hidden/reduced motion stays intact.
    expect(rotationSrc).toContain('count <= 1');
    expect(rotationSrc).toContain('prefers-reduced-motion: reduce');
    expect(rotationSrc).toContain('pageHidden');
    expect(rotationSrc).toContain(':focus-visible');
  });

  it('derives real catalogue-level Explorer counts (creatures / specs / scenarios, no records total)', () => {
    expect(atlasTotals(testData)).toEqual({ records: 6609, scenarios: 1003, creatures: 1362, specs: 43 });
    expect(explorerCatalogue(testData)).toEqual({ creatures: '1,362', specs: '43', scenarios: '1,003' });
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
   Daily featured — deterministic by local date among real approved builds
   ========================================================================== */
describe('Daily featured (deterministic pick among approved Shared builds)', () => {
  it('formats the local date key and picks the same approved build for the same day', () => {
    expect(localDateKey(new Date(2026, 11, 31))).toBe('2026-12-31');
    expect(localDateKey(new Date(2027, 0, 5))).toBe('2027-01-05');
    const date = new Date(2026, 11, 31);
    const first = dailyFeaturedCard(APPROVED_CARDS, date);
    const second = dailyFeaturedCard(APPROVED_CARDS, new Date(2026, 11, 31, 23, 59));
    expect(first).not.toBeNull();
    expect(first!.dateKey).toBe('2026-12-31');
    expect(first!.dateLabel).toBe('Dec 31');
    expect(first!.card.key).toBe(second!.card.key);
    expect(first!.card.key).toBe(APPROVED_CARDS[dailyFeaturedIndex('2026-12-31', APPROVED_CARDS.length)].key);
    expect(APPROVED_CARDS.map((card) => card.key)).toContain(first!.card.key);
    expect(first!.card.href.startsWith('/shared/')).toBe(true);
    expect(dailyFeaturedCard([], date)).toBeNull();
    expect(DAILY).not.toBeNull();
  });

  it('cycles through valid approved builds across a month and is stable per date key', () => {
    const seen = new Set<string>();
    for (let day = 1; day <= 28; day += 1) {
      const date = new Date(2027, 1, day);
      const pick = dailyFeaturedCard(APPROVED_CARDS, date)!;
      seen.add(pick.card.key);
      const idx = dailyFeaturedIndex(pick.dateKey, APPROVED_CARDS.length);
      expect(idx).toBeGreaterThanOrEqual(0);
      expect(idx).toBeLessThan(APPROVED_CARDS.length);
      expect(pick.card.key).toBe(APPROVED_CARDS[idx].key);
    }
    expect(seen.size).toBeGreaterThanOrEqual(2);
    expect(dailyFeaturedIndex('2026-12-31', 0)).toBe(0);
    expect(dailyFeaturedCard(APPROVED_CARDS.slice(0, 1), new Date(2027, 0, 1))!.card.key).toBe(APPROVED_CARDS[0].key);
  });
});

/* ==========================================================================
   More like your builds — real approved Shared builds only
   ========================================================================== */
describe('More like your builds (saved-build matching against approved builds only)', () => {
  it('returns nothing with zero saved builds or zero approved builds', () => {
    expect(moreLikeYours({ savedBuilds: [], community: APPROVED_RECORDS, index: testIndex })).toEqual([]);
    expect(moreLikeYours({ savedBuilds: undefined, community: APPROVED_RECORDS, index: testIndex })).toEqual([]);
    const saved = savedFromSlide(0, 'saved-any', '2026-12-29T00:00:00.000Z', 'My Save');
    expect(moreLikeYours({ savedBuilds: [saved], community: [], index: testIndex })).toEqual([]);
  });

  it('matches the same specialization first against real approved Shared builds', () => {
    const hkSaved = savedFromSlide(0, 'saved-hk-mid', '2026-12-29T10:00:00.000Z', 'My Hell Knight Ladder');
    const matches = moreLikeYours({ savedBuilds: [hkSaved], community: APPROVED_RECORDS, index: testIndex });
    expect(matches.length).toBeGreaterThanOrEqual(1);
    expect(matches[0]).toMatchObject({
      kind: 'community', title: 'Approved Build 1', owner: 'Author 1',
      href: '/shared/approved-build-1', reasonKind: 'spec', reasonText: 'Same spec · Community',
    });
    expect(matches[0].key).toBe('community:shared:approved-build-1');
    expect(matches[0].sprites.length).toBeGreaterThanOrEqual(1);
    for (const sprite of matches[0].sprites) expect(fs.existsSync(publicFile(sprite)), sprite).toBe(true);
    expect(matches.every((match) => match.href.startsWith('/shared/'))).toBe(true);
    expect(matches.some((match) => match.href.includes('/showcase/'))).toBe(false);
  });

  it('falls back to same-class matches labelled with the saved specialization', () => {
    // Candidate is a Life build with a different spec (Cleric); saved build is a Life Evoker.
    const custom = approvedRecord(0, {
      slug: 'life-only', id: 'shared:life-only', name: 'Life Approved', author: 'Life Author',
      build: { ...routeSlides[2].build, specializationId: 'spec:cleric' }, specId: 'spec:cleric', specName: 'Cleric',
    });
    const saved = savedFromSlide(2, 'saved-evoker', '2026-12-29T00:00:00.000Z', 'My Evoker Experiment');
    saved.specializationId = 'spec:evoker';
    const matches = moreLikeYours({ savedBuilds: [saved], community: [custom], index: testIndex });
    expect(matches[0]).toMatchObject({
      title: 'Life Approved', reasonKind: 'class', reasonText: 'Matches your Evoker save',
      owner: 'Life Author', href: '/shared/life-only',
    });
  });

  it('matches remaining builds by shared theme words from title, tags and description', () => {
    const themed = approvedRecord(0, {
      slug: 'herbling-theme', id: 'shared:herbling-theme', name: 'Herbling Fan Club',
      tags: ['herbling'], description: 'Garden combo notes.',
    });
    const saved = emptySavedBuild('saved-theme', 'Herbling Fan');
    const matches = moreLikeYours({ savedBuilds: [saved], community: [themed], index: testIndex });
    expect(matches).toHaveLength(1);
    expect(matches[0]).toMatchObject({
      title: 'Herbling Fan Club', reasonKind: 'theme', reasonText: 'Shares your herbling theme',
    });
    expect(themeTokens('The Herbling Build — Endgame')).toEqual(['herbling']);
    expect(themeTokens('Garden combo notes')).toEqual(['garden', 'combo', 'notes']);
    // Description-only overlap also matches (token coverage includes the record description).
    const described = approvedRecord(0, {
      slug: 'desc-theme', id: 'shared:desc-theme', name: 'Plain Name', description: 'Uses a zygomorphic engine.',
    });
    const descMatches = moreLikeYours({
      savedBuilds: [emptySavedBuild('saved-desc', 'Zygomorphic Plan')], community: [described], index: testIndex,
    });
    expect(descMatches[0]?.reasonText).toBe('Shares your zygomorphic theme');
  });

  it('skips approved candidates the player already saved verbatim (dedupe)', () => {
    const savedExact = savedFromSlide(0, 'saved-exact', '2026-12-29T00:00:00.000Z', 'Approved Build 1');
    const matches = moreLikeYours({ savedBuilds: [savedExact], community: APPROVED_RECORDS, index: testIndex });
    expect(matches.find((match) => match.href === '/shared/approved-build-1')).toBeUndefined();
  });

  it('caps the rail at six matches when many approved builds qualify', () => {
    const saved = savedFromSlide(0, 'saved-hk', '2026-12-29T00:00:00.000Z', 'My Hell Knight Run');
    const many: SharedBuildRecord[] = Array.from({ length: 9 }, (_, i) => approvedRecord(i, {
      slug: `chaos-${i + 1}`, id: `shared:chaos-${i + 1}`, name: `Chaos Approved ${i + 1}`,
      specId: 'spec:hell-knight', specName: 'Hell Knight',
    }));
    const matches = moreLikeYours({ savedBuilds: [saved], community: many, index: testIndex, limit: 6 });
    expect(matches).toHaveLength(6);
    expect(matches.every((match) => match.kind === 'community')).toBe(true);
  });
});

/* ==========================================================================
   Community — real approved Shared builds only (no curated fallback)
   ========================================================================== */
describe('Community showcase (approved Shared builds only)', () => {
  const approved = approvedRecord(1, {
    slug: 'test-approved-build', id: 'shared:test-approved-build', name: 'Test Approved Build',
    author: 'Grave Tester', specId: 'spec:animator', specName: 'Animator',
  });

  it('stays empty with honest lean notes for empty / loading / error states and never shows fallback cards', () => {
    const empty = communityShowcaseModel({ seed: [], live: [], status: 'empty', index: testIndex });
    expect(empty.mode).toBe('empty');
    expect(empty.approvedCount).toBe(0);
    expect(empty.cards).toEqual([]);
    expect(empty.note).toBe('No approved community builds yet.');

    const loading = communityShowcaseModel({ seed: [], live: [], status: 'loading', index: testIndex });
    expect(loading.mode).toBe('empty');
    expect(loading.cards).toEqual([]);
    expect(loading.note).toBe('Loading approved community builds…');

    const idle = communityShowcaseModel({ seed: [], live: [], status: 'idle', index: testIndex });
    expect(idle.note).toBe('Loading approved community builds…');

    const failed = communityShowcaseModel({ seed: [], live: [], status: 'error', index: testIndex });
    expect(failed.mode).toBe('empty');
    expect(failed.cards).toEqual([]);
    expect(failed.note).toBe("Couldn't load community builds.");
    expect(communityShowcaseModel({ seed: [], live: [], status: 'ready', index: testIndex }).status).toBe('empty');

    for (const model of [empty, loading, failed]) {
      const html = render(createElement(CommunityRail, { model }));
      expect(html).toContain('data-community-mode="empty"');
      expect(html).not.toContain('data-community-card=');
      expect(html.match(/data-community-card=/g) ?? []).toHaveLength(0);
      expect(html).toContain('data-community-note');
      expect(plainText(html)).toContain(model.note);
      expect(html).toContain('data-community-share');
      expect(html).toContain('href="/builds?tab=shared"');
      expect(html).toContain('Share yours');
      expect(html).toContain('Submit a build →');
      expect(html).not.toContain('Curated fallback');
      expect(html).not.toContain('/showcase/');
      for (const title of CURATED_TITLES) expect(html).not.toContain(title);
    }
  });

  it('shows approved Community cards with real metadata when the live feed (or bundled shard) has approved records', () => {
    const live = communityShowcaseModel({ seed: [], live: [approved], status: 'ready', index: testIndex });
    expect(live.mode).toBe('approved');
    expect(live.status).toBe('ready');
    expect(live.approvedCount).toBe(1);
    expect(live.cards).toHaveLength(1);
    expect(live.cards[0]).toMatchObject({
      kind: 'approved', badge: 'Community', title: 'Test Approved Build', owner: 'Grave Tester',
      className: 'Death', specName: 'Animator', href: '/shared/test-approved-build',
      stageLabel: 'Guilds', rd: null,
    });
    expect(live.cards[0].sprites.length).toBeGreaterThan(0);
    expect(live.note).toBe('1 approved Shared build — Community picks shown.');
    expect(communityNoteFor('ready', 3)).toBe('3 approved Shared builds — Community picks shown.');
    expect(COMMUNITY_LIMIT).toBe(4);

    // Bundled snapshot records are real approved records too while the live feed is loading.
    const seeded = communityShowcaseModel({ seed: [approved], live: [], status: 'loading', index: testIndex });
    expect(seeded.mode).toBe('approved');
    expect(seeded.status).toBe('ready');
    expect(seeded.cards[0].badge).toBe('Community');

    const merged = communityShowcaseModel({ seed: [approved], live: [approved], status: 'ready', index: testIndex });
    expect(merged.cards).toHaveLength(1);
    expect(merged.approvedCount).toBe(1);

    const many = communityShowcaseModel({
      seed: [], live: APPROVED_RECORDS, status: 'ready', index: testIndex,
    });
    expect(many.cards).toHaveLength(COMMUNITY_LIMIT);
    expect(many.approvedCount).toBe(APPROVED_RECORDS.length);

    const fromCards = communityModelFromCards(APPROVED_CARDS, 'ready');
    expect(fromCards.cards).toHaveLength(COMMUNITY_LIMIT);
    expect(communityModelFromCards([], 'error')).toMatchObject({
      mode: 'empty', status: 'error', cards: [], note: "Couldn't load community builds.",
    });
  });
});

/* ==========================================================================
   Codex visual modules (all ids verified against committed data)
   ========================================================================== */
describe('Codex visual modules (real ids, data, icons and accents)', () => {
  it('resolves 5 classes, 10 specs, 4 spell FX, 6 creatures, 8 realms, 6 relics and 8 statuses', () => {
    const classes = codexClassItems();
    expect(classes).toHaveLength(5);
    for (const cls of classes) {
      expect(cls.href).toBe(`/codex?tab=creatures&cClass=${cls.name}`);
      expect(publicExistsForUrl(cls.iconUrl), cls.name).toBe(true);
      expect(cls.sprites).toHaveLength(2);
      for (const sprite of cls.sprites) expect(fs.existsSync(publicFile(sprite)), sprite).toBe(true);
      expect(cls.palette.rgb.length).toBeGreaterThan(0);
      expect(cls.palette.hex).not.toBe('#c0a25c');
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
      expect(spell.accent.length).toBeGreaterThan(0);
    }
    expect(new Set(spells.map((spell) => spell.accent)).size).toBe(4);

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
      expect(creature.palette.hex).not.toBe('#c0a25c');
    }

    expect(SHOWCASE_REALMS).toHaveLength(8);
    const realms = codexRealmItems();
    for (const realm of realms) {
      expect(testIndex.scenarioById.has(realm.entry), realm.entry).toBe(true);
      expect(realm.href).toBe(`/codex?entry=${realm.entry}`);
      expect(publicExistsForUrl(realm.iconUrl), realm.label).toBe(true);
      expect(realm.accent.length).toBeGreaterThan(0);
    }
    expect(new Set(realms.map((realm) => realm.accent)).size).toBe(8);

    expect(SHOWCASE_RELIC_FX).toHaveLength(3);
    expect(SHOWCASE_RELIC_ICONS).toHaveLength(3);
    const relics = codexRelicItems(testIndex);
    expect(relics).toHaveLength(6);
    expect(relics.filter((relic) => relic.fx).map((relic) => relic.name)).toEqual(['Blazefury', 'Arbiter', '5740-NG']);
    for (const relic of relics) {
      expect(testIndex.relicById.has(relic.id), relic.id).toBe(true);
      expect(relic.href).toBe(`/codex?entry=${relic.id}`);
      expect(relic.accent.length).toBeGreaterThan(0);
      if (!relic.fx) expect(publicExistsForUrl(relic.iconUrl), relic.id).toBe(true);
    }

    expect(SHOWCASE_STATUSES).toHaveLength(8);
    const statuses = codexStatusItems();
    for (const status of statuses) {
      expect(referenceEntryById(testData.reference, status.entry), status.entry).not.toBeNull();
      expect(status.href).toBe(`/codex?entry=${status.entry}`);
      expect(publicExistsForUrl(status.iconUrl), status.name).toBe(true);
      expect(status.accent.length).toBeGreaterThan(0);
    }
    expect(SHOWCASE_CLASSES.map((cls) => cls.name)).toEqual(['Chaos', 'Death', 'Life', 'Nature', 'Sorcery']);
  });
});

/* ==========================================================================
   Presentational markup (SSR)
   ========================================================================== */
describe('Director\'s Cut home markup (real approved builds + colorful Codex)', () => {
  const viewProps = (overrides: Partial<WelcomeHomeViewProps> = {}): WelcomeHomeViewProps => ({
    slides: HERO_CARDS,
    heroStatus: 'ready',
    activeIndex: 0,
    cycle: 1,
    paused: false,
    reducedMotion: false,
    savedBuilds: [] as Build[],
    data: testData,
    index: testIndex,
    daily: DAILY,
    catalogue: explorerCatalogue(testData),
    moreLike: [],
    recommended: RECOMMENDED_CARDS,
    community: communityModelFromCards(APPROVED_CARDS, 'ready'),
    videos: { status: 'ready', videos: [], series: [], source: 'none', error: null },
    ...overrides,
  });

  it('renders the Living Portal hero for real approved builds: sprites, 3 FX canvases, real metadata, shared CTA, arrows and dots', () => {
    const active = HERO_CARDS[0];
    const html = render(createElement(WelcomeHero, { slides: HERO_CARDS, status: 'ready', activeIndex: 0, cycle: 1 }));
    expect(html).toContain('data-welcome-hero');
    expect(html).toContain(`data-active-key="${active.key}"`);
    expect(html).toContain('data-active-source="shared"');
    expect(html).toContain(`data-hero-sprite="main"`);
    expect((html.match(/data-hero-sprite="/g) ?? []).length).toBe(active.heroSprites.length);
    expect(active.heroSprites.length).toBe(7);
    expect(html).toContain(active.heroSprites[0]);
    expect(html).toContain('id="heroFx"');
    expect(html).toContain('id="heroRelic"');
    expect(html).toContain('id="heroCreature"');
    // Real metadata instead of simulated metrics.
    expect(html).toContain('data-hero-meta');
    expect(html).toContain('data-hero-meta-cell="author"');
    expect(html).toContain('Author 1');
    expect(html).toContain('data-hero-meta-cell="class"');
    expect(html).toContain('data-hero-meta-cell="spec"');
    expect(html).toContain('data-hero-meta-cell="era"');
    expect(html).toContain('Guilds');
    expect(html).not.toContain('data-hero-meta-cell="rd"');
    expect(html).not.toContain('data-hero-metrics');
    expect(html).not.toContain('Simulated');
    expect(html).not.toContain('w-sim-chip');
    expect(html).not.toContain('data-hero-sim');
    // CTA → real shared build route.
    expect(html).toContain('Open build');
    expect(html).toContain(`href="${active.href}"`);
    expect(html).toContain('data-hero-cta="shared"');
    expect(html).not.toContain('/showcase/');
    expect(html).toContain('Browse builds');
    expect(html).toContain('href="/builds"');
    expect(html).toContain('aria-label="Previous build"');
    expect(html).toContain('aria-label="Next build"');
    expect(html).toContain('aria-roledescription="carousel"');
    expect((html.match(/data-hero-dot=/g) ?? []).length).toBe(HERO_CARDS.length);
    // Dots are icon-only.
    expect((html.match(/data-hero-dot="\d"[^>]*><\/button>/g) ?? []).length).toBe(HERO_CARDS.length);
    expect(html).toContain('aria-current="true"');
    expect(html).toContain('data-slide-source="shared"');
    expect(html).not.toContain('data-slide-source="curated"');
    // No source chip, native titles or inputs.
    expect(html).not.toContain('data-slide-source-chip');
    expect(html).not.toMatch(/\stitle=/);
    expect(html).not.toMatch(/<(?:input|select|textarea|form)\b/);
    // Active title renders once; other build names appear only inside dot aria-labels.
    expect(html).toContain(`<h1 class="w-name">${active.title}</h1>`);
    for (const other of HERO_CARDS.slice(1)) {
      expect(html).not.toContain(`<h1 class="w-name">${other.title}</h1>`);
    }
  });

  it('renders one approved build cleanly without dots or arrows (no auto-advance affordances)', () => {
    const one = [HERO_CARDS[0]];
    const html = render(createElement(WelcomeHero, { slides: one, status: 'ready', activeIndex: 0 }));
    expect(html).toContain('data-active-source="shared"');
    expect(html).toContain('Open build');
    expect(html).not.toContain('data-hero-dot');
    expect(html).not.toContain('data-hero-prev');
    expect(html).not.toContain('data-hero-next');
    expect(html).not.toContain('aria-roledescription="carousel"');
    expect(html).not.toContain('Simulated');
    expect(html).not.toMatch(/\stitle=/);
  });

  it('renders the honest brand portal with useful CTAs when zero approved builds exist (loading / error / empty)', () => {
    const lines: Array<[string, string]> = [
      ['loading', 'Loading approved community builds…'],
      ['idle', 'Loading approved community builds…'],
      ['error', "Couldn't load community builds."],
      ['empty', 'No approved community builds yet.'],
    ];
    for (const [status, line] of lines) {
      expect(heroBrandLine(status as never)).toBe(line);
      const html = render(createElement(WelcomeHero, { slides: [], status: status as never, activeIndex: 0 }));
      expect(html).toContain('data-welcome-hero');
      expect(html).toContain('data-active-source="brand"');
      expect(html).toContain(`data-hero-empty="${status}"`);
      expect(html).toContain('<h1 class="w-name">Siralim Atlas</h1>');
      expect(plainText(html)).toContain(line);
      expect(html).toContain('data-hero-cta="brand"');
      expect(html).toContain('Submit a build');
      expect(html).toContain('href="/builds?tab=shared"');
      expect(html).toContain('data-hero-new');
      expect(html).toContain('href="/builds?new=1"');
      expect(html).not.toContain('data-hero-dot');
      expect(html).not.toContain('data-hero-prev');
      expect(html).not.toContain('data-hero-next');
      expect(html).not.toContain('data-hero-meta');
      expect(html).not.toContain('Simulated');
      expect(html).not.toContain('Author 1');
      expect(html).not.toContain('/showcase/');
      expect(html).not.toMatch(/\stitle=/);
      expect(html).not.toMatch(/<(?:input|select|textarea|form)\b/);
      // Three real FX canvases remain rendered as ambient decoration (no fake build data).
      expect(html).toContain('id="heroFx"');
      expect(html).toContain('id="heroRelic"');
      expect(html).toContain('id="heroCreature"');
      for (const title of ['Approved Build 1', ...CURATED_TITLES]) expect(html).not.toContain(title);
    }
  });

  it('applies paused and reduced-motion classes while keeping manual controls working', () => {
    const html = render(createElement(WelcomeHero, {
      slides: HERO_CARDS, status: 'ready', activeIndex: 1, cycle: 2, paused: true, reducedMotion: true,
    }));
    expect(html).toContain('is-paused');
    expect(html).toContain('is-reduced');
    expect(html).toContain(`data-active-key="${HERO_CARDS[1].key}"`);
    expect(html).toContain('aria-current="true"');
    expect((html.match(/data-hero-dot=/g) ?? []).length).toBe(HERO_CARDS.length);
    expect(html).toContain('data-hero-prev');
    expect(html).toContain('data-hero-next');
    expect(html).toContain(HERO_CARDS[1].title);
    expect(html).not.toContain('data-hero-metrics');
  });

  it('renders the film band as a duplicated eager marquee of real sprites (seamless loop)', () => {
    const html = render(createElement(FilmBand));
    expect(html).toContain('data-film-band');
    expect((html.match(/<img /g) ?? []).length).toBe(40);
    expect((html.match(/loading="lazy"/g) ?? []).length).toBe(0);
    expect(html).toContain('sprites/spr_crits_battle_2126.png');
  });

  it('renders a quiet Your Atlas zero-saved state with approved Daily featured and real metadata (no Simulated)', () => {
    const html = render(createElement(WelcomeAtlas, {
      savedBuilds: [], data: testData, index: testIndex, daily: DAILY,
      catalogue: explorerCatalogue(testData), ambientCard: HERO_CARDS[0],
    }));
    expect(html).toContain('id="your-atlas"');
    expect(html).toContain('data-your-atlas');
    expect(html).toContain('<h2 class="w-sec-title" id="w-atlas-title">Your Atlas</h2>');
    expect(html).not.toContain('w-sec-kicker');
    expect(html).not.toContain('Your builds, in motion.');
    expect(html).toContain('data-continue-card="empty"');
    expect(html).toContain('Start your first build');
    expect(html).toContain('data-empty-new');
    expect(html).toContain('href="/builds?new=1"');
    expect(html).toContain('data-empty-import');
    expect(html).toContain('href="/builds?import=1"');
    expect(html).toContain('data-recent-empty');
    expect(html).toContain('Recent builds · none yet');
    expect(html).not.toContain('data-recent-builds');
    // Daily featured: deterministic real approved build, date label, real metadata, shared link.
    expect(html).toContain('data-daily-featured="2026-12-31"');
    expect(html).toContain('Daily featured · Dec 31');
    expect(html).toContain(`href="${DAILY!.card.href}"`);
    expect(html).toContain(`data-daily-slug="${DAILY!.card.slug}"`);
    expect(html).toContain(DAILY!.card.title);
    expect(html).toContain(`by ${DAILY!.card.owner}`);
    expect(html).toContain('data-home-menu="build"');
    expect(html).not.toContain('Simulated');
    expect(html).not.toContain('w-sim-chip');
    expect(html).not.toContain('/showcase/');
    expect(html).not.toContain('Open pick');
    // Explorer: 5/5 classes, real catalogue counts, class links, next unlock nudge.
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
    expect(html).not.toContain('data-atlas-total');
    expect(html).not.toContain('6,609');
    expect((html.match(/data-quick-action=/g) ?? []).length).toBe(4);
    expect(html).not.toMatch(/\stitle=/);
    expect(html).not.toMatch(/<(?:input|select|textarea|form)\b/);

    // Zero approved builds → no Daily featured tile, no curated daily pick.
    const noDaily = render(createElement(WelcomeAtlas, {
      savedBuilds: [], data: testData, index: testIndex, daily: null,
      catalogue: explorerCatalogue(testData), ambientCard: null,
    }));
    expect(noDaily).not.toContain('data-daily-featured');
    expect(noDaily).not.toContain('Daily featured');
    expect(noDaily).not.toContain('/showcase/');
    expect(noDaily).toContain('data-explorer-count="creatures"');
  });

  it('renders Your Atlas saved state with Continue, Recent builds, real sprites and saved context-menu attrs', () => {
    const saved = [
      savedFromSlide(0, 'saved-hk', '2026-12-29T10:00:00.000Z', 'My Ladder Knight'),
      savedFromSlide(1, 'saved-anim', '2026-12-20T16:15:00.000Z', 'My Animator Run'),
      savedFromSlide(2, 'saved-pyro', '2026-12-19T21:05:00.000Z', 'My Cleanser Run'),
    ];
    const html = render(createElement(WelcomeAtlas, {
      savedBuilds: saved, data: testData, index: testIndex, daily: DAILY,
      catalogue: explorerCatalogue(testData),
    }));
    expect(html).toContain('href="/build/saved-hk"');
    expect(html).toContain('data-continue-card="saved-hk"');
    expect(html).toContain('data-continue-open="true"');
    expect(html).toContain('Continue building');
    expect(html).toContain('My Ladder Knight');
    expect(html).toContain('data-recent-builds');
    expect((html.match(/data-recent-card=/g) ?? []).length).toBe(3);
    expect(html).not.toContain('data-recent-empty');
    expect(html).not.toContain('data-continue-card="empty"');
    expect(html).toContain('sprites/spr_crits_battle_2126.png');
    expect((html.match(/data-home-menu="saved"/g) ?? []).length).toBe(4);
    expect(html).toContain('data-menu-name="My Ladder Knight"');
    // Daily featured is still present with real approved metadata.
    expect(html).toContain(`data-daily-featured="2026-12-31"`);
    expect(html).not.toContain('Simulated');
    expect(html).not.toMatch(/\stitle=/);
  });

  it('renders the Recommended rail with real approved builds only (0 / 1 / many)', () => {
    expect(render(createElement(RecommendedDeck, { cards: [] }))).toBe('');
    const singleHtml = render(createElement(RecommendedDeck, { cards: [APPROVED_CARDS[0]] }));
    expect(singleHtml).toContain('w-rec-grid is-single');
    expect((singleHtml.match(/data-rec-card=/g) ?? []).length).toBe(1);
    expect(singleHtml).toContain('by Author 1');
    expect(singleHtml).not.toContain('Simulated');

    const html = render(createElement(RecommendedDeck, { cards: RECOMMENDED_CARDS }));
    expect(html).toContain('id="recommended"');
    expect(html).toContain('<h2 class="w-sec-title" id="w-rec-title">Recommended</h2>');
    expect(html).not.toContain('w-sec-kicker');
    expect(html).not.toContain('Choose your legend');
    expect(html).not.toContain('Recommended · Curated');
    expect((html.match(/data-rec-card=/g) ?? []).length).toBe(RECOMMENDED_CARDS.length);
    expect(html).toContain('data-rec-card="approved-build-1"');
    expect(html).toContain('href="/shared/approved-build-1"');
    expect(html).toContain('Approved Build 1');
    expect(html).toContain('by Author 1');
    expect(html).not.toContain('Simulated');
    expect(html).not.toContain('w-sim-chip');
    expect(html).not.toContain('Curated');
    expect(html).not.toContain('Open build');
    expect(html).not.toContain('/showcase/');
    expect((html.match(/data-home-menu="build"/g) ?? []).length).toBe(RECOMMENDED_CARDS.length);
    expect(html).toContain('data-menu-author="Author 1"');
    // Optional real metadata shows only when present (approved fixture records have era "Guilds", no RD/tags).
    expect((html.match(/data-rec-extra/g) ?? []).length).toBe(RECOMMENDED_CARDS.length);
    expect(html).toContain('data-rec-extra="true">Guilds</span>');
    const withMeta = approvedBuildCard(approvedRecord(0, {
      slug: 'meta-card', id: 'shared:meta-card', name: 'Meta Card', tags: ['burn', 'efreet'], rd: 64, stage: 'guilds', stageLabel: 'Guilds',
    }), testIndex)!;
    const metaHtml = render(createElement(RecommendedDeck, { cards: [withMeta] }));
    expect(metaHtml).toContain('Guilds · RD 64 · burn · efreet');
    const sparse = approvedBuildCard(approvedRecord(0, {
      slug: 'sparse-card', id: 'shared:sparse-card', name: 'Sparse Card', tags: [], rd: null, stage: 'unknown', stageLabel: 'Unknown',
    }), testIndex)!;
    expect(render(createElement(RecommendedDeck, { cards: [sparse] }))).not.toContain('data-rec-extra');
    for (const title of CURATED_TITLES) expect(html).not.toContain(title);
    expect(html).not.toMatch(/\stitle=/);
  });

  it('hides More like your builds with zero saves/matches and renders real approved cards with reasons', () => {
    expect(render(createElement(MoreLikeRail, { matches: [], savedCount: 0 }))).toBe('');
    expect(render(createElement(MoreLikeRail, { matches: [], savedCount: 2 }))).toBe('');
    const hkMid = savedFromSlide(0, 'saved-hk-mid', '2026-12-29T10:00:00.000Z', 'My Hell Knight Mid');
    const matches = moreLikeYours({ savedBuilds: [hkMid], community: APPROVED_RECORDS, index: testIndex });
    const html = render(createElement(MoreLikeRail, { matches, savedCount: 1 }));
    expect(html).toContain('data-more-like');
    expect(html).toContain('More like your builds');
    expect(html).toContain('data-like-reason="spec"');
    expect(html).toContain('Same spec · Community');
    expect(html).toContain('data-like-card="community:shared:approved-build-1"');
    expect(html).toContain('data-like-kind="community"');
    expect(html).toContain('href="/shared/approved-build-1"');
    expect(html).toContain('by Author 1');
    expect(html).not.toContain('Simulated');
    expect(html).not.toContain('Curated');
    expect(html).not.toContain('/showcase/');
    expect(html).not.toContain('Matched from your saved builds');
    expect(html).not.toContain('Open build');
    expect((html.match(/data-home-menu="build"/g) ?? []).length).toBe(matches.length);
    expect(html).not.toMatch(/\stitle=/);
  });

  it('renders Community approved-only states with a Share yours tile (single card clean, no fallback)', () => {
    const one = communityShowcaseModel({ seed: [], live: [APPROVED_RECORDS[0]], status: 'ready', index: testIndex });
    const approvedHtml = render(createElement(CommunityRail, { model: one }));
    expect(approvedHtml).toContain('data-community-mode="approved"');
    expect(approvedHtml).toContain('data-community-status="ready"');
    expect(approvedHtml).toContain('w-comm-grid is-single');
    expect(approvedHtml).toContain('w-comm-card is-wide');
    expect((approvedHtml.match(/data-community-card="approved"/g) ?? []).length).toBe(1);
    expect(approvedHtml).toContain('>Community<');
    expect(approvedHtml).toContain('href="/shared/approved-build-1"');
    expect(approvedHtml).toContain('by Author 1');
    expect(approvedHtml).toContain('data-community-share');
    expect(approvedHtml).toContain('Share yours');
    expect(approvedHtml).toContain('Submit a build →');
    expect(approvedHtml).not.toContain('data-community-note');
    expect(approvedHtml).not.toContain('data-community-card="fallback"');
    expect(approvedHtml).not.toContain('Curated fallback');
    expect(approvedHtml).not.toContain('curated fallback shown');
    expect(approvedHtml).not.toContain('Simulated');
    expect(approvedHtml).not.toContain('/showcase/');
    expect((approvedHtml.match(/data-home-menu="build"/g) ?? []).length).toBe(1);

    const many = communityShowcaseModel({ seed: [], live: APPROVED_RECORDS, status: 'ready', index: testIndex });
    const manyHtml = render(createElement(CommunityRail, { model: many }));
    expect(manyHtml).not.toContain('is-single');
    expect((manyHtml.match(/data-community-card="approved"/g) ?? []).length).toBe(COMMUNITY_LIMIT);
    expect(manyHtml).toContain('data-community-share');
    expect(manyHtml).not.toContain('data-community-note');
    for (const title of CURATED_TITLES) expect(manyHtml).not.toContain(title);
    expect(manyHtml).not.toContain('Curated');
  });

  it('renders the Videos section: rotating Featured, Series shelf, all 5 shelves, live-empty and fallback states', () => {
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
    const makeSeries = (overrides: Partial<CommunityVideoSeries> & { id: string; title: string }): CommunityVideoSeries => ({
      creator: 'Series Creator',
      creatorUrl: 'https://www.youtube.com/@series',
      category: 'guides',
      description: 'A playlist series.',
      videoCount: 12,
      thumbnailVideoId: 'vidGuides01',
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-02T00:00:00.000Z',
      ...overrides,
    });
    const series: CommunityVideoSeries[] = [
      makeSeries({ id: 'PLseriesOlder01', title: 'Older Series', createdAt: '2026-11-01T00:00:00.000Z', updatedAt: '2026-11-02T00:00:00.000Z' }),
      makeSeries({ id: 'PLseriesNewer01', title: 'Newer Series', category: 'builds', createdAt: '2026-12-10T00:00:00.000Z', updatedAt: '2026-12-11T00:00:00.000Z' }),
    ];
    const sorted = sortVideosNewest(videos);
    const featured = featuredVideo(sorted)!;
    expect(featured).toBeTruthy();
    const feed: VideosFeedState = { status: 'ready', videos, series, source: 'live', error: null };
    const html = render(createElement(HomeVideosSection, { feed }));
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
    // Featured rotates via featuredVideo (default now) — rendered card matches the model pick.
    expect(html).toContain(`data-featured-video="${featured.id}"`);
    expect(html).toContain('data-video-featured-chip');
    expect(html).toContain('href="/videos/watch/' + featured.id + '"');
    expect((html.match(new RegExp(`data-video-card="${featured.id}"`, 'g')) ?? []).length).toBe(1);
    // Series shelf sits directly under Featured and above category shelves; newest series first.
    const seriesAt = html.indexOf('data-home-video-series');
    const featuredAt = html.indexOf('data-home-video-featured');
    const firstShelfAt = html.indexOf('data-home-video-shelf="guides"');
    expect(seriesAt).toBeGreaterThan(featuredAt);
    expect(seriesAt).toBeLessThan(firstShelfAt);
    const seriesHtml = html.slice(html.indexOf('data-home-video-series'), firstShelfAt);
    expect(seriesHtml).toContain('>Series</h3>');
    expect((seriesHtml.match(/data-series-card=/g) ?? []).length).toBe(2);
    expect(seriesHtml).toContain('href="/videos/series/PLseriesNewer01"');
    expect(seriesHtml).toContain('href="/videos/series/PLseriesOlder01"');
    expect(seriesHtml.indexOf('PLseriesNewer01')).toBeLessThan(seriesHtml.indexOf('PLseriesOlder01'));
    expect(seriesHtml).toContain('Newer Series');
    expect(sortSeriesNewest(series).map((entry) => entry.id)).toEqual(['PLseriesNewer01', 'PLseriesOlder01']);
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
    // Shelves follow homeVideoShelves for the rotating featured pick (featured excluded from its shelf).
    const shelves = homeVideoShelves(sorted, featured.id);
    for (const shelf of shelves) {
      const start = html.indexOf(`data-home-video-shelf="${shelf.category}"`);
      const nextMarkers = shelves.map((s) => html.indexOf(`data-home-video-shelf="${s.category}"`))
        .filter((at) => at > start);
      const end = nextMarkers.length > 0 ? Math.min(...nextMarkers) : html.length;
      const slice = html.slice(start, end);
      if (shelf.videos.length > 0) {
        expect((slice.match(/data-video-card="/g) ?? []).length, shelf.category).toBe(shelf.videos.length);
        expect(slice, shelf.category).not.toContain('data-home-video-shelf-empty');
        if (shelf.category === featured.category) expect(slice).not.toContain(featured.id);
      } else {
        expect(slice, shelf.category).toContain(`data-home-video-shelf-empty="${shelf.category}"`);
        expect(slice, shelf.category).toContain('No videos in this category yet.');
      }
    }
    // The rendered cards match the rotating featured pick + model shelves (each shelf capped at 4).
    const totalCards = (html.match(/data-video-card="/g) ?? []).length;
    expect(totalCards).toBe(1 + shelves.reduce((n, shelf) => n + shelf.videos.length, 0));
    expect((html.match(new RegExp(`data-video-card="${featured.id}"`, 'g')) ?? []).length).toBe(1);
    for (const shelf of shelves) {
      for (const video of shelf.videos) expect(html).toContain(`data-video-card="${video.id}"`);
    }
    expect(html).not.toContain('Watch page');
    expect(html).not.toContain('data-video-details');
    expect(html).not.toContain('data-video-desc');
    expect(html).not.toContain('A community walkthrough recorded for Siralim Ultimate.');
    expect(html).not.toContain('<iframe');
    expect(html).not.toContain('youtube-nocookie.com');
    expect(html).not.toMatch(/\stitle=/);
    expect(html).not.toMatch(/<(?:input|select|textarea|form)\b/);
    expect(html).not.toContain('Curated fallback');

    // Series shelf is hidden when there are zero series (and legacy feeds without `series`).
    const noSeries = render(createElement(HomeVideosSection, { feed: { ...feed, series: [] } }));
    expect(noSeries).not.toContain('data-home-video-series');
    expect(noSeries).toContain('data-home-video-shelf="guides"');
    const legacyFeed = render(createElement(HomeVideosSection, {
      feed: { status: 'ready', videos, source: 'live', error: null } as VideosFeedState,
    }));
    expect(legacyFeed).not.toContain('data-home-video-series');
    // A feed with only series (no videos) still shows the series shelf, not the empty-videos panel.
    const seriesOnly = render(createElement(HomeVideosSection, {
      feed: { status: 'ready', videos: [], series, source: 'live', error: null },
    }));
    expect(seriesOnly).toContain('data-home-video-series');
    expect(seriesOnly).not.toContain('data-videos-empty');
    expect(seriesOnly).not.toContain('data-home-video-featured');
    expect((seriesOnly.match(/data-series-card=/g) ?? []).length).toBe(2);

    // Adding newly added videos keeps the featured returned by featuredVideo and includes all videos once.
    const newest = makeVideo({
      id: 'vidNewest01', title: 'Newest Guide', category: 'guides', recordedOn: '2024-01-01', addedAt: 1750000000001,
    });
    const newerPool = sortVideosNewest([...videos, newest]);
    const newerFeatured = featuredVideo(newerPool)!;
    const withNewest = render(createElement(HomeVideosSection, { feed: { ...feed, videos: [...videos, newest] } }));
    expect(withNewest).toContain(`data-featured-video="${newerFeatured.id}"`);
    expect(withNewest).toContain('vidNewest01');
    const newerShelves = homeVideoShelves(newerPool, newerFeatured.id);
    const newerExpectedCards = 1 + newerShelves.reduce((n, shelf) => n + shelf.videos.length, 0);
    expect((withNewest.match(/data-video-card=/g) ?? []).length).toBe(newerExpectedCards);
    expect((withNewest.match(/data-video-card="vidNewest01"/g) ?? []).length).toBe(1);
    expect(withNewest).toContain('All 6');
    expect(withNewest.indexOf('data-home-video-series')).toBeLessThan(withNewest.indexOf('data-home-video-shelf="guides"'));

    const fallback = render(createElement(HomeVideosSection, {
      feed: { status: 'ready', videos: videos.slice(0, 2), series: [], source: 'fallback', error: null },
    }));
    expect(fallback).toContain('data-videos-source="fallback"');
    expect(fallback).toContain('>Curated fallback<');
    expect(fallback).toContain('data-videos-fallback-note');
    expect(fallback).toContain('Curated fallback — live video feed unavailable.');
    expect(fallback).not.toContain('data-home-video-series');

    const loading = render(createElement(HomeVideosSection, {
      feed: { status: 'loading', videos: [], series: [], source: 'none', error: null },
    }));
    expect(loading).toContain('data-videos-state="loading"');
    expect(loading).toContain('aria-busy="true"');
    expect(loading).toContain('Loading videos…');
    expect(loading).not.toContain('data-video-card=');
    expect(loading).not.toContain('data-home-video-series');

    const empty = render(createElement(HomeVideosSection, {
      feed: { status: 'ready', videos: [], series: [], source: 'none', error: null },
    }));
    expect(empty).toContain('data-videos-empty');
    expect(empty).toContain('No videos yet');
    expect(empty).toContain('Videos will appear here soon.');
    expect(empty).not.toContain('data-video-card=');
    expect(empty).not.toContain('data-home-video-featured');
    expect(empty).not.toContain('data-home-video-series');
    expect(empty).toContain('href="/videos"');
    expect(empty).not.toMatch(/\stitle=/);

    // Successful empty live feed stays live-empty: no fallback badge/note and no curated cards.
    const liveEmpty = render(createElement(HomeVideosSection, {
      feed: { status: 'ready', videos: [], series: [], source: 'live', error: null },
    }));
    expect(liveEmpty).toContain('data-videos-source="live"');
    expect(liveEmpty).toContain('data-videos-empty');
    expect(liveEmpty).toContain('No videos yet');
    expect(liveEmpty).not.toContain('Curated fallback');
    expect(liveEmpty).not.toContain('data-videos-fallback-note');
    expect(liveEmpty).not.toContain('data-video-card=');
    expect(liveEmpty).not.toContain('data-home-video-series');
  });

  it('loads the homepage video feed through a mocked fetcher (live, series, live-empty, fallback, empty, error)', async () => {
    const sample: CommunityVideo = {
      id: 'vidMocked01', title: 'Mocked Video', creator: 'Mock Creator', creatorUrl: null,
      description: 'Mocked description', category: 'guides', durationSeconds: 125, recordedOn: '2025-09-01',
      tags: ['mock'], addedAt: 1756684800000, updatedAt: 1756684800000,
    };
    const sampleSeries: CommunityVideoSeries = {
      id: 'PLmockedSeries01', title: 'Mocked Series', creator: 'Mock Creator', creatorUrl: null,
      category: 'guides', description: 'Mocked playlist.', videoCount: 3, thumbnailVideoId: 'vidMocked01',
      createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-02T00:00:00.000Z',
    };
    const live = await loadVideosFeed(async () => ({ videos: [sample], series: [sampleSeries], source: 'live' }));
    expect(live).toEqual({ status: 'ready', videos: [sample], series: [sampleSeries], source: 'live', error: null });
    const html = render(createElement(HomeVideosSection, { feed: live }));
    expect(html).toContain('data-featured-video="vidMocked01"');
    expect(html).toContain('Mocked Video');
    expect(html).toContain('Mock Creator');
    expect(html).toContain('data-home-video-series');
    expect(html).toContain('href="/videos/series/PLmockedSeries01"');
    expect(html).not.toContain('Curated fallback');

    const liveEmpty = await loadVideosFeed(async () => ({ videos: [], series: [], source: 'live' }));
    expect(liveEmpty).toEqual({ status: 'ready', videos: [], series: [], source: 'live', error: null });
    const liveEmptyHtml = render(createElement(HomeVideosSection, { feed: liveEmpty }));
    expect(liveEmptyHtml).toContain('data-videos-empty');
    expect(liveEmptyHtml).not.toContain('Curated fallback');
    expect(liveEmptyHtml).not.toContain('data-video-card=');
    expect(liveEmptyHtml).not.toContain('data-home-video-series');

    const fallback = await loadVideosFeed(async () => ({ videos: [sample], series: [], source: 'fallback' }));
    expect(fallback.source).toBe('fallback');
    const fallbackHtml = render(createElement(HomeVideosSection, { feed: fallback }));
    expect(fallbackHtml).toContain('Curated fallback');
    expect(fallbackHtml).toContain('data-videos-fallback-note');

    const empty = await loadVideosFeed(async () => ({ videos: [], series: [], source: 'none' }));
    expect(empty).toEqual({ status: 'ready', videos: [], series: [], source: 'none', error: null });
    expect(render(createElement(HomeVideosSection, { feed: empty }))).toContain('Videos will appear here soon.');

    const failed = await loadVideosFeed(async () => {
      throw new Error('offline');
    });
    expect(failed).toMatchObject({ status: 'error', videos: [], series: [], source: 'none', error: 'offline' });
    const failedHtml = render(createElement(HomeVideosSection, { feed: failed }));
    expect(failedHtml).toContain('data-videos-empty');
    expect(failedHtml).toContain('Videos will appear here soon.');
    expect(failedHtml).not.toContain('data-video-card=');
  });

  it('wires the homepage container to the deferred videos feed and approved-only build feed', () => {
    const home = fs.readFileSync(path.join(ROOT, 'src/features/home/WelcomeHomePage.tsx'), 'utf8');
    expect(home).toContain('useVideosFeed({ defer: true })');
    expect(home).toContain('<HomeVideosSection feed={videos} />');
    expect(home.indexOf('<CommunityRail')).toBeLessThan(home.indexOf('<HomeVideosSection'));
    expect(home.indexOf('<HomeVideosSection')).toBeLessThan(home.indexOf('<CodexGallery'));
    expect(home.indexOf('<RecommendedDeck')).toBeLessThan(home.indexOf('<MoreLikeRail'));
    expect(home.indexOf('<MoreLikeRail')).toBeLessThan(home.indexOf('<CommunityRail'));
    expect(home).toContain('useApprovedCommunity(index)');
    expect(home).toContain('approved.slice(0, APPROVED_HERO_LIMIT)');
    expect(home).toContain('approved.slice(0, APPROVED_RECOMMENDED_LIMIT)');
    expect(home).toContain('dailyFeaturedCard(approved)');
    expect(home).toContain('communityModelFromCards(approved, feed.status)');
    expect(home).toContain('moreLikeYours({ savedBuilds: builds, community: approvedRecords, index })');
  });

  it('renders the colorful Codex gallery: 7 panels in order, real assets, accents, meta and quiet headings', () => {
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
    // Colorful panel variants.
    for (const variant of ['is-classes', 'is-specs', 'is-spells', 'is-relics', 'is-creatures', 'is-realms', 'is-statuses']) {
      expect(html).toContain(`w-cdx-panel ${variant}`);
    }
    // Classes: class-colored tiles, framed marks, two large sprites and a class bar per tile.
    expect((html.match(/data-codex-class=/g) ?? []).length).toBe(5);
    expect((html.match(/class="w-class-bar"/g) ?? []).length).toBe(5);
    expect((html.match(/class="w-class-mark"/g) ?? []).length).toBe(5);
    expect(html).toContain('--w-rgb:207,122,102');
    expect(html).toContain('--w-rgb:159,146,207');
    expect(html).toContain('--w-rgb:143,179,127');
    expect(html).toContain('--w-rgb:184,170,98');
    expect(html).toContain('--w-rgb:122,159,176');
    // Specs: 10 framed icon links.
    expect((html.match(/data-codex-spec=/g) ?? []).length).toBe(10);
    // Spells (4 FX orbs) + Relics (3 FX orbs + 3 icon wells) with colored accents and 40px canvases.
    expect((html.match(/data-codex-spell=/g) ?? []).length).toBe(4);
    expect((html.match(/data-codex-relic=/g) ?? []).length).toBe(6);
    expect((html.match(/class="w-fx-orb"/g) ?? []).length).toBe(4);
    expect((html.match(/class="w-fx-orb is-relic"/g) ?? []).length).toBe(6);
    expect((html.match(/<canvas /g) ?? []).length).toBe(7);
    expect(html).toContain('class="w-fx-canvas"');
    expect(html).toContain('--w-rgb:232,126,76');
    expect(html).toContain('--w-rgb:182,144,232');
    // Creatures: 6 sprite wells with class · family meta and class tint.
    expect((html.match(/data-codex-creature=/g) ?? []).length).toBe(6);
    expect(html).toContain('Chaos · Asura');
    expect(html).toContain('Death · Lich');
    expect(html).toContain('Life · Seraph');
    expect((html.match(/class="w-crit-art"/g) ?? []).length).toBe(6);
    // Realms: 8 emblem wells with accent color; Statuses: 8 tinted round wells.
    expect((html.match(/data-codex-realm=/g) ?? []).length).toBe(8);
    expect((html.match(/data-codex-status=/g) ?? []).length).toBe(8);
    expect(html).toContain('--w-rgb:206,140,92');
    expect(html).toContain('--w-rgb:232,128,80');
    expect(html).toContain('w-realm-link');
    expect(html).toContain('w-status-row');
    // Real codex deep links kept.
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
    // Every codex tile carries context-menu attributes; 47 tiles total.
    expect((html.match(/data-home-menu="codex"/g) ?? []).length).toBe(47);
    // Every referenced image is a real committed public asset.
    for (const match of html.matchAll(/<img[^>]*\ssrc="([^"]+)"/g)) {
      expect(publicExistsForUrl(match[1]), match[1]).toBe(true);
    }
    for (const removed of [
      'Explore', 'Open realms', 'Explore specs', 'Spells in motion', 'Relics in motion',
      'Status constellation', 'Realm gates', 'All specs', 'All spells', 'All relics', 'All statuses',
      'in motion', 'constellation',
    ]) {
      expect(html, removed).not.toContain(removed);
    }
    expect(html).not.toMatch(/\stitle=/);
    expect(html).not.toMatch(/<(?:input|select|textarea|form)\b/);

    // Colorful CSS surface exists and stays on the 11px floor.
    const css = fs.readFileSync(path.join(ROOT, 'src/features/home/welcome.css'), 'utf8');
    for (const selector of [
      '.w-codex .w-class-tile', '.w-codex .w-class-bar', '.w-codex .w-fx-orb',
      '.w-codex .w-crit-link', '.w-codex .w-realm-link', '.w-codex .w-status-row .w-icon-well',
      '.w-codex .w-cdx-panel.is-spells', '.w-codex .w-cdx-panel.is-relics',
    ]) {
      expect(css, selector).toContain(selector);
    }
    for (const match of css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/font-size\s*:\s*([0-9.]+)px/g)) {
      expect(Number(match[1]), `welcome.css font-size ${match[1]}px`).toBeGreaterThanOrEqual(11);
    }
  });

  it('assembles the full homepage in Director\'s Cut order with real approved builds, quiet headings and no Simulated/curated content', () => {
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
      'Watch page', 'Featured · Newest', 'Open pick', 'Simulated',
      'Walkthroughs, mechanics explainers', 'Build showcases, team compositions', 'Challenge runs, boss fights',
      'Patch news, updates', 'Community events, spotlights',
      'Curated from the Siralim Ultimate community', 'Matched from your saved builds',
      'Pick a specialization, add creatures', 'Your builds, in motion.', '/showcase/',
    ]) {
      expect(zeroHtml, removed).not.toContain(removed);
    }
    expect(zeroHtml).not.toContain('data-hero-metrics');
    expect(zeroHtml).not.toContain('data-more-like');
    expect(zeroHtml).not.toContain('data-atlas-total');
    expect(zeroHtml).not.toContain('6,609');
    for (const title of CURATED_TITLES) expect(zeroHtml, title).not.toContain(title);
    expect(zeroHtml).not.toMatch(/<(?:input|select|textarea|form)\b/);
    expect(zeroHtml).not.toMatch(/\stitle=/);
    // Real approved builds populate every showcase section.
    expect(zeroHtml).toContain(HERO_CARDS[0].title);
    expect(zeroHtml).toContain('href="/shared/approved-build-1"');
    expect((zeroHtml.match(/data-rec-card=/g) ?? []).length).toBe(RECOMMENDED_CARDS.length);
    expect((zeroHtml.match(/data-community-card="approved"/g) ?? []).length).toBe(COMMUNITY_LIMIT);
    expect(zeroHtml).toContain('data-community-share');

    const saved = [
      savedFromSlide(0, 'saved-hk-mid', '2026-12-29T10:00:00.000Z', 'My Hell Knight Mid'),
      savedFromSlide(2, 'saved-cleric', '2026-12-28T10:00:00.000Z', 'My Life Cleric'),
    ];
    const moreLike = moreLikeYours({ savedBuilds: saved, community: APPROVED_RECORDS, index: testIndex });
    const savedHtml = render(createElement(WelcomeHomeView, viewProps({ savedBuilds: saved, moreLike })));
    expect(savedHtml).toContain('data-saved-count="2"');
    expect(savedHtml).toContain('data-more-like');
    expect(savedHtml.indexOf('data-recommended')).toBeLessThan(savedHtml.indexOf('data-more-like'));
    expect(savedHtml.indexOf('data-more-like')).toBeLessThan(savedHtml.indexOf('data-community'));
    expect(savedHtml.indexOf('data-community')).toBeLessThan(savedHtml.indexOf('data-home-videos'));
    expect(savedHtml.indexOf('data-home-videos')).toBeLessThan(savedHtml.indexOf('data-codex-gallery'));
    expect(savedHtml).toContain('data-continue-card="saved-hk-mid"');
    expect(savedHtml).not.toContain('Start your first build');
    expect(savedHtml).not.toContain('Simulated');
    for (const title of CURATED_TITLES) expect(savedHtml, title).not.toContain(title);
  });

  it('renders the honest zero-approved homepage: brand hero, hidden Recommended/Daily/More-like, empty Community with share tile', () => {
    const html = render(createElement(WelcomeHomeView, viewProps({
      slides: [],
      heroStatus: 'loading',
      recommended: [],
      daily: null,
      moreLike: [],
      community: communityModelFromCards([], 'loading'),
    })));
    expect(html).toContain('data-active-source="brand"');
    expect(html).toContain('data-hero-empty="loading"');
    expect(html).toContain('Loading approved community builds…');
    expect(html).toContain('data-hero-cta="brand"');
    expect(html).toContain('href="/builds?tab=shared"');
    expect(html).toContain('href="/builds?new=1"');
    expect(html).not.toContain('data-hero-dot');
    expect(html).not.toContain('data-hero-prev');
    expect(html).not.toContain('data-recommended');
    expect(html).not.toContain('data-daily-featured');
    expect(html).not.toContain('data-more-like');
    expect(html).toContain('data-community-mode="empty"');
    expect(html).toContain('data-community-status="loading"');
    expect(html).toContain('data-community-note');
    expect(html).toContain('data-community-share');
    expect(html).toContain('Share yours');
    expect(html).not.toContain('Curated fallback');
    expect(html).not.toContain('Simulated');
    expect(html).not.toContain('/showcase/');
    expect(html).not.toContain('data-community-card=');
    for (const title of CURATED_TITLES) expect(html, title).not.toContain(title);
    // Still a full page: film band, atlas explorer, videos empty state, colorful codex.
    expect(html).toContain('data-film-band');
    expect(html).toContain('data-atlas-explorer');
    expect(html).toContain('data-videos-empty');
    expect(html).toContain('data-codex-gallery');
    expect(html).not.toMatch(/\stitle=/);
  });
});

/* ==========================================================================
   Homepage context menus (shared ContextMenu helpers)
   ========================================================================== */
describe('homepage card context menus', () => {
  it('builds meaningful Open / Copy link / Copy name / Copy author entries', () => {
    const navigated: string[] = [];
    const navigate = (to: string) => { navigated.push(to); };
    const build: HomeMenuTarget = { kind: 'build', href: '/shared/approved-build-1', name: 'Approved Build 1', author: 'Author 1' };
    const items = homeMenuItems(build, navigate);
    expect(items.map((item) => (item.kind === 'item' ? item.label : '---'))).toEqual([
      'Open build', 'Copy link', 'Copy name', '---', 'Copy author',
    ]);
    const open = items[0];
    expect(open.kind).toBe('item');
    if (open.kind === 'item') open.onSelect();
    expect(navigated).toEqual(['/shared/approved-build-1']);

    expect(homeMenuItems({ kind: 'codex', href: '/codex?entry=spec:cleric', name: 'Cleric' }, navigate)
      .map((item) => (item.kind === 'item' ? item.label : '---'))).toEqual(['Open in Codex', 'Copy link', 'Copy name']);
    expect(homeMenuItems({ kind: 'saved', href: '/build/abc', name: 'My Build' }, navigate)
      .map((item) => (item.kind === 'item' ? item.label : '---'))).toEqual(['Open build', 'Copy link', 'Copy name']);
    expect(homeMenuTargetFromElement).toBeTypeOf('function');
  });

  it('wires delegated menu attributes on daily, recommended, community, saved and codex cards', () => {
    const home = fs.readFileSync(path.join(ROOT, 'src/features/home/WelcomeSections.tsx'), 'utf8');
    expect(home).toContain('useContextMenuDelegation');
    expect(home).toContain('data-home-menu');
    expect(home).toContain('a[data-home-menu]');
    const atlasHtml = render(createElement(WelcomeAtlas, {
      savedBuilds: [savedFromSlide(0, 'saved-menu', '2026-12-29T10:00:00.000Z', 'Saved Menu Build')],
      data: testData, index: testIndex, daily: DAILY, catalogue: explorerCatalogue(testData),
    }));
    expect(atlasHtml).toContain('data-home-menu="saved"');
    expect(atlasHtml).toContain('data-home-menu="build"');
    expect(atlasHtml).toContain('data-menu-href="/shared/');
    const recHtml = render(createElement(RecommendedDeck, { cards: RECOMMENDED_CARDS }));
    expect(recHtml).toContain('data-home-menu="build"');
    expect(recHtml).toContain('data-menu-href="/shared/approved-build-1"');
    expect(recHtml).toContain('data-menu-name="Approved Build 1"');
    expect(recHtml).toContain('data-menu-author="Author 1"');
    const codexHtml = render(createElement(CodexGallery, { index: testIndex }));
    expect(codexHtml).toContain('data-home-menu="codex"');
    expect(codexHtml).toContain('data-menu-name="Cleric"');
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

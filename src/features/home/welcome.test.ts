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
import type { Build } from '../../lib/types';
import { summarizeIssues, validateBuild } from '../../lib/build';
import { evaluateBuild } from '../../lib/sim/evaluate';
import { consistencyOf } from '../../lib/sim/metrics';
import { DEFAULT_SIM_OPTIONS } from '../../lib/sim/types';
import { testData, testIndex } from '../playbook/playbookTestFixtures';
import { WelcomeAtlas, WelcomeHero } from './WelcomeHomePage';
import {
  CURATED_LOADOUT_DEFS, SHOWCASE_INTERVAL_MS, SHOWCASE_SIZE, assetUrl, atlasTotals, buildCuratedBuild,
  curatedShowcaseSlides, evaluateShowcaseSlide, formatPercentValue, formatTurnsValue,
  formattedAtlasTotals, savedBuildVisual, scenarioDisplayName, selectShowcaseSlides,
  showcaseMetricViews, sortSavedBuilds,
} from './welcomeShowcase';
import { clampIndex, nextIndex } from './welcomeRotation';

// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const publicFile = (rel: string) => path.join(ROOT, 'public', rel.replace(/^\/+/, ''));

const curated = curatedShowcaseSlides(testData, testIndex);
const MODE_ORDER = ['chaos', 'death', 'life', 'nature', 'sorcery'];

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
      for (const sprite of slide.sprites) expect(fs.existsSync(publicFile(sprite)), sprite).toBe(true);
      expect(fs.existsSync(publicFile(`sprites/icons/specs/${def.specId.replace(/^spec:/, '')}.png`))).toBe(true);
      expect(fs.existsSync(publicFile(`sprites/icons/classes/${slide.classKey}.png`))).toBe(true);
      expect(slide.tagline.trim().length).toBeGreaterThan(0);
      expect(slide.shortLabel.trim().length).toBeGreaterThan(0);
      expect(assetUrl(slide.sprites[0])).toContain(slide.sprites[0]);
    }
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

describe('Eternal Carousel showcase selection', () => {
  it('uses all five curated builds when the player has no saved builds', () => {
    for (const saved of [[], undefined]) {
      const slides = selectShowcaseSlides(saved, testData, testIndex);
      expect(slides).toHaveLength(SHOWCASE_SIZE);
      expect(slides.every((slide) => slide.source === 'curated')).toBe(true);
      expect(slides.map((slide) => slide.key).sort()).toEqual(curated.map((slide) => slide.key).sort());
      expect(new Set(slides.map((slide) => slide.classKey)).size).toBe(SHOWCASE_SIZE);
    }
  });

  it('puts saved builds first and fills remaining slots with non-duplicate curated classes', () => {
    const saved = savedClone(0, 'saved-hk', '2026-12-29T10:00:00.000Z', 'Hell Knight — Infernal Vanguard (Endgame)');
    const slides = selectShowcaseSlides([saved], testData, testIndex);
    expect(slides).toHaveLength(SHOWCASE_SIZE);
    expect(slides[0]).toMatchObject({
      key: 'saved:saved-hk', source: 'saved', ctaLabel: 'Continue building', ctaTo: '/build/saved-hk',
    });
    expect(slides[0].build.id).toBe('saved-hk');
    expect(slides[0].title).toBe('Hell Knight — Infernal Vanguard (Endgame)');
    expect(slides[0].shortLabel).toBe('Infernal');
    expect(slides.slice(1).every((slide) => slide.source === 'curated')).toBe(true);
    // Chaos is already represented by the saved build: curated fill skips Infernal Vanguard.
    expect(slides.slice(1).map((slide) => slide.classKey)).not.toContain('chaos');
    expect(new Set(slides.map((slide) => slide.classKey)).size).toBe(SHOWCASE_SIZE);
    expect(new Set(slides.map((slide) => slide.key)).size).toBe(SHOWCASE_SIZE);
    expect(slides.map((slide) => slide.key)).toEqual([
      'saved:saved-hk', 'curated:animator', 'curated:cleric', 'curated:grovetender', 'curated:pyro',
    ]);
  });

  it('merges three saved seed builds with the two curated fallback builds (zero duplicates)', () => {
    const saved = [
      savedClone(0, 'saved-hk', '2026-12-20T18:40:00.000Z'),
      savedClone(1, 'saved-anim', '2026-12-20T16:15:00.000Z'),
      savedClone(4, 'saved-pyro', '2026-12-19T21:05:00.000Z'),
    ];
    const slides = selectShowcaseSlides(saved, testData, testIndex);
    expect(slides).toHaveLength(SHOWCASE_SIZE);
    expect(slides.filter((slide) => slide.source === 'saved')).toHaveLength(3);
    expect(slides.filter((slide) => slide.source === 'curated').map((slide) => slide.key)).toEqual([
      'curated:cleric', 'curated:grovetender',
    ]);
    expect(new Set(slides.map((slide) => slide.key)).size).toBe(SHOWCASE_SIZE);
    expect(slides.map((slide) => slide.classKey).sort()).toEqual([...MODE_ORDER].sort());
    expect(slides.map((slide) => slide.ctaLabel)).toEqual([
      'Continue building', 'Continue building', 'Continue building', 'Open build', 'Open build',
    ]);
  });

  it('caps at five saved builds in class-diverse recency order and skips curated fill', () => {
    const saved = [
      savedClone(0, 's-chaos-1', '2026-12-28T00:00:00.000Z', 'Chaos One'),
      savedClone(0, 's-chaos-2', '2026-12-27T00:00:00.000Z', 'Chaos Two'),
      savedClone(1, 's-death', '2026-12-26T00:00:00.000Z', 'Death One'),
      savedClone(2, 's-life', '2026-12-25T00:00:00.000Z', 'Life One'),
      savedClone(3, 's-nature', '2026-12-24T00:00:00.000Z', 'Nature One'),
      savedClone(4, 's-sorcery', '2026-12-23T00:00:00.000Z', 'Sorcery One'),
    ];
    const slides = selectShowcaseSlides(saved, testData, testIndex);
    expect(slides).toHaveLength(SHOWCASE_SIZE);
    expect(slides.every((slide) => slide.source === 'saved')).toBe(true);
    // Pass 1 walks newest-first and takes one per class (the second Chaos build waits for pass 2).
    expect(slides.map((slide) => slide.key)).toEqual([
      'saved:s-chaos-1', 'saved:s-death', 'saved:s-life', 'saved:s-nature', 'saved:s-sorcery',
    ]);
    expect(new Set(slides.map((slide) => slide.key)).size).toBe(SHOWCASE_SIZE);
  });

  it('dedupes saved ids and tolerates builds without creatures or a known class', () => {
    const empty = savedClone(2, 's-empty', '2026-12-29T00:00:00.000Z', 'Untitled draft');
    empty.party = empty.party.map((slot) => ({ ...slot, creatureId: null, fusionId: null }));
    empty.specializationId = null;
    const life = savedClone(2, 's-life', '2026-12-28T00:00:00.000Z', 'Life One');
    const slides = selectShowcaseSlides([empty, empty, life], testData, testIndex);
    expect(slides).toHaveLength(SHOWCASE_SIZE);
    expect(new Set(slides.map((slide) => slide.key)).size).toBe(SHOWCASE_SIZE);
    expect(slides[0].title).toBe('Untitled draft');
    expect(slides[0].className).toBe('No class');
    expect(slides[0].sprites).toEqual([]);
    expect(slides[0].ctaLabel).toBe('Continue building');
    expect(slides[1].key).toBe('saved:s-life');
    // Life saved build excludes the curated Cleric slide.
    expect(slides.slice(2).map((slide) => slide.key)).not.toContain('curated:cleric');
  });

  it('sorts saved builds newest-first for the dashboard and continue card', () => {
    const older = savedClone(0, 'old', '2026-12-01T00:00:00.000Z', 'Older');
    const newer = savedClone(1, 'new', '2026-12-29T00:00:00.000Z', 'Newer');
    const tie = savedClone(2, 'tie', '2026-12-29T00:00:00.000Z', 'Tie');
    expect(sortSavedBuilds([older, newer, tie]).map((build) => build.id)).toEqual(['new', 'tie', 'old']);
  });

  it('maps saved builds to real library scenarios and CTA routes', () => {
    const pyroSaved = savedClone(4, 'saved-pyro', '2026-12-29T00:00:00.000Z');
    const pyroSlide = selectShowcaseSlides([pyroSaved], testData, testIndex)[0];
    expect(pyroSlide.scenarioId).toBe('realm:family:unicorn');
    expect(pyroSlide.scenarioRd).toBe(90);
    expect(pyroSlide.ctaTo).toBe('/build/saved-pyro');

    const offSpec = savedClone(2, 'saved-other', '2026-12-29T00:00:00.000Z', 'My Cleric Variant');
    offSpec.specializationId = 'spec:evoker';
    const offSlide = selectShowcaseSlides([offSpec], testData, testIndex)[0];
    expect(offSlide.classKey).toBe('life');
    expect(offSlide.scenarioId).toBe('realm:pack:unsullied-meadows:rd415');
    expect(offSlide.scenarioRd).toBe(415);
  });
});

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

  it('evaluates a saved build with an empty party without throwing (honest zero/em-dash metrics)', () => {
    const empty = savedClone(2, 's-empty-eval', '2026-12-29T00:00:00.000Z', 'Untitled draft');
    empty.party = empty.party.map((slot) => ({ ...slot, creatureId: null, fusionId: null }));
    empty.specializationId = null;
    const slide = selectShowcaseSlides([empty], testData, testIndex)[0];
    let metrics: ReturnType<typeof evaluateShowcaseSlide> = null;
    expect(() => { metrics = evaluateShowcaseSlide(slide, testData, testIndex); }).not.toThrow();
    expect(metrics).not.toBeNull();
    expect(metrics!.damage).toBeGreaterThanOrEqual(0);
    expect(metrics!.scenarioLabel).toBe('Caustic Reactor · RD 415');
    const view = showcaseMetricViews(metrics);
    expect(view).toHaveLength(4);
    expect(view.every((cell) => typeof cell.value === 'string' && cell.value.length > 0)).toBe(true);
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
});

describe('rotation helpers and Atlas totals', () => {
  it('wraps carousel indices in both directions and uses a 6s interval', () => {
    expect(SHOWCASE_INTERVAL_MS).toBe(6000);
    expect(nextIndex(0, 5, 1)).toBe(1);
    expect(nextIndex(4, 5, 1)).toBe(0);
    expect(nextIndex(0, 5, -1)).toBe(4);
    expect(nextIndex(2, 5, -1)).toBe(1);
    expect(nextIndex(0, 0, 1)).toBe(0);
    expect(clampIndex(9, 5)).toBe(4);
    expect(clampIndex(-2, 5)).toBe(0);
    expect(clampIndex(3, 0)).toBe(0);
  });

  it('derives the real Atlas totals from committed meta counts', () => {
    const totals = atlasTotals(testData);
    expect(totals).toEqual({ records: 6609, scenarios: 1003, creatures: 1362, specs: 43 });
    expect(formattedAtlasTotals(totals).map((item) => `${item.value} ${item.label}`)).toEqual([
      '6,609 records', '1,003 scenarios', '1,362 creatures', '43 specs',
    ]);
    // Falls back to loaded shard lengths when meta counts are absent.
    const fallback = atlasTotals({ ...testData, meta: { ...testData.meta, counts: {} as typeof testData.meta.counts } });
    expect(fallback.records).toBe(6609);
    expect(fallback.creatures).toBe(1362);
    expect(fallback.specs).toBe(43);
    expect(fallback.scenarios).toBe(1003);
  });
});

describe('welcome home presentational markup', () => {
  const render = (node: ReturnType<typeof createElement>) => renderToStaticMarkup(createElement(MemoryRouter, null, node));
  const grove = curated[3];
  const hkMetrics = evaluateShowcaseSlide(curated[0], testData, testIndex);

  it('renders the hero with real sprites, metrics, Simulated label, CTAs, arrows and dots', () => {
    const html = render(createElement(WelcomeHero, {
      slides: curated, activeIndex: 0, cycle: 1, metrics: hkMetrics, scenariosReady: true,
    }));
    expect(html).toContain('data-welcome-hero');
    expect(html).toContain('data-active-key="curated:hk"');
    expect(html).toContain('data-active-source="curated"');
    expect(html).toContain('data-slide-source-chip="curated"');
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
    expect(html).toContain('Scroll to explore');
    expect((html.match(/data-hero-dot=/g) ?? []).length).toBe(5);
    expect((html.match(/data-scene-key=/g) ?? []).length).toBe(5);
    expect(html).toContain('aria-current="true"');
    expect(html).toContain('sprites/spr_crits_battle_2126.png');
    expect(html).not.toMatch(/\stitle=/);
    expect(html).not.toContain('Continue building');
  });

  it('renders saved-build CTA + source label and honest pending metrics state', () => {
    const saved = savedClone(3, 'saved-grove', '2026-12-29T00:00:00.000Z');
    const slides = selectShowcaseSlides([saved], testData, testIndex);
    const activeIndex = slides.findIndex((slide) => slide.source === 'saved');
    const html = render(createElement(WelcomeHero, {
      slides, activeIndex, cycle: 1, metrics: null, scenariosReady: false,
    }));
    expect(html).toContain('Continue building');
    expect(html).toContain('href="/build/saved-grove"');
    expect(html).toContain('data-slide-source-chip="saved"');
    expect(html).toContain('Loading scenario data');
    expect(html).not.toContain('Open build');
    expect(html).not.toMatch(/\stitle=/);
    // Pending values are em dashes, never invented numbers.
    expect(html).toContain('<b>—</b>');
  });

  it('renders the Your Atlas dashboard with recent cards, quick actions, totals and continue card', () => {
    const saved = [
      savedClone(0, 'saved-hk', '2026-12-29T10:00:00.000Z', 'Hell Knight — Infernal Vanguard (Endgame)'),
      savedClone(1, 'saved-anim', '2026-12-20T16:15:00.000Z', 'Animator — Corpse Bloom (Endgame)'),
    ];
    const html = render(createElement(WelcomeAtlas, {
      savedBuilds: saved, data: testData, index: testIndex, totals: atlasTotals(testData),
      ambientSlide: grove, onNewBuild: () => {},
    }));
    expect(html).toContain('id="your-atlas"');
    expect(html).toContain('Your Atlas');
    expect(html).toContain('data-continue-card="saved-hk"');
    expect(html).toContain('href="/build/saved-hk"');
    expect((html.match(/data-recent-card=/g) ?? []).length).toBe(2);
    expect(html).toContain('Hell Knight — Infernal Vanguard (Endgame)');
    expect(html).toContain('Continue building');
    expect(html).toContain('data-quick-action="new"');
    expect(html).toContain('data-quick-action="import"');
    expect(html).toContain('href="/builds?import=1"');
    expect(html).toContain('data-quick-action="codex"');
    expect(html).toContain('href="/codex"');
    expect(html).toContain('data-quick-action="shared"');
    expect(html).toContain('href="/shared"');
    expect(html).toContain('data-atlas-total="records"');
    expect(html).toContain('6,609');
    expect(html).toContain('1,003');
    expect(html).toContain('1,362');
    expect(html).toContain('43');
    expect(html).not.toContain('data-recent-empty');
    expect(html).not.toMatch(/\stitle=/);
  });

  it('renders the zero-saved welcome state with New build + Import and curated art', () => {
    const html = render(createElement(WelcomeAtlas, {
      savedBuilds: [], data: testData, index: testIndex, totals: atlasTotals(testData),
      ambientSlide: grove, onNewBuild: () => {},
    }));
    expect(html).toContain('data-continue-card="empty"');
    expect(html).toContain('Welcome to Atlas');
    expect(html).toContain('Start your first build');
    expect(html).toContain('data-empty-new');
    expect(html).toContain('data-empty-import');
    expect(html).toContain('href="/builds?import=1"');
    expect(html).toContain('data-recent-empty');
    expect((html.match(/data-recent-card=/g) ?? []).length).toBe(0);
    expect(html).toContain('6,609');
    expect(html).not.toMatch(/\stitle=/);
  });

  it('exposes saved visual metadata (seal, sprites, party count, dates)', () => {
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

describe('shell routing + nav for the new welcome home', () => {
  const app = fs.readFileSync(path.join(ROOT, 'src/App.tsx'), 'utf8');
  it('routes / to the welcome home, /builds to Builds and adds curated showcase + shared alias routes', () => {
    expect(app).toContain('<Route path="/" element={<WelcomeHomePage />} />');
    expect(app).toContain('<Route path="/builds" element={<HomePage />} />');
    expect(app).toContain('<Route path="/showcase/:slug" element={<ShowcaseBuildPage />} />');
    expect(app).toContain('<Route path="/shared" element={<Navigate to="/builds?tab=shared" replace />} />');
    expect(app).toContain('<Route path="/tutorial" element={<Navigate to="/builds" replace />} />');
    expect(app).toContain('<Route path="/guides" element={<Navigate to="/builds" replace />} />');
    expect(app).toContain('<Route path="/import/:code" element={<HomePage />} />');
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
});

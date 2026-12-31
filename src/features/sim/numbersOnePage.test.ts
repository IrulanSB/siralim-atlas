// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import fs from 'node:fs';
// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import path from 'node:path';
// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { ReplayPlan } from './replay/plan';
import { NUMBERS_TABS, type NumbersTab } from './replay/urlState';
import {
  ENEMIES_PREVIEW_LIMIT, EVENTS_PREVIEW_LIMIT, LOG_PREVIEW_LIMIT, NUMBERS_JUMP_SECTIONS, NUMBERS_SECTIONS,
  SOURCES_PREVIEW_LIMIT, activeNumbersSection, compactStickyHeight, isLogLineActiveTurn, logLineTurn,
  numbersSectionAnchor, numbersSectionForTab, numbersSectionFromAnchor, numbersTabForSection,
  previewList, readNumbersSectionRequest, replayClampBeatIndex, replaySeekTurnIndex, replayStepTurnIndex,
  sectionScrollTarget, type NumbersSectionRect,
} from './numbersOnePage';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const readPage = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

describe('one-page Numbers section mapping', () => {
  it('covers all eight sections in DOM order with distinct anchors and legacy tab values', () => {
    expect(NUMBERS_JUMP_SECTIONS.map((s) => s.id)).toEqual([
      'overview', 'timeline', 'breakdown', 'advisor', 'coverage', 'log', 'optimize', 'upgrade',
    ]);
    expect(NUMBERS_SECTIONS).toEqual(NUMBERS_JUMP_SECTIONS.map((s) => s.id));
    expect(new Set(NUMBERS_JUMP_SECTIONS.map((s) => s.anchor)).size).toBe(8);
    expect(NUMBERS_JUMP_SECTIONS.map((s) => s.label)).toEqual([
      'Overview', 'Timeline', 'Breakdown', 'Advisor', 'Coverage', 'Log', 'Optimize', 'Upgrade',
    ]);
  });

  it('maps every legacy ?tab= value onto the matching in-page section and round-trips back', () => {
    expect(NUMBERS_TABS).toEqual(['breakdown', 'replay', 'log', 'advisor', 'coverage', 'optimize', 'upgrade']);
    for (const tab of NUMBERS_TABS) {
      const section = numbersSectionForTab(tab);
      expect(NUMBERS_SECTIONS).toContain(section);
      expect(numbersTabForSection(section)).toBe(tab);
      expect(NUMBERS_JUMP_SECTIONS.some((s) => s.id === section)).toBe(true);
    }
    expect(numbersSectionForTab('replay')).toBe('timeline');
    expect(numbersTabForSection('timeline')).toBe('replay');
    expect(numbersTabForSection('overview')).toBe('breakdown');
    expect(numbersSectionForTab('breakdown')).toBe('breakdown');
  });

  it('reads explicit landing sections from legacy ?tab= and section anchors, with Overview as the natural top', () => {
    expect(readNumbersSectionRequest('')).toEqual({ section: 'overview', explicit: false });
    expect(readNumbersSectionRequest('?tab=bogus')).toEqual({ section: 'overview', explicit: false });
    expect(readNumbersSectionRequest('?tab=breakdown')).toEqual({ section: 'breakdown', explicit: true });
    expect(readNumbersSectionRequest('?tab=replay&beat=12')).toEqual({ section: 'timeline', explicit: true });
    expect(readNumbersSectionRequest('?tab=log')).toEqual({ section: 'log', explicit: true });
    expect(readNumbersSectionRequest('?tab=advisor')).toEqual({ section: 'advisor', explicit: true });
    expect(readNumbersSectionRequest('?tab=coverage')).toEqual({ section: 'coverage', explicit: true });
    expect(readNumbersSectionRequest('?tab=optimize&run=abc')).toEqual({ section: 'optimize', explicit: true });
    expect(readNumbersSectionRequest('?tab=upgrade&target=saved%3Ab1')).toEqual({ section: 'upgrade', explicit: true });
    expect(readNumbersSectionRequest('?tab=%20OPTIMIZE%20')).toEqual({ section: 'optimize', explicit: true });
    expect(readNumbersSectionRequest('?tab=advice')).toEqual({ section: 'advisor', explicit: true });
    expect(readNumbersSectionRequest('?tab=overview')).toEqual({ section: 'overview', explicit: true });
    expect(readNumbersSectionRequest('?tab=timeline')).toEqual({ section: 'timeline', explicit: true });
    expect(readNumbersSectionRequest('', '#numbers-panel-log')).toEqual({ section: 'log', explicit: true });
    expect(readNumbersSectionRequest('', '#numbers-timeline')).toEqual({ section: 'timeline', explicit: true });
    expect(readNumbersSectionRequest('?tab=coverage', '#numbers-panel-log')).toEqual({ section: 'coverage', explicit: true });
    expect(readNumbersSectionRequest('', '#elsewhere')).toEqual({ section: 'overview', explicit: false });
  });

  it('resolves section anchors both ways', () => {
    for (const section of NUMBERS_SECTIONS) {
      const anchor = numbersSectionAnchor(section);
      expect(numbersSectionFromAnchor(`#${anchor}`)).toBe(section);
      expect(numbersSectionFromAnchor(anchor)).toBe(section);
    }
    expect(numbersSectionFromAnchor('#numbers-timeline')).toBe('timeline');
    expect(numbersSectionFromAnchor('')).toBeNull();
    expect(numbersSectionFromAnchor('#numbers-nope')).toBeNull();
  });
});

describe('one-page scrollspy + sticky offsets', () => {
  const rects: NumbersSectionRect[] = [
    { id: 'overview', top: 0, bottom: 420 },
    { id: 'timeline', top: 460, bottom: 1400 },
    { id: 'breakdown', top: 1440, bottom: 2200 },
    { id: 'advisor', top: 2240, bottom: 2500 },
    { id: 'coverage', top: 2540, bottom: 2900 },
    { id: 'log', top: 2940, bottom: 3400 },
    { id: 'optimize', top: 3440, bottom: 4400 },
    { id: 'upgrade', top: 4440, bottom: 5000 },
  ];

  it('highlights the last section whose top crossed the sticky offset and clamps to the last at the bottom', () => {
    expect(activeNumbersSection(rects, 0, 110, 5200, 900)).toBe('overview');
    expect(activeNumbersSection(rects, 300, 110, 5200, 900)).toBe('overview');
    expect(activeNumbersSection(rects, 420, 110, 5200, 900)).toBe('timeline');
    expect(activeNumbersSection(rects, 1500, 110, 5200, 900)).toBe('breakdown');
    expect(activeNumbersSection(rects, 2950, 110, 5200, 900)).toBe('log');
    expect(activeNumbersSection(rects, 3450, 110, 5200, 900)).toBe('optimize');
    expect(activeNumbersSection(rects, 4700, 110, 5200, 900)).toBe('upgrade');
    expect(activeNumbersSection(rects, 4300, 110, 5200, 900)).toBe('upgrade');
    // Final section activates once its top enters the upper 3/4 of the viewport
    // (covers short/trailing Upgrade section or content growth after landing).
    expect(activeNumbersSection(rects, 4000, 110, 6200, 900)).toBe('upgrade');
    expect(activeNumbersSection(rects, 3500, 110, 6200, 900)).toBe('optimize');
    expect(activeNumbersSection([], 0, 110, 5200, 900)).toBe('overview');
  });

  it('estimates the compact sticky height and scroll target so sections land below the pinned bar', () => {
    expect(compactStickyHeight(34, false)).toBe(34 + 22 + 7);
    expect(compactStickyHeight(55, true)).toBe(55);
    expect(compactStickyHeight(0, true)).toBe(0);
    expect(compactStickyHeight(-5, false)).toBe(29);
    expect(sectionScrollTarget(1000, 34, 34, false, 10)).toBe(1000 - (34 + 63 + 10));
    expect(sectionScrollTarget(1000, 40, 69, true, 10)).toBe(1000 - (40 + 69 + 10));
    expect(sectionScrollTarget(20, 34, 55, true, 10)).toBe(0);
  });
});

describe('one-page progressive disclosure + replay-driven emphasis', () => {
  it('previews long lists in place and expands to every item', () => {
    const lines = Array.from({ length: 215 }, (_, i) => `T${(i % 5) + 1} line ${i + 1}`);
    const collapsed = previewList(lines, LOG_PREVIEW_LIMIT, false);
    expect(collapsed.items).toHaveLength(LOG_PREVIEW_LIMIT);
    expect(collapsed.total).toBe(215);
    expect(collapsed.hidden).toBe(215 - LOG_PREVIEW_LIMIT);
    expect(collapsed.canExpand).toBe(true);
    const expanded = previewList(lines, LOG_PREVIEW_LIMIT, true);
    expect(expanded.items).toHaveLength(215);
    expect(expanded.hidden).toBe(0);
    expect(expanded.canExpand).toBe(true);
    const short = previewList(lines.slice(0, 4), LOG_PREVIEW_LIMIT, false);
    expect(short.items).toHaveLength(4);
    expect(short.canExpand).toBe(false);
    expect(short.hidden).toBe(0);
    expect(LOG_PREVIEW_LIMIT).toBeGreaterThan(0);
    expect(EVENTS_PREVIEW_LIMIT).toBeGreaterThan(0);
    expect(ENEMIES_PREVIEW_LIMIT).toBeGreaterThan(0);
    expect(SOURCES_PREVIEW_LIMIT).toBeGreaterThan(0);
  });

  it('maps log lines to turns for playback emphasis', () => {
    expect(logLineTurn('T1 Asura Bonebreaker: is defeated')).toBe(1);
    expect(logLineTurn('T12 Something happened')).toBe(12);
    expect(logLineTurn('No turn prefix')).toBeNull();
    expect(isLogLineActiveTurn('T2 line', 2)).toBe(true);
    expect(isLogLineActiveTurn('T2 line', 1)).toBe(false);
    expect(isLogLineActiveTurn('No prefix', 2)).toBe(false);
    expect(isLogLineActiveTurn('T1 line', null)).toBe(false);
  });

  it('steps turns and seeks turn chips from the replay plan', () => {
    const plan = {
      beats: [
        { seq: 0, turn: 1 }, { seq: 1, turn: 1 }, { seq: 2, turn: 2 }, { seq: 3, turn: 2 }, { seq: 4, turn: 3 },
      ],
      turns: [
        { turn: 1, beatIndices: [0, 1], firstBeatIndex: 0, lastBeatIndex: 1, durationMs: 1 },
        { turn: 2, beatIndices: [2, 3], firstBeatIndex: 2, lastBeatIndex: 3, durationMs: 1 },
        { turn: 3, beatIndices: [4], firstBeatIndex: 4, lastBeatIndex: 4, durationMs: 1 },
      ],
    } as unknown as ReplayPlan;
    expect(replayClampBeatIndex(plan, -3)).toBe(0);
    expect(replayClampBeatIndex(plan, 99)).toBe(4);
    expect(replayClampBeatIndex(plan, 2)).toBe(2);
    expect(replayStepTurnIndex(plan, 0, 1)).toBe(2);
    expect(replayStepTurnIndex(plan, 1, 1)).toBe(2);
    expect(replayStepTurnIndex(plan, 3, 1)).toBe(4);
    expect(replayStepTurnIndex(plan, 4, 1)).toBe(4);
    expect(replayStepTurnIndex(plan, 4, -1)).toBe(2);
    expect(replayStepTurnIndex(plan, 3, -1)).toBe(2);
    expect(replayStepTurnIndex(plan, 1, -1)).toBe(0);
    expect(replayStepTurnIndex(plan, 0, -1)).toBe(0);
    expect(replaySeekTurnIndex(plan, 2)).toBe(2);
    expect(replaySeekTurnIndex(plan, 3)).toBe(4);
    expect(replaySeekTurnIndex(plan, 9)).toBeNull();
  });
});

describe('one-page Numbers page structure (source guard)', () => {
  it('renders every section on one page with no tablist / tab strip / tabpanel state', () => {
    const src = readPage('NumbersPage.tsx');
    for (const section of NUMBERS_SECTIONS) {
      expect(src).toContain(`data-numbers-section="${section}"`);
    }
    for (const anchor of ['numbers-overview', 'numbers-panel-replay', 'numbers-panel-breakdown', 'numbers-panel-advisor', 'numbers-panel-coverage', 'numbers-panel-log', 'numbers-panel-optimize', 'numbers-panel-upgrade']) {
      expect(src).toContain(`id="${anchor}"`);
    }
    expect(src).toContain('NumbersStickyBar');
    expect(src).toContain('NumbersJumpRail');
    expect(src).toContain('numbers-stage');
    expect(src).toContain('numbers-turn-chips');
    expect(src).toContain('numbers-event-strip');
    expect(src).not.toContain('SegmentedTabs');
    expect(src).not.toContain('role="tab"');
    expect(src).not.toContain('role="tabpanel"');
    expect(src).not.toContain('aria-selected');
    expect(src).not.toContain('numbers-tab-panel');
    expect(src).not.toContain('numbers-tabsbar');
    expect(src).not.toContain('id="numbers-tab-tab');
    // URL sync must not hijack a route transition while a lazy route is loading.
    expect(src).toContain('if (livePath !== location.pathname) return;');
    const stickySrc = readPage('numbersSticky.tsx');
    expect(stickySrc).not.toContain('role="tab');
    expect(stickySrc).not.toContain('aria-selected');
    // Desktop-only Optimize config-rail sizing must not override optimize.css's <=680px reset.
    const css = readPage('numbers.css');
    expect(css).toMatch(/@media \(min-width: 681px\) \{\s*\.numbers-page \.opt-config \{/);
    const optCss = readPage('optimize.css');
    expect(optCss).toMatch(/\.opt-config \{ order: 3; position: static; top: auto; max-height: none; overflow: visible; width: 100%; \}/);
  });
});

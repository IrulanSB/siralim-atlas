// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import fs from 'node:fs';
// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import path from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  PHONE_FX_HOLD_MS, PHONE_FX_MAX_FPS, buildOneShotSchedule, isPhoneViewportNow, oneShotHoldFrame,
} from './animManifest';
import { OneShotAnim } from './OneShotAnim';
import { MAX_SUMMON_RINGS, SUMMON_RING_MS, capSummonRings } from './Roster';
import { FusionCandidatePreview } from './FusionCandidatePreview';

const dir = path.resolve(process.cwd(), 'src/features/workbench');
const read = (file: string): string => fs.readFileSync(path.join(dir, file), 'utf8');
const stripComments = (source: string): string => source.replace(/\/\*[\s\S]*?\*\//g, '');
const dockCss = stripComments(read('dockPicker.css'));
const workbenchCss = stripComments(read('workbench.css'));
const fusionCss = stripComments(read('fusionPreview.css'));

describe('one-shot FX schedule (phone readability)', () => {
  it('keeps desktop playback unchanged: source fps, every frame once, no hold', () => {
    const schedule = buildOneShotSchedule(10, 12, false);
    expect(schedule.phone).toBe(false);
    expect(schedule.fps).toBe(12);
    expect(schedule.holdMs).toBe(0);
    expect(schedule.holdFrame).toBe(-1);
    expect(schedule.steps.map((s) => s.frame)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(schedule.steps.every((s) => s.durationMs === schedule.frameMs)).toBe(true);
    expect(schedule.frameMs).toBeCloseTo(1000 / 12, 5);
    expect(schedule.totalMs).toBeCloseTo(1000 / 12 * 10, 5);
  });

  it('slows phones to <= 8fps and holds the clearest mid-late frame longer', () => {
    const schedule = buildOneShotSchedule(10, 12, true);
    expect(schedule.phone).toBe(true);
    expect(schedule.fps).toBe(PHONE_FX_MAX_FPS);
    expect(schedule.fps).toBeLessThanOrEqual(8);
    expect(schedule.frameMs).toBeCloseTo(125, 5);
    expect(schedule.holdMs).toBe(PHONE_FX_HOLD_MS);
    expect(schedule.holdMs).toBeGreaterThanOrEqual(500);
    expect(schedule.steps.map((s) => s.frame)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(schedule.steps.filter((s) => s.hold)).toHaveLength(1);
    const held = schedule.steps[schedule.holdFrame]!;
    expect(held.hold).toBe(true);
    expect(held.durationMs).toBeCloseTo(schedule.frameMs + PHONE_FX_HOLD_MS, 5);
    expect(schedule.holdFrame).toBeGreaterThanOrEqual(4);
    expect(schedule.holdFrame).toBeLessThanOrEqual(6);
    const desktop = buildOneShotSchedule(10, 12, false);
    expect(schedule.totalMs).toBeGreaterThan(desktop.totalMs * 2);
  });

  it('does not slow already-slow FX and skips the hold on very short effects', () => {
    const slow = buildOneShotSchedule(8, 6, true);
    expect(slow.fps).toBe(6);
    expect(slow.frameMs).toBeCloseTo(1000 / 6, 5);
    const tiny = buildOneShotSchedule(3, 12, true);
    expect(tiny.holdMs).toBe(0);
    expect(tiny.holdFrame).toBe(-1);
    expect(tiny.steps.every((s) => !s.hold)).toBe(true);
    expect(tiny.totalMs).toBeCloseTo(tiny.frameMs * 3, 5);
  });

  it('picks a hold frame within bounds and near the silhouette peak', () => {
    for (const count of [4, 7, 9, 10, 14, 23]) {
      const frame = oneShotHoldFrame(count);
      expect(frame).toBeGreaterThanOrEqual(0);
      expect(frame).toBeLessThan(count);
      // Center of the held frame sits in the mid-late half where silhouettes peak.
      const center = (frame + 0.5) / count;
      expect(center).toBeGreaterThanOrEqual(0.45);
      expect(center).toBeLessThanOrEqual(0.68);
    }
    expect(oneShotHoldFrame(1)).toBe(0);
    const bad = buildOneShotSchedule(0, 0, true);
    expect(bad.steps).toHaveLength(1);
    expect(bad.fps).toBe(8);
  });

  it('detects the phone viewport breakpoint via matchMedia', () => {
    const prevWindow = (globalThis as { window?: unknown }).window;
    try {
      (globalThis as { window?: unknown }).window = {
        matchMedia: (q: string) => ({ matches: q.includes('max-width: 720px') }),
      };
      expect(isPhoneViewportNow()).toBe(true);
      (globalThis as { window?: unknown }).window = {
        matchMedia: (q: string) => ({ matches: q.includes('max-width: 720px') && false }),
      };
      expect(isPhoneViewportNow()).toBe(false);
    } finally {
      if (prevWindow === undefined) delete (globalThis as { window?: unknown }).window;
      else (globalThis as { window?: unknown }).window = prevWindow;
    }
        });
});

describe('roster summon ring concurrency cap', () => {
  it('caps concurrent rings at two and gives newly changed slots fresh keys', () => {
    expect(MAX_SUMMON_RINGS).toBe(2);
    expect(SUMMON_RING_MS).toBeGreaterThanOrEqual(1150);
    const one = capSummonRings({}, ['slot_1'], 100);
    expect(Object.keys(one)).toEqual(['slot_1']);
    expect(one.slot_1).toBe(100);

    const two = capSummonRings(one, ['slot_2'], 200);
    expect(Object.keys(two).sort()).toEqual(['slot_1', 'slot_2']);
    expect(two.slot_1).toBe(100);
    expect(two.slot_2).toBe(200);

    // Third concurrent change evicts the oldest ring; newest + surviving keep keys.
    const three = capSummonRings(two, ['slot_3'], 300);
    expect(Object.keys(three).sort()).toEqual(['slot_2', 'slot_3']);
    expect(three.slot_2).toBe(200);
    expect(three.slot_3).toBe(300);
  });

  it('re-stamps a changed slot while preserving untouched active rings', () => {
    const current = { slot_1: 50, slot_2: 60 };
    const next = capSummonRings(current, ['slot_1'], 500);
    expect(next.slot_1).toBeGreaterThan(50);
    expect(next.slot_2).toBe(60);
    // Duplicate ids in `changed` never consume extra ring slots.
    const dup = capSummonRings({}, ['slot_1', 'slot_1', 'slot_1'], 700);
    expect(Object.keys(dup)).toEqual(['slot_1']);
  });

  it('handles bulk changes (e.g. optimizer apply) without exceeding the cap', () => {
    const changed = ['slot_1', 'slot_2', 'slot_3', 'slot_4', 'slot_5', 'slot_6'];
    const next = capSummonRings({}, changed, 900);
    expect(Object.keys(next)).toHaveLength(2);
    expect(Object.keys(next)).toEqual(['slot_5', 'slot_6']);
  });
});

describe('mobile FX CSS invariants (picker, roster, fusion preview)', () => {
  it('keeps the picker FX layer count/geometry and adds a phone readability stage', () => {
    expect(read('dockPicker.css').match(/\.wb-oneshot-anim\s*\{/g)?.length).toBe(2);
    expect(dockCss).toMatch(/\.dp-preview-well:has\(> \.wb-oneshot-anim\)\s*>\s*:not\(\.wb-oneshot-anim\)\s*\{\s*opacity:/);
    expect(dockCss).toMatch(/\.dp-preview-well:has\(> \.wb-oneshot-anim\)::after/);
    expect(dockCss).toMatch(/\.wb-oneshot-anim\s*\{[^}]*filter:\s*var\(--dp-fx-filter\)/);
    // Phone FX tuning block: stronger contrast + slower ring, and it never touches
    // the 58px well / 150px band geometry (no width/height/padding/grid changes).
    const phoneBlocks = [...dockCss.matchAll(/@media \(max-width: 720px\)\s*\{([\s\S]*?)\n\}/g)].map((m) => m[1] ?? '');
    const fxPhone = phoneBlocks.find((b) => b.includes('--dp-fx-filter')) ?? '';
    expect(fxPhone).toContain('--dp-sigil-duration: 980ms');
    expect(fxPhone).not.toMatch(/(?:^|[;{\s])(?:width|height|grid-template-rows|grid-template-columns|padding)\s*:/);
    // Reduced motion: no animation layers or dimmed sprite.
    expect(dockCss).toMatch(/@media \(prefers-reduced-motion: reduce\)\s*\{[\s\S]*?\.wb-oneshot-anim\s*\{\s*display:\s*none/);
    expect(dockCss).toMatch(/@media \(prefers-reduced-motion: reduce\)\s*\{[\s\S]*?\.dp-preview-well:has\(> \.wb-oneshot-anim\)\s*>\s*:not\(\.wb-oneshot-anim\)\s*\{\s*opacity:\s*1/);
  });

  it('gives the roster summon ring a phone timing/size rule without layout or overflow changes', () => {
    const ring = /\.wb-row-sprite-ring\s*\{([^}]*)\}/.exec(workbenchCss)?.[1] ?? '';
    expect(ring).toMatch(/position:\s*absolute/);
    expect(ring).toMatch(/pointer-events:\s*none/);
    expect(ring).not.toMatch(/\bwidth\s*:/);
    expect(ring).not.toMatch(/\bheight\s*:/);
    expect(workbenchCss).toContain('@keyframes wb-summon-ring-phone');
    const phoneBlock = /@media \(max-width: 720px\)\s*\{([\s\S]*?)\n\}/g;
    const blocks = [...workbenchCss.matchAll(phoneBlock)].map((m) => m[1]).join('\n');
    expect(blocks).toMatch(/animation:\s*wb-summon-ring-phone\s+1150ms/);
    expect(workbenchCss).toMatch(/@media \(prefers-reduced-motion: reduce\)\s*\{[^@]*\.wb-row-sprite-ring\s*\{\s*animation:\s*none !important;\s*opacity:\s*0;/);
    // Ring is decorative and absolutely positioned, so row height stays content-defined.
    expect(read('Roster.tsx')).toMatch(/className="wb-row-sprite-ring" aria-hidden="true"/);
  });

  it('slows and enlarges the fusion sigil on phones and makes it static under reduced motion', () => {
    expect(read('FusionCandidatePreview.tsx')).toContain('className="fb-cand-sigil"');
    expect(fusionCss).toMatch(/@media \(max-width: 720px\)\s*\{[\s\S]*?\.fb-cand \.fb-cand-sigil\s*\{[^}]*transform:\s*scale\(1\.12\)/);
    expect(fusionCss).toMatch(/@media \(max-width: 720px\)\s*\{[\s\S]*?animation-duration:\s*520ms/);
    expect(fusionCss).toMatch(/@media \(prefers-reduced-motion: reduce\)\s*\{[\s\S]*?\.fb-cand \.fb-cand-sigil[\s\S]*?animation:\s*none !important/);
  });
});

describe('decorative FX markup stays non-interactive', () => {
  it('renders only an aria-hidden fallback sigil before playback', () => {
    const html = renderToStaticMarkup(createElement(OneShotAnim, {
      query: { category: 'creature', id: 'creature:unknown', family: 'Lich' },
      playKey: 'k',
      fallbackRing: true,
      size: 56,
    }));
    expect(html).toContain('dp-summon-sigil');
    expect(html).toContain('aria-hidden="true"');
    expect(html).not.toContain('tabindex');
    expect(html).not.toContain('button');
    expect(html).not.toMatch(/\btitle=/);
  });

  it('adds no focusable nodes to FusionCandidatePreview', () => {
    const preview = {
      primaryId: null, partnerId: null, primaryName: null, partnerName: null, primaryClass: null, effectiveClass: null,
      fusedTrait: { traitId: null, name: null, text: null, doesNotStack: false }, baseStats: null, primaryBaseStats: null,
      statDeltas: null, classChanged: false, gemClassWarnings: [], traitConflicts: [], usage: undefined,
    } as unknown as Parameters<typeof FusionCandidatePreview>[0]['preview'];
    const html = renderToStaticMarkup(createElement(FusionCandidatePreview, { preview }));
    expect(html).toContain('fb-cand-sigil');
    expect(html).not.toContain('tabindex');
    expect(html).not.toMatch(/\btitle=/);
  });
});

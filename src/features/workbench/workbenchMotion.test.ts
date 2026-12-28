import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  PHONE_FX_HOLD_MS, PHONE_FX_MAX_FPS, acquireFxSlot, buildOneShotSchedule, findAnimSprite, isPhoneViewportNow,
  oneShotHoldFrame, resetFxStateForTests, type AnimManifest,
} from './animManifest';
import { OneShotAnim } from './OneShotAnim';
import { EQUIP_FLASH_MS, MAX_EQUIP_FLASHES, capEquipFlashes } from './Roster';
import { FusionCandidatePreview } from './FusionCandidatePreview';

const manifest: AnimManifest = {
  defaults: { fps: 12, loop: false },
  atlases: {
    'creature-00': { url: 'anim/creature-00-test.webp', width: 1024, height: 2112, frames: 520 },
    'relic-00': { url: 'anim/relic-00-test.webp', width: 1024, height: 1728, frames: 429 },
  },
  sprites: {
    anim_custom: { category: 'creature', atlas: 'creature-00', frames: [[0, 0, 64, 64]], fps: 12, loop: false, mapping: { kind: 'creature', id: 'creature:custom', name: 'Custom' } },
    anim_family: { category: 'creature', atlas: 'creature-00', frames: [[0, 0, 64, 64]], fps: 12, loop: false, mapping: { kind: 'family', name: 'Angel' } },
    anim_relic: { category: 'relic', atlas: 'relic-00', frames: [[0, 0, 64, 64]], fps: 12, loop: false, mapping: { kind: 'relic', id: 'relic:arbiter', name: 'Arbiter' } },
    anim_unmapped: { category: 'creature', atlas: 'creature-00', frames: [[0, 0, 64, 64]], fps: 12, loop: false, mapping: null },
  },
};

describe('workbench motion + FX behavior', () => {
  it('finds exact creature, family fallback and relic mappings, missing gracefully', () => {
    expect(findAnimSprite(manifest, { category: 'creature', id: 'creature:custom', family: 'Other' })?.key).toBe('anim_custom');
    expect(findAnimSprite(manifest, { category: 'creature', id: 'creature:unknown', family: 'Angel' })?.key).toBe('anim_family');
    expect(findAnimSprite(manifest, { category: 'relic', id: 'relic:arbiter' })?.key).toBe('anim_relic');
    expect(findAnimSprite(manifest, { category: 'relic', id: 'relic:none' })).toBeNull();
    expect(findAnimSprite(manifest, { category: 'spell', id: 'spell:none' })).toBeNull();
    expect(findAnimSprite(null, { category: 'creature', id: 'creature:custom' })).toBeNull();
  });

  it('caps concurrent one-shot FX at 2 and releases queued slots in order', async () => {
    resetFxStateForTests();
    const r1 = await acquireFxSlot();
    const r2 = await acquireFxSlot();
    let thirdStarted = false;
    const p3 = acquireFxSlot().then((release) => { thirdStarted = true; return release; });
    await Promise.resolve();
    expect(thirdStarted).toBe(false);
    r1();
    const r3 = await p3;
    expect(thirdStarted).toBe(true);
    r1(); // double-release is a no-op
    let fourthStarted = false;
    const p4 = acquireFxSlot().then((release) => { fourthStarted = true; return release; });
    await Promise.resolve();
    expect(fourthStarted).toBe(false);
    r2();
    const r4 = await p4;
    expect(fourthStarted).toBe(true);
    r3();
    r4();
    resetFxStateForTests();
  });

  it('schedules desktop/phone one-shot playback with a mid-late hold frame and safe edge cases', () => {
    const desktop = buildOneShotSchedule(10, 12, false);
    expect(desktop.phone).toBe(false);
    expect(desktop.fps).toBe(12);
    expect(desktop.holdMs).toBe(0);
    expect(desktop.holdFrame).toBe(-1);
    expect(desktop.steps.map((s) => s.frame)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(desktop.steps.every((s) => s.durationMs === desktop.frameMs)).toBe(true);
    expect(desktop.frameMs).toBeCloseTo(1000 / 12, 5);
    expect(desktop.totalMs).toBeCloseTo(1000 / 12 * 10, 5);

    const phone = buildOneShotSchedule(10, 12, true);
    expect(phone.phone).toBe(true);
    expect(phone.fps).toBe(PHONE_FX_MAX_FPS);
    expect(phone.fps).toBeLessThanOrEqual(8);
    expect(phone.frameMs).toBeCloseTo(125, 5);
    expect(phone.holdMs).toBe(PHONE_FX_HOLD_MS);
    expect(phone.holdMs).toBeGreaterThanOrEqual(500);
    expect(phone.steps.map((s) => s.frame)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(phone.steps.filter((s) => s.hold)).toHaveLength(1);
    const held = phone.steps[phone.holdFrame]!;
    expect(held.hold).toBe(true);
    expect(held.durationMs).toBeCloseTo(phone.frameMs + PHONE_FX_HOLD_MS, 5);
    expect(phone.holdFrame).toBeGreaterThanOrEqual(4);
    expect(phone.holdFrame).toBeLessThanOrEqual(6);
    expect(phone.totalMs).toBeGreaterThan(desktop.totalMs * 2);

    const slow = buildOneShotSchedule(8, 6, true);
    expect(slow.fps).toBe(6);
    expect(slow.frameMs).toBeCloseTo(1000 / 6, 5);
    const tiny = buildOneShotSchedule(3, 12, true);
    expect(tiny.holdMs).toBe(0);
    expect(tiny.holdFrame).toBe(-1);
    expect(tiny.steps.every((s) => !s.hold)).toBe(true);
    expect(tiny.totalMs).toBeCloseTo(tiny.frameMs * 3, 5);
    for (const count of [4, 7, 9, 10, 14, 23]) {
      const frame = oneShotHoldFrame(count);
      expect(frame).toBeGreaterThanOrEqual(0);
      expect(frame).toBeLessThan(count);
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
      (globalThis as { window?: unknown }).window = { matchMedia: (q: string) => ({ matches: q.includes('max-width: 720px') }) };
      expect(isPhoneViewportNow()).toBe(true);
      (globalThis as { window?: unknown }).window = { matchMedia: () => ({ matches: false }) };
      expect(isPhoneViewportNow()).toBe(false);
    } finally {
      if (prevWindow === undefined) delete (globalThis as { window?: unknown }).window;
      else (globalThis as { window?: unknown }).window = prevWindow;
    }
  });

  it('caps concurrent roster equip flashes at two, re-stamps changes and handles bulk changes', () => {
    expect(MAX_EQUIP_FLASHES).toBe(2);
    expect(EQUIP_FLASH_MS).toBeGreaterThanOrEqual(260);
    expect(EQUIP_FLASH_MS).toBeLessThanOrEqual(600);
    const one = capEquipFlashes({}, ['slot_1'], 100);
    expect(Object.keys(one)).toEqual(['slot_1']);
    expect(one.slot_1).toBe(100);
    const two = capEquipFlashes(one, ['slot_2'], 200);
    expect(Object.keys(two).sort()).toEqual(['slot_1', 'slot_2']);
    const three = capEquipFlashes(two, ['slot_3'], 300);
    expect(Object.keys(three).sort()).toEqual(['slot_2', 'slot_3']);
    expect(three.slot_2).toBe(200);
    expect(three.slot_3).toBe(300);
    const restamped = capEquipFlashes({ slot_1: 50, slot_2: 60 }, ['slot_1'], 500);
    expect(restamped.slot_1).toBeGreaterThan(50);
    expect(restamped.slot_2).toBe(60);
    expect(Object.keys(capEquipFlashes({}, ['slot_1', 'slot_1', 'slot_1'], 700))).toEqual(['slot_1']);
    const bulk = capEquipFlashes({}, ['slot_1', 'slot_2', 'slot_3', 'slot_4', 'slot_5', 'slot_6'], 900);
    expect(Object.keys(bulk)).toEqual(['slot_5', 'slot_6']);
  });

  it('keeps decorative FX markup non-interactive and free of native titles', () => {
    const fallback = renderToStaticMarkup(createElement(OneShotAnim, {
      query: { category: 'creature', id: 'creature:unknown', family: 'Lich' }, playKey: 'k', fallbackRing: true, size: 56,
    }));
    expect(fallback).toContain('dp-summon-sigil');
    expect(fallback).toContain('aria-hidden="true"');
    expect(fallback).not.toContain('tabindex');
    expect(fallback).not.toContain('button');
    expect(fallback).not.toMatch(/\btitle=/);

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

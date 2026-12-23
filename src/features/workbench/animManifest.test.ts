import { describe, expect, it } from 'vitest';
import { acquireFxSlot, findAnimSprite, resetFxStateForTests } from './animManifest';
import type { AnimManifest } from './animManifest';

const manifest: AnimManifest = {
  defaults: { fps: 12, loop: false },
  atlases: {
    'creature-00': { url: 'anim/creature-00-test.webp', width: 1024, height: 2112, frames: 520 },
    'relic-00': { url: 'anim/relic-00-test.webp', width: 1024, height: 1728, frames: 429 },
  },
  sprites: {
    anim_custom: {
      category: 'creature', atlas: 'creature-00', frames: [[0, 0, 64, 64]], fps: 12, loop: false,
      mapping: { kind: 'creature', id: 'creature:custom', name: 'Custom' },
    },
    anim_family: {
      category: 'creature', atlas: 'creature-00', frames: [[0, 0, 64, 64]], fps: 12, loop: false,
      mapping: { kind: 'family', name: 'Angel' },
    },
    anim_relic: {
      category: 'relic', atlas: 'relic-00', frames: [[0, 0, 64, 64]], fps: 12, loop: false,
      mapping: { kind: 'relic', id: 'relic:arbiter', name: 'Arbiter' },
    },
    anim_unmapped: {
      category: 'creature', atlas: 'creature-00', frames: [[0, 0, 64, 64]], fps: 12, loop: false, mapping: null,
    },
  },
};

describe('animManifest lookup + FX budget', () => {
  it('finds exact creature, family fallback and relic mappings, and misses gracefully', () => {
    expect(findAnimSprite(manifest, { category: 'creature', id: 'creature:custom', family: 'Other' })?.key).toBe('anim_custom');
    expect(findAnimSprite(manifest, { category: 'creature', id: 'creature:unknown', family: 'Angel' })?.key).toBe('anim_family');
    expect(findAnimSprite(manifest, { category: 'relic', id: 'relic:arbiter' })?.key).toBe('anim_relic');
    expect(findAnimSprite(manifest, { category: 'relic', id: 'relic:none' })).toBeNull();
    expect(findAnimSprite(manifest, { category: 'spell', id: 'spell:none' })).toBeNull();
    expect(findAnimSprite(null, { category: 'creature', id: 'creature:custom' })).toBeNull();
  });

  it('caps concurrent one-shot FX at 2 and releases queued slots in order', async () => {
    resetFxStateForTests();
    const order: number[] = [];
    const r1 = await acquireFxSlot();
    const r2 = await acquireFxSlot();
    let thirdStarted = false;
    const p3 = acquireFxSlot().then((release) => { thirdStarted = true; order.push(3); return release; });
    await Promise.resolve();
    expect(thirdStarted).toBe(false);
    r1();
    const r3 = await p3;
    expect(thirdStarted).toBe(true);
    // Releasing twice is a no-op (does not free a phantom slot).
    r1();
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
});

import { describe, expect, it } from 'vitest';
import { DEFAULT_SIM_OPTIONS } from '../../../lib/sim/types';
import {
  applyPresetSimOverrides, listPresetUiDefs, normalizePresetId, presetUiDef, presetUiDefs,
} from './optimizePresetUi';

describe('optimize preset UI adapter', () => {
  it('exposes every config preset with a plain name and optimize/trade-off copy', () => {
    const defs = listPresetUiDefs();
    expect(defs.length).toBeGreaterThanOrEqual(5);
    expect(defs).toEqual(presetUiDefs());
    for (const p of defs) {
      expect(p.id).toBeTruthy();
      expect(p.label.length).toBeGreaterThan(1);
      expect(p.optimizes.length).toBeGreaterThan(4);
      expect(p.description).toContain(p.optimizes);
      expect(p.weightSummary.length).toBeGreaterThan(0);
    }
    const neverDie = presetUiDef('never-die');
    expect(neverDie?.label).toBe('Never die');
    expect(neverDie?.objective).toBe('no-loss');
    expect(neverDie?.objectiveLabel).toMatch(/no-loss/i);
    expect(neverDie?.sacrifices.toLowerCase()).toContain('damage');
    expect(neverDie?.weightSummary).toContain('Worst-case 10');
    expect(neverDie?.weightSummary.split('·').length).toBe(8);
    // Never die carries the No-loss badge, so the compact card line avoids repeating zero deaths.
    expect(neverDie?.optimizes.toLowerCase()).not.toContain('zero deaths');
    expect(neverDie?.optimizes.toLowerCase()).not.toContain('no-loss');
    expect(presetUiDef('boss-killer')?.optimizes).toContain('False God');
    expect(presetUiDef('dodge-control')?.optimizes).toContain('Confusion');
  });

  it('normalizes stored preset ids to the config default when unknown', () => {
    expect(normalizePresetId('never-die')).toBe('never-die');
    expect(normalizePresetId('custom')).toBe('custom');
    const fallback = normalizePresetId('some-removed-preset');
    expect(presetUiDef(fallback)).not.toBeNull();
  });

  it('applies preset objective/sim overrides without mutating other snapshot fields', () => {
    const def = presetUiDef('never-die');
    expect(def).not.toBeNull();
    const sim = { ...DEFAULT_SIM_OPTIONS, level: 321 };
    const next = applyPresetSimOverrides(sim, def!);
    expect(next.objective).toBe('no-loss');
    expect(next.level).toBe(321);
    expect(sim.objective).toBe(DEFAULT_SIM_OPTIONS.objective);
  });
});

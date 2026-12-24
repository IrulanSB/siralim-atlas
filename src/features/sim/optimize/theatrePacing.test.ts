import { describe, expect, it } from 'vitest';
import {
  isPrematureDoneProgress, normalizeTheatreSpeed, THEATRE_SPEEDS,
} from './theatrePacing';

describe('theatre pacing helpers', () => {
  it('normalizes persisted speed values to the supported 1x default', () => {
    expect(normalizeTheatreSpeed(1)).toBe(1);
    expect(normalizeTheatreSpeed('2')).toBe(2);
    expect(normalizeTheatreSpeed('0.5')).toBe(0.5);
    expect(normalizeTheatreSpeed(4)).toBe(4);
    expect(normalizeTheatreSpeed('bogus')).toBe(1);
    expect(THEATRE_SPEEDS).toEqual([0.5, 1, 2, 4]);
  });

  it('flags Done from a still-active job (variant worker) as premature', () => {
    expect(isPrematureDoneProgress({ phase: 'Done', pct: 100 }, true)).toBe(true);
    expect(isPrematureDoneProgress({ phase: 'Searching Relics', pct: 40 }, true)).toBe(false);
    // Only a terminal job may present Done.
    expect(isPrematureDoneProgress({ phase: 'Done', pct: 100 }, false)).toBe(false);
    expect(isPrematureDoneProgress(null, true)).toBe(false);
  });
});

import { describe, expect, it } from 'vitest';
import { compactUnmodeledCosts } from './UpgradePage';

describe('Upgrade page unmodeled-cost compaction', () => {
  it('strips repeated “not modeled” tails and dedupes while keeping real dimensions', () => {
    expect(compactUnmodeledCosts([
      'Trait material/Amber cost is not modeled.',
      'Spell Gem inscription/Crystal cost is not modeled.',
      'Stat Amber/material cost is not modeled.',
      'Trick material cost is not modeled.',
      'Gem property jewel cost is not modeled.',
      'Spell Gem tier/material cost (Crystal) is not modeled.',
      'Trait material/Amber cost is not modeled.',
    ])).toEqual([
      'Trait material/Amber',
      'Spell Gem inscription/Crystal',
      'Stat Amber/material',
      'Trick material',
      'Gem property jewel',
      'Spell Gem tier/material',
    ]);
    expect(compactUnmodeledCosts(undefined)).toEqual([]);
    expect(compactUnmodeledCosts(['Creature acquisition/copy cost is not modeled.'])).toEqual(['Creature acquisition/copy']);
  });
});

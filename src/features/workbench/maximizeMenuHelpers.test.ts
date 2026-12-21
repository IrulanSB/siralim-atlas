import { describe, expect, it } from 'vitest';
import type { MaximizeOptionId, MaximizeOptionSummary, MaximizeOptionsSummary } from '../../lib/maximize';
import {
  MAXIMIZE_EMPTY_NOTE, MAXIMIZE_MENU_GROUPS, MAXIMIZE_MENU_OPTION_IDS, formatMaximizeCost, formatMaximizeCount,
  groupMaximizeOptions, maximizeCostTitle, maximizeTriggerTitle,
} from './maximizeMenuHelpers';

const ALL_IDS: MaximizeOptionId[] = [
  'max-perks', 'max-perks-ascension', 'max-relics', 'max-cards', 'max-guilds', 'max-artifact-tiers',
  'max-artifact-complete', 'max-gem-tiers', 'max-nether-extra-gems', 'estimate-nether-rarity', 'trim-anointments',
];

function option(id: MaximizeOptionId, patch: Partial<MaximizeOptionSummary> = {}): MaximizeOptionSummary {
  return {
    id,
    label: `Label ${id}`,
    available: true,
    summary: `Summary ${id}`,
    changedCount: 1,
    ...patch,
  };
}

describe('maximize menu groups', () => {
  it('lists every maximize option id exactly once across groups', () => {
    expect([...MAXIMIZE_MENU_OPTION_IDS].sort()).toEqual([...ALL_IDS].sort());
    expect(new Set(MAXIMIZE_MENU_OPTION_IDS).size).toBe(ALL_IDS.length);
    const flat = MAXIMIZE_MENU_GROUPS.flatMap((g) => g.optionIds);
    expect(flat).toEqual(ALL_IDS);
  });

  it('groups options in menu order and appends unknown ids in an Other group', () => {
    const summary: MaximizeOptionsSummary = {
      options: [
        option('trim-anointments'),
        option('max-perks', { available: false, disabledReason: 'Already maxed', changedCount: 0 }),
        option('max-relics'),
        option('future-option' as MaximizeOptionId, { label: 'Future' }),
      ],
      availableCount: 3,
      anyAvailable: true,
    };
    const groups = groupMaximizeOptions(summary);
    expect(groups.map((g) => g.id)).toEqual(['perks', 'relics', 'anointments', 'other']);
    expect(groups[0].label).toBe('Perks');
    expect(groups[0].options.map((o) => o.id)).toEqual(['max-perks']);
    expect(groups[1].options.map((o) => o.id)).toEqual(['max-relics']);
    expect(groups[2].options.map((o) => o.id)).toEqual(['trim-anointments']);
    expect(groups[3].options.map((o) => o.id)).toEqual(['future-option']);
    expect(groups[0].options[0].disabledReason).toBe('Already maxed');
  });

  it('preserves every option when the summary has all eleven ids and skips absent ones', () => {
    const all: MaximizeOptionsSummary = {
      options: ALL_IDS.map((id) => option(id)),
      availableCount: ALL_IDS.length,
      anyAvailable: true,
    };
    const groups = groupMaximizeOptions(all);
    expect(groups.flatMap((g) => g.options).map((o) => o.id)).toEqual(ALL_IDS);
    const none: MaximizeOptionsSummary = { options: [], availableCount: 0, anyAvailable: false };
    expect(groupMaximizeOptions(none)).toEqual([]);
  });
});

describe('maximize menu formatting', () => {
  it('formats cost chips for added costs and totals', () => {
    expect(formatMaximizeCost({ currency: 'perk points', added: 120, total: 420 })).toBe('+120 perk points');
    expect(formatMaximizeCost({ currency: 'Piety', added: 1250, total: 3000 })).toBe('+1,250 Piety');
    expect(formatMaximizeCost({ currency: 'Brimstone', added: 0, total: 2500 })).toBe('2,500 Brimstone total');
    expect(formatMaximizeCost(undefined)).toBeNull();
    expect(formatMaximizeCost(null)).toBeNull();
    expect(maximizeCostTitle({ currency: 'Piety', added: 10, total: 60 })).toBe('Total after: 60 Piety');
    expect(maximizeCostTitle(undefined)).toBeUndefined();
  });

  it('formats count chips only when something changes', () => {
    expect(formatMaximizeCount({ changedCount: 3 })).toBe('×3');
    expect(formatMaximizeCount({ changedCount: 1234 })).toBe('×1,234');
    expect(formatMaximizeCount({ changedCount: 0 })).toBeNull();
  });

  it('builds trigger titles and exposes a disabled empty note', () => {
    const empty: MaximizeOptionsSummary = { options: [], availableCount: 0, anyAvailable: false };
    const some: MaximizeOptionsSummary = { options: [], availableCount: 2, anyAvailable: true };
    expect(maximizeTriggerTitle(false, empty)).toBe('Nothing to maximize right now');
    expect(maximizeTriggerTitle(false, some)).toBe('Maximize build targets (2 available)');
    expect(maximizeTriggerTitle(true, some)).toBe('Maximize is unavailable right now');
    expect(MAXIMIZE_EMPTY_NOTE).toMatch(/nothing to maximize/i);
  });
});

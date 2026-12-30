import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { DataIndexes, PartySlot } from '../../lib/types';
import {
  NumbersStickyBar, buildIdentityClass, buildIdentityGoal, numbersStickyStats, type NumbersStickyStats,
} from './numbersSticky';
import type { SegmentedTab } from '../../components/obsidian';

const TABS: SegmentedTab[] = [
  { id: 'breakdown', label: 'Breakdown' },
  { id: 'replay', label: 'Replay' },
  { id: 'log', label: 'Log' },
  { id: 'advisor', label: 'Advisor' },
  { id: 'coverage', label: 'Coverage' },
  { id: 'optimize', label: 'Optimize' },
  { id: 'upgrade', label: 'Upgrade' },
];

const STATS: NumbersStickyStats = { damage: '5.52k', turns: '1 turn', survivability: '62.1%', turnsStrong: true };

function renderBar(compact: boolean, patch: Record<string, unknown> = {}) {
  return renderToStaticMarkup(createElement(NumbersStickyBar, {
    tabs: TABS,
    value: 'breakdown',
    onChange: () => {},
    buildName: 'Hell Knight — Infernal Vanguard',
    specId: 'spec:hell-knight',
    stats: STATS,
    compact,
    sentinelRef: { current: null },
    ...patch,
  }));
}

describe('Numbers sticky compact toolbar helpers', () => {
  it('formats compact key stats exactly like the hero tile final values', () => {
    expect(numbersStickyStats({
      totalDamage: 5520, isClear: true, clearTurns: 1, ttkTurns: 1, teamHpRemainingPct: 62.1,
    })).toEqual({ damage: '5.52k', turns: '1 turn', survivability: '62.1%', turnsStrong: true });
    expect(numbersStickyStats({
      totalDamage: 12345, isClear: true, clearTurns: 4, ttkTurns: 4, teamHpRemainingPct: 100,
    })).toEqual({ damage: '12.3k', turns: '4 turns', survivability: '100%', turnsStrong: false });
    expect(numbersStickyStats({
      totalDamage: 0, isClear: true, clearTurns: null, ttkTurns: null, teamHpRemainingPct: 37.5,
    })).toEqual({ damage: '0', turns: 'Not cleared', survivability: '37.5%', turnsStrong: false });
    expect(numbersStickyStats({
      totalDamage: 900, isClear: false, clearTurns: null, ttkTurns: 2, teamHpRemainingPct: 12.34,
    })).toEqual({ damage: '900', turns: '2 turns', survivability: '12.3%', turnsStrong: false });
    expect(numbersStickyStats({
      totalDamage: 900, isClear: false, clearTurns: null, ttkTurns: null, teamHpRemainingPct: 0,
    }).turns).toBe('—');
  });

  it('derives hero identity class from party creatures and goal only from explicit context', () => {
    const creatureById = new Map([
      ['c1', { klass: 'Chaos' }],
      ['c2', { klass: 'Death' }],
      ['c3', { klass: 'Chaos' }],
    ]);
    const index = { creatureById } as unknown as DataIndexes;
    const slot = (creatureId: string | null, fusionId: string | null = null) => ({ creatureId, fusionId }) as unknown as PartySlot;
    expect(buildIdentityClass({ party: [slot('c2', 'c1'), slot('c3'), slot(null)] }, index)).toBe('Chaos');
    expect(buildIdentityClass({ party: [slot('c2'), slot('c1')] }, index)).toBe('Death');
    expect(buildIdentityClass({ party: [slot('c1', 'c2')] }, index)).toBe('Death');
    expect(buildIdentityClass({ party: [slot(null), slot(null)] }, index)).toBeNull();
    expect(buildIdentityGoal({ context: { goal: 'endgame' } })).toBe('Endgame');
    expect(buildIdentityGoal({ context: { goal: 'gate' } })).toBe('Gate');
    expect(buildIdentityGoal({ context: { goal: 'bogus' } })).toBeNull();
    expect(buildIdentityGoal({})).toBeNull();
  });
});

describe('NumbersStickyBar markup', () => {
  it('renders one 7-tab tablist with the sentinel hook and hidden compact identity at scroll top', () => {
    const html = renderBar(false);
    expect(html).toContain('numbers-tabsbar numbers-tabsbar-v4 numbers-sticky-bar');
    expect(html).not.toContain('numbers-sticky-bar is-compact');
    expect(html).toContain('data-compact="false"');
    expect((html.match(/role="tablist"/g) || []).length).toBe(1);
    expect((html.match(/role="tab"/g) || []).length).toBe(7);
    const ids = [...html.matchAll(/id="(numbers-tab-tab-[a-z]+)"/g)].map((m) => m[1]);
    expect(ids).toEqual([
      'numbers-tab-tab-breakdown', 'numbers-tab-tab-replay', 'numbers-tab-tab-log', 'numbers-tab-tab-advisor',
      'numbers-tab-tab-coverage', 'numbers-tab-tab-optimize', 'numbers-tab-tab-upgrade',
    ]);
    expect(html).toContain('aria-selected="true"');
    expect(html).toContain('numbers-sticky-sentinel');
    expect(html).toMatch(/class="numbers-sticky-id" aria-hidden="true"/);
    expect(html).toContain('Hell Knight — Infernal Vanguard');
  });

  it('exposes the compact identity (name + key stats + spec icon) and active tab while stuck', () => {
    const html = renderBar(true);
    expect(html).toContain('numbers-sticky-bar is-compact');
    expect(html).toContain('data-compact="true"');
    expect(html).toMatch(/class="numbers-sticky-id" aria-hidden="false"/);
    expect(html).toContain('numbers-sticky-spec');
    expect(html).toContain('5.52k');
    expect(html).toContain('1 turn');
    expect(html).toContain('62.1%');
    expect(html).toContain('numbers-sticky-stats');
    expect(html).toContain('data-icon-kind="spec"');
    expect(html).not.toContain('title="');
  });

  it('keeps the tablist keyboard semantics and active state for the Upgrade tab', () => {
    const html = renderBar(true, { value: 'upgrade' });
    expect(html).toMatch(/id="numbers-tab-tab-upgrade"[^>]*aria-selected="true"/);
    expect(html).toMatch(/id="numbers-tab-tab-breakdown"[^>]*aria-selected="false"/);
    expect(html).toContain('role="tablist"');
    expect(html).toContain('aria-label="Numbers sections"');
  });
});

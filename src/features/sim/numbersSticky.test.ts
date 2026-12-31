import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { DataIndexes, PartySlot } from '../../lib/types';
import {
  NumbersStickyBar, buildIdentityClass, buildIdentityGoal, numbersStickyStats, type NumbersStickyStats,
} from './numbersSticky';
import { NUMBERS_JUMP_SECTIONS, type NumbersSection } from './numbersOnePage';

const STATS: NumbersStickyStats = { damage: '5.52k', turns: '1 turn', survivability: '62.1%', turnsStrong: true };

function renderBar(compact: boolean, patch: Record<string, unknown> = {}) {
  return renderToStaticMarkup(createElement(NumbersStickyBar, {
    sections: NUMBERS_JUMP_SECTIONS,
    activeSection: 'breakdown' as NumbersSection,
    onJump: () => {},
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

describe('Numbers jump toolbar markup (one-page, no tab strip)', () => {
  it('renders a scrollspy anchor rail instead of a tablist, with the sentinel hook and hidden compact identity at scroll top', () => {
    const html = renderBar(false);
    expect(html).toContain('numbers-sticky-bar numbers-jump-bar');
    expect(html).not.toContain('numbers-sticky-bar is-compact');
    expect(html).toContain('data-compact="false"');
    expect(html).not.toContain('role="tablist"');
    expect(html).not.toContain('role="tab"');
    expect(html).not.toContain('aria-selected');
    expect(html).not.toContain('numbers-tabsbar');
    expect((html.match(/<nav /g) || []).length).toBe(1);
    expect(html).toContain('aria-label="Numbers sections"');
    expect((html.match(/data-numbers-jump="/g) || []).length).toBe(NUMBERS_JUMP_SECTIONS.length);
    expect(html).toContain('href="#numbers-overview"');
    expect(html).toContain('href="#numbers-panel-replay"');
    expect(html).toContain('href="#numbers-panel-breakdown"');
    expect(html).toContain('href="#numbers-panel-log"');
    expect(html).toContain('href="#numbers-panel-optimize"');
    expect(html).toContain('href="#numbers-panel-upgrade"');
    for (const label of ['Overview', 'Timeline', 'Breakdown', 'Advisor', 'Coverage', 'Log', 'Optimize', 'Upgrade']) {
      expect(html).toContain(`>${label}</a>`);
    }
    expect(html).toContain('numbers-sticky-sentinel');
    expect(html).toMatch(/class="numbers-sticky-id" aria-hidden="true"/);
    expect(html).toContain('Hell Knight — Infernal Vanguard');
    expect(html).not.toContain('title="');
  });

  it('marks only the active section with aria-current="location"', () => {
    const html = renderBar(false, { activeSection: 'upgrade' });
    expect(html).toMatch(/data-numbers-jump="upgrade"[^>]*aria-current="location"/);
    expect(html).not.toMatch(/data-numbers-jump="breakdown"[^>]*aria-current/);
    expect((html.match(/aria-current="location"/g) || []).length).toBe(1);
    const logHtml = renderBar(true, { activeSection: 'log' });
    expect(logHtml).toMatch(/data-numbers-jump="log"[^>]*aria-current="location"/);
    expect(logHtml).toMatch(/data-numbers-jump="log"[^>]*is-active/);
  });

  it('exposes the compact identity (name + key stats + spec icon) while stuck', () => {
    const html = renderBar(true);
    expect(html).toContain('numbers-sticky-bar numbers-jump-bar is-compact');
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
});

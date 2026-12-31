import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { DataIndexes, PartySlot } from '../../lib/types';
import {
  NumbersObservatoryRail, NumbersTickMemory, ObservatoryDial, buildIdentityClass, buildIdentityGoal,
  numbersModeLabel, numbersRememberedLabel, numbersStickyStats, type NumbersObservatoryRailProps,
  type NumbersStickyStats,
} from './numbersSticky';

const STATS: NumbersStickyStats = { damage: '5.52k', turns: '1 turn', survivability: '62.1%', turnsStrong: true };

const RAIL_PROPS: NumbersObservatoryRailProps = {
  buildId: 'build_demo',
  buildName: 'Hell Knight — Infernal Vanguard',
  specId: 'spec:hell-knight',
  goalLabel: 'Endgame',
  classLabel: 'Chaos',
  levelLabel: 'Lv 100',
  rdLabel: 'RD 415',
  sprite: { name: 'Asura Bonebreaker', sprite: '/sprites/creatures/asura.png', klass: 'Chaos' },
  turnsLabel: '1 turn',
  enemyHpRemainingPct: 0,
  teamHpRemainingPct: 62.1,
  coveragePct: 97.2,
  metrics: [
    { key: 'damage', label: 'Damage', value: STATS.damage, delta: 'raw 5,520 · 0 overkill', tone: 'gold' },
    { key: 'turns', label: 'Turns to clear', value: STATS.turns, delta: '1/1 wave · 0% HP left', tone: 'success' },
    { key: 'survivability', label: 'Survivability', value: STATS.survivability, delta: 'took 77,788 · 2 deaths' },
    { key: 'consistency', label: 'Consistency', value: '0%', delta: 'floor · worst 5,520 dmg', tone: 'danger' },
  ],
  scenarioLabel: 'Caustic Reactor — representative pack (RD 415)',
  scenarioDetail: 'Library · RD 415',
  scenarioTags: [{ label: 'Library' }, { label: 'Clear — damage capped at HP', tone: 'info' }],
  objectiveLabel: 'Clear PASS',
  objectiveTone: 'pass',
  warnings: ['Proxy enemy stats — approximations.'],
  facts: [
    { label: 'Best / worst', value: 'worst 5,520 · best 5,520 dmg' },
    { label: 'Replay', value: '228 events · 14 approx · 1m 39s' },
  ],
  modeLabel: 'expected run',
};

function renderRail(patch: Partial<NumbersObservatoryRailProps> = {}) {
  return renderToStaticMarkup(createElement(NumbersObservatoryRail, { ...RAIL_PROPS, ...patch }));
}

describe('Observatory rail helpers', () => {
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
    expect(numbersModeLabel('expected')).toBe('expected run');
    expect(numbersModeLabel('best')).toBe('best case');
    expect(numbersModeLabel('worst')).toBe('worst case');
    expect(numbersRememberedLabel(true)).toBe('Remembered for this build · saved locally');
    expect(numbersRememberedLabel(false)).toContain('Local-only ticks');
  });
});

describe('Observatory rail markup (right sticky panel, no section nav)', () => {
  it('renders build identity, radial verdict dial, gauges, scenario tags, remembered chip and facts', () => {
    const html = renderRail();
    expect(html).toContain('numbers-obs-rail');
    expect(html).toContain('data-numbers-rail');
    expect(html).toContain('aria-label="Observatory right panel"');
    expect(html).toContain('Hell Knight — Infernal Vanguard');
    expect(html).toContain('data-icon-kind="spec"');
    expect(html).toContain('Simulated');
    expect(html).toContain('Observatory');
    expect(html).toContain('expected run');
    // Dial: three ring arcs + center readouts.
    expect(html).toContain('numbers-obs-dial');
    expect(html).toContain('numbers-obs-dial-arc is-enemy');
    expect(html).toContain('numbers-obs-dial-arc is-team');
    expect(html).toContain('numbers-obs-dial-arc is-coverage');
    expect(html).toContain('1 turn');
    expect(html).toContain('enemy HP 0% · team HP 62.1%');
    // Four metric gauge tiles + scenario tags + facts.
    expect((html.match(/data-observatory-metric="/g) || []).length).toBe(4);
    expect(html).toContain('data-observatory-metric="damage"');
    expect(html).toContain('data-observatory-metric="turns"');
    expect(html).toContain('data-observatory-metric="survivability"');
    expect(html).toContain('data-observatory-metric="consistency"');
    expect(html).toContain('5.52k');
    expect(html).toContain('62.1%');
    expect(html).toContain('Caustic Reactor — representative pack (RD 415)');
    expect(html).toContain('Clear — damage capped at HP');
    expect(html).toContain('Clear PASS');
    expect(html).toContain('numbers-obs-facts');
    expect(html).toContain('228 events · 14 approx · 1m 39s');
    // Raised local-only remembered chip (no Reset button unless a handler is passed).
    expect(html).toContain('data-save-state="empty"');
    expect(html).not.toContain('data-reset-ticks');
    // No tablist / section navigation / native title tooltips.
    expect(html).not.toContain('role="tablist"');
    expect(html).not.toContain('role="tab"');
    expect(html).not.toContain('aria-selected');
    expect(html).not.toContain('title="');
    expect(html).not.toContain('numbers-jump');
    expect(html).not.toContain('<a ');
  });

  it('shows the Reset ticks helper only when a handler is supplied and renders empty-state copy for empty builds', () => {
    const withReset = renderRail({ onResetTicks: () => {} });
    expect(withReset).toContain('data-reset-ticks');
    expect(withReset).toContain('Reset ticks');

    const empty = renderRail({ empty: true });
    expect(empty).toContain('No simulation yet');
    expect(empty).toContain('Simulated');
    expect(empty).not.toContain('numbers-obs-dial');
    expect(empty).not.toContain('data-observatory-metric');
    expect(empty).toContain('data-save-state="empty"');
  });

  it('renders the dial with correct arc dash fractions and the tick memory chip in isolation', () => {
    const dial = renderToStaticMarkup(createElement(ObservatoryDial, {
      turnsLabel: '1 turn', enemyHpRemainingPct: 0, teamHpRemainingPct: 50, coveragePct: 100, size: 156,
    }));
    expect(dial).toContain('numbers-obs-dial');
    expect(dial).toContain('rotate(-90 78 78)');
    // Three ring arcs, each with a stroke-dasharray fraction.
    expect((dial.match(/stroke-dasharray="/g) || []).length).toBe(3);
    expect((dial.match(/stroke-dasharray="0 0/g) || []).length).toBe(0);
    const chip = renderToStaticMarkup(createElement(NumbersTickMemory, { buildId: 'build_x' }));
    expect(chip).toContain('data-numbers-remember');
    expect(chip).toContain('Local-only ticks · not saved yet');
    expect(chip).not.toContain('title="');
  });
});

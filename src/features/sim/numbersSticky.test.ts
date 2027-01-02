import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { DataIndexes, PartySlot } from '../../lib/types';
import {
  NumbersObservatoryRail, NumbersTickMemory, buildIdentityClass, buildIdentityGoal,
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
  cleared: true,
  turnsLabel: '1 turn',
  enemyHpRemainingPct: 0,
  teamHpRemainingPct: 62.1,
  coveragePct: 97.2,
  coverageTiers: { exactPct: 90, approxPct: 7.2, unmodeledPct: 2.8, modeledPct: 97.2 },
  metrics: [
    { key: 'damage', label: 'Damage', value: STATS.damage, delta: 'raw 5,520 · 0 overkill', tone: 'gold' },
    { key: 'survivability', label: 'Survivability', value: STATS.survivability, delta: 'took 77,788 · 2 deaths' },
    { key: 'consistency', label: 'Consistency', value: '0%', delta: 'floor · worst 5,520', tone: 'danger' },
    {
      key: 'range',
      label: 'Best / worst',
      value: '4.00k – 8.00k',
      delta: 'expected 5.52k',
      tone: 'info',
      range: { min: 4000, max: 8000, low: 4000, high: 8000, mid: 5520, format: (n) => `${Math.round(n)}` },
    },
  ],
  scenarioLabel: 'Caustic Reactor — representative pack (RD 415)',
  scenarioDetail: 'Library · RD 415',
  scenarioTags: [{ label: 'Library' }, { label: 'Clear — damage capped at HP', tone: 'info' }],
  objectiveLabel: 'Clear PASS',
  objectiveTone: 'pass',
  warnings: ['Proxy enemy stats — approximations.'],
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

describe('Observatory rail markup (linear bars, verdict hero, no dial)', () => {
  it('renders build identity, verdict hero, linear outcome bars, stat rows and scenario tags', () => {
    const html = renderRail();
    expect(html).toContain('numbers-obs-rail');
    expect(html).toContain('data-numbers-rail');
    expect(html).toContain('aria-label="Observatory right panel"');
    expect(html).toContain('Hell Knight — Infernal Vanguard');
    expect(html).toContain('data-icon-kind="spec"');
    expect(html).toContain('Simulated');
    expect(html).toContain('expected run');
    // No circular dial, SVG rings, ring legend, quick-facts wall or native titles.
    expect(html).not.toContain('numbers-obs-dial');
    expect(html).not.toContain('numbers-obs-leg');
    expect(html).not.toContain('numbers-obs-facts');
    expect(html).not.toContain('numbers-obs-dial-svg');
    expect(html).not.toContain('stroke-dasharray');
    expect(html).not.toContain('title="');
    // Verdict hero: turns + cleared chip + sprite.
    expect(html).toContain('data-observatory-verdict');
    expect(html).toContain('numbers-obs-verdict-turns');
    expect(html).toContain('1 turn');
    expect(html).toContain('numbers-obs-verdict-state is-cleared');
    expect(html).toContain('>Cleared<');
    // Full-width enemy HP bar with remaining notch, thin team bar, stacked violet coverage.
    expect(html).toContain('data-observatory-bar="enemy"');
    expect(html).toContain('data-observatory-bar="team"');
    expect(html).toContain('data-observatory-bar="coverage"');
    expect(html).toContain('numbers-obs-bar-fill" style="width:100%"');
    expect(html).toContain('numbers-obs-bar-notch" style="left:100%"');
    expect(html).toContain('role="img" aria-label="Enemy HP removed 100%; 0% remaining"');
    expect(html).toContain('role="img" aria-label="Team HP remaining 62.1%"');
    expect(html).toContain('is-exact" style="width:90%"');
    expect(html).toContain('is-approx" style="width:7.2%"');
    expect(html).toContain('is-unmodeled" style="width:2.8%"');
    // Four compact stat rows with right-aligned values + range track.
    expect((html.match(/data-observatory-metric="/g) || []).length).toBe(4);
    expect(html).toContain('data-observatory-metric="damage"');
    expect(html).toContain('data-observatory-metric="survivability"');
    expect(html).toContain('data-observatory-metric="consistency"');
    expect(html).toContain('data-observatory-metric="range"');
    expect(html).toContain('5.52k');
    expect(html).toContain('62.1%');
    expect(html).toContain('4.00k – 8.00k');
    expect(html).toContain('expected 5.52k');
    expect(html).toContain('numbers-obs-range-track');
    expect(html).toContain('left:0%;width:100%');
    // Scenario tags + objective + warnings.
    expect(html).toContain('Caustic Reactor — representative pack (RD 415)');
    expect(html).toContain('Clear — damage capped at HP');
    expect(html).toContain('Clear PASS');
    // Remembered chip (no Reset button unless a handler is passed) + short local note.
    expect(html).toContain('data-save-state="empty"');
    expect(html).not.toContain('data-reset-ticks');
    expect(html).toContain('Local only — not in backups or cloud.');
    // No tablist / section navigation / anchors.
    expect(html).not.toContain('role="tablist"');
    expect(html).not.toContain('role="tab"');
    expect(html).not.toContain('aria-selected');
    expect(html).not.toContain('numbers-jump');
    expect(html).not.toContain('<a ');
  });

  it('derives Not cleared when cleared is false and clamps bar widths safely', () => {
    const html = renderRail({
      cleared: false,
      turnsLabel: 'Not cleared',
      enemyHpRemainingPct: 38,
      teamHpRemainingPct: 140,
      coveragePct: 50,
      coverageTiers: null,
    });
    expect(html).toContain('Not cleared');
    expect(html).toContain('numbers-obs-verdict-state is-unclear');
    expect(html).toContain('numbers-obs-bar-fill" style="width:62%"');
    expect(html).toContain('numbers-obs-bar-notch" style="left:62%"');
    expect(html).toContain('numbers-obs-bar-fill" style="width:100%"');
    expect(html).toContain('is-exact" style="width:50%"');
    expect(html).toContain('is-unmodeled" style="width:50%"');
  });

  it('shows Reset ticks only when a handler is supplied and renders empty-state copy', () => {
    const withReset = renderRail({ onResetTicks: () => {} });
    expect(withReset).toContain('data-reset-ticks');
    expect(withReset).toContain('Reset ticks');

    const empty = renderRail({ empty: true });
    expect(empty).toContain('No simulation yet');
    expect(empty).toContain('Simulated');
    expect(empty).not.toContain('data-observatory-verdict');
    expect(empty).not.toContain('numbers-obs-dial');
    expect(empty).not.toContain('data-observatory-metric');
    expect(empty).not.toContain('numbers-obs-bar');
    expect(empty).toContain('data-save-state="empty"');
  });

  it('renders the tick memory chip in isolation without native titles', () => {
    const chip = renderToStaticMarkup(createElement(NumbersTickMemory, { buildId: 'build_x' }));
    expect(chip).toContain('data-numbers-remember');
    expect(chip).toContain('Local-only ticks · not saved yet');
    expect(chip).not.toContain('title="');
  });
});

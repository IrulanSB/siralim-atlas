import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  AnointmentPips,
  BulkSweep,
  ForgeMark,
  FusionSigil,
  GemFacets,
  InkSaveSigil,
  OrderBadge,
  PrintSeal,
  SCRYING_ARC_LENGTH,
  SCRYING_ARC_RADIUS,
  SCRYING_NOTCHES,
  ScryingRing,
  SlotEquip,
  SpecSeal,
  StampCheck,
  StatTick,
  SummonRing,
  clampScryingPct,
  classTint,
  phaseIndexFor,
  scryingLitNotches,
} from './Motion';

describe('classTint', () => {
  it('maps each class (case-insensitive) to its class token', () => {
    expect(classTint('Chaos')).toBe('var(--class-chaos)');
    expect(classTint('death')).toBe('var(--class-death)');
    expect(classTint(' Life ')).toBe('var(--class-life)');
    expect(classTint('NATURE')).toBe('var(--class-nature)');
    expect(classTint('Sorcery')).toBe('var(--class-sorcery)');
  });

  it('falls back to the muted token for missing/unknown classes', () => {
    expect(classTint(undefined)).toBe('var(--muted)');
    expect(classTint(null)).toBe('var(--muted)');
    expect(classTint('')).toBe('var(--muted)');
    expect(classTint('Bard')).toBe('var(--muted)');
  });
});

describe('phaseIndexFor (optimizer progress -> scrying notches)', () => {
  it('maps every known optimizer phase to its stage index', () => {
    expect(phaseIndexFor('Starting worker')).toBe(0);
    expect(phaseIndexFor('Scoring candidate pools')).toBe(1);
    expect(phaseIndexFor('Checking specializations')).toBe(2);
    expect(phaseIndexFor('Searching creature roster & fusions')).toBe(3);
    expect(phaseIndexFor('Searching party order')).toBe(4);
    expect(phaseIndexFor('Searching trait placement')).toBe(5);
    expect(phaseIndexFor('Searching Spell Gems')).toBe(6);
    expect(phaseIndexFor('Searching Artifacts')).toBe(7);
    expect(phaseIndexFor('Searching Relics')).toBe(8);
    expect(phaseIndexFor('Searching Perks & Anointments')).toBe(9);
    expect(phaseIndexFor('Searching Cards & Guilds')).toBe(10);
    expect(phaseIndexFor('Refining roster & fusions')).toBe(11);
    expect(phaseIndexFor('Refining gear after structure')).toBe(11);
    expect(phaseIndexFor('Revisiting specializations')).toBe(11);
    expect(phaseIndexFor('Ranking results')).toBe(11);
    expect(phaseIndexFor('Enriching finalists')).toBe(11);
    expect(phaseIndexFor('Done')).toBe(12);
    expect(phaseIndexFor('No candidate satisfies requirements')).toBe(12);
  });

  it('normalizes case, surrounding whitespace and repeated inner spaces', () => {
    expect(phaseIndexFor('  searching   artifacts  ')).toBe(7);
    expect(phaseIndexFor('DONE')).toBe(12);
    expect(phaseIndexFor('Checking\tSpecializations')).toBe(2);
  });

  it('returns -1 for unknown or missing phases', () => {
    expect(phaseIndexFor('')).toBe(-1);
    expect(phaseIndexFor('Warming the scrying pool')).toBe(-1);
    expect(phaseIndexFor(undefined as unknown as string)).toBe(-1);
  });

  it('advances monotonically along the canonical optimizer sequence', () => {
    const sequence = [
      'Starting worker',
      'Scoring candidate pools',
      'Checking specializations',
      'Searching creature roster & fusions',
      'Searching party order',
      'Searching trait placement',
      'Searching Spell Gems',
      'Searching Artifacts',
      'Searching Relics',
      'Searching Perks & Anointments',
      'Searching Cards & Guilds',
      'Refining roster & fusions',
      'Ranking results',
      'Enriching finalists',
      'Done',
    ];
    const indices = sequence.map(phaseIndexFor);
    for (let i = 1; i < indices.length; i += 1) {
      expect(indices[i], sequence[i]).toBeGreaterThanOrEqual(indices[i - 1]);
    }
    expect(indices.every((n) => n >= 0 && n <= SCRYING_NOTCHES)).toBe(true);
    expect(new Set(indices).size).toBeGreaterThanOrEqual(10);
  });
});

describe('scrying ring helpers', () => {
  it('uses 12 notch runes and a 38-unit progress radius', () => {
    expect(SCRYING_NOTCHES).toBe(12);
    expect(SCRYING_ARC_RADIUS).toBe(38);
    expect(SCRYING_ARC_LENGTH).toBeCloseTo(2 * Math.PI * 38, 10);
  });

  it('clamps pct to 0..100 and treats NaN as 0', () => {
    expect(clampScryingPct(-20)).toBe(0);
    expect(clampScryingPct(0)).toBe(0);
    expect(clampScryingPct(42.5)).toBe(42.5);
    expect(clampScryingPct(100)).toBe(100);
    expect(clampScryingPct(250)).toBe(100);
    expect(clampScryingPct(Number.NaN)).toBe(0);
  });

  it('lights notches from known phases and falls back to pct for unknown phases', () => {
    expect(scryingLitNotches('Starting worker', 1)).toBe(0);
    expect(scryingLitNotches('Scoring candidate pools', 3)).toBe(1);
    expect(scryingLitNotches('Searching Artifacts', 60)).toBe(7);
    expect(scryingLitNotches('Refining roster & fusions', 80)).toBe(11);
    expect(scryingLitNotches('Done', 100)).toBe(SCRYING_NOTCHES);
    expect(scryingLitNotches('Unknown phase', 0)).toBe(0);
    expect(scryingLitNotches('Unknown phase', 50)).toBe(6);
    expect(scryingLitNotches('Unknown phase', 100)).toBe(12);
    expect(scryingLitNotches('Unknown phase', 250)).toBe(12);
    expect(scryingLitNotches('Unknown phase', Number.NaN)).toBe(0);
  });
});

describe('Motion components render statically (SSR smoke, no jsdom)', () => {
  it('SpecSeal renders abbr crest and active state', () => {
    const html = renderToStaticMarkup(createElement(SpecSeal, { abbr: 'py', name: 'Pyromancer', active: true, animateKey: 2 }));
    expect(html).toContain('motion-seal');
    expect(html).toContain('is-active');
    expect(html).toContain('>PY</text>');
    expect(html).toContain('aria-label="Pyromancer \u2014 PY"');
  });

  it('FusionSigil switches between overlapping and merged rings with class colors', () => {
    const unfused = renderToStaticMarkup(createElement(FusionSigil, { primaryClass: 'Chaos', partnerClass: 'Sorcery', fused: false, animateKey: 1 }));
    expect(unfused).toContain('is-unfused');
    expect(unfused).toContain('--fusion-primary:var(--class-chaos)');
    expect(unfused).toContain('--fusion-partner:var(--class-sorcery)');
    expect(unfused).not.toContain('motion-fusion-core');
    const fused = renderToStaticMarkup(createElement(FusionSigil, { primaryClass: 'Chaos', partnerClass: 'Sorcery', fused: true, animateKey: 2 }));
    expect(fused).toContain('is-fused');
    expect(fused).toContain('motion-fusion-core');
  });

  it('GemFacets lights exactly the requested facets and keeps glint one-shot markup', () => {
    const html = renderToStaticMarkup(createElement(GemFacets, { klass: 'Sorcery', lit: 2, animateKey: 'gem-1' }));
    expect(html).toContain('--gem-color:var(--class-sorcery)');
    expect((html.match(/motion-gem-facet[^"]*is-lit/g) ?? []).length).toBe(2);
    expect(html).toContain('motion-gem-glint');
    expect(html).toContain('aria-label="Sorcery gem, 2 of 3 facets lit"');
    const none = renderToStaticMarkup(createElement(GemFacets, { klass: 'Life', lit: 0 }));
    expect((none.match(/is-lit/g) ?? []).length).toBe(0);
    expect(none).not.toContain('motion-gem-glint');
  });

  it('ScryingRing exposes progressbar semantics, pct arc and phase notches', () => {
    const html = renderToStaticMarkup(createElement(ScryingRing, {
      pct: 50, phase: 'Searching Artifacts', running: true,
    }));
    expect(html).toContain('role="progressbar"');
    expect(html).toContain('aria-valuenow="50"');
    expect(html).toContain('aria-valuemin="0"');
    expect(html).toContain('aria-valuemax="100"');
    expect(html).toContain('aria-valuetext="Searching Artifacts \u2014 50%"');
    expect(html).toContain('is-running');
    expect((html.match(/class="motion-scry-notch(?: |")/g) ?? []).length).toBe(SCRYING_NOTCHES);
    expect((html.match(/motion-scry-notch is-lit/g) ?? []).length).toBe(7);
    expect((html.match(/motion-scry-notch is-lit is-current/g) ?? []).length).toBe(1);
    const offset = Number(/stroke-dashoffset="([^"]+)"/.exec(html)?.[1]);
    expect(offset).toBeCloseTo(SCRYING_ARC_LENGTH / 2, 4);
  });

  it('ScryingRing stops/static when not running and handles role/label overrides', () => {
    const html = renderToStaticMarkup(createElement(ScryingRing, {
      pct: 100, phase: 'Done', running: false, role: 'img', 'aria-label': 'Optimizer finished',
    }));
    expect(html).not.toContain('is-running');
    expect(html).toContain('is-done');
    expect(html).toContain('role="img"');
    expect(html).toContain('aria-label="Optimizer finished"');
    expect(html).not.toContain('aria-valuenow');
    expect(html).toContain('stroke-dashoffset="0"');
    expect((html.match(/motion-scry-notch is-lit/g) ?? []).length).toBe(SCRYING_NOTCHES);
    const hidden = renderToStaticMarkup(createElement(ScryingRing, {
      pct: 10, phase: 'Starting worker', running: true, 'aria-hidden': true,
    }));
    expect(hidden).toContain('aria-hidden="true"');
    expect(hidden).not.toContain('role=');
    expect(hidden).not.toContain('aria-valuenow');
  });

  it('InkSaveSigil renders each state variant with matching art', () => {
    const saved = renderToStaticMarkup(createElement(InkSaveSigil, { state: 'saved' }));
    expect(saved).toContain('ink-save-sigil is-saved');
    expect(saved).toContain('ink-save-check');
    expect(saved).toContain('aria-label="Changes saved"');
    const saving = renderToStaticMarkup(createElement(InkSaveSigil, { state: 'saving' }));
    expect(saving).toContain('ink-save-ink');
    expect(saving).toContain('ink-save-wave');
    const error = renderToStaticMarkup(createElement(InkSaveSigil, { state: 'error', 'aria-hidden': true }));
    expect(error).toContain('ink-save-x');
    expect(error).toContain('aria-hidden="true"');
    expect(error).not.toContain('role="img"');
    const idle = renderToStaticMarkup(createElement(InkSaveSigil, { state: 'idle' }));
    expect(idle).toContain('ink-save-idle');
  });

  it('AnointmentPips renders base, bonus and over-cap pips with an accessible summary', () => {
    const html = renderToStaticMarkup(createElement(AnointmentPips, { count: 5, cap: 4, bonus: 1 }));
    expect((html.match(/class="motion-pip[ "]/g) ?? []).length).toBe(5);
    expect(html).toContain('class="motion-pip is-filled is-bonus"');
    expect(html).toContain('class="motion-pip is-filled is-over"');
    expect(html).toContain('aria-label="Anointments: 5 of 4 Anointments (1 bonus slot), 1 over cap"');
    expect(html).toContain('--pip-size:8px');

    const atCap = renderToStaticMarkup(createElement(AnointmentPips, { count: 3, cap: 20, bonus: 2, size: 6 }));
    expect((atCap.match(/class="motion-pip[ "]/g) ?? []).length).toBe(20);
    expect((atCap.match(/is-bonus/g) ?? []).length).toBe(2);
    expect(atCap).not.toContain('is-over"');
    expect(atCap).toContain('--pip-size:6px');
  });

  it('hooks/components render expected markup', () => {
    expect(renderToStaticMarkup(createElement(ForgeMark, { tier: 50 }))).toContain('>T50</span>');
    expect(renderToStaticMarkup(createElement(ForgeMark, {}))).not.toContain('motion-forge-tier');
    expect(renderToStaticMarkup(createElement(SummonRing, { klass: 'Nature', animateKey: 1 }))).toContain('--summon-color:var(--class-nature)');
    const badge = renderToStaticMarkup(createElement(OrderBadge, { n: 3, animateKey: 7 }));
    expect(badge).toContain('motion-order-pop');
    expect(badge).toContain('#3');
    expect(badge).toContain('aria-label="Pick order 3"');
    expect(renderToStaticMarkup(createElement(StampCheck, { checked: true }))).toContain('motion-stamp-tick');
    expect(renderToStaticMarkup(createElement(StampCheck, { checked: false }))).not.toContain('motion-stamp-tick');
    const swept = renderToStaticMarkup(createElement(BulkSweep, { triggerKey: 'a', as: 'div', children: 'content' }));
    expect(swept).toContain('motion-bulk-sweep-host is-block');
    expect(swept).toContain('content');
    expect(swept).not.toContain('motion-bulk-sweep-layer');
    const seals = renderToStaticMarkup(createElement('div', null,
      createElement(PrintSeal, { className: 'cover-seal' }),
      createElement(PrintSeal, {}),
    ));
    expect(seals).toContain('motion-print-seal cover-seal');
    expect((seals.match(/id="motion-print-seal-top-/g) ?? []).length).toBe(2);
    expect((seals.match(/id="motion-print-seal-bottom-/g) ?? []).length).toBe(2);
    const ids = [...seals.matchAll(/id="(motion-print-seal-top-[^"]+)"/g)].map((m) => m[1]);
    expect(new Set(ids).size).toBe(2);
  });

  it('SlotEquip and StatTick render their plain final state on mount (motion only after a change)', () => {
    const slot = renderToStaticMarkup(createElement(SlotEquip, { playKey: 'sword', as: 'span', className: 'gear', children: 'Sword' }));
    expect(slot).toContain('class="motion-slot-equip-host is-inline gear"');
    expect(slot).toContain('Sword');
    expect(slot).not.toContain('motion-slot-equip-layer');

    const stat = renderToStaticMarkup(createElement(StatTick, { value: 128, format: (n) => `${n}`, label: 'Attack' }));
    expect(stat).toContain('class="motion-stat-tick"');
    expect(stat).toContain('class="motion-stat-tick-num">128</span>');
    expect(stat).toContain('aria-label="Attack"');
    expect(stat).not.toContain('data-dir=');
  });
});

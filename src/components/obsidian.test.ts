import { createElement } from 'react';
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  Accordion,
  Chip,
  EmberField,
  EmptyDiorama,
  IconWell,
  Kbd,
  Panel,
  RuneCorners,
  RuneDivider,
  SectionHead,
  SegmentedTabs,
  StatTile,
  TraitBlock,
  klassClass,
  klassSlug,
} from './obsidian';

const html = (node: ReactElement) => renderToStaticMarkup(node);

describe('obsidian helpers', () => {
  it('klassSlug / klassClass normalize class names and slugs', () => {
    expect(klassSlug('Chaos')).toBe('chaos');
    expect(klassSlug(' SORCERY ')).toBe('sorcery');
    expect(klassSlug('death')).toBe('death');
    expect(klassSlug('Life')).toBe('life');
    expect(klassSlug('Nature')).toBe('nature');
    expect(klassSlug('Bard')).toBeNull();
    expect(klassSlug(null)).toBeNull();
    expect(klassClass('Chaos')).toBe('klass-chaos');
    expect(klassClass('')).toBe('');
  });
});

describe('Obsidian Codex components render statically (SSR smoke)', () => {
  it('Panel renders surface classes, header, tone/klass and ornate ticks', () => {
    const out = html(createElement(Panel, {
      title: 'Slot 01', kicker: 'Creature', tone: 'ember', klass: 'Chaos', ornate: true, interactive: true,
      headActions: createElement('button', null, 'Edit'),
    }, createElement('p', null, 'Body')));
    expect(out).toContain('obs-panel');
    expect(out).toContain('obs-tone-ember');
    expect(out).toContain('klass-chaos');
    expect(out).toContain('obs-ornate');
    expect(out).toContain('obs-lift');
    expect(out).toContain('is-interactive');
    expect(out).toContain('obs-kicker');
    expect(out).toContain('>Slot 01</h3>');
    expect(out).toContain('obs-panel-head-actions');
    expect(out).toContain('<p>Body</p>');

    const plain = html(createElement(Panel, { title: 'Plain', flush: true, as: 'article' }));
    expect(plain).toContain('<article class="obs-panel obs-panel-flush"');
    expect(plain).not.toContain('obs-tone-');
    expect(plain).not.toContain('obs-ornate');
  });

  it('SectionHead renders marker, number, title, rule, meta and actions', () => {
    const out = html(createElement(SectionHead, {
      title: 'Extra Traits', num: '03', meta: '3 of 4 filled',
      actions: createElement('button', null, 'Add'),
    }));
    expect(out).toContain('obs-section-head');
    expect(out).toContain('obs-section-rune');
    expect(out).toContain('obs-section-num');
    expect(out).toContain('>03</span>');
    expect(out).toContain('obs-section-title');
    expect(out).toContain('>Extra Traits</h2>');
    expect(out).toContain('obs-section-rule');
    expect(out).toContain('obs-section-meta');
    expect(out).toContain('obs-section-actions');
    const withIcon = html(createElement(SectionHead, { title: 'Notes', as: 'h3', icon: createElement('span', { className: 'my-icon' }) }));
    expect(withIcon).toContain('my-icon');
    expect(withIcon).toContain('>Notes</h3>');
    expect(withIcon).not.toContain('obs-section-rune');
  });

  it('TraitBlock renders full text untouched with kicker, name, meta and source chips', () => {
    const longText = 'Your creatures always have Savage and have a 25% greater chance to deal critical damage. '.repeat(6);
    const out = html(createElement(TraitBlock, {
      kicker: 'Fused Trait', name: 'Ferocty', text: longText, meta: 'Material: Firebound Claymore', klass: 'Death',
    }, createElement('span', null, 'Game + Wiki')));
    expect(out).toContain('obs-trait');
    expect(out).toContain('klass-death');
    expect(out).toContain('obs-trait-kicker');
    expect(out).toContain('obs-trait-name');
    expect(out).toContain('obs-trait-text');
    expect(out).toContain(longText);
    expect(out).toContain('obs-trait-meta');
    expect(out).toContain('obs-trait-sources');
    expect(out).toContain('Game + Wiki');
    expect(out).not.toContain('clamp');
  });

  it('Chip and IconWell render tone/class variants', () => {
    const chip = html(createElement(Chip, {
      tone: 'violet', klass: 'Sorcery', active: true, icon: createElement('b', null, '!'), children: 'Arcane',
    }));
    expect(chip).toContain('<span class="obs-chip obs-tone-violet klass-sorcery is-active">');
    expect(chip).toContain('Arcane');
    const buttonChip = html(createElement(Chip, { as: 'button', onClick: () => {}, children: 'Filter' }));
    expect(buttonChip).toContain('<button');
    expect(buttonChip).toContain('type="button"');
    expect(buttonChip).toContain('obs-chip');

    const wellIcon = html(createElement(IconWell, { klass: 'Nature', size: 'lg' }, createElement('span', null, 'leaf')));
    expect(wellIcon).toContain('obs-well obs-well-lg klass-nature');
    expect(wellIcon).toContain('data-klass="nature"');
    const wellImg = html(createElement(IconWell, { src: '/sprites/foo.png', alt: 'Foo' }));
    expect(wellImg).toContain('<img');
    expect(wellImg).toContain('alt="Foo"');
    expect(wellImg).toContain('sprites/foo.png');
  });

  it('Accordion renders closed/open markup with aria state and inert body when closed', () => {
    const closed = html(createElement(Accordion, {
      title: 'Base stats', meta: '3 rows', children: createElement('p', null, 'Body'),
    }));
    expect(closed).toContain('obs-acc');
    expect(closed).not.toContain('is-open');
    expect(closed).toContain('aria-expanded="false"');
    expect(closed).toContain('role="region"');
    expect(closed).toContain('aria-hidden="true"');
    expect(closed).toMatch(/inert/);
    expect(closed).toContain('obs-acc-meta');
    expect(closed).toContain('obs-acc-chev');
    expect(closed).not.toContain('obs-acc-head is-open');

    const open = html(createElement(Accordion, {
      title: 'Fused trait', defaultOpen: true, children: createElement('p', null, 'Open body'),
    }));
    expect(open).toContain('obs-acc is-open');
    expect(open).toContain('aria-expanded="true"');
    expect(open).toContain('aria-hidden="false"');
    expect(open).toContain('Open body');
    expect(open).not.toMatch(/inert=""/);

    const controlled = html(createElement(Accordion, { title: 'Controlled', open: false, onOpenChange: () => {}, children: 'x' }));
    expect(controlled).toContain('aria-expanded="false"');
  });

  it('RuneCorners renders four corner ticks', () => {
    const out = html(createElement(RuneCorners, { className: 'extra' }));
    expect(out).toContain('obs-rune-corners extra');
    expect((out.match(/<i>/g) ?? []).length).toBe(4);
  });

  it('EmberField is deterministic, respects count/variant/active', () => {
    const a = html(createElement(EmberField, { count: 6, variant: 'violet', seed: 42 }));
    const b = html(createElement(EmberField, { count: 6, variant: 'violet', seed: 42 }));
    expect(a).toBe(b);
    expect(a).toContain('obs-ember-layer is-violet');
    expect((a.match(/class="obs-ember"/g) ?? []).length).toBe(6);
    expect(a).toContain('--x:');
    expect(a).toContain('--dur:');
    expect(a).toContain('--delay:-');
    expect(html(createElement(EmberField, { count: 0 }))).toContain('obs-ember-layer');
    expect(html(createElement(EmberField, { active: false }))).toBe('');
    const mixed = html(createElement(EmberField, { count: 3, variant: 'mixed' }));
    expect(mixed).toContain('is-mixed');
  });

  it('EmptyDiorama renders slots, filled sprites, title, line and actions', () => {
    const out = html(createElement(EmptyDiorama, {
      title: 'No creatures yet',
      line: 'Pick a creature to begin.',
      sprites: [createElement('span', { key: 's', className: 'fake-sprite' })],
      actions: createElement('button', null, 'Browse'),
    }));
    expect(out).toContain('obs-diorama');
    expect(out).toContain('obs-ember-layer');
    expect((out.match(/obs-diorama-slot/g) ?? []).length).toBe(5);
    expect((out.match(/is-filled/g) ?? []).length).toBe(1);
    expect(out).toContain('fake-sprite');
    expect(out).toContain('obs-diorama-title');
    expect(out).toContain('No creatures yet');
    expect(out).toContain('Pick a creature to begin.');
    expect(out).toContain('obs-diorama-actions');
    const compact = html(createElement(EmptyDiorama, { title: 'Empty', slots: 2, compact: true, embers: false, icon: createElement('span', null, 'ic') }));
    expect(compact).toContain('is-compact');
    expect((compact.match(/obs-diorama-slot/g) ?? []).length).toBe(2);
    expect(compact).not.toContain('obs-ember-layer');
    expect(compact).toContain('obs-well');
  });

  it('Kbd, StatTile, RuneDivider render expected markup', () => {
    expect(html(createElement(Kbd, null, 'Ctrl K'))).toContain('<kbd class="kbd obs-kbd">Ctrl K</kbd>');

    const tile = html(createElement(StatTile, {
      label: 'Total', value: '110', delta: '+5 vs primary', deltaTone: 'positive', klass: 'Chaos', active: true, animateKey: 2,
    }));
    expect(tile).toContain('obs-tile');
    expect(tile).toContain('klass-chaos');
    expect(tile).toContain('is-active');
    expect(tile).toContain('obs-tile-label');
    expect(tile).toContain('obs-tile-value');
    expect(tile).toContain('obs-count');
    expect(tile).toContain('>110</span>');
    expect(tile).toContain('obs-tile-delta is-positive');
    expect(tile).toContain('+5 vs primary');

    const divide = html(createElement(RuneDivider, { label: 'Section break' }));
    expect(divide).toContain('obs-rune-divider');
    expect(divide).toContain('role="separator"');
    expect(divide).toContain('aria-label="Section break"');
    expect(divide).toContain('obs-rune-divider-rune');
    const hidden = html(createElement(RuneDivider, {}));
    expect(hidden).toContain('aria-hidden="true"');
  });

  it('SegmentedTabs renders tablist, selected state, counts, disabled and glider', () => {
    const out = html(createElement(SegmentedTabs, {
      ariaLabel: 'Workbench sections',
      value: 'fusion',
      onChange: () => {},
      idPrefix: 'wb',
      tabs: [
        { id: 'edit', label: 'Edit' },
        { id: 'fusion', label: 'Fusion', count: 6 },
        { id: 'numbers', label: 'Numbers', disabled: true },
      ],
    }));
    expect(out).toContain('role="tablist"');
    expect(out).toContain('aria-label="Workbench sections"');
    expect(out).toContain('obs-tabs');
    expect((out.match(/role="tab"/g) ?? []).length).toBe(3);
    expect(out).toContain('id="wb-tab-fusion"');
    expect(out).toContain('aria-selected="true"');
    expect(out).toContain('obs-tab is-active');
    expect(out).toContain('tabindex="0"');
    expect(out).toContain('tabindex="-1"');
    expect(out).toContain('obs-tab-count');
    expect(out).toContain('disabled=""');
    expect(out).toContain('obs-glider is-pill');
    expect(out).toContain('--glider-x:0px');
  });
});

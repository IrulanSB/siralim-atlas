import fs from 'node:fs';
import React, { createElement } from 'react';
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createElement as h } from 'react';
import { describe, expect, it } from 'vitest';
import { Search } from 'lucide-react';
import {
  clampStepperValue, commitStepperDraft, isStepperDraftAllowed, Modal, parseStepperDraft, stepStepperValue,
} from './ui';
import { Picker } from './Picker';
import type { PickerItem, SourceClaim } from '../lib/types';
import type { PickerRowItem } from '../lib/pickerUtils';
import {
  Accordion, Chip, EmberField, EmptyDiorama, IconWell, Kbd, Panel, RuneCorners, RuneDivider, SectionHead,
  SegmentedTabs, StatTile, TraitBlock, klassClass, klassSlug,
} from './obsidian';
import GameIcon, { DEFAULT_GAME_ICON_SIZE, iconMonogram, prettifyIconId } from './GameIcon';
import { SourceBadge, SourceCount, SourceList, SourcesBlock } from './SourceCard';
import { GlossaryTerm, GlossaryText } from './GlossaryText';
import { TOPBAR_ICON_STROKE, TopbarIcon } from './TopbarIcon';
import {
  HOVER_BRIDGE_MARGIN_PX, HOVER_LEAVE_GRACE_MS, InfoTip, InfoTipActions, InfoTipRow, INITIAL_INFO_TIP_STATE,
  findNestedTipHost, infoTipAllowsHover, infoTipReducer, isPointNearTipCluster, resolveTipPosition,
  type InfoTipAction, type InfoTipState, type TipRect,
} from './InfoTip';
import { InfoTip as ObsidianInfoTip } from './obsidian';
import { InfoTip as UiInfoTip } from './ui';
import {
  AnointmentPips, BulkSweep, ForgeMark, FusionSigil, GemFacets, OrderBadge, PrintSeal,
  SCRYING_ARC_LENGTH, SCRYING_ARC_RADIUS, SCRYING_NOTCHES, ScryingRing, SlotEquip, SpecSeal, StampCheck, StatTick,
  SummonRing, clampScryingPct, classTint, phaseIndexFor, scryingLitNotches,
} from './Motion';
import { ShortcutsOverlay } from './ShortcutsOverlay';
import { ContextMenu } from './ContextMenu';
import { renderStatusText } from '../lib/statusText';

const html = (node: ReactElement | ReturnType<typeof createElement>) => renderToStaticMarkup(node);
const renderGameIcon = (props: React.ComponentProps<typeof GameIcon>) => renderToStaticMarkup(React.createElement(GameIcon, props));
const runTip = (state: InfoTipState, ...actions: InfoTipAction[]) => actions.reduce((current, action) => infoTipReducer(current, action), state);
const rect = (left: number, top: number, width: number, height: number): TipRect => ({
  left, top, width, height, right: left + width, bottom: top + height,
});

describe('ui primitives: Modal + stepper + Picker', () => {
  it('Modal renders nothing closed and a labelled dialog open', () => {
    expect(html(createElement(Modal, { open: false, onClose: () => {}, children: createElement('p', null, 'Hidden') }))).toBe('');
    const open = html(createElement(Modal, {
      open: true, onClose: () => {}, title: 'Confirm', subtitle: 'Check this',
      footer: createElement('button', null, 'OK'), children: createElement('p', null, 'Body'),
    }));
    for (const needle of ['modal-layer', 'modal-card modal-md', 'role="dialog"', 'aria-modal="true"', 'Confirm', 'modal-foot', 'Body']) {
      expect(open).toContain(needle);
    }
    expect(open).not.toContain('is-closing');
  });

  it('stepper draft helpers parse, commit, step, allow partial drafts and clamp', () => {
    const parsed: Array<[string, number | null]> = [
      ['12', 12], [' 42 ', 42], ['-3', -3], ['+4', 4], ['0', 0],
      ['', null], ['   ', null], ['-', null], ['1.5', null], ['12abc', null], ['1e3', null],
    ];
    for (const [raw, expected] of parsed) expect(parseStepperDraft(raw), JSON.stringify(raw)).toBe(expected);
    const committed: Array<[string, number, number, number, number]> = [
      ['5', 1, 1, 50, 5], ['999', 5, 1, 50, 50], ['0', 5, 1, 50, 1], ['-99', 5, 0, 50, 0],
      ['', 17, 1, 50, 17], ['-', 17, -10, 50, 17], ['abc', 17, 1, 50, 17], ['75', 17, 1, 50, 50],
    ];
    for (const [draft, current, min, max, expected] of committed) expect(commitStepperDraft(draft, current, min, max)).toBe(expected);
    expect(stepStepperValue(5, '5', 1, 1, 50)).toBe(6);
    expect(stepStepperValue(5, '5', -1, 1, 50)).toBe(4);
    expect(stepStepperValue(5, '', 1, 1, 50)).toBe(6);
    expect(stepStepperValue(5, 'abc', -1, 1, 50)).toBe(4);
    expect(stepStepperValue(5, '12', 1, 1, 50)).toBe(13);
    expect(stepStepperValue(5, '999', -1, 1, 50)).toBe(49);
    expect(stepStepperValue(5, '999', 1, 1, 50)).toBe(50);
    expect(stepStepperValue(1, '1', -1, 1, 50)).toBe(1);
    expect(stepStepperValue(50, '50', 1, 1, 50)).toBe(50);
    for (const ok of ['', '0', '12', '999']) expect(isStepperDraftAllowed(ok), ok).toBe(true);
    for (const bad of ['-', '-1', '1a', '1.2', ' 1']) expect(isStepperDraftAllowed(bad), bad).toBe(false);
    for (const ok of ['', '-', '-12', '12']) expect(isStepperDraftAllowed(ok, true), ok).toBe(true);
    expect(isStepperDraftAllowed('1a', true)).toBe(false);
    expect(clampStepperValue(10.4, 1, 50)).toBe(10);
    expect(clampStepperValue(10.6, 1, 50)).toBe(11);
    expect(clampStepperValue(-5, 1, 50)).toBe(1);
    expect(clampStepperValue(500, 1, 50)).toBe(50);
    expect(clampStepperValue(Number.NaN, 3, 50)).toBe(3);
  });

  const LONG_TRAIT = 'This creature’s spells that apply the Burning debuff deal 30% more damage. Enemies’ Burning debuffs applied by this creature also deal 30% more damage, and whenever a Burning enemy dies, all other enemies are afflicted with Burning for 3 turns. This final sentence makes the full trait text long enough to wrap across many lines and must never be clamped or truncated.';
  function pickerRow(id: string, title: string, extra: Partial<PickerRowItem> = {}): PickerRowItem {
    return { id, title, ...extra };
  }

  it('Picker renders full trait text, badges, icons, sort options, disabled rows, empty state and recommendations', () => {
    const items: PickerItem[] = [
      pickerRow('pyro', 'Pyro Grimoire', {
        subtitle: 'Chaos · Grimoire',
        description: `Innate: Book of the Arsonist — ${LONG_TRAIT}`,
        descriptionTitle: 'Book of the Arsonist',
        descriptionText: LONG_TRAIT,
        sprite: 'sprites/spr_test.png',
        accent: 'Chaos',
        badges: [{ label: '2.0', tone: 'gold' }, { label: 'Off-class · Chaos', tone: 'warning' }],
        searchText: 'Book of the Arsonist',
        why: 'Great for Burning teams',
      }),
    ];
    const wide = html(createElement(Picker, {
      open: true, onClose: () => {}, title: 'Choose a creature', subtitle: 'Slot 01', items, onSelect: () => {},
      variant: 'wide', compact: true, hideGroups: true, onUseNext: () => {},
      targetBar: createElement('div', { className: 'wb-pick-targets' }, createElement('button', { className: 'chip wb-pick-target is-active', type: 'button' }, '01')),
      sidePanel: (active) => createElement('div', { className: 'wb-picker-preview', 'data-active-id': active?.id }, 'Preview'),
    }));
    for (const needle of [
      'picker-modal picker-modal-wide is-compact', 'picker-targetbar', 'wb-pick-target', 'picker-layout is-wide',
      'picker-side', 'wb-picker-preview', 'picker-use-next', 'Use &amp; choose next', 'picker-row-well',
      'spr_test.png', 'picker-row-trait-kicker', '>Innate<', 'Book of the Arsonist', 'status-term', 'data-status="burning"',
      'mini-tag mini-gold picker-badge', 'picker-badge-ico', 'data-icon-kind="class"', 'Great for Burning teams',
    ]) expect(wide, needle).toContain(needle);
    expect(wide.replace(/<[^>]*>/g, '')).toContain(LONG_TRAIT);
    expect(wide).not.toContain('line-clamp');

    const sorted = html(createElement(Picker, {
      open: true, onClose: () => {}, title: 'Choose a fusion partner',
      items: [pickerRow('a', 'Aegis Angel', { descriptionText: 'Deals damage.' }), pickerRow('b', 'Abomination Brute', { descriptionText: 'Applies Burning.' })],
      onSelect: () => {}, variant: 'wide',
      sortOptions: [{ id: 'name-asc', label: 'Name (A–Z)' }, { id: 'hp', label: 'HP (high → low)' }],
      defaultSort: 'name-asc', isDisabled: (it) => it.id === 'a',
    }));
    for (const needle of ['value="__relevance__"', 'Relevance (auto)', 'HP (high → low)', 'aria-disabled="true"', 'is-disabled', 'disabled=""']) {
      expect(sorted).toContain(needle);
    }

    const empty = html(createElement(Picker, {
      open: true, onClose: () => {}, title: 'Pick a spell', items: [], onSelect: () => {}, emptyText: 'No spell matches that search.',
    }));
    for (const needle of ['picker-empty', 'obs-diorama', 'No spell matches that search.']) expect(empty).toContain(needle);
    const recItems = [
      pickerRow('fireball', 'Fireball', { descriptionText: 'Deals damage and applies Burning.', description: 'Deals damage and applies Burning.' }),
      pickerRow('heal', 'Healing', { descriptionText: 'Restores health.', description: 'Restores health.' }),
    ];
    const pinned = html(createElement(Picker, {
      open: true, onClose: () => {}, title: 'Pick a spell', items: recItems, onSelect: () => {},
      recommended: { title: 'Recommended for this slot', items: [recItems[0]], reasons: { fireball: 'Clean damage pick' }, heuristic: true },
    }));
    for (const needle of ['picker-pinned', 'Recommended for this slot', '1 pinned', 'Heuristic', 'Clean damage pick', 'picker-row-why']) {
      expect(pinned).toContain(needle);
    }
  });
});

describe('Obsidian components (SSR smoke)', () => {
  it('normalizes class helpers and renders Panel/SectionHead/TraitBlock/Chip/IconWell', () => {
    expect(klassSlug('Chaos')).toBe('chaos');
    expect(klassSlug(' SORCERY ')).toBe('sorcery');
    expect(klassSlug('death')).toBe('death');
    expect(klassSlug('Life')).toBe('life');
    expect(klassSlug('Nature')).toBe('nature');
    expect(klassSlug('Bard')).toBeNull();
    expect(klassSlug(null)).toBeNull();
    expect(klassClass('Chaos')).toBe('klass-chaos');
    expect(klassClass('')).toBe('');

    const panel = html(createElement(Panel, {
      title: 'Slot 01', kicker: 'Creature', tone: 'ember', klass: 'Chaos', ornate: true, interactive: true,
      headActions: createElement('button', null, 'Edit'),
    }, createElement('p', null, 'Body')));
    for (const needle of [
      'obs-panel', 'obs-tone-ember', 'klass-chaos', 'obs-ornate', 'obs-lift', 'is-interactive', 'obs-kicker',
      '>Slot 01</h3>', 'obs-panel-head-actions', '<p>Body</p>',
    ]) expect(panel).toContain(needle);
    const plainPanel = html(createElement(Panel, { title: 'Plain', flush: true, as: 'article' }));
    expect(plainPanel).toContain('<article class="obs-panel obs-panel-flush"');
    expect(plainPanel).not.toContain('obs-tone-');
    expect(plainPanel).not.toContain('obs-ornate');

    const section = html(createElement(SectionHead, {
      title: 'Extra Traits', num: '03', meta: '3 of 4 filled', actions: createElement('button', null, 'Add'),
    }));
    for (const needle of [
      'obs-section-head', 'obs-section-rune', 'obs-section-num', '>03</span>', 'obs-section-title',
      '>Extra Traits</h2>', 'obs-section-rule', 'obs-section-meta', 'obs-section-actions',
    ]) expect(section).toContain(needle);
    const withIcon = html(createElement(SectionHead, { title: 'Notes', as: 'h3', icon: createElement('span', { className: 'my-icon' }) }));
    expect(withIcon).toContain('my-icon');
    expect(withIcon).toContain('>Notes</h3>');
    expect(withIcon).not.toContain('obs-section-rune');

    const longText = 'Your creatures always have Savage and have a 25% greater chance to deal critical damage. '.repeat(6);
    const trait = html(createElement(TraitBlock, {
      kicker: 'Fused Trait', name: 'Ferocty', text: longText, meta: 'Material: Firebound Claymore', klass: 'Death',
    }, createElement('span', null, 'Game + Wiki')));
    for (const needle of ['obs-trait', 'klass-death', 'obs-trait-kicker', 'obs-trait-name', 'obs-trait-text', longText, 'obs-trait-meta', 'obs-trait-sources', 'Game + Wiki']) {
      expect(trait).toContain(needle);
    }
    expect(trait).not.toContain('clamp');

    const chip = html(createElement(Chip, { tone: 'violet', klass: 'Sorcery', active: true, icon: createElement('b', null, '!'), children: 'Arcane' }));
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

  it('renders Accordion, RuneCorners, retired EmberField and compact EmptyDiorama', () => {
    const closed = html(createElement(Accordion, { title: 'Base stats', meta: '3 rows', children: createElement('p', null, 'Body') }));
    for (const needle of ['obs-acc', 'aria-expanded="false"', 'role="region"', 'aria-hidden="true"', 'obs-acc-meta', 'obs-acc-chev']) expect(closed).toContain(needle);
    expect(closed).not.toContain('is-open');
    expect(closed).toMatch(/inert/);
    expect(closed).not.toContain('obs-acc-head is-open');
    const open = html(createElement(Accordion, { title: 'Fused trait', defaultOpen: true, children: createElement('p', null, 'Open body') }));
    for (const needle of ['obs-acc is-open', 'aria-expanded="true"', 'aria-hidden="false"', 'Open body']) expect(open).toContain(needle);
    expect(open).not.toMatch(/inert=""/);
    expect(html(createElement(Accordion, { title: 'Controlled', open: false, onOpenChange: () => {}, children: 'x' }))).toContain('aria-expanded="false"');

    const corners = html(createElement(RuneCorners, { className: 'extra' }));
    expect(corners).toContain('obs-rune-corners extra');
    expect((corners.match(/<i>/g) ?? []).length).toBe(4);
    for (const props of [{ count: 6, variant: 'violet', seed: 42 }, { active: false }, { count: 3, variant: 'mixed' }, {}] as const) {
      expect(html(createElement(EmberField, props))).toBe('');
    }
    const diorama = html(createElement(EmptyDiorama, {
      title: 'No creatures yet', line: 'Pick a creature to begin.', sprites: [createElement('span', { key: 's', className: 'fake-sprite' })],
      slots: 5, embers: 9, actions: createElement('button', null, 'Browse'),
    }));
    for (const needle of ['obs-diorama', 'obs-diorama-title', 'No creatures yet', 'Pick a creature to begin.', 'obs-diorama-actions']) expect(diorama).toContain(needle);
    for (const banned of ['obs-ember-layer', 'obs-diorama-slot', 'fake-sprite', 'obs-diorama-sprites']) expect(diorama).not.toContain(banned);
    const compact = html(createElement(EmptyDiorama, { title: 'Empty', slots: 2, compact: true, embers: false, icon: createElement('span', null, 'ic') }));
    expect(compact).toContain('is-compact');
    expect(compact).toContain('obs-well');
    expect(compact).not.toContain('obs-diorama-slot');
    expect(compact).not.toContain('obs-ember-layer');
  });

  it('renders Kbd, StatTile, RuneDivider and SegmentedTabs', () => {
    expect(html(createElement(Kbd, null, 'Ctrl K'))).toContain('<kbd class="kbd obs-kbd">Ctrl K</kbd>');
    const tile = html(createElement(StatTile, {
      label: 'Total', value: '110', delta: '+5 vs primary', deltaTone: 'positive', klass: 'Chaos', active: true, animateKey: 2,
    }));
    for (const needle of ['obs-tile', 'klass-chaos', 'is-active', 'obs-tile-label', 'obs-tile-value', 'obs-count', '>110</span>', 'obs-tile-delta is-positive', '+5 vs primary']) {
      expect(tile).toContain(needle);
    }
    const divide = html(createElement(RuneDivider, { label: 'Section break' }));
    for (const needle of ['obs-rune-divider', 'role="separator"', 'aria-label="Section break"', 'obs-rune-divider-rune']) expect(divide).toContain(needle);
    expect(html(createElement(RuneDivider, {}))).toContain('aria-hidden="true"');

    const tabs = html(createElement(SegmentedTabs, {
      ariaLabel: 'Workbench sections', value: 'fusion', onChange: () => {}, idPrefix: 'wb',
      tabs: [{ id: 'edit', label: 'Edit' }, { id: 'fusion', label: 'Fusion', count: 6 }, { id: 'numbers', label: 'Numbers', disabled: true }],
    }));
    for (const needle of [
      'role="tablist"', 'aria-label="Workbench sections"', 'obs-tabs', 'id="wb-tab-fusion"', 'aria-selected="true"',
      'obs-tab is-active', 'tabindex="0"', 'tabindex="-1"', 'obs-tab-count', 'disabled=""', 'obs-glider is-pill', '--glider-x:0px',
    ]) expect(tabs).toContain(needle);
    expect((tabs.match(/role="tab"/g) ?? []).length).toBe(3);
  });
});

describe('GameIcon + Motion', () => {
  it('renders status/class/relic/spec icons with aliases, sizes, animation overrides and accessible labels', () => {
    const normal = renderGameIcon({ kind: 'status', id: 'burning' });
    for (const needle of [
      'class="gi gi-status is-anim"', 'role="img"', 'aria-label="Burning"', 'alt="Burning"', 'class="gi-well"',
      'class="gi-img"', '--gi-size:20px',
    ]) expect(normal).toContain(needle);
    expect(normal).not.toMatch(/\btitle=/);
    expect(normal).not.toContain('gi-spark');
    expect(normal).toMatch(/src="[^"]*sprites\/icons\/statuses\/burning\.png"/);
    expect(normal).not.toContain('is-hover-anim');
    for (const id of ['debuff:burning', 'Burning']) {
      expect(renderGameIcon({ kind: 'status', id })).toContain('data-icon-id="burning"');
      expect(renderGameIcon({ kind: 'status', id })).toMatch(/sprites\/icons\/statuses\/burning\.png/);
    }
    expect(DEFAULT_GAME_ICON_SIZE).toEqual({ status: 20, class: 20, stat: 20, resource: 20, spec: 24, relic: 28, minion: 28, emblem: 28, material: 28 });
    const spec = renderGameIcon({ kind: 'spec', id: 'spec:hell-knight' });
    expect(spec).toContain('gi-spec');
    expect(spec).toContain('--gi-size:24px');
    expect(spec).not.toContain('is-anim');
    expect(spec).toMatch(/sprites\/icons\/specs\/hell-knight\.png/);
    const relic = renderGameIcon({ kind: 'relic', id: 'relic:prime-ventus' });
    expect(relic).toContain('--gi-size:28px');
    expect(relic).toMatch(/sprites\/icons\/relics\/prime-ventus\.png/);
    expect(renderGameIcon({ kind: 'class', id: 'chaos' })).toContain('--gi-size:20px');

    const hover = renderGameIcon({ kind: 'status', id: 'burning', size: 32, animate: 'hover', className: 'extra' });
    expect(hover).toContain('--gi-size:32px');
    expect(hover).toContain('class="gi gi-status is-anim is-hover-anim extra"');
    expect(hover).toContain('data-animate="hover"');
    const none = renderGameIcon({ kind: 'status', id: 'burning', animate: 'none' });
    expect(none).toContain('class="gi gi-status"');
    expect(none).not.toContain('is-anim');
    expect(none).not.toContain('gi-spark');
    expect(none).toContain('data-animate="none"');
    const renamed = renderGameIcon({ kind: 'status', id: 'burning', title: 'Burning (3 turns)', label: 'Burn' });
    expect(renamed).toContain('aria-label="Burning (3 turns)"');
    expect(renamed).not.toMatch(/\btitle=/);
    const labelOnly = renderGameIcon({ kind: 'status', id: 'definitely-not-a-status', label: 'Hell Knight' });
    expect(labelOnly).toContain('aria-label="Hell Knight"');
    expect(labelOnly).toContain('>HK</text>');
    const decorative = renderGameIcon({ kind: 'status', id: 'burning', decorative: true });
    expect(decorative).toContain('aria-hidden="true"');
    expect(decorative).not.toContain('role="img"');
    expect(decorative).not.toContain('aria-label=');
    expect(decorative).toContain('alt=""');
    expect(decorative).not.toMatch(/\btitle=/);
  });

  it('falls back to monograms and infers names from ids', () => {
    const fallback = renderGameIcon({ kind: 'status', id: 'not-a-real-status', label: 'Mystery Buff' });
    expect(fallback).not.toContain('<img');
    expect(fallback).toContain('<svg');
    expect(fallback).toContain('class="gi-fallback"');
    expect(fallback).toContain('>MB</text>');
    expect(fallback).toContain('aria-label="Mystery Buff"');
    expect(fallback).not.toMatch(/\btitle=/);
    expect(prettifyIconId('spec:hell-knight')).toBe('Hell Knight');
    expect(prettifyIconId('debuff:burning')).toBe('Burning');
    expect(prettifyIconId('material:bloodsoaked-cross')).toBe('Bloodsoaked Cross');
    expect(iconMonogram('Hell Knight')).toBe('HK');
    expect(iconMonogram('Burning')).toBe('BU');
    expect(iconMonogram('4080')).toBe('40');
    const xyzzy = renderGameIcon({ kind: 'status', id: 'xyzzy' });
    expect(xyzzy).toContain('aria-label="Xyzzy"');
    expect(xyzzy).toContain('>XY</text>');
  });

  it('maps class tints, optimizer phases, scrying notches and clamps progress', () => {
    expect(classTint('Chaos')).toBe('var(--class-chaos)');
    expect(classTint('death')).toBe('var(--class-death)');
    expect(classTint(' Life ')).toBe('var(--class-life)');
    expect(classTint('NATURE')).toBe('var(--class-nature)');
    expect(classTint('Sorcery')).toBe('var(--class-sorcery)');
    for (const missing of [undefined, null, '', 'Bard']) expect(classTint(missing)).toBe('var(--muted)');

    const phases: Array<[string, number]> = [
      ['Starting worker', 0], ['Scoring candidate pools', 1], ['Checking specializations', 2],
      ['Searching creature roster & fusions', 3], ['Searching party order', 4], ['Searching trait placement', 5],
      ['Searching Spell Gems', 6], ['Searching Artifacts', 7], ['Searching Relics', 8],
      ['Searching Perks & Anointments', 9], ['Searching Cards & Guilds', 10], ['Refining roster & fusions', 11],
      ['Refining gear after structure', 11], ['Revisiting specializations', 11], ['Ranking results', 11],
      ['Enriching finalists', 11], ['Done', 12], ['No candidate satisfies requirements', 12],
      ['  searching   artifacts  ', 7], ['DONE', 12], ['Checking\tSpecializations', 2],
    ];
    for (const [phase, index] of phases) expect(phaseIndexFor(phase), phase).toBe(index);
    for (const unknown of ['', 'Warming the scrying pool', undefined as unknown as string]) expect(phaseIndexFor(unknown)).toBe(-1);
    const sequence = ['Starting worker', 'Scoring candidate pools', 'Checking specializations', 'Searching creature roster & fusions', 'Searching party order', 'Searching trait placement', 'Searching Spell Gems', 'Searching Artifacts', 'Searching Relics', 'Searching Perks & Anointments', 'Searching Cards & Guilds', 'Refining roster & fusions', 'Ranking results', 'Enriching finalists', 'Done'];
    const indices = sequence.map(phaseIndexFor);
    for (let i = 1; i < indices.length; i += 1) expect(indices[i], sequence[i]).toBeGreaterThanOrEqual(indices[i - 1]);
    expect(indices.every((n) => n >= 0 && n <= SCRYING_NOTCHES)).toBe(true);
    expect(new Set(indices).size).toBeGreaterThanOrEqual(10);

    expect(SCRYING_NOTCHES).toBe(12);
    expect(SCRYING_ARC_RADIUS).toBe(38);
    expect(SCRYING_ARC_LENGTH).toBeCloseTo(2 * Math.PI * 38, 10);
    for (const [input, expected] of [[-20, 0], [0, 0], [42.5, 42.5], [100, 100], [250, 100], [Number.NaN, 0]] as const) {
      expect(clampScryingPct(input)).toBe(expected);
    }
    const lit: Array<[string, number, number]> = [
      ['Starting worker', 1, 0], ['Scoring candidate pools', 3, 1], ['Searching Artifacts', 60, 7],
      ['Refining roster & fusions', 80, 11], ['Done', 100, 12], ['Unknown phase', 0, 0],
      ['Unknown phase', 50, 6], ['Unknown phase', 100, 12], ['Unknown phase', 250, 12], ['Unknown phase', Number.NaN, 0],
    ];
    for (const [phase, pct, expected] of lit) expect(scryingLitNotches(phase, pct), `${phase}/${pct}`).toBe(expected);
  });

  it('renders Motion sigils, rings, pips and state variants statically', () => {
    const seal = html(createElement(SpecSeal, { abbr: 'py', name: 'Pyromancer', active: true, animateKey: 2 }));
    for (const needle of ['motion-seal', 'is-active', '>PY</text>', 'aria-label="Pyromancer — PY"']) expect(seal).toContain(needle);
    const unfused = html(createElement(FusionSigil, { primaryClass: 'Chaos', partnerClass: 'Sorcery', fused: false, animateKey: 1 }));
    for (const needle of ['is-unfused', '--fusion-primary:var(--class-chaos)', '--fusion-partner:var(--class-sorcery)']) expect(unfused).toContain(needle);
    expect(unfused).not.toContain('motion-fusion-core');
    const fused = html(createElement(FusionSigil, { primaryClass: 'Chaos', partnerClass: 'Sorcery', fused: true, animateKey: 2 }));
    expect(fused).toContain('is-fused');
    expect(fused).toContain('motion-fusion-core');
    const gems = html(createElement(GemFacets, { klass: 'Sorcery', lit: 2, animateKey: 'gem-1' }));
    expect(gems).toContain('--gem-color:var(--class-sorcery)');
    expect((gems.match(/motion-gem-facet[^"]*is-lit/g) ?? []).length).toBe(2);
    expect(gems).toContain('motion-gem-glint');
    expect(gems).toContain('aria-label="Sorcery gem, 2 of 3 facets lit"');
    const noGems = html(createElement(GemFacets, { klass: 'Life', lit: 0 }));
    expect((noGems.match(/is-lit/g) ?? []).length).toBe(0);
    expect(noGems).not.toContain('motion-gem-glint');

    const ring = html(createElement(ScryingRing, { pct: 50, phase: 'Searching Artifacts', running: true }));
    for (const needle of [
      'role="progressbar"', 'aria-valuenow="50"', 'aria-valuemin="0"', 'aria-valuemax="100"',
      'aria-valuetext="Searching Artifacts — 50%"', 'is-running',
    ]) expect(ring).toContain(needle);
    expect((ring.match(/class="motion-scry-notch(?: |")/g) ?? []).length).toBe(SCRYING_NOTCHES);
    expect((ring.match(/motion-scry-notch is-lit/g) ?? []).length).toBe(7);
    expect((ring.match(/motion-scry-notch is-lit is-current/g) ?? []).length).toBe(1);
    expect(Number(/stroke-dashoffset="([^"]+)"/.exec(ring)?.[1])).toBeCloseTo(SCRYING_ARC_LENGTH / 2, 4);
    const done = html(createElement(ScryingRing, { pct: 100, phase: 'Done', running: false, role: 'img', 'aria-label': 'Optimizer finished' }));
    expect(done).not.toContain('is-running');
    expect(done).toContain('is-done');
    expect(done).toContain('role="img"');
    expect(done).toContain('aria-label="Optimizer finished"');
    expect(done).not.toContain('aria-valuenow');
    expect(done).toContain('stroke-dashoffset="0"');
    expect((done.match(/motion-scry-notch is-lit/g) ?? []).length).toBe(SCRYING_NOTCHES);
    const hidden = html(createElement(ScryingRing, { pct: 10, phase: 'Starting worker', running: true, 'aria-hidden': true }));
    expect(hidden).toContain('aria-hidden="true"');
    expect(hidden).not.toContain('role=');
    expect(hidden).not.toContain('aria-valuenow');

    const pips = html(createElement(AnointmentPips, { count: 5, cap: 4, bonus: 1 }));
    expect((pips.match(/class="motion-pip[ "]/g) ?? []).length).toBe(5);
    expect(pips).toContain('class="motion-pip is-filled is-bonus"');
    expect(pips).toContain('class="motion-pip is-filled is-over"');
    expect(pips).toContain('aria-label="Anointments: 5 of 4 Anointments (1 bonus slot), 1 over cap"');
    expect(pips).toContain('--pip-size:8px');
    const atCap = html(createElement(AnointmentPips, { count: 3, cap: 20, bonus: 2, size: 6 }));
    expect((atCap.match(/class="motion-pip[ "]/g) ?? []).length).toBe(20);
    expect((atCap.match(/is-bonus/g) ?? []).length).toBe(2);
    expect(atCap).not.toContain('is-over"');
    expect(atCap).toContain('--pip-size:6px');
  });

  it('renders Motion hooks/misc markup and final states on mount', () => {
    expect(html(createElement(ForgeMark, { tier: 50 }))).toContain('>T50</span>');
    expect(html(createElement(ForgeMark, {}))).not.toContain('motion-forge-tier');
    expect(html(createElement(SummonRing, { klass: 'Nature', animateKey: 1 }))).toContain('--summon-color:var(--class-nature)');
    const badge = html(createElement(OrderBadge, { n: 3, animateKey: 7 }));
    for (const needle of ['motion-order-pop', '#3', 'aria-label="Pick order 3"']) expect(badge).toContain(needle);
    expect(html(createElement(StampCheck, { checked: true }))).toContain('motion-stamp-tick');
    expect(html(createElement(StampCheck, { checked: false }))).not.toContain('motion-stamp-tick');
    const swept = html(createElement(BulkSweep, { triggerKey: 'a', as: 'div', children: 'content' }));
    expect(swept).toContain('motion-bulk-sweep-host is-block');
    expect(swept).toContain('content');
    expect(swept).not.toContain('motion-bulk-sweep-layer');
    const seals = html(createElement('div', null, createElement(PrintSeal, { className: 'cover-seal' }), createElement(PrintSeal, {})));
    expect(seals).toContain('motion-print-seal cover-seal');
    expect((seals.match(/id="motion-print-seal-top-/g) ?? []).length).toBe(2);
    expect((seals.match(/id="motion-print-seal-bottom-/g) ?? []).length).toBe(2);
    const sealIds = [...seals.matchAll(/id="(motion-print-seal-top-[^"]+)"/g)].map((m) => m[1]);
    expect(new Set(sealIds).size).toBe(2);
    const slot = html(createElement(SlotEquip, { playKey: 'sword', as: 'span', className: 'gear', children: 'Sword' }));
    expect(slot).toContain('class="motion-slot-equip-host is-inline gear"');
    expect(slot).toContain('Sword');
    expect(slot).not.toContain('motion-slot-equip-layer');
    const stat = html(createElement(StatTick, { value: 128, format: (n) => `${n}`, label: 'Attack' }));
    expect(stat).toContain('class="motion-stat-tick"');
    expect(stat).toContain('class="motion-stat-tick-num">128</span>');
    expect(stat).toContain('aria-label="Attack"');
    expect(stat).not.toContain('data-dir=');
  });
});

describe('GlossaryText + GlossaryTerm + InfoTip rows', () => {
  const countOccurrences = (haystack: string, needle: string) => haystack.split(needle).length - 1;

  it('auto-links glossary keywords, caps tips, escapes HTML and renders chips/unknown terms', () => {
    const text = 'Enemies are afflicted with Burning and Confused.';
    const out = html(createElement(GlossaryText, { text }));
    for (const needle of [
      'class="gloss-text"', 'gloss-term is-status is-debuff', '>Burning</button>', '>Confused</button>',
      '>afflicted</button>', 'Enemies are <span', ' with <span', 'type="button"', 'aria-haspopup="dialog"',
      'aria-expanded="false"',
    ]) expect(out).toContain(needle);
    expect(out).not.toMatch(/\btitle=/);
    expect(out).not.toContain('role="tooltip"');

    const capped = html(createElement(GlossaryText, { text: 'Burning and Confused and Frozen', limit: 2, className: 'tight-row' }));
    expect(capped).toContain('gloss-text tight-row');
    expect(countOccurrences(capped, 'gloss-term-root')).toBe(2);
    expect(capped).toContain(' and Frozen</span>');
    expect(html(createElement(GlossaryText, { text: 'Burning', plain: true }))).toBe('<span class="gloss-text">Burning</span>');
    const unsafe = html(createElement(GlossaryText, { text: '<img src=x onerror=alert(1)> Burning' }));
    expect(unsafe).not.toContain('<img');
    expect(unsafe).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(unsafe).toContain('>Burning</button>');

    const chip = html(createElement(GlossaryTerm, { term: 'brimstone', variant: 'chip' }, '1,000 Brimstone'));
    for (const needle of ['gloss-term-root', 'gloss-term is-currency is-chip', '1,000 Brimstone', 'aria-haspopup="dialog"']) expect(chip).toContain(needle);
    expect(chip).not.toMatch(/\btitle=/);
    const closed = html(createElement(GlossaryTerm, { term: 'brimstone' }, 'Brimstone'));
    expect(closed).not.toMatch(/\btitle=/);
    expect(html(createElement(GlossaryTerm, { term: 'not-a-real-term' }, 'Mystery'))).toBe('<span>Mystery</span>');
  });

  it('renders open glossary dialogs, deep links, nested tips and InfoTip rows/actions', () => {
    const confused = html(createElement(GlossaryTerm, { term: 'Confused', defaultOpen: true }, 'Confused'));
    for (const needle of [
      'gloss-tip', 'role="dialog"', 'aria-labelledby=', '>Confused</div>',
      'Confused creatures have a 50% chance to attack or cast harmful spells on their allies.',
      'Debuff', '3 Turns', 'href="#/codex?entry=term%3Aconfused"', 'Open in Codex',
      'href="#/codex?tab=terms&amp;termCat=status"', 'All status effects',
    ]) expect(confused).toContain(needle);
    expect(confused).not.toMatch(/\btitle=/);

    const brimstone = html(createElement(GlossaryTerm, { term: 'brimstone', defaultOpen: true }, 'Brimstone'));
    for (const needle of [
      'Chaos Guild resource earned from battles', 'Game + Wiki', 'href="#/codex?entry=term%3Abrimstone"',
      'href="#/codex?tab=terms&amp;termCat=currency"', 'role="dialog"',
    ]) expect(brimstone).toContain(needle);
    expect(brimstone).not.toMatch(/\btitle=/);

    const nested = html(createElement(InfoTip, {
      variant: 'dialog', hoverOpen: true, defaultOpen: true, title: 'Parent tip',
      content: createElement(GlossaryTerm, { term: 'brimstone', defaultOpen: true }, 'Brimstone'),
    }));
    for (const needle of ['Parent tip', 'gloss-term is-currency', 'href="#/codex?entry=term%3Abrimstone"', 'Open in Codex']) expect(nested).toContain(needle);
    expect(nested.match(/class="info-tip-pop/g)?.length).toBe(2);
    expect(nested).not.toMatch(/\btitle=/);

    const row = html(createElement(InfoTipRow, { label: 'Currency', tone: 'currency', children: 'Brimstone' }));
    for (const needle of ['class="info-tip-row"', 'data-tone="currency"', 'info-tip-row-label">Currency</span>', 'info-tip-row-value">Brimstone</span>']) expect(row).toContain(needle);
    expect(row).not.toMatch(/\btitle=/);
    const actions = html(createElement(InfoTipActions, null, createElement('a', { href: '#/codex' }, 'Codex')));
    expect(actions).toContain('class="info-tip-actions"');
  });
});

describe('InfoTip behavior + accessibility', () => {
  it('renders closed/open triggers, custom children, dialog semantics, controlled state and width', () => {
    const closed = html(createElement(InfoTip, { content: 'Explains the metric.' }));
    for (const needle of ['<button', 'type="button"', 'class="info-tip-trigger is-icon"', 'aria-label="More info"', 'aria-expanded="false"']) expect(closed).toContain(needle);
    for (const banned of ['aria-describedby', 'aria-controls', 'role="tooltip"', 'Explains the metric.']) expect(closed).not.toContain(banned);
    expect(html(createElement(InfoTip, { content: 'Help', label: 'What is this?' }))).toContain('aria-label="What is this?"');
    const custom = html(createElement(InfoTip, { content: 'Help', label: 'More about traits', children: createElement('span', null, 'Traits') }));
    for (const needle of ['info-tip-trigger is-custom', 'aria-label="More about traits"', '>Traits</span>']) expect(custom).toContain(needle);
    expect(custom).not.toContain('is-icon');
    expect(html(createElement(InfoTip, { content: 'Help', disabled: true }))).toMatch(/<button[^>]*disabled=""/);

    const open = html(createElement(InfoTip, { content: 'Consistency shows run-to-run stability.', defaultOpen: true }));
    const triggerId = /<button[^>]*id="([^"]+)"/.exec(open)?.[1];
    const describedBy = /aria-describedby="([^"]+)"/.exec(open)?.[1];
    const controls = /aria-controls="([^"]+)"/.exec(open)?.[1];
    const tooltipId = /role="tooltip" id="([^"]+)"/.exec(open)?.[1] ?? /id="([^"]+)"[^>]*role="tooltip"/.exec(open)?.[1];
    expect(triggerId).toBeTruthy();
    expect(describedBy).toBeTruthy();
    expect(controls).toBe(describedBy);
    expect(tooltipId).toBe(describedBy);
    for (const needle of ['aria-expanded="true"', 'data-variant="tooltip"', 'data-state="open"', 'Consistency shows run-to-run stability.']) expect(open).toContain(needle);
    expect(open).not.toContain('aria-haspopup');

    const dialog = html(createElement(InfoTip, {
      variant: 'dialog', title: 'Source labels', label: 'About source labels',
      content: createElement('p', null, 'Game, Wiki, Game+Wiki or Unknown.'), defaultOpen: true,
    }));
    for (const needle of ['role="dialog"', 'aria-haspopup="dialog"', 'aria-expanded="true"', 'Source labels', 'Game, Wiki, Game+Wiki or Unknown.']) expect(dialog).toContain(needle);
    const dialogDescribed = /aria-describedby="([^"]+)"/.exec(dialog)?.[1];
    expect(dialogDescribed).toBeTruthy();
    expect(dialog).toContain(`id="${dialogDescribed}"`);
    const labelledBy = /role="dialog"[^>]*aria-labelledby="([^"]+)"/.exec(dialog)?.[1] ?? /aria-labelledby="([^"]+)"[^>]*role="dialog"/.exec(dialog)?.[1];
    expect(labelledBy).toBeTruthy();
    expect(dialog).toContain(`id="${labelledBy}"`);

    const controlledClosed = html(createElement(InfoTip, { content: 'Controlled', open: false, onOpenChange: () => {} }));
    expect(controlledClosed).toContain('aria-expanded="false"');
    expect(controlledClosed).not.toContain('role="tooltip"');
    const controlledOpen = html(createElement(InfoTip, { content: 'Controlled', open: true, onOpenChange: () => {} }));
    expect(controlledOpen).toContain('aria-expanded="true"');
    expect(controlledOpen).toContain('role="tooltip"');
    expect(controlledOpen).toContain('Controlled');

    const wide = html(createElement(InfoTip, { content: 'Wide row', defaultOpen: true, variant: 'dialog', title: 'Wide', maxWidth: 420 }));
    expect(wide).toMatch(/max-width:\s*min\(420px/);
    expect(wide).not.toMatch(/\btitle=/);

    const multiple = html(createElement('div', null,
      createElement(InfoTip, { key: 'a', content: 'A', defaultOpen: true }),
      createElement(InfoTip, { key: 'b', content: 'B', defaultOpen: true }),
    ));
    const ids = [...multiple.matchAll(/id="([^"]+)"[^>]*role="tooltip"/g)].map((match) => match[1]);
    expect(ids).toHaveLength(2);
    expect(ids[0]).not.toBe(ids[1]);
    expect(ObsidianInfoTip).toBe(InfoTip);
    expect(UiInfoTip).toBe(InfoTip);

    const plain = html(createElement(InfoTip, {
      content: 'Full trait text', label: 'Full trait text: Ferocity', plain: true,
      triggerClassName: 'dp-preview-trait-text', children: createElement('span', null, 'Clamped trait text'),
    }));
    for (const needle of ['<button', 'is-plain', 'dp-preview-trait-text', 'aria-label="Full trait text: Ferocity"', 'aria-expanded="false"', 'Clamped trait text']) expect(plain).toContain(needle);
    expect(plain).not.toMatch(/\btitle=/);
    const plainOpen = html(createElement(InfoTip, { content: 'Full trait text', label: 'Full trait text: Ferocity', plain: true, defaultOpen: true }));
    const tipId = /role="tooltip"[^>]*id="([^"]+)"|id="([^"]+)"[^>]*role="tooltip"/.exec(plainOpen);
    const id = tipId?.[1] ?? tipId?.[2];
    expect(id).toBeTruthy();
    expect(plainOpen).toContain(`aria-describedby="${id}"`);
    expect(plainOpen).toContain('aria-expanded="true"');
  });

  it('opens on hover/focus, pins on tap and closes on escape/outside', () => {
    const hoverOpen = runTip(INITIAL_INFO_TIP_STATE, { type: 'pointerEnter' });
    expect(hoverOpen).toMatchObject({ open: true, hovered: true, pinned: false });
    expect(infoTipReducer(hoverOpen, { type: 'pointerLeave' })).toMatchObject({ open: false, hovered: false });

    const focused = runTip(INITIAL_INFO_TIP_STATE, { type: 'focus' });
    expect(focused).toMatchObject({ open: true, focused: true });
    const hoveredAndFocused = runTip(focused, { type: 'pointerEnter' }, { type: 'blur' });
    expect(hoveredAndFocused.open).toBe(true);
    expect(infoTipReducer(hoveredAndFocused, { type: 'pointerLeave' }).open).toBe(false);
    const hovered = runTip(INITIAL_INFO_TIP_STATE, { type: 'pointerEnter' }, { type: 'focus' });
    const afterLeaveFocused = infoTipReducer(hovered, { type: 'pointerLeave' });
    expect(afterLeaveFocused.open).toBe(true);
    expect(infoTipReducer(afterLeaveFocused, { type: 'blur' }).open).toBe(false);

    const pinned = infoTipReducer(hoverOpen, { type: 'triggerClick' });
    expect(pinned).toMatchObject({ open: true, pinned: true });
    expect(runTip(pinned, { type: 'pointerLeave' }, { type: 'blur' }).open).toBe(true);
    expect(infoTipReducer(pinned, { type: 'triggerClick' })).toMatchObject({ open: false, pinned: false, hovered: false });
    const tapped = runTip(INITIAL_INFO_TIP_STATE, { type: 'focus' }, { type: 'triggerClick' });
    expect(tapped).toMatchObject({ open: true, pinned: true, focused: true });
    expect(infoTipReducer(tapped, { type: 'triggerClick' })).toMatchObject({ open: false, pinned: false });

    const escaped = infoTipReducer(runTip(INITIAL_INFO_TIP_STATE, { type: 'focus' }, { type: 'pointerEnter' }, { type: 'triggerClick' }), { type: 'escape' });
    expect(escaped).toMatchObject({ open: false, pinned: false, hovered: false, focused: true });
    const blurred = infoTipReducer(escaped, { type: 'blur' });
    expect(blurred.open).toBe(false);
    expect(infoTipReducer(blurred, { type: 'focus' }).open).toBe(true);
    expect(infoTipReducer(blurred, { type: 'escape' })).toBe(blurred);

    const outside = infoTipReducer(runTip(INITIAL_INFO_TIP_STATE, { type: 'focus' }, { type: 'triggerClick' }), { type: 'outside' });
    expect(outside).toEqual(INITIAL_INFO_TIP_STATE);
    expect(infoTipReducer(INITIAL_INFO_TIP_STATE, { type: 'outside' })).toBe(INITIAL_INFO_TIP_STATE);
  });

  it('pins on click after hover and survives pointer/leave cycles until outside click', () => {
    const hovered = runTip(INITIAL_INFO_TIP_STATE, { type: 'pointerEnter' });
    const onPopup = runTip(hovered, { type: 'pointerLeave' }, { type: 'pointerEnter' });
    expect(onPopup).toMatchObject({ open: true, hovered: true, pinned: false });
    const pinned = runTip(onPopup, { type: 'triggerClick' }, { type: 'pointerLeave' }, { type: 'blur' });
    expect(pinned).toMatchObject({ open: true, pinned: true, hovered: false });
    expect(infoTipReducer(pinned, { type: 'outside' })).toMatchObject({ open: false, pinned: false });
  });

  it('resolves placement with edge flipping and viewport clamping', () => {
    const viewport = { width: 400, height: 400 };
    expect(resolveTipPosition({ trigger: rect(100, 200, 40, 20), tip: { width: 100, height: 40 }, viewport, placement: 'top' }))
      .toEqual({ placement: 'top', top: 154, left: 70, arrowOffset: 50 });
    const nearTop = resolveTipPosition({ trigger: rect(100, 10, 40, 20), tip: { width: 100, height: 40 }, viewport, placement: 'top' });
    expect(nearTop.placement).toBe('bottom');
    expect(nearTop.top).toBe(36);
    const nearBottom = resolveTipPosition({ trigger: rect(100, 370, 40, 20), tip: { width: 100, height: 40 }, viewport, placement: 'bottom' });
    expect(nearBottom.placement).toBe('top');
    expect(nearBottom.top).toBe(324);
    const leftEdge = resolveTipPosition({ trigger: rect(20, 100, 40, 20), tip: { width: 80, height: 30 }, viewport, placement: 'left' });
    expect(leftEdge).toMatchObject({ placement: 'right', left: 66, top: 95, arrowOffset: 15 });
    const rightEdge = resolveTipPosition({ trigger: rect(360, 100, 30, 20), tip: { width: 80, height: 30 }, viewport, placement: 'right' });
    expect(rightEdge).toMatchObject({ placement: 'left', left: 274, top: 95 });
    const nearLeft = resolveTipPosition({ trigger: rect(2, 300, 20, 20), tip: { width: 100, height: 30 }, viewport, placement: 'top' });
    expect(nearLeft).toMatchObject({ placement: 'top', left: 8, arrowOffset: 10 });
    const nearRight = resolveTipPosition({ trigger: rect(390, 300, 20, 20), tip: { width: 100, height: 30 }, viewport, placement: 'top' });
    expect(nearRight).toMatchObject({ left: 292, arrowOffset: 90 });
    const tight = { width: 300, height: 100 };
    const fallback = resolveTipPosition({ trigger: rect(100, 80, 40, 10), tip: { width: 80, height: 80 }, viewport: tight, placement: 'bottom' });
    expect(fallback.placement).toBe('top');
    expect(fallback.top).toBe(8);
    expect(fallback.left).toBeGreaterThanOrEqual(8);
    expect(fallback.left).toBeLessThanOrEqual(tight.width - 8 - 80);
    const sideShort = resolveTipPosition({ trigger: rect(100, 2, 40, 16), tip: { width: 60, height: 90 }, viewport: { width: 400, height: 100 }, placement: 'right' });
    expect(sideShort).toMatchObject({ placement: 'right', top: 8, left: 146 });
    expect(sideShort.arrowOffset).toBeGreaterThanOrEqual(10);
    expect(sideShort.arrowOffset).toBeLessThanOrEqual(80);
  });

  it('clamps in bounds across viewports, pins oversized popups and honours gap/padding', () => {
    const viewports = [{ width: 320, height: 568 }, { width: 360, height: 640 }, { width: 390, height: 844 }, { width: 768, height: 600 }, { width: 1440, height: 900 }];
    const tip = { width: 300, height: 180 };
    for (const viewport of viewports) {
      for (const anchor of [
        rect(0, 0, 24, 24), rect(viewport.width - 24, 0, 24, 24),
        rect(4, viewport.height - 30, 28, 28), rect(viewport.width - 30, viewport.height - 30, 28, 28),
        rect(Math.round(viewport.width / 2), Math.round(viewport.height / 2), 24, 24),
      ]) {
        for (const placement of ['top', 'bottom', 'left', 'right'] as const) {
          const pos = resolveTipPosition({ trigger: anchor, tip, viewport, placement });
          expect(pos.left).toBeGreaterThanOrEqual(8);
          expect(pos.top).toBeGreaterThanOrEqual(8);
          expect(pos.left + tip.width).toBeLessThanOrEqual(viewport.width - 8 + 0.01);
          expect(pos.top + tip.height).toBeLessThanOrEqual(viewport.height - 8 + 0.01);
        }
      }
    }
    const oversized = resolveTipPosition({ trigger: rect(150, 240, 24, 24), tip: { width: 600, height: 700 }, viewport: { width: 320, height: 480 }, placement: 'right' });
    expect(oversized.left).toBe(8);
    expect(oversized.top).toBe(8);
    expect(oversized.arrowOffset).toBeGreaterThanOrEqual(10);
    const custom = resolveTipPosition({ trigger: rect(2, 140, 20, 20), tip: { width: 120, height: 40 }, viewport: { width: 400, height: 300 }, placement: 'top', gap: 12, padding: 12 });
    expect(custom.left).toBe(12);
    expect(custom.top).toBe(88);
    expect(custom.arrowOffset).toBeGreaterThanOrEqual(10);
    expect(custom.arrowOffset).toBeLessThanOrEqual(120 - 10);
  });

  it('keeps hover bridge clusters, nested tip hosts, hover gating and pointer-interactive popups', () => {
    const trigger = rect(100, 200, 40, 20);
    const popup = rect(80, 150, 100, 44);
    expect(isPointNearTipCluster({ x: 120, y: 197 }, trigger, popup)).toBe(true);
    expect(isPointNearTipCluster({ x: 170, y: 160 }, trigger, popup)).toBe(true);
    expect(isPointNearTipCluster({ x: 95, y: 210 }, trigger, popup)).toBe(true);
    expect(isPointNearTipCluster({ x: 80 - HOVER_BRIDGE_MARGIN_PX - 1, y: 160 }, trigger, popup)).toBe(false);
    expect(isPointNearTipCluster({ x: 300, y: 100 }, trigger, popup)).toBe(false);
    expect(isPointNearTipCluster({ x: 120, y: 300 }, trigger, popup)).toBe(false);
    expect(isPointNearTipCluster({ x: 110, y: 205 }, trigger, null)).toBe(true);
    expect(isPointNearTipCluster({ x: 110, y: 160 }, null, popup)).toBe(true);
    expect(isPointNearTipCluster(null, trigger, popup)).toBe(false);
    expect(isPointNearTipCluster({ x: 110, y: 205 }, null, null)).toBe(false);
    expect(HOVER_LEAVE_GRACE_MS).toBeGreaterThanOrEqual(200);

    const parentPopup = { tag: 'popup' } as unknown as Element;
    expect(findNestedTipHost({ closest: (selector) => (selector === '.info-tip-pop' ? parentPopup : null) })).toBe(parentPopup);
    expect(findNestedTipHost({ closest: () => null })).toBeNull();
    expect(findNestedTipHost(null)).toBeNull();

    expect(infoTipAllowsHover('tooltip')).toBe(true);
    expect(infoTipAllowsHover('tooltip', true)).toBe(true);
    expect(infoTipAllowsHover('tooltip', false)).toBe(false);
    expect(infoTipAllowsHover('dialog')).toBe(false);
    expect(infoTipAllowsHover('dialog', true)).toBe(true);

    const css = fs.readFileSync(new URL('../styles/obsidian.css', import.meta.url), 'utf8');
    expect(css).not.toMatch(/\.info-tip-pop\[data-variant="tooltip"\][^{]*\{[^}]*pointer-events:\s*none/);
    expect(css).toMatch(/\.info-tip-pop\[data-variant="tooltip"\][^{]*\{[^}]*pointer-events:\s*auto/);
    expect(css).toMatch(/\.info-tip-pop\[data-variant="dialog"\][^{]*\{[^}]*pointer-events:\s*auto/);
  });

  it('shared primitives never emit native title tooltips', () => {
    const statusIcon = h(GameIcon, { kind: 'status', id: 'burning' });
    expect(html(statusIcon)).not.toMatch(/\btitle=/);
    expect(html(statusIcon)).toContain('aria-label="Burning"');
    const decorative = h(GameIcon, { kind: 'class', id: 'death', decorative: true });
    expect(html(decorative)).not.toMatch(/\btitle=/);
    expect(html(decorative)).toContain('aria-hidden="true"');
    expect(html(decorative)).not.toContain('aria-label=');
    const statusText = renderToStaticMarkup(h('div', null, renderStatusText('Burning and Protected')));
    expect(statusText).not.toMatch(/\btitle=/);
    expect(statusText).toContain('aria-hidden="true"');
    expect(statusText).toContain('>Burning</span>');
    const badge = html(h(SourceBadge, { source: 'game' }));
    expect(badge).not.toMatch(/\btitle=/);
    expect(badge).toContain('Game');
    expect(html(h(SourceBadge, { source: 'unknown' }))).toBe('');
    expect(html(h(SourceBadge, { source: { evidence: 'none', confidence: 'unknown' } }))).toBe('');
    const unknownClaims: SourceClaim[] = [{ kind: 'unknown', label: 'No documented source yet', evidence: 'none', confidence: 'unknown' }];
    expect(html(h(SourceList, { claims: unknownClaims }))).toBe('');
    expect(html(h(SourceCount, { claims: unknownClaims }))).toBe('');
    expect(html(h(SourcesBlock, { claims: unknownClaims }))).toBe('');
    expect(html(h(SourcesBlock, { claims: [] }))).toBe('');
    expect(html(h(InfoTip, { content: 'Helpful text' }))).not.toMatch(/\btitle=/);
    expect(html(h(InfoTip, { content: 'Helpful text', defaultOpen: true }))).not.toMatch(/\btitle=/);
    const dialog = html(h(InfoTip, { content: h('p', null, 'Rich help'), title: 'Heading', variant: 'dialog', defaultOpen: true }));
    expect(dialog).not.toMatch(/\btitle=/);
    expect(dialog).toContain('role="dialog"');
    const glossary = html(h(GlossaryText, { text: 'Enemies are afflicted with Burning and Confused.' }));
    expect(glossary).not.toMatch(/\btitle=/);
    expect(glossary).toContain('gloss-term is-status is-debuff');
    expect(glossary).toContain('aria-haspopup="dialog"');
    const term = html(h(GlossaryTerm, { term: 'brimstone', defaultOpen: true }, 'Brimstone'));
    expect(term).not.toMatch(/\btitle=/);
    expect(term).toContain('role="dialog"');
    expect(term).toContain('href="#/codex?entry=term%3Abrimstone"');
  });
});

describe('TopbarIcon', () => {
  it('renders one lucide family with fixed stroke, size and decorative aria', () => {
    const icon = html(createElement(TopbarIcon, { icon: Search }));
    expect(icon).toContain('lucide lucide-search');
    expect(icon).toContain('width="16"');
    expect(icon).toContain('height="16"');
    expect(icon).toContain(`stroke-width="${TOPBAR_ICON_STROKE}"`);
    expect(icon).toContain('aria-hidden="true"');
    expect(html(createElement(TopbarIcon, { icon: Search, size: 18 }))).toContain('width="18"');
  });
});

describe('overlays: ShortcutsOverlay + ContextMenu', () => {
  it('renders shortcut groups when open, and nothing when closed', () => {
    const htmlOpen = html(createElement(ShortcutsOverlay, { open: true, onClose: () => {} }));
    expect(htmlOpen).toContain('Keyboard shortcuts');
    for (const id of ['global', 'builder', 'picker', 'list']) expect(htmlOpen).toContain(`data-shortcut-group="${id}"`);
    expect(htmlOpen).not.toContain('data-shortcut-group="codex"');
    expect(htmlOpen).not.toContain('data-shortcut-group="replay"');
    for (const key of ['Alt+Enter', 'F2', 'Shift+F10']) expect(htmlOpen).toContain(key);
    expect(htmlOpen).not.toMatch(/\stitle="/);
    expect(html(createElement(ShortcutsOverlay, { open: false, onClose: () => {} }))).toBe('');
    expect(html(createElement(ContextMenu, { state: null, onClose: () => {} }))).toBe('');
  });
});

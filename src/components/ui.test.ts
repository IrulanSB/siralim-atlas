import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  clampStepperValue, commitStepperDraft, isStepperDraftAllowed, Modal, parseStepperDraft, stepStepperValue,
} from './ui';
import { Picker } from './Picker';
import type { PickerItem } from '../lib/types';
import type { PickerRowItem } from '../lib/pickerUtils';

describe('Modal markup', () => {
  it('renders nothing when closed and a labelled dialog when open', () => {
    const closed = renderToStaticMarkup(createElement(Modal, { open: false, onClose: () => {}, children: createElement('p', null, 'Hidden') }));
    expect(closed).toBe('');
    const open = renderToStaticMarkup(createElement(Modal, {
      open: true, onClose: () => {}, title: 'Confirm', subtitle: 'Check this', footer: createElement('button', null, 'OK'),
      children: createElement('p', null, 'Body'),
    }));
    expect(open).toContain('modal-layer');
    expect(open).toContain('modal-card modal-md');
    expect(open).toContain('role="dialog"');
    expect(open).toContain('aria-modal="true"');
    expect(open).toContain('Confirm');
    expect(open).toContain('modal-foot');
    expect(open).not.toContain('is-closing');
  });
});

describe('Stepper draft helpers', () => {
  it('parseStepperDraft parses whole numbers and rejects intermediate/invalid drafts', () => {
    expect(parseStepperDraft('12')).toBe(12);
    expect(parseStepperDraft(' 42 ')).toBe(42);
    expect(parseStepperDraft('-3')).toBe(-3);
    expect(parseStepperDraft('+4')).toBe(4);
    expect(parseStepperDraft('0')).toBe(0);
    expect(parseStepperDraft('')).toBeNull();
    expect(parseStepperDraft('   ')).toBeNull();
    expect(parseStepperDraft('-')).toBeNull();
    expect(parseStepperDraft('1.5')).toBeNull();
    expect(parseStepperDraft('12abc')).toBeNull();
    expect(parseStepperDraft('1e3')).toBeNull();
  });

  it('commitStepperDraft clamps valid drafts and falls back to the current value for invalid ones', () => {
    expect(commitStepperDraft('5', 1, 1, 50)).toBe(5);
    expect(commitStepperDraft('999', 5, 1, 50)).toBe(50);
    expect(commitStepperDraft('0', 5, 1, 50)).toBe(1);
    expect(commitStepperDraft('-99', 5, 0, 50)).toBe(0);
    // Empty/intermediate drafts revert to the current value instead of clamping to min.
    expect(commitStepperDraft('', 17, 1, 50)).toBe(17);
    expect(commitStepperDraft('-', 17, -10, 50)).toBe(17);
    expect(commitStepperDraft('abc', 17, 1, 50)).toBe(17);
    expect(commitStepperDraft('75', 17, 1, 50)).toBe(50);
  });

  it('stepStepperValue steps from the draft when parseable, otherwise from the current value', () => {
    expect(stepStepperValue(5, '5', 1, 1, 50)).toBe(6);
    expect(stepStepperValue(5, '5', -1, 1, 50)).toBe(4);
    expect(stepStepperValue(5, '', 1, 1, 50)).toBe(6);
    expect(stepStepperValue(5, 'abc', -1, 1, 50)).toBe(4);
    expect(stepStepperValue(5, '12', 1, 1, 50)).toBe(13);
    expect(stepStepperValue(5, '999', -1, 1, 50)).toBe(49);
    expect(stepStepperValue(5, '999', 1, 1, 50)).toBe(50);
    expect(stepStepperValue(1, '1', -1, 1, 50)).toBe(1);
    expect(stepStepperValue(50, '50', 1, 1, 50)).toBe(50);
  });

  it('isStepperDraftAllowed allows clearing and partial drafts, and negatives only when permitted', () => {
    for (const ok of ['', '0', '12', '999']) expect(isStepperDraftAllowed(ok), ok).toBe(true);
    for (const bad of ['-', '-1', '1a', '1.2', ' 1']) expect(isStepperDraftAllowed(bad), bad).toBe(false);
    for (const ok of ['', '-', '-12', '12']) expect(isStepperDraftAllowed(ok, true), ok).toBe(true);
    expect(isStepperDraftAllowed('1a', true)).toBe(false);
  });

  it('clampStepperValue rounds and clamps to the range', () => {
    expect(clampStepperValue(10.4, 1, 50)).toBe(10);
    expect(clampStepperValue(10.6, 1, 50)).toBe(11);
    expect(clampStepperValue(-5, 1, 50)).toBe(1);
    expect(clampStepperValue(500, 1, 50)).toBe(50);
    expect(clampStepperValue(Number.NaN, 3, 50)).toBe(3);
  });
});

{
const LONG_TRAIT = 'This creature’s spells that apply the Burning debuff deal 30% more damage. Enemies’ Burning debuffs applied by this creature also deal 30% more damage, and whenever a Burning enemy dies, all other enemies are afflicted with Burning for 3 turns. This final sentence makes the full trait text long enough to wrap across many lines and must never be clamped or truncated.';

function item(id: string, title: string, extra: Partial<PickerRowItem> = {}): PickerRowItem {
  return { id, title, ...extra };
}

function html(node: ReturnType<typeof createElement>): string {
  return renderToStaticMarkup(node);
}

describe('Picker SSR markup', () => {
  it('renders full innate trait text with label, inline status icon, badges, why and icon well', () => {
    const items: PickerItem[] = [
      item('pyro', 'Pyro Grimoire', {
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
    const out = html(createElement(Picker, {
      open: true,
      onClose: () => {},
      title: 'Choose a creature',
      subtitle: 'Slot 01',
      items,
      onSelect: () => {},
      variant: 'wide',
      compact: true,
      hideGroups: true,
      onUseNext: () => {},
      targetBar: createElement('div', { className: 'wb-pick-targets' }, createElement('button', { className: 'chip wb-pick-target is-active', type: 'button' }, '01')),
      sidePanel: (active) => createElement('div', { className: 'wb-picker-preview', 'data-active-id': active?.id }, 'Preview'),
    }));

    expect(out).toContain('picker-modal picker-modal-wide is-compact');
    expect(out).toContain('picker-targetbar');
    expect(out).toContain('wb-pick-target');
    expect(out).toContain('picker-layout is-wide');
    expect(out).toContain('picker-side');
    expect(out).toContain('wb-picker-preview');
    expect(out).toContain('picker-use-next');
    expect(out).toContain('Use &amp; choose next');
    expect(out).toContain('picker-row-well');
    expect(out).toContain('spr_test.png');
    expect(out).toContain('picker-row-trait-kicker');
    expect(out).toContain('>Innate<');
    expect(out).toContain('Book of the Arsonist');
    // Full trait text is rendered without truncation markers (strip tags: status icons wrap words).
    expect(out.replace(/<[^>]*>/g, '')).toContain(LONG_TRAIT);
    expect(out).not.toContain('line-clamp');
    // Inline status icons from renderStatusText are present for Burning.
    expect(out).toContain('status-term');
    expect(out).toContain('data-status="burning"');
    // Badges keep class + mini-tag contracts and class icon coverage.
    expect(out).toContain('mini-tag mini-gold picker-badge');
    expect(out).toContain('picker-badge-ico');
    expect(out).toContain('data-icon-kind="class"');
    expect(out).toContain('Great for Burning teams');
  });

  it('keeps sort options including Relevance and preserves disabled rows', () => {
    const out = html(createElement(Picker, {
      open: true,
      onClose: () => {},
      title: 'Choose a fusion partner',
      items: [
        item('a', 'Aegis Angel', { descriptionText: 'Deals damage.' }),
        item('b', 'Abomination Brute', { descriptionText: 'Applies Burning.' }),
      ],
      onSelect: () => {},
      variant: 'wide',
      sortOptions: [
        { id: 'name-asc', label: 'Name (A–Z)' },
        { id: 'hp', label: 'HP (high → low)' },
      ],
      defaultSort: 'name-asc',
      isDisabled: (it) => it.id === 'a',
    }));
    expect(out).toContain('value="__relevance__"');
    expect(out).toContain('Relevance (auto)');
    expect(out).toContain('HP (high → low)');
    expect(out).toContain('aria-disabled="true"');
    expect(out).toContain('is-disabled');
    expect(out).toContain('disabled=""');
  });

  it('renders the EmptyDiorama empty state and pinned recommendation reasons', () => {
    const empty = html(createElement(Picker, {
      open: true,
      onClose: () => {},
      title: 'Pick a spell',
      items: [],
      onSelect: () => {},
      emptyText: 'No spell matches that search.',
    }));
    expect(empty).toContain('picker-empty');
    expect(empty).toContain('obs-diorama');
    expect(empty).toContain('No spell matches that search.');

    const items = [
      item('fireball', 'Fireball', { descriptionText: 'Deals damage and applies Burning.', description: 'Deals damage and applies Burning.' }),
      item('heal', 'Healing', { descriptionText: 'Restores health.', description: 'Restores health.' }),
    ];
    const pinned = html(createElement(Picker, {
      open: true,
      onClose: () => {},
      title: 'Pick a spell',
      items,
      onSelect: () => {},
      recommended: {
        title: 'Recommended for this slot',
        items: [items[0]],
        reasons: { fireball: 'Clean damage pick' },
        heuristic: true,
      },
    }));
    expect(pinned).toContain('picker-pinned');
    expect(pinned).toContain('Recommended for this slot');
    expect(pinned).toContain('1 pinned');
    expect(pinned).toContain('Heuristic');
    expect(pinned).toContain('Clean damage pick');
    expect(pinned).toContain('picker-row-why');
  });
});
}

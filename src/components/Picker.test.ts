import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { PickerItem } from '../lib/types';
import { Picker } from './Picker';
import type { PickerRowItem } from '../lib/pickerUtils';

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

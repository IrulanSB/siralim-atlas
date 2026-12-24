import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import GameIcon, { DEFAULT_GAME_ICON_SIZE, iconMonogram, prettifyIconId } from './GameIcon';

function render(props: React.ComponentProps<typeof GameIcon>): string {
  return renderToStaticMarkup(React.createElement(GameIcon, props));
}

describe('GameIcon', () => {
  it('renders a status icon tile with the in-game asset, accessible name and default idle animation', () => {
    const html = render({ kind: 'status', id: 'burning' });
    expect(html).toContain('class="gi gi-status is-anim"');
    expect(html).toContain('role="img"');
    expect(html).toContain('aria-label="Burning"');
    // Native browser tooltips are never emitted (InfoTip is the single tooltip system).
    expect(html).not.toMatch(/\btitle=/);
    expect(html).toContain('alt="Burning"');
    expect(html).toContain('class="gi-well"');
    expect(html).toContain('class="gi-img"');
    // No hidden spark nodes or pre-sprite FX: icons render their real sprite immediately.
    expect(html).not.toContain('gi-spark');
    expect(html).toMatch(/src="[^"]*sprites\/icons\/statuses\/burning\.png"/);
    expect(html).toContain('--gi-size:20px');
    expect(html).not.toContain('is-hover-anim');
  });

  it('accepts full canonical ids and aliases for status lookup', () => {
    const html = render({ kind: 'status', id: 'debuff:burning' });
    expect(html).toContain('data-icon-id="burning"');
    expect(html).toMatch(/sprites\/icons\/statuses\/burning\.png/);
    expect(render({ kind: 'status', id: 'Burning' })).toMatch(/sprites\/icons\/statuses\/burning\.png/);
  });

  it('uses per-kind default sizes and animation defaults', () => {
    expect(DEFAULT_GAME_ICON_SIZE).toEqual({
      status: 20,
      class: 20,
      stat: 20,
      resource: 20,
      spec: 24,
      relic: 28,
      minion: 28,
      emblem: 28,
      material: 28,
    });
    const spec = render({ kind: 'spec', id: 'spec:hell-knight' });
    expect(spec).toContain('gi-spec');
    expect(spec).toContain('--gi-size:24px');
    expect(spec).not.toContain('is-anim');
    expect(spec).toMatch(/sprites\/icons\/specs\/hell-knight\.png/);

    const relic = render({ kind: 'relic', id: 'relic:prime-ventus' });
    expect(relic).toContain('--gi-size:28px');
    expect(relic).toMatch(/sprites\/icons\/relics\/prime-ventus\.png/);

    const klass = render({ kind: 'class', id: 'chaos' });
    expect(klass).toContain('--gi-size:20px');
  });

  it('supports size, animate and className overrides', () => {
    const hover = render({ kind: 'status', id: 'burning', size: 32, animate: 'hover', className: 'extra' });
    expect(hover).toContain('--gi-size:32px');
    expect(hover).toContain('class="gi gi-status is-anim is-hover-anim extra"');
    expect(hover).toContain('data-animate="hover"');

    const none = render({ kind: 'status', id: 'burning', animate: 'none' });
    expect(none).toContain('class="gi gi-status"');
    expect(none).not.toContain('is-anim');
    expect(none).not.toContain('gi-spark');
    expect(none).toContain('data-animate="none"');
  });

  it('honours title/label overrides for accessible text', () => {
    const html = render({ kind: 'status', id: 'burning', title: 'Burning (3 turns)', label: 'Burn' });
    expect(html).toContain('aria-label="Burning (3 turns)"');
    expect(html).not.toMatch(/\btitle=/);
    const labelOnly = render({ kind: 'status', id: 'definitely-not-a-status', label: 'Hell Knight' });
    expect(labelOnly).toContain('aria-label="Hell Knight"');
    expect(labelOnly).toContain('>HK</text>');
  });

  it('renders decorative icons without redundant role/name for labeled controls or visible status text', () => {
    const html = render({ kind: 'status', id: 'burning', decorative: true });
    expect(html).toContain('aria-hidden="true"');
    expect(html).not.toContain('role="img"');
    expect(html).not.toContain('aria-label=');
    expect(html).toContain('alt=""');
    expect(html).not.toMatch(/\btitle=/);
  });

  it('renders an inline-SVG monogram fallback when no icon exists', () => {
    const html = render({ kind: 'status', id: 'not-a-real-status', label: 'Mystery Buff' });
    expect(html).not.toContain('<img');
    expect(html).toContain('<svg');
    expect(html).toContain('class="gi-fallback"');
    expect(html).toContain('>MB</text>');
    expect(html).toContain('aria-label="Mystery Buff"');
    expect(html).not.toMatch(/\btitle=/);
  });

  it('infers readable names and monograms from ids', () => {
    expect(prettifyIconId('spec:hell-knight')).toBe('Hell Knight');
    expect(prettifyIconId('debuff:burning')).toBe('Burning');
    expect(prettifyIconId('material:bloodsoaked-cross')).toBe('Bloodsoaked Cross');
    expect(iconMonogram('Hell Knight')).toBe('HK');
    expect(iconMonogram('Burning')).toBe('BU');
    expect(iconMonogram('4080')).toBe('40');
    const html = render({ kind: 'status', id: 'xyzzy' });
    expect(html).toContain('aria-label="Xyzzy"');
    expect(html).toContain('>XY</text>');
  });
});

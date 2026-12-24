import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  InfoTip,
  INITIAL_INFO_TIP_STATE,
  infoTipReducer,
  resolveTipPosition,
  type InfoTipAction,
  type InfoTipState,
  type TipRect,
} from './InfoTip';
import { InfoTip as ObsidianInfoTip } from './obsidian';
import { InfoTip as UiInfoTip } from './ui';

const html = (node: ReturnType<typeof createElement>) => renderToStaticMarkup(node);
const run = (state: InfoTipState, ...actions: InfoTipAction[]) =>
  actions.reduce((current, action) => infoTipReducer(current, action), state);

const rect = (left: number, top: number, width: number, height: number): TipRect => ({
  left,
  top,
  width,
  height,
  right: left + width,
  bottom: top + height,
});

describe('InfoTip static markup & accessibility contract', () => {
  it('renders an accessible icon trigger with the default label and stays closed by default', () => {
    const out = html(createElement(InfoTip, { content: 'Explains the metric.' }));
    expect(out).toContain('<button');
    expect(out).toContain('type="button"');
    expect(out).toContain('class="info-tip-trigger is-icon"');
    expect(out).toContain('aria-label="More info"');
    expect(out).toContain('aria-expanded="false"');
    expect(out).not.toContain('aria-describedby');
    expect(out).not.toContain('aria-controls');
    expect(out).not.toContain('role="tooltip"');
    expect(out).not.toContain('Explains the metric.');
  });

  it('uses a custom label and supports custom trigger children', () => {
    const labelled = html(createElement(InfoTip, { content: 'Help', label: 'What is this?' }));
    expect(labelled).toContain('aria-label="What is this?"');

    const custom = html(createElement(InfoTip, {
      content: 'Help',
      label: 'More about traits',
      children: createElement('span', null, 'Traits'),
    }));
    expect(custom).toContain('info-tip-trigger is-custom');
    expect(custom).toContain('aria-label="More about traits"');
    expect(custom).toContain('>Traits</span>');
    expect(custom).not.toContain('is-icon');

    const disabled = html(createElement(InfoTip, { content: 'Help', disabled: true }));
    expect(disabled).toMatch(/<button[^>]*disabled=""/);
  });

  it('wires aria-describedby/controls to the tooltip popup when open', () => {
    const out = html(createElement(InfoTip, { content: 'Consistency shows run-to-run stability.', defaultOpen: true }));
    const triggerId = /<button[^>]*id="([^"]+)"/.exec(out)?.[1];
    const describedBy = /aria-describedby="([^"]+)"/.exec(out)?.[1];
    const controls = /aria-controls="([^"]+)"/.exec(out)?.[1];
    const tooltipId = /role="tooltip" id="([^"]+)"/.exec(out)?.[1] ?? /id="([^"]+)"[^>]*role="tooltip"/.exec(out)?.[1];
    expect(triggerId).toBeTruthy();
    expect(describedBy).toBeTruthy();
    expect(controls).toBe(describedBy);
    expect(tooltipId).toBe(describedBy);
    expect(out).toContain('aria-expanded="true"');
    expect(out).toContain('data-variant="tooltip"');
    expect(out).toContain('data-state="open"');
    expect(out).not.toContain('aria-haspopup');
    expect(out).toContain('Consistency shows run-to-run stability.');
  });

  it('renders dialog semantics for rich/interactive content', () => {
    const out = html(createElement(InfoTip, {
      variant: 'dialog',
      title: 'Source labels',
      label: 'About source labels',
      content: createElement('p', null, 'Game, Wiki, Game+Wiki or Unknown.'),
      defaultOpen: true,
    }));
    expect(out).toContain('role="dialog"');
    expect(out).toContain('aria-haspopup="dialog"');
    expect(out).toContain('aria-expanded="true"');
    const describedBy = /aria-describedby="([^"]+)"/.exec(out)?.[1];
    expect(describedBy).toBeTruthy();
    expect(out).toContain(`id="${describedBy}"`);
    const labelledBy = /role="dialog"[^>]*aria-labelledby="([^"]+)"/.exec(out)?.[1]
      ?? /aria-labelledby="([^"]+)"[^>]*role="dialog"/.exec(out)?.[1];
    expect(labelledBy).toBeTruthy();
    expect(out).toContain(`id="${labelledBy}"`);
    expect(out).toContain('Source labels');
    expect(out).toContain('Game, Wiki, Game+Wiki or Unknown.');
  });

  it('supports controlled open state', () => {
    const closed = html(createElement(InfoTip, { content: 'Controlled', open: false, onOpenChange: () => {} }));
    expect(closed).toContain('aria-expanded="false"');
    expect(closed).not.toContain('role="tooltip"');
    const open = html(createElement(InfoTip, { content: 'Controlled', open: true, onOpenChange: () => {} }));
    expect(open).toContain('aria-expanded="true"');
    expect(open).toContain('role="tooltip"');
    expect(open).toContain('Controlled');
  });

  it('supports a preferred maxWidth without losing the viewport clamp', () => {
    const out = html(createElement(InfoTip, {
      content: 'Wide row', defaultOpen: true, variant: 'dialog', title: 'Wide', maxWidth: 420,
    }));
    expect(out).toMatch(/max-width:\s*min\(420px/);
    expect(out).not.toMatch(/\btitle=/);
  });

  it('generates unique ids across multiple instances and re-exports from obsidian/ui', () => {
    const out = html(createElement('div', null,
      createElement(InfoTip, { key: 'a', content: 'A', defaultOpen: true }),
      createElement(InfoTip, { key: 'b', content: 'B', defaultOpen: true }),
    ));
    const ids = [...out.matchAll(/id="([^"]+)"[^>]*role="tooltip"/g)].map((match) => match[1]);
    expect(ids).toHaveLength(2);
    expect(ids[0]).toBeTruthy();
    expect(ids[1]).toBeTruthy();
    expect(ids[0]).not.toBe(ids[1]);
    expect(ObsidianInfoTip).toBe(InfoTip);
    expect(UiInfoTip).toBe(InfoTip);
  });
});

describe('InfoTip interaction state machine', () => {
  it('opens on hover and closes on pointer leave', () => {
    const open = run(INITIAL_INFO_TIP_STATE, { type: 'pointerEnter' });
    expect(open).toMatchObject({ open: true, hovered: true, pinned: false });
    const closed = infoTipReducer(open, { type: 'pointerLeave' });
    expect(closed).toMatchObject({ open: false, hovered: false });
  });

  it('opens on focus and closes on blur, but stays open while hovered or focused', () => {
    const focused = run(INITIAL_INFO_TIP_STATE, { type: 'focus' });
    expect(focused).toMatchObject({ open: true, focused: true });
    const hoveredAndFocused = run(focused, { type: 'pointerEnter' }, { type: 'blur' });
    expect(hoveredAndFocused.open).toBe(true);
    const afterLeave = infoTipReducer(hoveredAndFocused, { type: 'pointerLeave' });
    expect(afterLeave.open).toBe(false);

    const hovered = run(INITIAL_INFO_TIP_STATE, { type: 'pointerEnter' }, { type: 'focus' });
    const afterLeaveWhileFocused = infoTipReducer(hovered, { type: 'pointerLeave' });
    expect(afterLeaveWhileFocused.open).toBe(true);
    const afterBlur = infoTipReducer(afterLeaveWhileFocused, { type: 'blur' });
    expect(afterBlur.open).toBe(false);
  });

  it('supports tap/click toggle pinning (hover open + click pins, second click closes)', () => {
    const hovered = run(INITIAL_INFO_TIP_STATE, { type: 'pointerEnter' });
    const pinned = infoTipReducer(hovered, { type: 'triggerClick' });
    expect(pinned).toMatchObject({ open: true, pinned: true });
    // Pinned popups survive pointer leave and blur.
    expect(run(pinned, { type: 'pointerLeave' }, { type: 'blur' }).open).toBe(true);
    const closed = infoTipReducer(pinned, { type: 'triggerClick' });
    expect(closed).toMatchObject({ open: false, pinned: false, hovered: false });

    // Touch/tap path: focus then click opens & pins; second click closes even while focused.
    const tapped = run(INITIAL_INFO_TIP_STATE, { type: 'focus' }, { type: 'triggerClick' });
    expect(tapped).toMatchObject({ open: true, pinned: true, focused: true });
    const tappedClosed = infoTipReducer(tapped, { type: 'triggerClick' });
    expect(tappedClosed).toMatchObject({ open: false, pinned: false });
  });

  it('closes on Escape even when pinned and reopens on a fresh focus cycle', () => {
    const pinned = run(
      INITIAL_INFO_TIP_STATE,
      { type: 'focus' },
      { type: 'pointerEnter' },
      { type: 'triggerClick' },
    );
    const escaped = infoTipReducer(pinned, { type: 'escape' });
    expect(escaped).toMatchObject({ open: false, pinned: false, hovered: false });
    expect(escaped.focused).toBe(true);
    const blurred = infoTipReducer(escaped, { type: 'blur' });
    expect(blurred.open).toBe(false);
    const refocused = infoTipReducer(blurred, { type: 'focus' });
    expect(refocused.open).toBe(true);
    // Escape again on an already closed tip is a no-op.
    expect(infoTipReducer(blurred, { type: 'escape' })).toBe(blurred);
  });

  it('closes on an outside pointer-down and clears all interaction flags', () => {
    const pinned = run(INITIAL_INFO_TIP_STATE, { type: 'focus' }, { type: 'triggerClick' });
    const closed = infoTipReducer(pinned, { type: 'outside' });
    expect(closed).toEqual(INITIAL_INFO_TIP_STATE);
    const alreadyClosed = infoTipReducer(INITIAL_INFO_TIP_STATE, { type: 'outside' });
    expect(alreadyClosed).toBe(INITIAL_INFO_TIP_STATE);
  });
});

describe('resolveTipPosition edge flipping and clamping', () => {
  const viewport = { width: 400, height: 400 };

  it('keeps the preferred top placement centered on the trigger when it fits', () => {
    const pos = resolveTipPosition({
      trigger: rect(100, 200, 40, 20),
      tip: { width: 100, height: 40 },
      viewport,
      placement: 'top',
    });
    expect(pos).toEqual({ placement: 'top', top: 154, left: 70, arrowOffset: 50 });
  });

  it('flips from top to bottom near the top edge and from bottom to top near the bottom edge', () => {
    const nearTop = resolveTipPosition({
      trigger: rect(100, 10, 40, 20),
      tip: { width: 100, height: 40 },
      viewport,
      placement: 'top',
    });
    expect(nearTop.placement).toBe('bottom');
    expect(nearTop.top).toBe(36);

    const nearBottom = resolveTipPosition({
      trigger: rect(100, 370, 40, 20),
      tip: { width: 100, height: 40 },
      viewport,
      placement: 'bottom',
    });
    expect(nearBottom.placement).toBe('top');
    expect(nearBottom.top).toBe(324);
  });

  it('flips horizontal placements near the left/right edges', () => {
    const leftEdge = resolveTipPosition({
      trigger: rect(20, 100, 40, 20),
      tip: { width: 80, height: 30 },
      viewport,
      placement: 'left',
    });
    expect(leftEdge.placement).toBe('right');
    expect(leftEdge.left).toBe(66);
    expect(leftEdge.top).toBe(95);
    expect(leftEdge.arrowOffset).toBe(15);

    const rightEdge = resolveTipPosition({
      trigger: rect(360, 100, 30, 20),
      tip: { width: 80, height: 30 },
      viewport,
      placement: 'right',
    });
    expect(rightEdge.placement).toBe('left');
    expect(rightEdge.left).toBe(274);
    expect(rightEdge.top).toBe(95);
  });

  it('clamps the popup inside viewport padding and keeps the arrow offset in range', () => {
    const nearLeft = resolveTipPosition({
      trigger: rect(2, 300, 20, 20),
      tip: { width: 100, height: 30 },
      viewport,
      placement: 'top',
    });
    expect(nearLeft.placement).toBe('top');
    expect(nearLeft.left).toBe(8);
    expect(nearLeft.arrowOffset).toBe(10);

    const nearRight = resolveTipPosition({
      trigger: rect(390, 300, 20, 20),
      tip: { width: 100, height: 30 },
      viewport,
      placement: 'top',
    });
    expect(nearRight.left).toBe(292);
    expect(nearRight.arrowOffset).toBe(90);
  });

  it('falls back to the side with more room when neither preferred nor opposite fits', () => {
    const tight = { width: 300, height: 100 };
    const pos = resolveTipPosition({
      trigger: rect(100, 80, 40, 10),
      tip: { width: 80, height: 80 },
      viewport: tight,
      placement: 'bottom',
    });
    // bottomSpace is negative, topSpace is positive -> top, clamped inside padding.
    expect(pos.placement).toBe('top');
    expect(pos.top).toBe(8);
    expect(pos.left).toBeGreaterThanOrEqual(8);
    expect(pos.left).toBeLessThanOrEqual(tight.width - 8 - 80);
  });

  it('clamps vertical position for side placements on short viewports', () => {
    const pos = resolveTipPosition({
      trigger: rect(100, 2, 40, 16),
      tip: { width: 60, height: 90 },
      viewport: { width: 400, height: 100 },
      placement: 'right',
    });
    expect(pos.placement).toBe('right');
    expect(pos.top).toBe(8);
    expect(pos.left).toBe(146);
    expect(pos.arrowOffset).toBeGreaterThanOrEqual(10);
    expect(pos.arrowOffset).toBeLessThanOrEqual(80);
  });
});

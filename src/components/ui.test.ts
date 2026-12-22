import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  clampStepperValue, commitStepperDraft, isStepperDraftAllowed, Modal, parseStepperDraft, stepStepperValue,
} from './ui';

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

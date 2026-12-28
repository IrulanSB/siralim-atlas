import { describe, expect, it } from 'vitest';
import { findEnabledRow, isPickerNavKey, pickerNavTarget } from './pickerKeys';

describe('pickerNavTarget', () => {
  it('moves the cursor with ArrowDown / ArrowUp and clamps at the edges', () => {
    expect(pickerNavTarget('ArrowDown', 0, 5)).toBe(1);
    expect(pickerNavTarget('ArrowUp', 2, 5)).toBe(1);
    expect(pickerNavTarget('ArrowDown', 4, 5)).toBe(4);
    expect(pickerNavTarget('ArrowUp', 0, 5)).toBe(0);
    expect(pickerNavTarget('ArrowDown', 0, 0)).toBeNull();
    expect(pickerNavTarget('x', 0, 5)).toBeNull();
    expect(pickerNavTarget('ArrowDown', 4, 5, { keepOnEdge: false })).toBeNull();
  });
  it('supports Home / End skipping disabled rows', () => {
    const disabled = (i: number) => i === 0 || i === 4;
    expect(pickerNavTarget('Home', 3, 5, { isDisabled: disabled })).toBe(1);
    expect(pickerNavTarget('End', 1, 5, { isDisabled: disabled })).toBe(3);
    expect(pickerNavTarget('Home', 3, 3, { isDisabled: () => true })).toBeNull();
  });
  it('skips disabled rows in both directions', () => {
    const disabled = (i: number) => i === 2 || i === 3;
    expect(pickerNavTarget('ArrowDown', 1, 6, { isDisabled: disabled })).toBe(4);
    expect(pickerNavTarget('ArrowUp', 4, 6, { isDisabled: disabled })).toBe(1);
  });
  it('PageDown / PageUp jump by the page size, skipping disabled rows and clamping', () => {
    expect(pickerNavTarget('PageDown', 0, 30, { page: 10 })).toBe(10);
    expect(pickerNavTarget('PageUp', 25, 30, { page: 10 })).toBe(15);
    expect(pickerNavTarget('PageDown', 25, 30, { page: 10 })).toBe(29);
    expect(pickerNavTarget('PageUp', 3, 30, { page: 10 })).toBe(0);
    const disabled = (i: number) => i === 10;
    expect(pickerNavTarget('PageDown', 0, 30, { page: 10, isDisabled: disabled })).toBe(11);
  });
  it('findEnabledRow scans in a direction and isPickerNavKey names the nav keys', () => {
    expect(findEnabledRow(3, 1, 5, (i) => i === 3)).toBe(4);
    expect(findEnabledRow(1, -1, 5, (i) => i === 1)).toBe(0);
    expect(findEnabledRow(2, 1, 5, (i) => i === 3)).toBe(2);
    expect(findEnabledRow(5, 1, 5)).toBe(-1);
    for (const k of ['ArrowDown', 'ArrowUp', 'Home', 'End', 'PageDown', 'PageUp']) expect(isPickerNavKey(k)).toBe(true);
    expect(isPickerNavKey('Enter')).toBe(false);
  });
});

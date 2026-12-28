import { describe, expect, it } from 'vitest';
import {
  contextMenuEdgeIndex, contextMenuEnabledIndexes, contextMenuNextIndex, menuItem, menuSeparator,
  menuSubmenu, spatialNeighbor, type BoxRect, type ContextMenuEntry,
} from './contextMenu';

const noop = () => {};
const entries: ContextMenuEntry[] = [
  menuItem('a', 'Alpha', noop),
  menuSeparator('s1'),
  menuItem('b', 'Beta', noop, { disabled: true }),
  menuItem('c', 'Gamma', noop),
  menuSubmenu('sub', 'More', [menuItem('x', 'X', noop)]),
  menuItem('d', 'Delta', noop, { disabled: true }),
  menuItem('e', 'Epsilon', noop, { danger: true }),
];

describe('context menu navigation helpers', () => {
  it('lists enabled indexes skipping separators and disabled items', () => {
    expect(contextMenuEnabledIndexes(entries)).toEqual([0, 3, 4, 6]);
  });
  it('moves down/up skipping disabled and separators with wrapping', () => {
    expect(contextMenuNextIndex(entries, -1, 1)).toBe(0);
    expect(contextMenuNextIndex(entries, 0, 1)).toBe(3);
    expect(contextMenuNextIndex(entries, 3, 1)).toBe(4);
    expect(contextMenuNextIndex(entries, 4, 1)).toBe(6);
    expect(contextMenuNextIndex(entries, 6, 1)).toBe(0); // wrap down
    expect(contextMenuNextIndex(entries, 0, -1)).toBe(6); // wrap up
    expect(contextMenuNextIndex(entries, 6, -1)).toBe(4);
    expect(contextMenuNextIndex(entries, 4, -1)).toBe(3);
    expect(contextMenuNextIndex(entries, 3, -1)).toBe(0);
  });
  it('supports non-wrapping and all-disabled menus', () => {
    expect(contextMenuNextIndex(entries, 6, 1, { wrap: false })).toBe(6);
    expect(contextMenuNextIndex(entries, 0, -1, { wrap: false })).toBe(0);
    const none: ContextMenuEntry[] = [menuSeparator(), menuItem('x', 'X', noop, { disabled: true })];
    expect(contextMenuNextIndex(none, -1, 1)).toBe(-1);
    expect(contextMenuEdgeIndex(none, 'first')).toBe(-1);
  });
  it('Home / End jump to the first / last enabled item', () => {
    expect(contextMenuEdgeIndex(entries, 'first')).toBe(0);
    expect(contextMenuEdgeIndex(entries, 'last')).toBe(6);
    expect(contextMenuEdgeIndex([menuSeparator(), menuItem('a', 'A', noop), menuItem('b', 'B', noop, { disabled: true })], 'last')).toBe(1);
  });
});

describe('spatialNeighbor (box grid 2D arrows)', () => {
  // Row 1: [0,1]  Row 2: [2,3,4]  Row 3: [5,6,7,8,9]
  const rect = (x: number, y: number, w = 100, h = 80): BoxRect => ({ x, y, width: w, height: h });
  const boxes: BoxRect[] = [
    rect(0, 0), rect(220, 0),
    rect(0, 120), rect(160, 120), rect(320, 120),
    rect(0, 240), rect(140, 240), rect(280, 240), rect(420, 240), rect(560, 240),
  ];
  it('moves left/right within a row and wraps sensibly at the row edges', () => {
    expect(spatialNeighbor(boxes, 2, 'right')).toBe(3);
    expect(spatialNeighbor(boxes, 3, 'left')).toBe(2);
    expect(spatialNeighbor(boxes, 9, 'right')).toBe(5); // wrap to leftmost of same row
    expect(spatialNeighbor(boxes, 5, 'left')).toBe(9); // wrap to rightmost of same row
    expect(spatialNeighbor(boxes, 0, 'right')).toBe(1);
    expect(spatialNeighbor(boxes, 1, 'right')).toBe(0);
  });
  it('moves up/down between rows picking the spatially nearest box', () => {
    expect(spatialNeighbor(boxes, 0, 'down')).toBe(2);
    expect(spatialNeighbor(boxes, 1, 'down')).toBe(3);
    expect(spatialNeighbor(boxes, 4, 'up')).toBe(1);
    expect(spatialNeighbor(boxes, 8, 'up')).toBe(4);
    // No box directly below box 6's column in row 1: nearest x wins (box 1, not box 5).
    expect(spatialNeighbor(boxes, 6, 'down')).toBe(1);
  });
  it('wraps vertically from the last row to the first row and back', () => {
    expect(spatialNeighbor(boxes, 5, 'down')).toBe(0);
    expect(spatialNeighbor(boxes, 9, 'down')).toBe(1);
    expect(spatialNeighbor(boxes, 0, 'up')).toBe(5);
    expect(spatialNeighbor(boxes, 1, 'up')).toBe(7);
  });
  it('returns null for single-box grids and invalid input', () => {
    expect(spatialNeighbor([rect(0, 0)], 0, 'right')).toBeNull();
    expect(spatialNeighbor(boxes, -1, 'right')).toBeNull();
    expect(spatialNeighbor(boxes, 99, 'down')).toBeNull();
  });
});
